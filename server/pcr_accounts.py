"""账号绑定存储。

只保存 B 站登录换来的 ``uid`` / ``access_key`` 与少量展示用元数据；B 站密码从不写入磁盘。
``access_key`` 在 Windows 上用当前用户的 DPAPI 加密，其他平台退回 Fernet + 本机密钥文件。
"""

from __future__ import annotations

import base64
import json
import os
import tempfile
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

ACCOUNT_FILE_NAME = "accounts.json"
_DPAPI_PREFIX = "dpapi:"
_FERNET_PREFIX = "fernet:"
_DPAPI_ENTROPY = b"pcr-toolbox-account-v1"
_STORE_VERSION = 1

_LOCKS: dict[str, threading.RLock] = {}
_LOCKS_GUARD = threading.Lock()


class AccountStoreError(Exception):
    """账号绑定文件损坏、无法解密等需要用户处理的错误。"""


@dataclass
class Account:
    uid: str
    access_key: str = field(repr=False)
    viewer_id: int = 0
    user_name: str = ""
    bound_at: str = ""
    expires_at: int | None = None

    @property
    def label(self) -> str:
        name = self.user_name or "未知角色"
        if self.viewer_id:
            return f"{name}（viewer_id {self.viewer_id}）"
        return name


def _lock_for(path: Path) -> threading.RLock:
    key = str(path.resolve())
    with _LOCKS_GUARD:
        lock = _LOCKS.get(key)
        if lock is None:
            lock = threading.RLock()
            _LOCKS[key] = lock
        return lock


class _DpapiUnavailable(Exception):
    pass


def _dpapi_transform(data: bytes, *, protect: bool) -> bytes:
    """调用 Windows DPAPI（当前用户范围），加/解密一段字节。"""
    if os.name != "nt":
        raise _DpapiUnavailable("not windows")
    try:
        import ctypes
        from ctypes import wintypes

        class DataBlob(ctypes.Structure):
            _fields_ = [
                ("cbData", wintypes.DWORD),
                ("pbData", ctypes.POINTER(ctypes.c_char)),
            ]

        def make_blob(raw: bytes) -> tuple[DataBlob, Any]:
            size = max(len(raw), 1)
            buffer = ctypes.create_string_buffer(raw if raw else b"\x00", size)
            blob = DataBlob(len(raw), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_char)))
            return blob, buffer

        crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

        in_blob, in_buffer = make_blob(data)
        entropy_blob, entropy_buffer = make_blob(_DPAPI_ENTROPY)
        out_blob = DataBlob()

        if protect:
            crypt32.CryptProtectData.argtypes = [
                ctypes.POINTER(DataBlob),
                wintypes.LPCWSTR,
                ctypes.POINTER(DataBlob),
                ctypes.c_void_p,
                ctypes.c_void_p,
                wintypes.DWORD,
                ctypes.POINTER(DataBlob),
            ]
            crypt32.CryptProtectData.restype = wintypes.BOOL
            ok = crypt32.CryptProtectData(
                ctypes.byref(in_blob),
                "pcr-toolbox",
                ctypes.byref(entropy_blob),
                None,
                None,
                0,
                ctypes.byref(out_blob),
            )
        else:
            crypt32.CryptUnprotectData.argtypes = [
                ctypes.POINTER(DataBlob),
                ctypes.c_void_p,
                ctypes.POINTER(DataBlob),
                ctypes.c_void_p,
                ctypes.c_void_p,
                wintypes.DWORD,
                ctypes.POINTER(DataBlob),
            ]
            crypt32.CryptUnprotectData.restype = wintypes.BOOL
            ok = crypt32.CryptUnprotectData(
                ctypes.byref(in_blob),
                None,
                ctypes.byref(entropy_blob),
                None,
                None,
                0,
                ctypes.byref(out_blob),
            )
        if not ok:
            error = ctypes.get_last_error()
            raise OSError(f"DPAPI 调用失败（Windows 错误码 {error}）")
        try:
            return ctypes.string_at(out_blob.pbData, out_blob.cbData)
        finally:
            kernel32.LocalFree(out_blob.pbData)
    except _DpapiUnavailable:
        raise
    except Exception as exc:  # noqa: BLE001 - 统一转换为存储层错误
        raise AccountStoreError(f"无法使用 Windows 凭据加密：{exc}") from exc


class AccountStore:
    """``accounts.json`` 的线程安全读写。文件中的 access_key 始终是密文。"""

    def __init__(self, path: str | os.PathLike[str]) -> None:
        self.path = Path(path)

    # ── 加解密 ──────────────────────────────────────────────────────────

    def _fernet(self):
        try:
            from cryptography.fernet import Fernet
        except Exception as exc:  # noqa: BLE001
            raise AccountStoreError("缺少 cryptography，无法加密保存登录态") from exc
        key_path = self.path.parent / ".pcr_accounts.key"
        try:
            if key_path.exists():
                key = key_path.read_bytes().strip()
            else:
                key = Fernet.generate_key()
                key_path.parent.mkdir(parents=True, exist_ok=True)
                key_path.write_bytes(key)
                if os.name != "nt":
                    try:
                        os.chmod(key_path, 0o600)
                    except OSError:
                        pass
            return Fernet(key)
        except Exception as exc:  # noqa: BLE001
            raise AccountStoreError(f"读取本机加密密钥失败：{exc}") from exc

    def _encrypt(self, value: str) -> str:
        raw = value.encode("utf-8")
        if os.name == "nt":
            encrypted = _dpapi_transform(raw, protect=True)
            return _DPAPI_PREFIX + base64.b64encode(encrypted).decode("ascii")
        token = self._fernet().encrypt(raw)
        return _FERNET_PREFIX + token.decode("ascii")

    def _decrypt(self, value: str) -> str:
        try:
            if value.startswith(_DPAPI_PREFIX):
                encrypted = base64.b64decode(value[len(_DPAPI_PREFIX) :])
                return _dpapi_transform(encrypted, protect=False).decode("utf-8")
            if value.startswith(_FERNET_PREFIX):
                token = value[len(_FERNET_PREFIX) :].encode("ascii")
                return self._fernet().decrypt(token).decode("utf-8")
        except AccountStoreError:
            raise
        except Exception as exc:  # noqa: BLE001
            raise AccountStoreError(
                "保存的登录态无法解密（可能来自其他电脑/用户，或文件被修改），请重新绑定"
            ) from exc
        raise AccountStoreError("保存的登录态格式不正确，请重新绑定")

    # ── 文件读写 ────────────────────────────────────────────────────────

    @staticmethod
    def _account_key(platform: str, user_id: str) -> str:
        platform = str(platform or "qq").strip() or "qq"
        user_id = str(user_id).strip()
        if not user_id:
            raise AccountStoreError("缺少用户 ID")
        return f"{platform}:{user_id}"

    def _read_unlocked(self) -> dict[str, Any]:
        if not self.path.exists():
            return {"version": _STORE_VERSION, "accounts": {}}
        try:
            with self.path.open("r", encoding="utf-8") as handle:
                data = json.load(handle)
        except Exception as exc:  # noqa: BLE001
            raise AccountStoreError(f"账号绑定文件无法读取或已损坏：{exc}") from exc
        if not isinstance(data, dict) or not isinstance(data.get("accounts"), dict):
            raise AccountStoreError("账号绑定文件格式不正确")
        return data

    def _write_unlocked(self, data: dict[str, Any]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp_name = ""
        try:
            with tempfile.NamedTemporaryFile(
                "w",
                encoding="utf-8",
                dir=self.path.parent,
                prefix=self.path.name + ".",
                suffix=".tmp",
                delete=False,
            ) as handle:
                tmp_name = handle.name
                json.dump(data, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, self.path)
            tmp_name = ""
            if os.name != "nt":
                try:
                    os.chmod(self.path, 0o600)
                except OSError:
                    pass
        except AccountStoreError:
            raise
        except Exception as exc:  # noqa: BLE001
            raise AccountStoreError(f"保存账号绑定失败：{exc}") from exc
        finally:
            if tmp_name:
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass

    # ── 对外接口 ────────────────────────────────────────────────────────

    def get(self, platform: str, user_id: str) -> Account | None:
        key = self._account_key(platform, user_id)
        with _lock_for(self.path):
            data = self._read_unlocked()
            entry = data["accounts"].get(key)
            if not isinstance(entry, dict):
                return None
            uid = str(entry.get("uid") or "").strip()
            encrypted_key = str(entry.get("access_key") or "")
            if not uid or not encrypted_key:
                raise AccountStoreError("账号绑定记录不完整，请解绑后重新绑定")
            try:
                access_key = self._decrypt(encrypted_key)
            except AccountStoreError:
                raise
            viewer_id = _to_int(entry.get("viewer_id")) or 0
            expires_at = _to_int(entry.get("expires_at"))
            return Account(
                uid=uid,
                access_key=access_key,
                viewer_id=viewer_id,
                user_name=str(entry.get("user_name") or ""),
                bound_at=str(entry.get("bound_at") or ""),
                expires_at=expires_at,
            )

    def describe(self, platform: str, user_id: str) -> str | None:
        """不读取/解密 access_key，只返回绑定记录的展示文字。"""
        key = self._account_key(platform, user_id)
        with _lock_for(self.path):
            data = self._read_unlocked()
            entry = data["accounts"].get(key)
            if not isinstance(entry, dict):
                return None
            name = str(entry.get("user_name") or "未知角色")
            viewer_id = _to_int(entry.get("viewer_id")) or 0
            return f"{name}（viewer_id {viewer_id}）" if viewer_id else name

    def save(self, platform: str, user_id: str, account: Account) -> None:
        key = self._account_key(platform, user_id)
        if not account.uid.strip() or not account.access_key.strip():
            raise AccountStoreError("拒绝保存空的账号或登录态")
        encrypted_key = self._encrypt(account.access_key)
        entry = {
            "uid": account.uid.strip(),
            "access_key": encrypted_key,
            "viewer_id": int(account.viewer_id or 0),
            "user_name": account.user_name or "",
            "bound_at": account.bound_at or "",
            "expires_at": account.expires_at,
        }
        with _lock_for(self.path):
            data = self._read_unlocked()
            data.setdefault("version", _STORE_VERSION)
            data["accounts"][key] = entry
            self._write_unlocked(data)

    def delete(self, platform: str, user_id: str) -> bool:
        key = self._account_key(platform, user_id)
        with _lock_for(self.path):
            data = self._read_unlocked()
            if key not in data["accounts"]:
                return False
            data["accounts"].pop(key, None)
            self._write_unlocked(data)
            return True


def _to_int(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None
