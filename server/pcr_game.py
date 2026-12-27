"""公主连结国服游戏服务器登录与会话（B 服用 B 站账号换来的 uid/access_key）。

协议参考 ``pcr-login-tools``（MIT）、``autopcr``、``kanna_connection_redive_2`` 的公开实现：
游戏服务器登录用 AES-256-CBC + msgpack，会话头里带 ``SID`` / ``REQUEST-ID`` / ``DEVICE-ID``。
这里只做登录、拉取基本资料；密码与 access_key 的保存由调用方负责。
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Iterable

AES_IV = b"7Fk9Lm3Np8Qr4Sv2"
# 国服游戏网关；2026-12 实测 pcr-login-tools 文档里的 biligame.net 域名已无法解析，
# 实际可解析并响应 source_ini/index 的是 bilibiligame.net（如 l2/l3/le1-prod-all-gs-gzlj）。
DEFAULT_APIROOT = "https://l3-prod-all-gs-gzlj.bilibiligame.net/"
DEFAULT_APP_VER = "11.7.2"
RES_KEY_BILIBILI = "ab00a0a6dd915a052a2ef7fd649083e5"
HTTP_TIMEOUT_SECONDS = 25
MAX_RESPONSE_BYTES = 32 * 1024 * 1024

# 游戏客户端 Android 头（不含 DEVICE-ID / RES-KEY / PLATFORM 等按账号变化的项）。
BASE_HEADERS: dict[str, str] = {
    "User-Agent": "Dalvik/2.1.0 (Linux, U, Android 5.1.1, PCRT00 Build/LMY48Z)",
    "X-Unity-Version": "2021.3.20f1c1",
    "BATTLE-LOGIC-VERSION": "4",
    "BUNDLE-VER": "",
    "DEVICE": "2",
    "DEVICE-NAME": "OPPO PCRT00",
    "EXCEL-VER": "1.0.0",
    "GRAPHICS-DEVICE-NAME": "Adreno (TM) 640",
    "IP-ADDRESS": "10.0.2.15",
    "KEYCHAIN": "",
    "LOCALE": "CN",
    "PLATFORM-OS-VERSION": "Android OS 5.1.1 / API-22 (LMY48Z/rel.se.infra.20200612.100533)",
    "REGION-CODE": "",
    "RES-VER": "10002200",
    "SHORT-UDID": "0",
    "CHANNEL-ID": "1",
    "PLATFORM": "2",
    "PLATFORM-ID": "2",
}


class PcrGameError(Exception):
    """游戏服务器登录或查询失败。消息不包含 access_key。"""

    def __init__(self, message: str, *, code: int | None = None, kind: str = "api") -> None:
        super().__init__(message)
        self.code = code
        self.kind = kind

    @property
    def invalid_session(self) -> bool:
        return self.code in (201, 202)


class SupportSettingError(PcrGameError):
    """支援设定写操作被本地规则拒绝（不会发请求到游戏服务器）。"""

    def __init__(self, message: str, *, code: str) -> None:
        super().__init__(message, kind="support_setting")
        self.code = code
        self.code_str = code


class ExEquipSettingError(SupportSettingError):
    """EX 装备切换被本地规则拒绝（不会发请求到游戏服务器）。"""


EX_EQUIP_FRAMES: dict[str, tuple[str, str]] = {
    "normal": ("ex_equip_slot", "普通EX装备"),
    "clan_battle": ("cb_ex_equip_slot", "会战EX装备"),
}
EX_EQUIP_CATALOG_PATH = Path(__file__).resolve().parent.parent / "src" / "data" / "exequipment.json"
_TALENT_NAMES: dict[int, str] = {1: "火", 2: "水", 3: "风", 4: "光", 5: "暗"}


@lru_cache(maxsize=1)
def _raw_ex_equip_catalog() -> dict[str, Any]:
    """读取 EX 装备图鉴（青酱笔记 priwiki 的 exequipment_data / exequipment_slot）。

    包含装备名称、类别（category）与角色槽位类别表（slots：角色卡 ID → [天赋, 槽位1类别, 槽位2类别, 槽位3类别]）。
    文件不存在或损坏时返回空目录：功能退化为不做类别预判，交给游戏服务器校验。
    """
    try:
        with EX_EQUIP_CATALOG_PATH.open("r", encoding="utf-8") as handle:
            raw = json.load(handle)
    except (OSError, ValueError):
        return {"items": {}, "slots": {}, "categories": {}, "meta": {}}
    items: dict[int, dict[str, Any]] = {}
    for item in raw.get("items") or []:
        item_id = _as_int(_as_dict(item).get("id"))
        if item_id is not None and item_id > 0:
            items[item_id] = _as_dict(item)
    slots: dict[str, list[int]] = {}
    for key, value in (raw.get("slots") or {}).items():
        parsed = [int(entry) for entry in (value or []) if _as_int(entry) is not None]
        if len(parsed) == 4 and all(entry > 0 for entry in parsed):
            slots[str(key)] = parsed
    categories = {
        str(key): str(value) for key, value in (raw.get("categories") or {}).items()
    }
    return {"items": items, "slots": slots, "categories": categories, "meta": _as_dict(raw.get("meta"))}


def _ex_equip_categories(unit_id: int) -> list[int] | None:
    """返回角色（单位 ID，如 100101）的 [天赋, 槽位1类别, 槽位2类别, 槽位3类别]，无资料时 None。"""
    base = str(int(unit_id) // 100)
    return _raw_ex_equip_catalog()["slots"].get(base)


def get_ex_equip_catalog() -> dict[str, Any]:
    """返回 EX 装备图鉴（含名称/类别/天赋/主副属性与角色槽位类别表）。"""
    return _raw_ex_equip_catalog()


def _ex_equip_category_name(category: int) -> str:
    return str(_raw_ex_equip_catalog()["categories"].get(str(category)) or f"类别 {category}")


def validate_ex_equip_change(
    frame: str, position: Any, serial_id: Any
) -> tuple[str, int, int]:
    """校验网页传来的 EX 装备切换参数，返回 (frame, position, serial_id)。

    ``serial_id`` 为 0 表示卸下；否则必须是背包里的 EX 装备（``user_ex_equip``）。
    同一件 EX 装备可以在「普通」和「会战」两套栏位里各挂一次，因此冲突只在同一套栏位内判断。
    """
    frame_key = str(frame or "").strip()
    if frame_key not in EX_EQUIP_FRAMES:
        raise ExEquipSettingError("未知的 EX 装备栏位", code="invalid_frame")
    slot = _as_int(position)
    if slot is None or slot not in (1, 2, 3):
        raise ExEquipSettingError("EX 装备槽位只能是 1、2、3", code="invalid_position")
    serial = _as_int(serial_id)
    if serial is None or serial < 0:
        raise ExEquipSettingError("EX 装备编号不合法", code="invalid_serial")
    return frame_key, int(slot), int(serial)


def _ex_equip_inventory(load_data: dict[str, Any] | None) -> dict[int, dict[str, Any]]:
    inventory: dict[int, dict[str, Any]] = {}
    for raw in _as_list(_as_dict(load_data).get("user_ex_equip")):
        item = _as_dict(raw)
        serial = _as_int(item.get("serial_id"))
        if serial is not None and serial > 0:
            inventory[serial] = item
    return inventory


def _ex_equip_restriction(load_data: dict[str, Any] | None) -> list[dict[str, int]]:
    restriction: list[dict[str, int]] = []
    for raw in _as_list(_as_dict(load_data).get("user_clan_battle_ex_equip_restriction")):
        item = _as_dict(raw)
        serial = _as_int(item.get("serial_id")) or 0
        unit = _as_int(item.get("unit_id")) or 0
        if serial > 0:
            restriction.append({"serial_id": serial, "unit_id": unit})
    return restriction


def _ex_equip_slots(
    unit: dict[str, Any] | None, frame_key: str
) -> list[dict[str, Any]]:
    """按槽位顺序整理某角色的 EX 装备槽位，缺失时补空槽。"""
    source_key = EX_EQUIP_FRAMES[frame_key][0]
    raw_slots = _as_list(_as_dict(unit).get(source_key))
    by_position: dict[int, dict[str, Any]] = {}
    for raw in raw_slots:
        item = _as_dict(raw)
        position = _as_int(item.get("slot")) or 0
        if position in (1, 2, 3):
            by_position[position] = item
    slots: list[dict[str, Any]] = []
    for position in (1, 2, 3):
        item = by_position.get(position, {})
        slots.append(
            {
                "slot": position,
                "serial_id": _as_int(item.get("serial_id")) or 0,
            }
        )
    return slots


def build_ex_equip_summary(load_data: dict[str, Any] | None) -> dict[str, Any]:
    """整理个人中心「EX 装备」页需要的白名单数据。

    返回每个角色两套槽位（普通 ``ex_equip_slot`` / 会战 ``cb_ex_equip_slot``）、
    背包 ``user_ex_equip``、会战冷却限制 ``user_clan_battle_ex_equip_restriction``，
    以及图鉴里的装备名称/类别与角色槽位类别表（供前端只列出该槽位可装的装备）。
    """
    load = _as_dict(load_data)
    inventory = _ex_equip_inventory(load)
    restriction = _ex_equip_restriction(load)
    catalog = _raw_ex_equip_catalog()
    items_by_id: dict[int, dict[str, Any]] = catalog["items"]

    def item_view(serial_id: int) -> dict[str, Any]:
        item = inventory.get(serial_id, {}) if serial_id > 0 else {}
        equipment_id = _as_int(item.get("ex_equipment_id")) or 0
        meta = items_by_id.get(equipment_id, {}) if equipment_id > 0 else {}
        return {
            "serial_id": serial_id,
            "ex_equipment_id": equipment_id,
            "rank": _as_int(item.get("rank")) or 0,
            "enhancement_pt": _as_int(item.get("enhancement_pt")) or 0,
            "name": str(meta.get("name") or ""),
            "name_jp": str(meta.get("nameJp") or ""),
            "main_stat": _ex_stat_map(meta.get("mainStat")),
            "sub_stat": _ex_stat_map(meta.get("subStat")),
            "category": _as_int(meta.get("category")) or 0,
            "rarity": _as_int(meta.get("rarity")) or 0,
            "talent": _as_int(meta.get("talent")) or 0,
        }

    units: list[dict[str, Any]] = []
    for raw in _as_list(load.get("unit_list")):
        unit = _as_dict(raw)
        unit_id = _as_int(unit.get("id")) or 0
        if unit_id <= 0:
            continue
        slot_categories = _ex_equip_categories(unit_id)
        unit_view: dict[str, Any] = {
            "unit_id": unit_id,
            "talent": slot_categories[0] if slot_categories else 0,
            "slot_categories": slot_categories[1:] if slot_categories else [],
        }
        for frame_key in EX_EQUIP_FRAMES:
            unit_view[frame_key] = [
                {"slot": position, **item_view(int(item.get("serial_id") or 0))}
                for position, item in enumerate(_ex_equip_slots(unit, frame_key), start=1)
            ]
        units.append(unit_view)

    inventory_view = [item_view(serial) for serial in inventory]
    inventory_view.sort(
        key=lambda item: (
            item["ex_equipment_id"],
            -item["rank"],
            -item["enhancement_pt"],
            item["serial_id"],
        )
    )
    return {
        "available": True,
        "categories": dict(catalog["categories"]),
        "units": units,
        "inventory": inventory_view,
        "restriction": restriction,
    }


SUPPORT_CHANGE_TYPES: dict[str, int] = {"clan": 1, "friend": 2}
SUPPORT_CHANGE_ACTIONS: dict[str, int] = {"set": 1, "remove": 2}
SUPPORT_COOLDOWN_SECONDS = 1800


def validate_support_change(group_key: str, position: int, action: str, unit_id: int) -> tuple[int, int, int, int]:
    """校验网页传来的支援设定写操作，返回 (support_type, position, action, unit_id)。

    support_type/action 取值参考 AutoPCR PR #383：公会（地下城/团队战·露娜之塔）
    为 support_type=1，好友/关卡·活动为 support_type=2；action 1=上架（设置），
    2=下架（移除）。同一角色被新挂上支援后有 30 分钟冷却，期间不能移除。
    """
    group_slots: dict[str, tuple[set[int], str]] = {
        "dungeon": ({1, 2}, "clan"),
        "clan_battle": ({3, 4}, "clan"),
        "friend": ({1, 2}, "friend"),
    }
    group = str(group_key or "").strip()
    if group not in group_slots:
        raise SupportSettingError("未知的支援栏位", code="invalid_group")
    action_name = str(action or "").strip()
    if action_name not in SUPPORT_CHANGE_ACTIONS:
        raise SupportSettingError("未知的操作（只支持 set / remove）", code="invalid_action")
    slot = _as_int(position)
    if slot is None or slot not in group_slots[group][0]:
        raise SupportSettingError("该栏目没有这个槽位", code="invalid_position")
    unit = _as_int(unit_id)
    if unit is None:
        raise SupportSettingError("角色 ID 不合法", code="invalid_unit")
    if action_name == "set" and unit <= 0:
        raise SupportSettingError("上架支援需要选择角色", code="invalid_unit")
    if action_name == "remove" and unit <= 0:
        raise SupportSettingError("下架支援需要提供当前角色", code="invalid_unit")
    support_type = SUPPORT_CHANGE_TYPES[group_slots[group][1]]
    return support_type, int(slot), SUPPORT_CHANGE_ACTIONS[action_name], int(unit)


class GameNetworkError(PcrGameError):
    def __init__(self, message: str) -> None:
        super().__init__(message, kind="network")


@dataclass
class GameSession:
    """一次性的游戏服务器会话；每次查询重新登录，不常驻。"""

    uid: str
    access_key: str = field(repr=False)
    timeout: float = HTTP_TIMEOUT_SECONDS
    urlopen: Callable[..., Any] | None = None
    device_index: int = 0
    viewer_id: int = 0
    app_ver: str = DEFAULT_APP_VER
    apiroot: str = DEFAULT_APIROOT
    headers: dict[str, str] = field(init=False)

    def __post_init__(self) -> None:
        self.uid = str(self.uid or "").strip()
        self.access_key = str(self.access_key or "").strip()
        if not self.uid or not self.access_key:
            raise PcrGameError("uid 和 access_key 都不能为空", kind="input")
        self.headers = dict(BASE_HEADERS)
        self.headers["APP-VER"] = self.app_ver
        self.headers["RES-KEY"] = RES_KEY_BILIBILI
        self.headers["DEVICE-ID"] = device_id(self.uid, self.access_key, self.device_index)

    # ── 请求加密与响应解密 ──────────────────────────────────────────────

    @staticmethod
    def _viewer_payload(viewer_id: int, key: bytes) -> str:
        return base64.b64encode(_aes_encrypt(str(int(viewer_id)).encode("ascii"), key) + key).decode("ascii")

    def _request(
        self,
        path: str,
        *,
        crypted: bool,
        fields: Iterable[tuple[str, Any]] = (),
    ) -> tuple[Any, dict[str, Any]]:
        key = create_key()
        headers = dict(self.headers)
        if crypted:
            payload: dict[str, Any] = {name: value for name, value in fields}
            payload["viewer_id"] = self._viewer_payload(self.viewer_id, key)
            body = _aes_encrypt(msgpack_pack(payload), key) + key
            headers["Content-Type"] = "application/octet-stream"
        else:
            body = json.dumps({"viewer_id": str(self.viewer_id)}, separators=(",", ":")).encode("utf-8")
            headers["Content-Type"] = "application/json"
        url = self.apiroot + path
        request = urllib.request.Request(url, data=body, headers=headers, method="POST")
        opener = self.urlopen or urllib.request.urlopen
        try:
            with opener(request, timeout=self.timeout) as response:
                raw = response.read(MAX_RESPONSE_BYTES + 1)
                encoding = ""
                response_headers = getattr(response, "headers", None)
                if response_headers is not None:
                    encoding = str(response_headers.get("Content-Encoding", "") or "").lower()
        except urllib.error.HTTPError as exc:
            raise GameNetworkError(f"游戏服务器返回 HTTP {exc.code}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            reason = getattr(exc, "reason", exc)
            raise GameNetworkError(f"无法连接游戏服务器：{_short_preview(reason)}") from exc
        if len(raw) > MAX_RESPONSE_BYTES:
            raise PcrGameError("游戏服务器响应过大", kind="decode")
        if encoding == "gzip":
            try:
                import gzip

                raw = gzip.decompress(raw)
            except Exception as exc:  # noqa: BLE001
                raise PcrGameError("游戏服务器响应解压失败", kind="decode") from exc
        try:
            value = decrypt_response(raw) if crypted else json.loads(raw.decode("utf-8"))
        except PcrGameError:
            raise
        except Exception as exc:  # noqa: BLE001
            raise PcrGameError("游戏服务器响应解析失败（协议可能已更新）", kind="decode") from exc
        if not isinstance(value, dict):
            raise PcrGameError("游戏服务器响应结构异常", kind="decode")
        data_headers = value.get("data_headers")
        if not isinstance(data_headers, dict):
            data_headers = {}
        self._apply_response_headers(data_headers)
        if crypted and not data_headers:
            raise PcrGameError("游戏服务器响应缺少 data_headers", kind="decode")
        data = value.get("data")
        if not isinstance(data, dict):
            data = {}
        server_error = data.get("server_error")
        if server_error is not None:
            message = ""
            if isinstance(server_error, dict):
                message = str(server_error.get("message") or "")
            code_value = _as_int(data_headers.get("result_code"))
            code = code_value if code_value is not None else -1
            raise _api_error(code, message, data)
        return data, data_headers

    def _apply_response_headers(self, data_headers: dict[str, Any]) -> None:
        sid = data_headers.get("sid")
        if isinstance(sid, str) and sid:
            self.headers["SID"] = md5_hex(sid + "c!SID!n")
        request_id = data_headers.get("request_id")
        if isinstance(request_id, (str, int)) and str(request_id):
            self.headers["REQUEST-ID"] = str(request_id)
        viewer_id = _as_int(data_headers.get("viewer_id"))
        if viewer_id is not None and viewer_id > 0:
            self.viewer_id = viewer_id

    def _apply_version_hint(self, data_headers: dict[str, Any]) -> bool:
        store_url = data_headers.get("store_url")
        if not isinstance(store_url, str) or not store_url:
            return False
        version = extract_app_ver(store_url)
        if not version or version == self.app_ver:
            return False
        self.app_ver = version
        self.headers["APP-VER"] = version
        return True

    # ── 登录流程 ────────────────────────────────────────────────────────

    def discover_servers(self) -> None:
        try:
            data, _headers = self._request("source_ini/index?format=json", crypted=False)
        except PcrGameError:
            return
        servers = data.get("server")
        if not isinstance(servers, list):
            return
        for raw in servers:
            if not isinstance(raw, str):
                continue
            root = normalize_api_root(raw)
            if root:
                self.apiroot = root
                return

    def check_maintenance(self) -> None:
        for attempt in range(3):
            data, headers = self._request("source_ini/get_maintenance_status?format=json", crypted=False)
            version_bumped = self._apply_version_hint(headers)
            res_key = data.get("res_key")
            if isinstance(res_key, str) and res_key:
                self.headers["RES-KEY"] = res_key
            manifest = data.get("required_manifest_ver") or data.get("manifest_ver")
            if isinstance(manifest, (str, int)) and str(manifest):
                self.headers["MANIFEST-VER"] = str(manifest)
            message = data.get("maintenance_message")
            if isinstance(message, str) and message.strip():
                raise PcrGameError(f"游戏服务器维护中：{_short_preview(message)}", kind="maintenance")
            if not version_bumped or attempt == 2:
                return

    def sdk_login(self) -> None:
        data, _headers = self._request(
            "tool/sdk_login",
            crypted=True,
            fields=[
                ("uid", self.uid),
                ("access_key", self.access_key),
                ("platform", "2"),
                ("channel_id", "1"),
            ],
        )
        if _truthy(data.get("is_risk")):
            raise PcrGameError(
                "游戏服务器要求在登录时再提交一次验证码（is_risk）。当前版本暂不支持，请稍后重试。",
                kind="risk",
            )
        if not self.viewer_id:
            raise PcrGameError("游戏服务器登录成功但没有返回 viewer_id", kind="decode")

    def check_game_start(self) -> None:
        for _ in range(2):
            campaign_user = secrets.randbelow(100_000) & ~1
            data, headers = self._request(
                "check/game_start",
                crypted=True,
                fields=[
                    ("apptype", 0),
                    ("campaign_data", ""),
                    ("campaign_user", campaign_user),
                ],
            )
            if self._apply_version_hint(headers):
                continue
            now_tutorial = data.get("now_tutorial")
            if now_tutorial is not None and not _truthy(now_tutorial):
                raise PcrGameError("该账号尚未完成新手教程，暂时无法查询游戏数据", kind="tutorial")
            return
        raise PcrGameError("客户端版本过新，请稍后再试", kind="version")

    def login(self) -> int:
        self.discover_servers()
        self.check_maintenance()
        for rotation in range(3):
            try:
                self.sdk_login()
                break
            except PcrGameError as exc:
                if exc.code == 203 and rotation < 2:
                    self.device_index += 1
                    self.headers["DEVICE-ID"] = device_id(self.uid, self.access_key, self.device_index)
                    continue
                raise
        self.check_game_start()
        if not self.viewer_id:
            raise PcrGameError("游戏服务器登录后没有拿到 viewer_id", kind="decode")
        return self.viewer_id

    # ── 个人资料 ────────────────────────────────────────────────────────

    def fetch_basic_profile(self) -> dict[str, Any]:
        self.login()
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        profile_data: dict[str, Any] = {}
        profile_error = ""
        try:
            profile_data, _headers = self._request(
                "profile/get_profile",
                crypted=True,
                fields=[("target_viewer_id", int(self.viewer_id))],
            )
        except PcrGameError as exc:
            profile_error = str(exc)
        return build_profile_summary(self.viewer_id, load_data, profile_data, profile_error)

    def fetch_web_data(self) -> dict[str, Any]:
        """一次登录读取网页个人中心需要的资料。"""
        self.login()
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        profile_error = ""
        profile_data: dict[str, Any] = {}
        try:
            profile_data, _headers = self._request(
                "profile/get_profile",
                crypted=True,
                fields=[("target_viewer_id", int(self.viewer_id))],
            )
        except PcrGameError as exc:
            profile_error = str(exc)
        support_error = ""
        support_data: dict[str, Any] = {}
        try:
            support_data, _headers = self._request(
                "support_unit/get_setting",
                crypted=True,
                fields=[],
            )
        except PcrGameError as exc:
            support_error = str(exc)
        return build_web_data(
            self.viewer_id,
            load_data,
            profile_data,
            profile_error=profile_error,
            support_data=support_data,
            support_error=support_error,
        )

    def fetch_clan_battle(self, *, include_supports: bool = False) -> dict[str, Any]:
        """一次登录读取当前账号的公会战期次、个人记录与公会排名。"""
        self.login()
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        profile_data: dict[str, Any] = {}
        profile_error = ""
        try:
            profile_data, _headers = self._request(
                "profile/get_profile",
                crypted=True,
                fields=[("target_viewer_id", int(self.viewer_id))],
            )
        except PcrGameError as exc:
            profile_error = str(exc)

        initial_clan_id, initial_clan_name = _extract_clan(load_data, profile_data)
        home_data: dict[str, Any] = {}
        home_error = ""
        if initial_clan_id > 0 or initial_clan_name:
            try:
                home_data, _headers = self._request(
                    "home/index",
                    crypted=True,
                    fields=[
                        ("message_id", 1),
                        ("tips_id_list", []),
                        ("is_first", 1),
                        ("gold_history", 0),
                    ],
                )
            except PcrGameError as exc:
                home_error = str(exc)

        clan_id, clan_name = _extract_clan(load_data, profile_data, home_data)
        top_data: dict[str, Any] | None = None
        mylog_data: dict[str, Any] | None = None
        clan_info_data: dict[str, Any] | None = None
        support_list_data: dict[str, Any] | None = None
        top_error = ""
        mylog_error = ""
        clan_info_error = ""
        support_list_error = ""
        if clan_id > 0:
            coin = _item_stock(load_data, 90006)
            try:
                top_data, _headers = self._request(
                    "clan_battle/top",
                    crypted=True,
                    fields=[
                        ("clan_id", clan_id),
                        ("is_first", 1),
                        ("current_clan_battle_coin", coin),
                    ],
                )
            except PcrGameError as exc:
                top_error = str(exc)
            if top_data is not None:
                try:
                    mylog_data, _headers = self._request(
                        "clan_battle/mylog",
                        crypted=True,
                        fields=[("clan_id", clan_id)],
                    )
                except PcrGameError as exc:
                    mylog_error = str(exc)
                try:
                    clan_info_data, _headers = self._request(
                        "clan/info",
                        crypted=True,
                        fields=[("clan_id", clan_id), ("get_user_equip", 0)],
                    )
                except PcrGameError as exc:
                    clan_info_error = str(exc)
                if include_supports:
                    try:
                        support_list_data, _headers = self._request(
                            "clan_battle/support_unit_list_2",
                            crypted=True,
                            fields=[("clan_id", clan_id)],
                        )
                    except PcrGameError as exc:
                        support_list_error = str(exc)
        elif clan_name:
            top_error = "未能从 home/index 读取公会 ID" + (
                f"（{_short_preview(home_error)}）" if home_error else ""
            )

        return build_clan_battle_summary(
            self.viewer_id,
            load_data,
            profile_data,
            home_data=home_data,
            top_data=top_data,
            mylog_data=mylog_data,
            clan_info_data=clan_info_data,
            support_list_data=support_list_data,
            profile_error=profile_error,
            top_error=top_error,
            mylog_error=mylog_error,
            clan_info_error=clan_info_error,
            support_list_error=support_list_error,
        )

    def fetch_game_calendar(self) -> dict[str, Any]:
        """一次登录读取游戏服务器当前实时活动、双倍庆典与扭蛋卡池。"""
        self.login()
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        home_data: dict[str, Any] = {}
        home_error = ""
        try:
            home_data, _headers = self._request(
                "home/index",
                crypted=True,
                fields=[
                    ("message_id", 1),
                    ("tips_id_list", []),
                    ("is_first", 1),
                    ("gold_history", 0),
                ],
            )
        except PcrGameError as exc:
            home_error = str(exc)
        gacha_data: dict[str, Any] = {}
        gacha_error = ""
        try:
            gacha_data, _headers = self._request("gacha/index", crypted=True, fields=[])
        except PcrGameError as exc:
            gacha_error = str(exc)
        return build_game_calendar(
            load_data,
            home_data=home_data,
            gacha_data=gacha_data,
            home_error=home_error,
            gacha_error=gacha_error,
        )

    def update_support_setting(
        self,
        *,
        group_key: str,
        position: int,
        action: str,
        unit_id: int,
        now: float | None = None,
    ) -> dict[str, Any]:
        """上架 / 下架支援角色；结束后重新读取支援设定并返回整理后的数据。"""
        support_type, slot, action_code, unit = validate_support_change(
            group_key, position, action, unit_id
        )
        self.login()
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        profile_data, _headers = self._request(
            "profile/get_profile",
            crypted=True,
            fields=[("target_viewer_id", int(self.viewer_id))],
        )
        current, _headers = self._request("support_unit/get_setting", crypted=True, fields=[])
        current_group = {"dungeon": "clan_support_units", "clan_battle": "clan_support_units", "friend": "friend_support_units"}[
            group_key
        ]
        settings_items = _as_list(_as_dict(current).get(current_group))
        if group_key == "friend":
            existing_items = settings_items
        else:
            # 公会支援（地下城/团队战·露娜之塔）在 load/index 的 dispatch_units 里，
            # support_unit/get_setting 的 clan_support_units 在没有公会时可能为空。
            dispatch_items = _dispatch_support_units(load_data)
            existing_items = (
                dispatch_items
                if dispatch_items or "dispatch_units" in _as_dict(load_data)
                else settings_items
            )
        existing: dict[str, Any] = {}
        for item in existing_items:
            candidate = _as_dict(item)
            if _as_int(candidate.get("position")) == slot:
                existing = candidate
                break
        existing_unit = _as_int(existing.get("unit_id")) or 0
        current_time = float(now) if now is not None else time.time()
        fields_list: list[list[tuple[str, Any]]] = []
        if action == "remove":
            if existing_unit != unit:
                raise SupportSettingError("该槽位的当前角色已变化，请刷新后重试", code="stale_slot")
            started = _as_int(existing.get("support_start_time")) or 0
            if started > 0 and current_time - started < SUPPORT_COOLDOWN_SECONDS:
                remaining = SUPPORT_COOLDOWN_SECONDS - (current_time - started)
                minutes = int(remaining // 60)
                seconds = int(remaining % 60)
                raise SupportSettingError(
                    f"该角色上架不足 30 分钟，暂时不能下架（剩余约 {minutes} 分 {seconds} 秒）",
                    code="cooldown",
                )
            fields_list.append(
                [
                    ("support_type", support_type),
                    ("position", slot),
                    ("action", action_code),
                    ("unit_id", unit),
                ]
            )
        elif action == "set":
            if existing_unit == unit:
                raise SupportSettingError("该槽位已经上架这个角色", code="already_set")
            if _int_in_units(load_data, unit) is False:
                raise SupportSettingError("选择的角色不在当前 Box 中", code="not_owned")
            other_slot = _support_slot_of_unit(current, unit, load_data)
            if other_slot is not None:
                other_label, other_position = other_slot
                raise SupportSettingError(
                    f"该角色已挂在「{other_label}」槽位 {other_position}，请先下架后再更换",
                    code="occupied_elsewhere",
                )
            if existing_unit > 0:
                started = _as_int(existing.get("support_start_time")) or 0
                if started > 0 and current_time - started < SUPPORT_COOLDOWN_SECONDS:
                    remaining = SUPPORT_COOLDOWN_SECONDS - (current_time - started)
                    minutes = int(remaining // 60)
                    seconds = int(remaining % 60)
                    raise SupportSettingError(
                        f"该槽位当前角色上架不足 30 分钟，暂时不能更换（剩余约 {minutes} 分 {seconds} 秒）",
                        code="cooldown",
                    )
                fields_list.append(
                    [
                        ("support_type", support_type),
                        ("position", slot),
                        ("action", SUPPORT_CHANGE_ACTIONS["remove"]),
                        ("unit_id", existing_unit),
                    ]
                )
            fields_list.append(
                [
                    ("support_type", support_type),
                    ("position", slot),
                    ("action", action_code),
                    ("unit_id", unit),
                ]
            )
        for op_fields in fields_list:
            self._request("support_unit/change_setting", crypted=True, fields=op_fields)
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        profile_data, _headers = self._request(
            "profile/get_profile",
            crypted=True,
            fields=[("target_viewer_id", int(self.viewer_id))],
        )
        new_settings, _headers = self._request("support_unit/get_setting", crypted=True, fields=[])
        return build_support_summary(profile_data, new_settings, load_data=load_data)

    # ── EX 装备 ──────────────────────────────────────────────────────────

    def fetch_ex_equip(self) -> dict[str, Any]:
        """读取并整理 EX 装备（普通 / 会战两套槽位与背包）。"""
        self.login()
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        return build_ex_equip_summary(load_data)

    def update_ex_equip_setting(
        self,
        *,
        unit_id: int,
        frame: str,
        position: int,
        serial_id: int,
    ) -> dict[str, Any]:
        """切换 / 卸下 EX 装备；结束后重新读取并返回整理后的 EX 装备数据。

        ``frame`` 为 ``normal``（普通 EX，``ex_equip_slot``）或 ``clan_battle``
        （会战 EX，``cb_ex_equip_slot``）；``serial_id=0`` 表示卸下。
        同一件 EX 装备在普通/会战两套栏位里可以各挂一次；同一套栏位内若目标装备
        正挂在别的角色上，会先在同一个会话里撤下再装上。
        """
        frame_key, slot, serial = validate_ex_equip_change(frame, position, serial_id)
        target_unit_id = _as_int(unit_id)
        if target_unit_id is None or target_unit_id <= 0:
            raise ExEquipSettingError("角色 ID 不合法", code="invalid_unit")
        self.login()
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        units = {
            _as_int(_as_dict(raw).get("id")) or 0: _as_dict(raw)
            for raw in _as_list(_as_dict(load_data).get("unit_list"))
        }
        target_unit = units.get(target_unit_id)
        if target_unit is None:
            raise ExEquipSettingError("该角色不在当前 Box 中", code="not_owned")
        inventory = _ex_equip_inventory(load_data)
        restriction = {
            item["serial_id"]: item["unit_id"]
            for item in _ex_equip_restriction(load_data)
        }
        source_key = EX_EQUIP_FRAMES[frame_key][0]

        def find_position_on_target() -> int:
            for position, item in enumerate(_ex_equip_slots(target_unit, frame_key), start=1):
                if position == slot:
                    return int(item.get("serial_id") or 0)
            return 0

        current_serial = find_position_on_target()
        if current_serial == serial:
            raise ExEquipSettingError("该槽位已经装备了这件 EX 装备", code="already_set")
        if current_serial > 0 and current_serial in restriction:
            raise ExEquipSettingError(
                "该槽位当前 EX 装备处于会战锁定中，暂时不能更换", code="clan_battle_locked"
            )

        remove_ops: list[dict[str, Any]] = []
        removed: list[tuple[int, int, int]] = []
        if serial > 0:
            item = inventory.get(serial)
            if item is None:
                raise ExEquipSettingError("选择的 EX 装备不在当前背包中", code="not_owned")
            equipment_id = _as_int(item.get("ex_equipment_id")) or 0
            meta = _raw_ex_equip_catalog()["items"].get(equipment_id)
            slot_categories = _ex_equip_categories(target_unit_id)
            category = _as_int(_as_dict(meta).get("category")) if meta else None
            if category is not None and slot_categories is not None:
                allowed = slot_categories[slot]
                if category != allowed:
                    raise ExEquipSettingError(
                        f"这件 EX 装备（{_ex_equip_category_name(category)}）不能装到该角色的槽位 {slot}"
                        f"（该槽位只能装「{_ex_equip_category_name(allowed)}」）",
                        code="wrong_category",
                    )
                talent = _as_int(_as_dict(meta).get("talent")) if meta else None
                if talent is not None and talent > 0 and talent != slot_categories[0]:
                    raise ExEquipSettingError(
                        f"这件 EX 装备只能给「{_TALENT_NAMES.get(talent, '属性 ' + str(talent))}」属性的角色使用"
                        f"（该角色是「{_TALENT_NAMES.get(slot_categories[0], '属性 ' + str(slot_categories[0]))}」属性）",
                        code="wrong_talent",
                    )
            if serial in restriction:
                raise ExEquipSettingError(
                    "会战期间这件 EX 装备被锁定，暂时不能更换", code="clan_battle_locked"
                )
            occupied_by = _ex_equip_owner(load_data, frame_key, serial)
            if occupied_by is not None and occupied_by != (target_unit_id, slot):
                other_unit, other_slot = occupied_by
                remove_ops.append(
                    {
                        "unit_id": other_unit,
                        "ex_equip_slot": None,
                        "cb_ex_equip_slot": None,
                        source_key: [{"slot": other_slot, "serial_id": 0}],
                    }
                )
                removed.append((other_unit, other_slot, serial))

        apply_unit: dict[str, Any] = {
            "unit_id": target_unit_id,
            "ex_equip_slot": None,
            "cb_ex_equip_slot": None,
        }
        apply_unit[source_key] = [{"slot": slot, "serial_id": serial}]
        if remove_ops:
            self._request(
                "unit/equip_ex",
                crypted=True,
                fields=[("ex_equip_change_unit_list", remove_ops)],
            )
        try:
            self._request(
                "unit/equip_ex",
                crypted=True,
                fields=[("ex_equip_change_unit_list", [apply_unit])],
            )
        except PcrGameError:
            # 装备已从原角色撤下但装到目标角色失败时，尽量把原装备装回去，
            # 避免“换装失败却把别人的装备卸了”的副作用。
            for other_unit, other_slot, original_serial in removed:
                rollback_unit: dict[str, Any] = {
                    "unit_id": other_unit,
                    "ex_equip_slot": None,
                    "cb_ex_equip_slot": None,
                }
                rollback_unit[source_key] = [{"slot": other_slot, "serial_id": original_serial}]
                try:
                    self._request(
                        "unit/equip_ex",
                        crypted=True,
                        fields=[("ex_equip_change_unit_list", [rollback_unit])],
                    )
                except PcrGameError:
                    pass
            raise
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        return build_ex_equip_summary(load_data)

    def update_ex_equip_batch(self, changes: list[dict[str, Any]]) -> dict[str, Any]:
        """在单次游戏会话中批量切换多个角色的 EX 装备（常用于会战一键备战）。

        ``changes`` 每项包含 ``unit_id``、``frame``、``position``、``serial_id``。
        已经装备目标 ``serial_id`` 的槽位自动跳过；需要从别的角色/槽位撤下的装备会先统一撤下，
        若后续装配失败则尽力回滚。
        """
        if not isinstance(changes, list) or not changes:
            raise ExEquipSettingError("至少需要一条 EX 装备变更", code="invalid_batch")
        if len(changes) > 30:
            raise ExEquipSettingError("单次最多批量切换 30 个 EX 装备槽位", code="invalid_batch")

        normalized: list[tuple[int, str, int, int]] = []
        seen_slots: set[tuple[int, str, int]] = set()
        seen_serials: set[tuple[str, int]] = set()
        for raw in changes:
            item = _as_dict(raw)
            frame_key, slot, serial = validate_ex_equip_change(
                str(item.get("frame") or ""), item.get("position"), item.get("serial_id")
            )
            target_unit_id = _as_int(item.get("unit_id"))
            if target_unit_id is None or target_unit_id <= 0:
                raise ExEquipSettingError("角色 ID 不合法", code="invalid_unit")
            slot_key = (target_unit_id, frame_key, slot)
            if slot_key in seen_slots:
                raise ExEquipSettingError("同一角色同一槽位不能重复出现在批量换装中", code="duplicate_slot")
            seen_slots.add(slot_key)
            if serial > 0:
                serial_key = (frame_key, serial)
                if serial_key in seen_serials:
                    raise ExEquipSettingError("同一件 EX 装备不能同时分配给两个槽位", code="duplicate_serial")
                seen_serials.add(serial_key)
            normalized.append((target_unit_id, frame_key, slot, serial))

        self.login()
        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        units = {
            _as_int(_as_dict(raw).get("id")) or 0: _as_dict(raw)
            for raw in _as_list(_as_dict(load_data).get("unit_list"))
        }
        inventory = _ex_equip_inventory(load_data)
        restriction = {
            item["serial_id"]: item["unit_id"]
            for item in _ex_equip_restriction(load_data)
        }

        pending: list[tuple[int, str, int, int]] = []
        skipped = 0
        # 记录 (frame_key, unit_id, slot) -> 原 serial_id，供撤下与回滚使用。
        remove_map: dict[tuple[str, int, int], int] = {}
        for target_unit_id, frame_key, slot, serial in normalized:
            target_unit = units.get(target_unit_id)
            if target_unit is None:
                raise ExEquipSettingError(f"角色 {target_unit_id} 不在当前 Box 中", code="not_owned")
            current_serial = 0
            for position, slot_item in enumerate(_ex_equip_slots(target_unit, frame_key), start=1):
                if position == slot:
                    current_serial = int(slot_item.get("serial_id") or 0)
                    break
            if current_serial == serial:
                skipped += 1
                continue
            if current_serial > 0 and current_serial in restriction:
                raise ExEquipSettingError(
                    "目标槽位当前 EX 装备处于会战锁定中，暂时不能更换", code="clan_battle_locked"
                )
            if serial > 0:
                inv_item = inventory.get(serial)
                if inv_item is None:
                    raise ExEquipSettingError("选择的 EX 装备不在当前背包中", code="not_owned")
                equipment_id = _as_int(inv_item.get("ex_equipment_id")) or 0
                meta = _raw_ex_equip_catalog()["items"].get(equipment_id)
                slot_categories = _ex_equip_categories(target_unit_id)
                category = _as_int(_as_dict(meta).get("category")) if meta else None
                if category is not None and slot_categories is not None:
                    allowed = slot_categories[slot]
                    if category != allowed:
                        raise ExEquipSettingError(
                            f"EX 装备（{_ex_equip_category_name(category)}）不能装到槽位 {slot}"
                            f"（该槽位只能装「{_ex_equip_category_name(allowed)}」）",
                            code="wrong_category",
                        )
                    talent = _as_int(_as_dict(meta).get("talent")) if meta else None
                    if talent is not None and talent > 0 and talent != slot_categories[0]:
                        raise ExEquipSettingError(
                            f"EX 装备只能给「{_TALENT_NAMES.get(talent, '属性 ' + str(talent))}」属性的角色使用",
                            code="wrong_talent",
                        )
                if serial in restriction:
                    raise ExEquipSettingError(
                        "会战期间这件 EX 装备被锁定，暂时不能更换", code="clan_battle_locked"
                    )
                occupied_by = _ex_equip_owner(load_data, frame_key, serial)
                if occupied_by is not None and occupied_by != (target_unit_id, slot):
                    other_unit, other_slot = occupied_by
                    remove_map[(frame_key, other_unit, other_slot)] = serial
            pending.append((target_unit_id, frame_key, slot, serial))

        if not pending:
            return {
                "applied": 0,
                "skipped": skipped,
                "ex_equip": build_ex_equip_summary(load_data),
            }

        def build_ops(entries: list[tuple[int, str, int, int]]) -> list[dict[str, Any]]:
            grouped: dict[int, dict[str, Any]] = {}
            for unit_id, frame_key, slot, serial in entries:
                source_key = EX_EQUIP_FRAMES[frame_key][0]
                record = grouped.setdefault(
                    unit_id,
                    {"unit_id": unit_id, "ex_equip_slot": None, "cb_ex_equip_slot": None},
                )
                if record[source_key] is None:
                    record[source_key] = []
                record[source_key].append({"slot": slot, "serial_id": serial})
            return list(grouped.values())

        remove_entries = [
            (other_unit, frame_key, other_slot, 0)
            for (frame_key, other_unit, other_slot) in remove_map
        ]
        if remove_entries:
            self._request(
                "unit/equip_ex",
                crypted=True,
                fields=[("ex_equip_change_unit_list", build_ops(remove_entries))],
            )
        try:
            self._request(
                "unit/equip_ex",
                crypted=True,
                fields=[("ex_equip_change_unit_list", build_ops(pending))],
            )
        except PcrGameError:
            if remove_map:
                rollback_entries = [
                    (other_unit, frame_key, other_slot, original_serial)
                    for (frame_key, other_unit, other_slot), original_serial in remove_map.items()
                ]
                try:
                    self._request(
                        "unit/equip_ex",
                        crypted=True,
                        fields=[("ex_equip_change_unit_list", build_ops(rollback_entries))],
                    )
                except PcrGameError:
                    pass
            raise

        load_data, _headers = self._request("load/index", crypted=True, fields=[("carrier", "OPPO")])
        return {
            "applied": len(pending),
            "skipped": skipped,
            "ex_equip": build_ex_equip_summary(load_data),
        }


def _ex_equip_owner(
    load_data: dict[str, Any] | None, frame_key: str, serial_id: int
) -> tuple[int, int] | None:
    """找出某件 EX 装备在同一套栏位里被哪个角色挂在哪个槽位。"""
    source_key = EX_EQUIP_FRAMES[frame_key][0]
    for raw in _as_list(_as_dict(load_data).get("unit_list")):
        unit = _as_dict(raw)
        unit_id = _as_int(unit.get("id")) or 0
        if unit_id <= 0:
            continue
        for position, item in enumerate(_ex_equip_slots(unit, frame_key), start=1):
            if int(item.get("serial_id") or 0) == serial_id:
                return unit_id, position
    return None


def _dispatch_support_units(load_data: dict[str, Any] | None) -> list[dict[str, Any]]:
    """从 load/index 的 dispatch_units 整理公会支援槽位。

    游戏用 ``dispatch_units`` 保存地下城/团队战·露娜之塔的支援角色（position 1/2、3/4），
    字段与 ``support_unit/get_setting`` 的 ``clan_support_units`` 不同；当前账号未加入
    公会时 ``get_setting`` 的 ``clan_support_units`` 为空，但 ``dispatch_units`` 仍保留
    已设置的角色，写操作也依然生效。
    """
    slots: list[dict[str, Any]] = []
    for item in _as_list(_as_dict(load_data).get("dispatch_units")):
        candidate = _as_dict(item)
        unit_id = _as_int(candidate.get("unit_id")) or 0
        position = _as_int(candidate.get("position")) or 0
        if unit_id <= 0 or position <= 0:
            continue
        slots.append(
            {
                "unit_id": unit_id,
                "position": position,
                "support_start_time": _as_int(candidate.get("dispatch_start_time")) or 0,
                "friend_support_reward": _as_int(candidate.get("current_dispatch_bonus")) or 0,
            }
        )
    return slots


def _support_slot_of_unit(
    settings: dict[str, Any], unit_id: int, load_data: dict[str, Any] | None = None
) -> tuple[str, int] | None:
    """返回该角色当前所在的支援栏位（无则 None）。"""
    for key, label, source, positions in SUPPORT_GROUP_DEFS:
        settings_key = "clan_support_units" if source == "clan" else "friend_support_units"
        items = _as_list(settings.get(settings_key))
        if source == "clan" and load_data is not None:
            dispatch_items = _dispatch_support_units(load_data)
            if dispatch_items:
                items = dispatch_items
        for item in items:
            candidate = _as_dict(item)
            if (_as_int(candidate.get("unit_id")) or 0) == unit_id:
                position = _as_int(candidate.get("position")) or 0
                if position in positions:
                    return label, position
    return None


def _int_in_units(load_data: dict[str, Any] | None, unit_id: int) -> bool:
    for raw_unit in _as_list(_as_dict(load_data).get("unit_list")):
        if _as_int(_as_dict(raw_unit).get("id")) == unit_id:
            return True
    return False


def update_support_setting(
    uid: str,
    access_key: str,
    *,
    group_key: str,
    position: int,
    action: str,
    unit_id: int,
    timeout: float = HTTP_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """建立一次游戏会话并上架/下架支援角色。同步阻塞，调用方放到线程。"""
    session = GameSession(uid=uid, access_key=access_key, timeout=timeout)
    return session.update_support_setting(
        group_key=group_key, position=position, action=action, unit_id=unit_id
    )


def update_ex_equip_setting(
    uid: str,
    access_key: str,
    *,
    unit_id: int,
    frame: str,
    position: int,
    serial_id: int,
    timeout: float = HTTP_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """建立一次游戏会话并切换/卸下 EX 装备。同步阻塞，调用方放到线程。"""
    session = GameSession(uid=uid, access_key=access_key, timeout=timeout)
    return session.update_ex_equip_setting(
        unit_id=unit_id, frame=frame, position=position, serial_id=serial_id
    )


def update_ex_equip_batch(
    uid: str,
    access_key: str,
    *,
    changes: list[dict[str, Any]],
    timeout: float = HTTP_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """建立一次游戏会话并批量切换多个角色的 EX 装备。同步阻塞，调用方放到线程。"""
    session = GameSession(uid=uid, access_key=access_key, timeout=timeout)
    return session.update_ex_equip_batch(changes)


def fetch_my_profile(
    uid: str,
    access_key: str,
    *,
    timeout: float = HTTP_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """建立一次游戏会话并读取当前账号的基本资料。同步阻塞，调用方放到线程。"""
    session = GameSession(uid=uid, access_key=access_key, timeout=timeout)
    return session.fetch_basic_profile()


def fetch_ex_equip(
    uid: str,
    access_key: str,
    *,
    timeout: float = HTTP_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """建立一次游戏会话并读取 EX 装备槽位与背包。同步阻塞，调用方放到线程。"""
    session = GameSession(uid=uid, access_key=access_key, timeout=timeout)
    return session.fetch_ex_equip()


def fetch_web_data(
    uid: str,
    access_key: str,
    *,
    timeout: float = HTTP_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """建立一次游戏会话并读取网页个人中心资料。同步阻塞，调用方放到线程。"""
    session = GameSession(uid=uid, access_key=access_key, timeout=timeout)
    return session.fetch_web_data()


def fetch_clan_battle(
    uid: str,
    access_key: str,
    *,
    include_supports: bool = False,
    timeout: float = HTTP_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """建立一次游戏会话并读取公会战资料。同步阻塞，调用方放到线程。"""
    session = GameSession(uid=uid, access_key=access_key, timeout=timeout)
    return session.fetch_clan_battle(include_supports=include_supports)


def fetch_game_calendar(
    uid: str,
    access_key: str,
    *,
    timeout: float = HTTP_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """建立一次游戏会话并读取实时活动与扭蛋卡池。同步阻塞，调用方放到线程。"""
    session = GameSession(uid=uid, access_key=access_key, timeout=timeout)
    return session.fetch_game_calendar()


# ── 编解码与错误处理 ────────────────────────────────────────────────────


def _aes_encrypt(data: bytes, key: bytes) -> bytes:
    from cryptography.hazmat.primitives import padding
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    encryptor = Cipher(algorithms.AES(key), modes.CBC(AES_IV)).encryptor()
    padder = padding.PKCS7(128).padder()
    padded = padder.update(data) + padder.finalize()
    return encryptor.update(padded) + encryptor.finalize()


def _aes_decrypt(data: bytes, key: bytes) -> bytes:
    from cryptography.hazmat.primitives import padding
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    decryptor = Cipher(algorithms.AES(key), modes.CBC(AES_IV)).decryptor()
    padded = decryptor.update(data) + decryptor.finalize()
    unpadder = padding.PKCS7(128).unpadder()
    return unpadder.update(padded) + unpadder.finalize()


def create_key() -> bytes:
    """32 字节的会话密钥，内容是 32 个十六进制字符（与客户端一致）。"""
    return "".join(secrets.choice("0123456789abcdef") for _ in range(32)).encode("ascii")


def md5_hex(text: str) -> str:
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def device_id(uid: str, access_key: str, index: int = 0) -> str:
    return md5_hex(f"{uid}:{access_key}:{index}")


def msgpack_pack(payload: dict[str, Any]) -> bytes:
    import msgpack

    return msgpack.packb(payload, use_bin_type=False)


def encrypt_payload(payload: dict[str, Any], key: bytes) -> bytes:
    return _aes_encrypt(msgpack_pack(payload), key) + key


def decrypt_response(raw_body: bytes) -> Any:
    compact = b"".join(raw_body.split())
    try:
        raw = base64.b64decode(compact, validate=False)
    except Exception as exc:  # noqa: BLE001
        raise PcrGameError("响应体不是合法的 base64", kind="decode") from exc
    if len(raw) < 32 + 16:
        raise PcrGameError("响应体长度异常", kind="decode")
    ciphertext, key = raw[:-32], raw[-32:]
    try:
        plain = _aes_decrypt(ciphertext, key)
    except Exception as exc:  # noqa: BLE001
        raise PcrGameError("响应体解密失败", kind="decode") from exc
    try:
        import msgpack

        value = msgpack.unpackb(plain, raw=False, strict_map_key=False)
    except Exception as exc:  # noqa: BLE001
        raise PcrGameError("响应体 msgpack 解析失败", kind="decode") from exc
    return no_null_key(value)


def no_null_key(value: Any) -> Any:
    """复刻客户端逻辑：含 nil 键且其余键全为整数的 map 退化成按整数键排序的数组。"""
    if isinstance(value, dict):
        if None in value and all(type(key) is int for key in value if key is not None):
            entries = sorted(
                ((key, no_null_key(item)) for key, item in value.items() if key is not None),
                key=lambda pair: pair[0],
            )
            return [item for _key, item in entries]
        return {key: no_null_key(item) for key, item in value.items() if key is not None}
    if isinstance(value, (list, tuple)):
        return [no_null_key(item) for item in value]
    return value


def normalize_api_root(raw: str) -> str:
    text = str(raw or "").strip().strip('"').strip("'")
    if not text:
        return ""
    if not text.lower().startswith("http"):
        text = "https://" + text
    return text if text.endswith("/") else text + "/"


def extract_app_ver(store_url: str) -> str:
    text = str(store_url or "")
    match = re.search(r"gzlj_(\d+\.\d+\.\d+)", text)
    if match:
        return match.group(1)
    match = re.search(r"(\d+\.\d+\.\d+)", text)
    return match.group(1) if match else ""


def _as_int(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and re.fullmatch(r"-?\d+", value.strip()):
        return int(value.strip())
    return None


def _as_dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _ex_stat_map(value: Any) -> dict[str, list[str]]:
    """把图鉴里的主/副属性（值为数组或单值）整理成 名称→文本数组。"""
    stats = _as_dict(value)
    result: dict[str, list[str]] = {}
    for raw_name, raw_values in stats.items():
        name = str(raw_name or "").strip()
        if not name:
            continue
        if isinstance(raw_values, (list, tuple)):
            texts = [str(item) for item in raw_values if item is not None and str(item) != ""]
        elif raw_values is None or str(raw_values) == "":
            texts = []
        else:
            texts = [str(raw_values)]
        if texts:
            result[name] = texts
    return result


def _truthy(value: Any) -> bool:
    if isinstance(value, str):
        return value.strip().lower() not in ("", "0", "false", "none", "null")
    return bool(value)


def _short_preview(value: Any, limit: int = 200) -> str:
    text = str(value or "").replace("\r", " ").replace("\n", " ").strip()
    return text if len(text) <= limit else text[:limit] + "…"


def _api_error(code: int, message: str, data: dict[str, Any] | None = None) -> PcrGameError:
    data = data or {}
    if "维护" in message:
        detail = str(data.get("maintenance_message") or "").strip()
        text = f"{message}（{detail}）" if detail else message
        return PcrGameError(text, code=code, kind="maintenance")
    code_messages = {
        201: "游戏会话已失效，请重新登录",
        202: "登录态已失效或不被游戏服务器接受（access_key 无效）",
        203: "账号被游戏服务器限制，请稍后再试",
        204: "客户端版本错误",
        217: "资源版本错误",
        218: "请求体解码失败（协议可能已更新）",
        219: "响应体解码失败（协议可能已更新）",
    }
    if code in code_messages:
        return PcrGameError(code_messages[code], code=code, kind="auth" if code in (201, 202) else "api")
    if message:
        return PcrGameError(f"游戏服务器返回错误（code={code}）：{_short_preview(message)}", code=code)
    return PcrGameError(f"游戏服务器返回错误（code={code}）", code=code)


def build_profile_summary(
    viewer_id: int,
    load_data: dict[str, Any],
    profile_data: dict[str, Any] | None = None,
    profile_error: str = "",
) -> dict[str, Any]:
    """把 load/index 与 profile/get_profile 的响应归一化为基本资料字典。"""
    load_data = load_data if isinstance(load_data, dict) else {}
    profile_data = profile_data if isinstance(profile_data, dict) else {}
    user = load_data.get("user_info") if isinstance(load_data.get("user_info"), dict) else {}
    profile = profile_data.get("user_info") if isinstance(profile_data.get("user_info"), dict) else {}
    jewel = load_data.get("user_jewel") if isinstance(load_data.get("user_jewel"), dict) else {}

    def pick(*candidates: Any) -> Any:
        for candidate in candidates:
            if candidate is not None and candidate != "":
                return candidate
        return None

    summary = {
        "viewer_id": int(viewer_id),
        "user_name": str(pick(profile.get("user_name"), user.get("user_name"), "") or ""),
        "team_level": _as_int(pick(profile.get("team_level"), user.get("team_level"))),
        "total_power": _as_int(profile.get("total_power")),
        "unit_num": _as_int(profile.get("unit_num")),
        "user_stamina": _as_int(user.get("user_stamina")),
        "arena_rank": _as_int(pick(profile.get("arena_rank"), user.get("arena_rank"))),
        "arena_group": _as_int(profile.get("arena_group")),
        "grand_arena_rank": _as_int(profile.get("grand_arena_rank")),
        "grand_arena_group": _as_int(profile.get("grand_arena_group")),
        "jewel": _as_int(jewel.get("jewel")),
        "free_jewel": _as_int(jewel.get("free_jewel")),
        "clan_name": str(profile_data.get("clan_name") or ""),
        "profile_error": profile_error,
    }
    return summary


def _extract_clan(
    load_data: dict[str, Any] | None,
    profile_data: dict[str, Any] | None,
    home_data: dict[str, Any] | None = None,
) -> tuple[int, str]:
    """从 load/index、profile、home/index 中提取公会 ID 与名称。"""
    load = _as_dict(load_data)
    profile = _as_dict(profile_data)
    home = _as_dict(home_data)
    home_clan = _as_dict(home.get("user_clan"))
    load_clan = _as_dict(load.get("user_clan"))
    profile_clan = _as_dict(profile.get("user_clan"))
    load_user = _as_dict(load.get("user_info"))
    profile_user = _as_dict(profile.get("user_info"))

    def first_int(*values: Any) -> int:
        for value in values:
            parsed = _as_int(value)
            if parsed is not None:
                return parsed
        return 0

    def first_str(*values: Any) -> str:
        for value in values:
            if value is not None:
                text = str(value).strip()
                if text:
                    return text
        return ""

    raw_load_clan = load.get("clan")
    raw_load_clan_dict = _as_dict(raw_load_clan)
    raw_load_clan_id = (
        first_int(
            raw_load_clan_dict.get("clan_id"),
            raw_load_clan_dict.get("id"),
        )
        if isinstance(raw_load_clan, dict)
        else first_int(raw_load_clan)
    )
    clan_id = first_int(
        home_clan.get("clan_id"),
        load_clan.get("clan_id"),
        profile.get("clan_id"),
        profile_clan.get("clan_id"),
        load_user.get("clan_id"),
        profile_user.get("clan_id"),
        raw_load_clan_id,
    )
    clan_name = first_str(
        home_clan.get("clan_name"),
        load_clan.get("clan_name"),
        profile.get("clan_name"),
        profile_clan.get("clan_name"),
    )
    return clan_id, clan_name


def _item_stock(load_data: dict[str, Any] | None, item_id: int) -> int:
    total = 0
    for raw_item in _as_list(_as_dict(load_data).get("item_list")):
        item = _as_dict(raw_item)
        if _as_int(item.get("id")) != item_id:
            continue
        stock = _as_int(item.get("stock"))
        if stock is not None and stock > 0:
            total += stock
    return total


def build_clan_battle_summary(
    viewer_id: int,
    load_data: dict[str, Any] | None,
    profile_data: dict[str, Any] | None = None,
    *,
    home_data: dict[str, Any] | None = None,
    top_data: dict[str, Any] | None = None,
    mylog_data: dict[str, Any] | None = None,
    clan_info_data: dict[str, Any] | None = None,
    support_list_data: dict[str, Any] | None = None,
    profile_error: str = "",
    top_error: str = "",
    mylog_error: str = "",
    clan_info_error: str = "",
    support_list_error: str = "",
) -> dict[str, Any]:
    """整理公会战资料；只提取接口明确返回的字段，缺失时保留空值/错误供上层说明。"""
    load = _as_dict(load_data)
    profile_raw = _as_dict(profile_data)
    home = _as_dict(home_data)
    clan_info = _as_dict(clan_info_data)
    clan_id, clan_name = _extract_clan(load, profile_raw, home)
    top_available = isinstance(top_data, dict)
    top = _as_dict(top_data)
    top_user_clan = _as_dict(top.get("user_clan"))

    def first_int(*values: Any) -> int:
        for value in values:
            parsed = _as_int(value)
            if parsed is not None:
                return parsed
        return 0

    def first_str(*values: Any) -> str:
        for value in values:
            if value is not None:
                text = str(value).strip()
                if text:
                    return text
        return ""

    own_logs: list[dict[str, Any]] = []
    for raw_log in _as_list(_as_dict(mylog_data).get("actual_logs")):
        log = _as_dict(raw_log)
        own_logs.append(
            {
                "mylog_id": first_int(log.get("mylog_id")),
                "battle_log_id": first_int(log.get("battle_log_id")),
                "battle_time": first_int(log.get("battle_time")),
                "lap_num": first_int(log.get("lap_num")),
                "phase_num": first_int(log.get("phase_num")),
                "order_num": first_int(log.get("order_num")),
                "total_damage": first_int(log.get("total_damage")),
                "is_auto": first_int(log.get("is_auto")),
                "clan_battle_mode": first_int(log.get("clan_battle_mode")),
            }
        )
    own_logs.sort(key=lambda item: item["battle_time"], reverse=True)
    own_logs_total = len(own_logs)

    damage_history: list[dict[str, Any]] = []
    for raw_record in _as_list(top.get("damage_history")):
        record = _as_dict(raw_record)
        damage_history.append(
            {
                "history_id": first_int(record.get("history_id")),
                "viewer_id": first_int(record.get("viewer_id")),
                "name": first_str(record.get("name")),
                "enemy_id": first_int(record.get("enemy_id")),
                "lap_num": first_int(record.get("lap_num")),
                "order_num": first_int(record.get("order_num")),
                "damage": first_int(record.get("damage")),
                "kill": first_int(record.get("kill")),
                "create_time": first_int(record.get("create_time")),
            }
        )
    damage_history.sort(key=lambda item: item["create_time"], reverse=True)
    damage_history_total = len(damage_history)

    # 1~5 王实时状态（兼容多目标 map_data 与单目标 boss_info）
    raw_bosses = _as_list(top.get("map_data"))
    if not raw_bosses:
        boss_info = top.get("boss_info")
        if isinstance(boss_info, list):
            raw_bosses = boss_info
        elif isinstance(boss_info, dict):
            raw_bosses = [boss_info]
    bosses: list[dict[str, Any]] = []
    for raw_boss in raw_bosses:
        entry = _as_dict(raw_boss)
        order_num = first_int(entry.get("order_num"))
        if order_num <= 0:
            continue
        trying_users = (
            _as_list(entry.get("battle_user_list"))
            or _as_list(entry.get("trying_user_list"))
            or _as_list(entry.get("current_battle_users"))
        )
        bosses.append(
            {
                "order_num": order_num,
                "lap_num": first_int(entry.get("lap_num"), top.get("lap_num")),
                "phase_num": first_int(entry.get("phase_num")),
                "enemy_id": first_int(entry.get("enemy_id")),
                "current_hp": first_int(entry.get("current_hp")),
                "max_hp": first_int(entry.get("max_hp")),
                "trying_count": len(trying_users),
            }
        )
    bosses.sort(key=lambda item: item["order_num"])

    # 今日补偿刀列表
    raw_carry = (
        _as_list(top.get("carry_over"))
        or _as_list(top.get("remaining_time_list"))
        or _as_list(top.get("carry_over_list"))
    )
    carry_over: list[dict[str, Any]] = []
    for raw_item in raw_carry:
        entry = _as_dict(raw_item)
        remaining_time = first_int(
            entry.get("remaining_time"),
            entry.get("carry_over_time"),
            entry.get("time"),
        )
        if remaining_time <= 0:
            continue
        carry_over.append(
            {
                "order_num": first_int(entry.get("order_num")),
                "lap_num": first_int(entry.get("lap_num")),
                "remaining_time": remaining_time,
                "battle_log_id": first_int(entry.get("battle_log_id")),
            }
        )

    # 今日已用角色 ID 列表
    raw_used = _as_list(top.get("used_unit_list")) or _as_list(top.get("used_units"))
    used_unit_ids: list[int] = []
    seen_used: set[int] = set()
    for raw_unit in raw_used:
        uid_val = (
            _as_int(raw_unit)
            if not isinstance(raw_unit, dict)
            else first_int(raw_unit.get("unit_id"), raw_unit.get("id"))
        )
        if uid_val and uid_val > 0 and uid_val not in seen_used:
            seen_used.add(uid_val)
            used_unit_ids.append(uid_val)

    # 公会可借支援列表（来自 clan_battle/support_unit_list_2）
    clan_supports: list[dict[str, Any]] = []
    raw_supports = _as_list(_as_dict(support_list_data).get("support_unit_list"))
    for raw_sup in raw_supports:
        entry = _as_dict(raw_sup)
        unit_data = _as_dict(entry.get("unit_data"))
        unit_id = first_int(unit_data.get("id"), entry.get("unit_id"))
        if unit_id <= 0:
            continue
        clan_supports.append(
            {
                "owner_viewer_id": first_int(entry.get("owner_viewer_id"), entry.get("viewer_id")),
                "owner_name": first_str(entry.get("owner_name"), entry.get("user_name")),
                "position": first_int(entry.get("position")),
                "unit_id": unit_id,
                "char_id": int(unit_id // 100),
                "level": first_int(unit_data.get("unit_level"), entry.get("unit_level")),
                "rarity": first_int(unit_data.get("unit_rarity"), entry.get("unit_rarity")),
                "rank": first_int(unit_data.get("promotion_level"), entry.get("promotion_level")),
                "power": first_int(unit_data.get("battle_power"), entry.get("power")),
            }
        )
    clan_supports.sort(key=lambda item: (-item["level"], -item["rarity"], -item["rank"], item["unit_id"]))

    remaining_count = (
        first_int(top.get("remaining_count")) if top_available else -1
    )
    if top_available and _as_int(top.get("remaining_count")) is None:
        remaining_count = -1

    return {
        "viewer_id": int(viewer_id),
        "profile_error": str(profile_error or ""),
        "profile": {
            "viewer_id": int(viewer_id),
            "clan_id": clan_id,
            "clan_name": first_str(top_user_clan.get("clan_name"), clan_name),
            "clan_battle_id": first_int(
                top.get("clan_battle_id") if top_available else None,
                profile_raw.get("clan_battle_id"),
            ),
            "clan_battle_mode": first_int(
                top.get("clan_battle_mode") if top_available else None,
                profile_raw.get("clan_battle_mode"),
            ),
            "clan_battle_own_score": first_int(profile_raw.get("clan_battle_own_score")),
        },
        "detail": {
            "available": top_available,
            "error": str(top_error or "") if not top_available else "",
            "period": first_int(top.get("period")) if top_available else 0,
            "lap_num": first_int(top.get("lap_num")) if top_available else 0,
            "period_rank": first_int(top.get("period_rank")) if top_available else 0,
            "own_rank": first_int(top.get("own_rank")) if top_available else 0,
            "remaining_count": remaining_count,
            "clan_battle_id": (
                first_int(top.get("clan_battle_id")) if top_available else 0
            ),
            "clan_current_rank": (
                first_int(clan_info.get("current_period_ranking"))
                if isinstance(clan_info_data, dict)
                else 0
            ),
            "clan_info_error": str(clan_info_error or ""),
            "bosses": bosses,
            "carry_over": carry_over,
            "used_unit_ids": used_unit_ids,
            "clan_supports": clan_supports,
            "clan_supports_error": str(support_list_error or ""),
            "damage_history": damage_history[:10],
            "damage_history_total": damage_history_total,
            "own_logs": own_logs[:10],
            "own_logs_total": own_logs_total,
            "own_logs_error": str(mylog_error or ""),
        },
    }


SUPPORT_GROUP_DEFS: tuple[tuple[str, str, str, tuple[int, ...]], ...] = (
    ("dungeon", "地下城", "clan", (1, 2)),
    ("clan_battle", "团队战·露娜之塔", "clan", (3, 4)),
    ("friend", "关卡·活动", "friend", (1, 2)),
)


def build_support_summary(
    profile_data: dict[str, Any] | None,
    support_data: dict[str, Any] | None,
    *,
    support_error: str = "",
    load_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """整理「支援设定」里的角色、槽位、开始时间与已获得玛那。

    槽位归属依据游戏公开枚举 eClanSupportMemberType：
    ``DUNGEON_SUPPORT_UNIT_1/2 = 1/2``、``CLAN_BATTLE_SUPPORT_UNIT_1/2 = 3/4``；
    ``friend_support_units`` 的两个槽位对应「关卡·活动」。

    公会支援（地下城/团队战·露娜之塔）的实际数据来自 ``load/index`` 的
    ``dispatch_units``：即使未加入公会，``support_unit/get_setting`` 的
    ``clan_support_units`` 为空，``dispatch_units`` 仍会列出已上架的角色，
    写操作（``support_type=1``）也依然生效。公会支援槽位优先从
    ``dispatch_units`` 读取，取不到时再退回 ``clan_support_units``。
    """
    profile = _as_dict(profile_data)
    settings = _as_dict(support_data)
    load = _as_dict(load_data)
    dispatch_slots = _dispatch_support_units(load) if "dispatch_units" in load else []
    box_units = {
        (_as_int(_as_dict(item).get("id")) or 0): _as_dict(item)
        for item in _as_list(load.get("unit_list"))
    }

    def as_slot(source: str, position: int) -> dict[str, Any]:
        settings_key = "clan_support_units" if source == "clan" else "friend_support_units"
        raw_setting: dict[str, Any] = {}
        if source == "clan" and dispatch_slots:
            for item in dispatch_slots:
                candidate = _as_dict(item)
                if _as_int(candidate.get("position")) == position:
                    raw_setting = candidate
                    break
        else:
            for item in _as_list(settings.get(settings_key)):
                candidate = _as_dict(item)
                if _as_int(candidate.get("position")) == position:
                    raw_setting = candidate
                    break
        raw_profile: dict[str, Any] = {}
        for item in _as_list(profile.get(settings_key)):
            candidate = _as_dict(item)
            if _as_int(candidate.get("position")) == position:
                raw_profile = candidate
                break
        unit_data = _as_dict(raw_profile.get("unit_data"))
        unit_id = (
            _as_int(raw_setting.get("unit_id"))
            or _as_int(unit_data.get("id"))
            or 0
        )
        box_unit = box_units.get(unit_id, {}) if unit_id > 0 else {}
        return {
            "position": position,
            "unit_id": unit_id,
            "char_id": int(unit_id // 100) if unit_id > 0 else 0,
            "level": _as_int(unit_data.get("unit_level"))
            or _as_int(box_unit.get("unit_level"))
            or 0,
            "rarity": _as_int(unit_data.get("unit_rarity"))
            or _as_int(box_unit.get("unit_rarity"))
            or 0,
            "rank": _as_int(unit_data.get("promotion_level"))
            or _as_int(box_unit.get("promotion_level"))
            or 0,
            "start_time": _as_int(raw_setting.get("support_start_time")) or 0,
            "reward_mana": _as_int(raw_setting.get("friend_support_reward")) or 0,
        }

    groups = [
        {
            "key": key,
            "label": label,
            "slots": [as_slot(source, position) for position in positions],
        }
        for key, label, source, positions in SUPPORT_GROUP_DEFS
    ]
    return {
        "available": isinstance(support_data, dict) and bool(support_data),
        "error": str(support_error or ""),
        "groups": groups,
    }


def build_web_data(
    viewer_id: int,
    load_data: dict[str, Any] | None,
    profile_data: dict[str, Any] | None = None,
    *,
    profile_error: str = "",
    support_data: dict[str, Any] | None = None,
    support_error: str = "",
    fetched_at: str | None = None,
) -> dict[str, Any]:
    """把游戏原始响应整理为网页个人中心可公开展示的白名单数据。

    这里只挑选明确的结构化字段，不包含 ``access_key``、``uid``、cookie 等凭据。
    """
    load_data = _as_dict(load_data)
    profile_data = _as_dict(profile_data)
    summary = build_profile_summary(viewer_id, load_data, profile_data, profile_error)

    def first_int(*values: Any) -> int:
        for value in values:
            parsed = _as_int(value)
            if parsed is not None:
                return parsed
        return 0

    def first_str(*values: Any) -> str:
        for value in values:
            if value is not None and str(value) != "":
                return str(value)
        return ""

    load_user = _as_dict(load_data.get("user_info"))
    profile_user = _as_dict(profile_data.get("user_info"))
    jewel = _as_dict(load_data.get("user_jewel"))
    tower = _as_dict(load_data.get("tower_status"))

    units: list[dict[str, Any]] = []
    for raw_unit in _as_list(load_data.get("unit_list")):
        if not isinstance(raw_unit, dict):
            continue
        unit_id = first_int(raw_unit.get("id"))
        if unit_id <= 0:
            continue
        units.append(
            {
                "unit_id": unit_id,
                "char_id": unit_id // 100,
                "level": first_int(raw_unit.get("unit_level")),
                "rarity": first_int(raw_unit.get("unit_rarity")),
                "rank": first_int(raw_unit.get("promotion_level")),
                "favorite": bool(raw_unit.get("favorite_flag")),
            }
        )
    units.sort(key=lambda item: (-item["rarity"], -item["rank"], -item["level"], item["unit_id"]))

    if fetched_at is None:
        fetched_at = datetime.now().astimezone().isoformat(timespec="seconds")

    total_units = first_int(summary.get("unit_num"), len(units))
    open_story_num = first_int(profile_user.get("open_story_num"))
    tower_floor = first_int(
        profile_user.get("tower_cleared_floor_num"), tower.get("cleared_floor_num")
    )
    tower_ex = first_int(profile_user.get("tower_cleared_ex_quest_count"))

    return {
        "fetched_at": fetched_at,
        "profile_error": profile_error,
        "profile": {
            "viewer_id": int(viewer_id),
            "user_name": first_str(summary.get("user_name"), profile_user.get("user_name")),
            "team_level": first_int(summary.get("team_level"), profile_user.get("team_level")),
            "team_exp": first_int(profile_user.get("team_exp")),
            "total_power": first_int(summary.get("total_power"), profile_user.get("total_power")),
            "unit_num": total_units,
            "user_comment": first_str(profile_user.get("user_comment"), load_user.get("user_comment")),
            "last_login_time": first_int(profile_user.get("last_login_time")),
            "friend_num": first_int(profile_user.get("friend_num")),
            "open_story_num": open_story_num,
            "arena_rank": first_int(summary.get("arena_rank"), profile_user.get("arena_rank")),
            "arena_group": first_int(summary.get("arena_group"), profile_user.get("arena_group")),
            "grand_arena_rank": first_int(
                summary.get("grand_arena_rank"), profile_user.get("grand_arena_rank")
            ),
            "grand_arena_group": first_int(
                summary.get("grand_arena_group"), profile_user.get("grand_arena_group")
            ),
        },
        "resources": {
            "user_stamina": first_int(summary.get("user_stamina"), load_user.get("user_stamina")),
            "max_stamina": first_int(load_user.get("max_stamina")),
            "stamina_full_recovery_time": first_int(
                load_user.get("stamina_full_recovery_time")
            ),
            "jewel": first_int(jewel.get("jewel"), summary.get("jewel")),
            "free_jewel": first_int(jewel.get("free_jewel"), summary.get("free_jewel")),
            "paid_jewel": first_int(jewel.get("paid_jewel")),
            "present_count": first_int(load_data.get("present_count")),
            "equip_count": len(_as_list(load_data.get("user_equip"))),
            "ex_equip_count": len(_as_list(load_data.get("user_ex_equip"))),
            "item_count": len(_as_list(load_data.get("item_list"))),
        },
        "box": {"total": len(units), "units": units},
        "progress": {
            "unlocked_story_count": len(_as_list(load_data.get("unlock_story_ids"))),
            "read_story_count": len(_as_list(load_data.get("read_story_ids"))),
            "open_story_num": open_story_num,
            "tower_cleared_floor_num": tower_floor,
            "tower_cleared_ex_quest_count": tower_ex,
        },
        "clan_battle": {
            "clan_name": first_str(profile_data.get("clan_name")),
            "clan_battle_id": first_int(profile_data.get("clan_battle_id")),
            "clan_battle_mode": first_int(profile_data.get("clan_battle_mode")),
            "clan_battle_own_score": first_int(profile_data.get("clan_battle_own_score")),
        },
        "support": build_support_summary(
            profile_data,
            support_data,
            support_error=support_error,
            load_data=load_data,
        ),
    }


# ── 游戏实时活动与卡池整理 ──────────────────────────────────────────────

_CAMPAIGN_LABELS: dict[int, tuple[str, str]] = {
    31: ("「普通关卡」掉落量庆典", "drop"),
    32: ("「困难关卡」掉落量庆典", "drop"),
    34: ("「探索」掉落量庆典", "drop"),
    35: ("「地下城」玛那庆典", "drop"),
    37: ("「普通关卡」玛那庆典", "drop"),
    38: ("「困难关卡」玛那庆典", "drop"),
    39: ("「高难关卡」掉落量庆典", "drop"),
    41: ("「圣迹/神殿调查」掉落量庆典", "drop"),
    42: ("「圣迹/神殿调查」玛那庆典", "drop"),
    45: ("「高难关卡」玛那庆典", "drop"),
    49: ("大师币获得量庆典", "drop"),
    51: ("「困难关卡」挑战次数增加庆典", "count"),
    52: ("「高难关卡」挑战次数增加庆典", "count"),
    61: ("「普通关卡」玩家经验庆典", "drop"),
    62: ("「困难关卡」玩家经验庆典", "drop"),
}


def _to_shanghai_iso(value: Any) -> str:
    """把游戏服务器返回的 Unix 时间戳或日期时间字符串转为 +08:00 ISO 字符串。"""
    from datetime import timedelta, timezone

    tz_cn = timezone(timedelta(hours=8))
    as_num = _as_int(value)
    if as_num is not None and as_num > 1_000_000_000:
        ts = as_num / 1000.0 if as_num > 10_000_000_000 else float(as_num)
        return datetime.fromtimestamp(ts, tz=tz_cn).isoformat(timespec="seconds")
    text = str(value or "").strip()
    if not text:
        return ""
    if "T" in text and ("+" in text or text.endswith("Z")):
        return text
    normalized = text.replace("/", "-")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(normalized, fmt).replace(tzinfo=tz_cn)
            return dt.isoformat(timespec="seconds")
        except ValueError:
            continue
    return ""


def _format_campaign_value(value: Any, mode: str) -> str:
    num = _as_int(value)
    if num is None or num <= 0:
        return ""
    if mode == "count":
        return f"+{num} 次"
    if num >= 1000:
        ratio = num / 1000.0
        text = f"{ratio:g}"
        return f"{text} 倍"
    return f"{num}"


def _infer_pool_type(title: str, raw: dict[str, Any]) -> str:
    name = str(title or "")
    if "复刻" in name:
        return "复刻"
    if "新手" in name or "冲刺" in name:
        return "新手"
    if "必得" in name or "★3" in name or "3★" in name:
        return "必得"
    if "附奖" in name or "赠品" in name or raw.get("prize_reward_info"):
        return "附奖"
    if "限定" in name or "公主庆典" in name or "FES" in name.upper():
        return "限定"
    if "白金" in name or "常驻" in name:
        return "常驻"
    return "精选"


def _extract_featured_char_ids(raw: dict[str, Any]) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for key in ("pickup_unit_ids", "pickup_list", "unit_ids", "target_unit_ids"):
        for item in _as_list(raw.get(key)):
            val = (
                _as_int(item)
                if not isinstance(item, dict)
                else _as_int(item.get("unit_id") or item.get("id"))
            )
            if val is None or val <= 0:
                continue
            char_id = str(val // 100 if val >= 100000 else val)
            if char_id not in seen:
                seen.add(char_id)
                result.append(char_id)
    return result


def build_game_calendar(
    load_data: dict[str, Any] | None,
    *,
    home_data: dict[str, Any] | None = None,
    gacha_data: dict[str, Any] | None = None,
    home_error: str = "",
    gacha_error: str = "",
    fetched_at: str | None = None,
) -> dict[str, Any]:
    """把 load/index、home/index、gacha/index 里的实时活动、双倍庆典与卡池整理为前端日历结构。"""
    from datetime import timedelta, timezone

    tz_cn = timezone(timedelta(hours=8))
    load = _as_dict(load_data)
    home = _as_dict(home_data)
    gacha = _as_dict(gacha_data)
    now_iso = fetched_at or datetime.now(tz=tz_cn).isoformat(timespec="seconds")

    events: list[dict[str, Any]] = []
    seen_event_ids: set[str] = set()

    def add_event(
        event_id: str,
        title: str,
        kind: str,
        start: str,
        end: str,
        description: str = "",
    ) -> None:
        if not event_id or event_id in seen_event_ids or not title or not start or not end:
            return
        seen_event_ids.add(event_id)
        events.append(
            {
                "id": event_id,
                "title": title,
                "kind": kind,
                "start": start,
                "end": end,
                "description": description,
            }
        )

    # 1. 双倍/多倍掉落与庆典（campaign_list）
    raw_campaigns = _as_list(home.get("campaign_list")) + _as_list(load.get("campaign_list"))
    for raw in raw_campaigns:
        entry = _as_dict(raw)
        cid = _as_int(entry.get("id")) or _as_int(entry.get("campaign_id")) or 0
        cat = _as_int(entry.get("campaign_category")) or 0
        start = _to_shanghai_iso(entry.get("start_time"))
        end = _to_shanghai_iso(entry.get("end_time"))
        if not start or not end:
            continue
        base_label, mode = _CAMPAIGN_LABELS.get(cat, (f"游戏庆典活动（类型 {cat}）", "drop"))
        custom_name = str(entry.get("name") or entry.get("title") or "").strip()
        val_text = _format_campaign_value(entry.get("value"), mode)
        title = custom_name or (f"{base_label} {val_text}".strip() if val_text else base_label)
        desc = f"来自游戏服务器实时庆典（category={cat}）" + (f"，倍率/加成：{val_text}" if val_text else "")
        add_event(f"game-campaign-{cid or cat}-{start[:10]}", title, "福利", start, end, desc)

    # 2. 剧情活动 / 复刻活动（event_statuses / hatsune_list / event_list）
    raw_story_events = (
        _as_list(home.get("event_statuses"))
        + _as_list(load.get("event_statuses"))
        + _as_list(home.get("hatsune_list"))
        + _as_list(load.get("hatsune_list"))
    )
    for raw in raw_story_events:
        entry = _as_dict(raw)
        eid = _as_int(entry.get("event_id")) or _as_int(entry.get("id")) or 0
        start = _to_shanghai_iso(entry.get("start_time"))
        end = _to_shanghai_iso(entry.get("end_time"))
        if not start or not end:
            continue
        raw_title = str(entry.get("title") or entry.get("name") or "").strip()
        is_rerun = bool(entry.get("is_revival") or entry.get("original_event_id") or "复刻" in raw_title)
        title = raw_title or (f"复刻剧情活动 #{eid}" if is_rerun else f"剧情活动 #{eid}")
        kind = "复刻" if is_rerun else "活动"
        add_event(
            f"game-event-{eid or start[:10]}",
            title,
            kind,
            start,
            end,
            "来自游戏服务器实时活动状态。",
        )

    # 3. 每日免费十连（free_gacha_info / campaign_freegacha）
    for raw in (
        _as_list(home.get("free_gacha_info"))
        + _as_list(load.get("free_gacha_info"))
        + _as_list(gacha.get("campaign_freegacha"))
        + ([gacha.get("campaign_info")] if isinstance(gacha.get("campaign_info"), dict) else [])
    ):
        entry = _as_dict(raw)
        start = _to_shanghai_iso(entry.get("start_time"))
        end = _to_shanghai_iso(entry.get("end_time"))
        if not start or not end:
            continue
        remain = _as_int(entry.get("remain_count")) or _as_int(entry.get("free_gacha_count")) or 0
        desc = f"剩余可免费抽取次数：{remain}" if remain > 0 else "活动期间可参与免费扭蛋。"
        add_event(f"game-freegacha-{start[:10]}", "免费扭蛋庆典", "福利", start, end, desc)

    # 4. 公会战日程（clan_battle_schedule / clan_battle_top_info）
    for raw in (
        _as_list(home.get("clan_battle_schedule"))
        + ([home.get("clan_battle_top_info")] if isinstance(home.get("clan_battle_top_info"), dict) else [])
        + ([load.get("clan_battle_top_info")] if isinstance(load.get("clan_battle_top_info"), dict) else [])
    ):
        entry = _as_dict(raw)
        cb_id = _as_int(entry.get("clan_battle_id")) or _as_int(entry.get("id")) or 0
        start = _to_shanghai_iso(entry.get("start_time") or entry.get("release_time"))
        end = _to_shanghai_iso(entry.get("end_time"))
        if not start or not end:
            continue
        title = f"公会战（第 {cb_id} 期）" if cb_id > 0 else "公会战"
        add_event(f"game-clanbattle-{cb_id or start[:10]}", title, "公会战", start, end, "来自游戏服务器公会战日程。")

    # 5. 露娜之塔日程（tower_schedule / tower_status）
    for raw in (
        _as_list(home.get("tower_schedule"))
        + ([load.get("tower_status")] if isinstance(load.get("tower_status"), dict) else [])
    ):
        entry = _as_dict(raw)
        tid = _as_int(entry.get("tower_schedule_id")) or _as_int(entry.get("id")) or 0
        start = _to_shanghai_iso(entry.get("start_time"))
        end = _to_shanghai_iso(entry.get("end_time"))
        if not start or not end:
            continue
        add_event(f"game-tower-{tid or start[:10]}", "露娜之塔开放", "露娜之塔", start, end, "来自游戏服务器露娜之塔日程。")

    # 6. 当前扭蛋卡池（gacha/index 的 gacha_info）
    gacha_pools: list[dict[str, Any]] = []
    seen_pool_ids: set[str] = set()
    raw_pools = _as_list(gacha.get("gacha_info")) + _as_list(load.get("gacha_info"))
    for raw in raw_pools:
        entry = _as_dict(raw)
        gid = _as_int(entry.get("id")) or _as_int(entry.get("gacha_id")) or 0
        # 跳过普通玛那扭蛋（id <= 10002）
        if 0 < gid <= 10002:
            continue
        start = _to_shanghai_iso(entry.get("start_time"))
        end = _to_shanghai_iso(entry.get("end_time"))
        if not start or not end:
            continue
        pool_id = f"game-gacha-{gid or start[:10]}"
        if pool_id in seen_pool_ids:
            continue
        seen_pool_ids.add(pool_id)
        title = str(entry.get("gacha_name") or entry.get("name") or "").strip() or f"扭蛋卡池 #{gid}"
        note = str(entry.get("description") or entry.get("description_2") or "").strip()
        free_count = _as_int(entry.get("free_gacha_count")) or 0
        if free_count > 0:
            note = f"{note}（含免费 {free_count} 抽）".strip() if note else f"含免费 {free_count} 抽"
        gacha_pools.append(
            {
                "id": pool_id,
                "title": title,
                "type": _infer_pool_type(title, entry),
                "start": start,
                "end": end,
                "featured": _extract_featured_char_ids(entry),
                "note": note,
            }
        )

    events.sort(key=lambda item: (item["start"], item["id"]))
    gacha_pools.sort(key=lambda item: (item["start"], item["id"]))

    return {
        "source": "game_server",
        "fetched_at": now_iso,
        "events": events,
        "gacha_pools": gacha_pools,
        "errors": {
            "home": str(home_error or ""),
            "gacha": str(gacha_error or ""),
        },
    }
