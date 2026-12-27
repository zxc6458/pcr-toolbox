"""国服官方主数据（master.mdb）自动下载、UnityFS 解包与角色图鉴解析。

不依赖第三方图鉴站，也不需要登录账号：
1. 调用公开的 ``source_ini/index`` 与 ``source_ini/get_maintenance_status`` 获取最新资源清单版本号与 CDN 地址；
2. 下载 ``masterdata_assetmanifest``，按其短哈希拉取 ``masterdata_master.unity3d``；
3. 纯 Python + ``lz4.block`` 解包 UnityFS 提取 SQLite ``master.mdb`` 并按版本缓存；
4. 按表内容与结构自动识别 ``unit_data`` 与 ``unit_talent``（不硬编码混淆表名哈希），导出国服官方角色图鉴。
"""

from __future__ import annotations

import sqlite3
import struct
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .pcr_game import GameSession, PcrGameError

_TALENT_NAMES: dict[int, str] = {1: "火", 2: "水", 3: "风", 4: "光", 5: "暗"}
_AVATAR_COLORS: dict[str, list[str]] = {
    "火": ["#ff9a76", "#e8503a"],
    "水": ["#7cc7ff", "#2f7dd8"],
    "风": ["#86e3a5", "#2fa36b"],
    "光": ["#ffe08a", "#d9a520"],
    "暗": ["#b79cff", "#5b3fd6"],
}

_CACHE_LOCK = threading.Lock()
_MEMORY_CACHE: dict[str, dict[str, Any]] = {}


def extract_sqlite_from_unityfs(data: bytes) -> bytes:
    """从 UnityFS AssetBundle（LZ4/LZ4HC 或未压缩）中提取内置的 SQLite master.mdb 字节流。"""
    import lz4.block

    pos = 0

    def read_cstr() -> str:
        nonlocal pos
        end = data.index(b"\x00", pos)
        text = data[pos:end].decode("utf-8", "replace")
        pos = end + 1
        return text

    sig = read_cstr()
    if sig != "UnityFS":
        raise PcrGameError(f"masterdata 不是预期的 UnityFS 格式（{sig}）", kind="decode")
    version = struct.unpack_from(">I", data, pos)[0]
    pos += 4
    _unity_ver = read_cstr()
    _unity_rev = read_cstr()
    _size, c_blocks_size, u_blocks_size, flags = struct.unpack_from(">QIII", data, pos)
    pos += 20
    if version >= 7:
        pos = (pos + 15) & ~15

    comp_type = flags & 0x3F
    if flags & 0x80:
        blocks_info_bytes = data[len(data) - c_blocks_size :]
    else:
        blocks_info_bytes = data[pos : pos + c_blocks_size]
        pos += c_blocks_size
    if flags & 0x200:
        pos = (pos + 15) & ~15

    if comp_type == 0:
        blocks_info = blocks_info_bytes
    elif comp_type in (2, 3):
        blocks_info = lz4.block.decompress(blocks_info_bytes, uncompressed_size=u_blocks_size)
    else:
        raise PcrGameError(f"不支持的 UnityFS 头压缩类型：{comp_type}", kind="decode")

    bpos = 16  # 跳过 16 字节哈希
    block_count = struct.unpack_from(">i", blocks_info, bpos)[0]
    bpos += 4
    blocks: list[tuple[int, int, int]] = []
    for _ in range(block_count):
        u_sz, c_sz, b_flags = struct.unpack_from(">IIH", blocks_info, bpos)
        bpos += 10
        blocks.append((u_sz, c_sz, b_flags))

    out = bytearray()
    for u_sz, c_sz, b_flags in blocks:
        chunk = data[pos : pos + c_sz]
        pos += c_sz
        bc = b_flags & 0x3F
        if bc == 0:
            out.extend(chunk)
        elif bc in (2, 3):
            out.extend(lz4.block.decompress(chunk, uncompressed_size=u_sz))
        else:
            raise PcrGameError(f"不支持的 UnityFS 块压缩类型：{bc}", kind="decode")

    idx = out.find(b"SQLite format 3\x00")
    if idx < 0:
        raise PcrGameError("在 masterdata 包中未找到 SQLite 数据库", kind="decode")
    if idx >= 4:
        db_len = struct.unpack_from("<I", out, idx - 4)[0]
        if 1024 < db_len <= len(out) - idx:
            return bytes(out[idx : idx + db_len])
    return bytes(out[idx:])


def _find_unit_data_table(cur: sqlite3.Cursor) -> tuple[str, dict[str, int]]:
    """通过特征行（佩可莉姆 105801）自动定位 unit_data 表及各字段列索引。"""
    tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
    for table in tables:
        info = cur.execute(f'PRAGMA table_info("{table}")').fetchall()
        if len(info) < 15:
            continue
        text_cols = [(i, c[1]) for i, c in enumerate(info) if "TEXT" in str(c[2] or "").upper()]
        if len(text_cols) < 3:
            continue
        for _idx, col in text_cols:
            try:
                row = cur.execute(
                    f'SELECT * FROM "{table}" WHERE "{col}" = ? LIMIT 1', ("佩可莉姆",)
                ).fetchone()
            except sqlite3.Error:
                continue
            if not row:
                continue
            # 确认同一行里包含 105801 和角色介绍（含「【物理】前卫」），区分于语音/对话表
            has_unit_id = any(v == 105801 for v in row)
            comment_idx = next(
                (i for i, v in enumerate(row) if isinstance(v, str) and "【物理】" in v and "前卫" in v),
                -1,
            )
            if not (has_unit_id and comment_idx >= 0):
                continue

            # 用 105801（佩可莉姆）和 107101（克莉丝提娜）精确确定列映射
            name_idx = next(i for i, v in enumerate(row) if v == "佩可莉姆")
            uid_idx = next(i for i, v in enumerate(row) if v == 105801)
            start_idx = next(
                (i for i, v in enumerate(row) if isinstance(v, str) and "2020/01/01" in v),
                -1,
            )
            search_idx = next((i for i, v in enumerate(row) if v == 155), -1)

            # 进一步用 107101（克莉丝提娜，3星、限定、search_area_width=290）确认 rarity / is_limited / atk_type
            uid_col = info[uid_idx][1]
            row_chris = cur.execute(
                f'SELECT * FROM "{table}" WHERE "{uid_col}" = 107101 LIMIT 1'
            ).fetchone()
            rarity_idx = -1
            limited_idx = -1
            if row_chris:
                for i in range(len(row)):
                    if row[i] == 1 and row_chris[i] == 3:
                        rarity_idx = i
                    elif row[i] == 0 and row_chris[i] == 1 and i not in (uid_idx, name_idx, comment_idx):
                        limited_idx = i
                if search_idx < 0:
                    search_idx = next(
                        (i for i in range(len(row)) if row[i] == 155 and row_chris[i] == 290),
                        -1,
                    )

            return table, {
                "unit_id": uid_idx,
                "name": name_idx,
                "comment": comment_idx,
                "start_time": start_idx,
                "search_area_width": search_idx,
                "rarity": rarity_idx,
                "is_limited": limited_idx,
            }
    raise PcrGameError("在 master.mdb 中未能识别角色主数据表（unit_data）", kind="decode")


def _find_unit_talent_map(cur: sqlite3.Cursor) -> dict[int, int]:
    """自动定位 2 列表 unit_talent（unit_id -> talent_id 1..5）。"""
    tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
    for table in tables:
        info = cur.execute(f'PRAGMA table_info("{table}")').fetchall()
        if len(info) != 2:
            continue
        cnt = cur.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
        if not (200 <= cnt <= 800):
            continue
        rows = cur.execute(f'SELECT * FROM "{table}"').fetchall()
        if not rows:
            continue
        # 判断哪一列是 unit_id (100000..200000)，哪一列是 talent_id (1..5)
        for uid_col, tal_col in ((0, 1), (1, 0)):
            if not all(isinstance(r[uid_col], int) and isinstance(r[tal_col], int) for r in rows[:20]):
                continue
            vals = {r[tal_col] for r in rows}
            uids = {r[uid_col] for r in rows}
            if vals.issubset({1, 2, 3, 4, 5}) and len(vals) == 5 and 107101 in uids and 105801 in uids:
                mapping = {int(r[uid_col]): int(r[tal_col]) for r in rows}
                # 核对克莉丝提娜=火(1)，佩可莉姆=水(2)
                if mapping.get(107101) == 1 and mapping.get(105801) == 2:
                    return mapping
    return {}


def parse_master_characters(mdb_path: str | Path) -> list[dict[str, Any]]:
    """从解压后的 master.mdb SQLite 文件解析全量国服可玩角色图鉴。"""
    con = sqlite3.connect(str(mdb_path))
    try:
        cur = con.cursor()
        unit_table, col_map = _find_unit_data_table(cur)
        talent_map = _find_unit_talent_map(cur)
        rows = cur.execute(f'SELECT * FROM "{unit_table}"').fetchall()
    finally:
        con.close()

    characters: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in rows:
        uid = row[col_map["unit_id"]]
        if not isinstance(uid, int) or not (100000 <= uid < 200000) or uid % 100 != 1:
            continue
        name = str(row[col_map["name"]] or "").strip()
        if not name:
            continue
        char_id = str(uid // 100)
        if char_id in seen:
            continue
        seen.add(char_id)

        comment = str(row[col_map["comment"]] or "").replace("\\n", "\n").strip()
        attack_type = "魔法" if "【魔法】" in comment else "物理"
        if "前卫" in comment[:16]:
            position = "前卫"
        elif "中卫" in comment[:16]:
            position = "中卫"
        elif "后卫" in comment[:16]:
            position = "后卫"
        else:
            width = row[col_map["search_area_width"]] if col_map["search_area_width"] >= 0 else 0
            if isinstance(width, int) and width > 0:
                position = "前卫" if width < 300 else ("中卫" if width < 600 else "后卫")
            else:
                position = "中卫"

        talent_id = talent_map.get(uid, 0)
        attribute = _TALENT_NAMES.get(talent_id, "火")
        start_raw = str(row[col_map["start_time"]] or "") if col_map["start_time"] >= 0 else ""
        implement_date = start_raw.split(" ")[0].replace("/", "-") if start_raw else ""
        is_limited = bool(row[col_map["is_limited"]]) if col_map["is_limited"] >= 0 else False
        initial_rarity = int(row[col_map["rarity"]] or 3) if col_map["rarity"] >= 0 else 3

        characters.append(
            {
                "id": char_id,
                "unit_id": uid,
                "name": name,
                "nameJp": "",
                "attribute": attribute,
                "attackType": attack_type,
                "role": "攻击",
                "position": position,
                "limitedType": "限定角色" if is_limited else "常驻角色",
                "initialRarity": initial_rarity,
                "sixStar": False,
                "weapon1": 0,
                "weapon2": 0,
                "implementDate": implement_date,
                "comment": comment,
                "avatar": _AVATAR_COLORS.get(attribute, ["#7cc7ff", "#2f7dd8"]),
            }
        )

    characters.sort(key=lambda item: (item["implementDate"], int(item["id"])), reverse=True)
    return characters


def fetch_official_master_characters(cache_dir: str | Path, *, timeout: float = 45.0) -> dict[str, Any]:
    """从国服官方 CDN 获取最新 master.mdb（按版本号本地缓存）并解析角色图鉴。"""
    session = GameSession(uid="0", access_key="0", timeout=timeout)
    session.discover_servers()
    maint, _headers = session._request("source_ini/get_maintenance_status?format=json", crypted=False)
    manifest_ver = str(maint.get("required_manifest_ver") or maint.get("manifest_ver") or "").strip()
    resources = maint.get("resource") if isinstance(maint.get("resource"), list) else []
    if not manifest_ver or not resources:
        raise PcrGameError("无法从国服接口获取资源版本号或 CDN 地址", kind="api")

    with _CACHE_LOCK:
        cached = _MEMORY_CACHE.get(manifest_ver)
        if cached is not None:
            return cached

    cache_path = Path(cache_dir)
    cache_path.mkdir(parents=True, exist_ok=True)
    mdb_file = cache_path / f"master_{manifest_ver}.mdb"

    if not mdb_file.is_file():
        cdn_base = str(resources[0]).strip()
        if not cdn_base.startswith("http"):
            cdn_base = "https://" + cdn_base
        if not cdn_base.endswith("/"):
            cdn_base += "/"

        manifest_url = f"{cdn_base}Manifest/AssetBundles/Android/{manifest_ver}/manifest/masterdata_assetmanifest"
        try:
            with urllib.request.urlopen(manifest_url, timeout=timeout) as resp:
                manifest_text = resp.read().decode("utf-8", "replace")
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise PcrGameError(f"下载 masterdata_assetmanifest 失败：{exc}", kind="network") from exc

        short_hash = ""
        for line in manifest_text.splitlines():
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 3 and "masterdata_master.unity3d" in parts[0]:
                short_hash = parts[2]
                break
        if len(short_hash) < 4:
            raise PcrGameError("masterdata_assetmanifest 中未找到 masterdata_master.unity3d 哈希", kind="decode")

        bundle_url = f"{cdn_base}pool/AssetBundles/Android/{short_hash[:2]}/{short_hash}"
        try:
            with urllib.request.urlopen(bundle_url, timeout=timeout) as resp:
                bundle_bytes = resp.read()
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise PcrGameError(f"下载 masterdata_master.unity3d 失败：{exc}", kind="network") from exc

        mdb_bytes = extract_sqlite_from_unityfs(bundle_bytes)
        tmp_file = mdb_file.with_suffix(".mdb.tmp")
        tmp_file.write_bytes(mdb_bytes)
        tmp_file.replace(mdb_file)

    characters = parse_master_characters(mdb_file)
    tz_cn = timezone(timedelta(hours=8))
    payload = {
        "source": "official_master_mdb",
        "manifest_ver": manifest_ver,
        "fetched_at": datetime.now(tz=tz_cn).isoformat(timespec="seconds"),
        "total": len(characters),
        "characters": characters,
    }
    with _CACHE_LOCK:
        _MEMORY_CACHE.clear()
        _MEMORY_CACHE[manifest_ver] = payload
    return payload
