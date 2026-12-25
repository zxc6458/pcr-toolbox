"""B 站游戏 SDK 账号密码登录客户端。

协议来源：``cofedream/pcr-login-tools``（MIT）的 ``bili_sdk.rs`` / ``sign.rs`` /
``docs/protocol.md``；其中三个设备指纹模板来自 ``cc004/autopcr``（CC BY-NC-SA 4.0），
在 ``NOTICE.md`` 中保留署名。这里只做账号密码 → ``uid`` + ``access_key`` 这一步；
密码只存在于本次调用的内存里，不写入磁盘、不写日志。
"""

from __future__ import annotations

import base64
import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Literal

SDK_BASE = "https://line1-sdk-center-login-sh.biligame.net/"
SDK_USER_AGENT = "Mozilla/5.0 BSGameSDK"
SIGN_SALT = "fe8aac4e02f845b8ad67c427d48bfaf1"
HTTP_TIMEOUT_SECONDS = 20

# 设备指纹模板：字段与顺序参与表单体和签名，除 B 站升级 SDK 外不要改动。
# 来源：官方客户端设备模板（经 autopcr / pcr-login-tools 验证）。
MODOL_RSA = r'''{"operators":"5","merchant_id":"1","isRoot":"0","domain_switch_count":"0","sdk_type":"1","sdk_log_type":"1","timestamp":"1613035485639","support_abis":"x86,armeabi-v7a,armeabi","access_key":"","sdk_ver":"3.4.2","oaid":"","dp":"1280*720","original_domain":"","imei":"227656364311444","version":"1","udid":"KREhESMUIhUjFnJKNko2TDQFYlZkB3cdeQ==","apk_sign":"e89b158e4bcf988ebd09eb83f5378e87","platform_type":"3","old_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","android_id":"84567e2dda72d1d4","fingerprint":"","mac":"08:00:27:53:DD:12","server_id":"1592","domain":"line1-sdk-center-login-sh.biligame.net","app_id":"1370","version_code":"90","net":"4","pf_ver":"6.0.1","cur_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","c":"1","brand":"Android","client_timestamp":"1613035486888","channel_id":"1","uid":"","game_id":"1370","ver":"2.4.10","model":"MuMu"}'''
MODOL_LOGIN = r'''{"operators":"5","merchant_id":"1","isRoot":"0","domain_switch_count":"0","sdk_type":"1","sdk_log_type":"1","timestamp":"1613035508188","support_abis":"x86,armeabi-v7a,armeabi","access_key":"","sdk_ver":"3.4.2","oaid":"","dp":"1280*720","original_domain":"","imei":"227656364311444","gt_user_id":"fac83ce4326d47e1ac277a4d552bd2af","seccode":"","version":"1","udid":"KREhESMUIhUjFnJKNko2TDQFYlZkB3cdeQ==","apk_sign":"e89b158e4bcf988ebd09eb83f5378e87","platform_type":"3","old_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","android_id":"84567e2dda72d1d4","fingerprint":"","validate":"84ec07cff0d9c30acb9fe46b8745e8df","mac":"08:00:27:53:DD:12","server_id":"1592","domain":"line1-sdk-center-login-sh.biligame.net","app_id":"1370","pwd":"rxwA8J+GcVdqa3qlvXFppusRg4Ss83tH6HqxcciVsTdwxSpsoz2WuAFFGgQKWM1+GtFovrLkpeMieEwOmQdzvDiLTtHeQNBOiqHDfJEKtLj7h1nvKZ1Op6vOgs6hxM6fPqFGQC2ncbAR5NNkESpSWeYTO4IT58ZIJcC0DdWQqh4=","version_code":"90","net":"4","pf_ver":"6.0.1","cur_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","c":"1","brand":"Android","client_timestamp":"1613035509437","channel_id":"1","uid":"","captcha_type":"1","game_id":"1370","challenge":"efc825eaaef2405c954a91ad9faf29a2","user_id":"doo349","ver":"2.4.10","model":"MuMu"}'''
MODOL_CAPTCHA = r'''{"operators":"5","merchant_id":"1","isRoot":"0","domain_switch_count":"0","sdk_type":"1","sdk_log_type":"1","timestamp":"1613035486182","support_abis":"x86,armeabi-v7a,armeabi","access_key":"","sdk_ver":"3.4.2","oaid":"","dp":"1280*720","original_domain":"","imei":"227656364311444","version":"1","udid":"KREhESMUIhUjFnJKNko2TDQFYlZkB3cdeQ==","apk_sign":"e89b158e4bcf988ebd09eb83f5378e87","platform_type":"3","old_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","android_id":"84567e2dda72d1d4","fingerprint":"","mac":"08:00:27:53:DD:12","server_id":"1592","domain":"line1-sdk-center-login-sh.biligame.net","app_id":"1370","version_code":"90","net":"4","pf_ver":"6.0.1","cur_buvid":"XZA2FA4AC240F665E2F27F603ABF98C615C29","c":"1","brand":"Android","client_timestamp":"1613035487431","channel_id":"1","uid":"","game_id":"1370","ver":"2.4.10","model":"MuMu"}'''

NEED_CAPTCHA_CODE = 200000
CAPTCHA_FAILED_CODE = 200001
RISK_CONTROL_CODE = 500053


class BiliAuthError(Exception):
    """B 站 SDK 登录失败。消息可直接展示给用户，不会包含密码。"""

    def __init__(self, message: str, *, kind: str = "api", code: int | None = None) -> None:
        super().__init__(message)
        self.kind = kind
        self.code = code


@dataclass(frozen=True)
class CaptchaChallenge:
    gt: str
    challenge: str
    gt_user_id: str


@dataclass(frozen=True)
class CaptchaAnswer:
    challenge: str
    gt_user_id: str
    validate: str

    @property
    def seccode(self) -> str:
        return f"{self.validate}|jordan"


@dataclass
class LoginOutcome:
    kind: Literal["authorized", "need_captcha"]
    uid: str = ""
    access_key: str = field(default="", repr=False)
    expires_at: int | None = None


def md5_hex(text: str) -> str:
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def value_text(value: Any) -> str:
    """对齐 Rust 侧 f"{value}" 的取值方式。"""
    if value is None:
        return "None"
    if isinstance(value, bool):
        return "True" if value else "False"
    return str(value)


def sign(data: dict[str, Any]) -> str:
    joined = "".join(value_text(data[key]) for key in sorted(data)) + SIGN_SALT
    return md5_hex(joined)


def build_body(data: dict[str, Any]) -> str:
    parts: list[str] = []
    for key, value in data.items():
        if key == "pwd":
            parts.append("pwd=" + urllib.parse.quote(value_text(value)) + "&")
        parts.append(f"{key}={value_text(value)}&")
    parts.append("sign=" + sign(data))
    return "".join(parts)


def signed_body(template: str, overrides: list[tuple[str, Any]] | None = None) -> str:
    data = json.loads(template)
    if not isinstance(data, dict):
        raise ValueError("SDK 模板不是 JSON 对象")
    for key, value in overrides or []:
        data[key] = value
    now = int(time.time())
    data["timestamp"] = now
    data["client_timestamp"] = now
    return build_body(data)


def _rsa_encrypt(message: str, public_key: str) -> str:
    try:
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import padding
    except Exception as exc:  # noqa: BLE001
        raise BiliAuthError("缺少 cryptography，无法加密登录密码", kind="crypto") from exc
    try:
        key = serialization.load_pem_public_key(public_key.strip().encode("utf-8"))
        encrypted = key.encrypt(message.encode("utf-8"), padding.PKCS1v15())
        return base64.b64encode(encrypted).decode("ascii")
    except Exception as exc:  # noqa: BLE001
        raise BiliAuthError("B 站返回的 RSA 公钥无法使用", kind="crypto") from exc


def _short_preview(text: Any, limit: int = 200) -> str:
    value = str(text or "").replace("\r", " ").replace("\n", " ").strip()
    return value if len(value) <= limit else value[:limit] + "…"


def _text_field(response: dict[str, Any], key: str) -> str:
    value = response.get(key)
    if isinstance(value, str) and value.strip():
        return value.strip()
    if isinstance(value, bool):
        return ""
    if isinstance(value, int):
        return str(value)
    return ""


def _expires_at(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    if number <= 0:
        return None
    return number // 1000 if number > 10**12 else number


def _code_int(value: Any) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return -1


def interpret_login(response: dict[str, Any]) -> LoginOutcome:
    """解释 ``/api/client/login`` 的 JSON 响应（纯函数，便于测试）。"""
    if not isinstance(response, dict):
        raise BiliAuthError("B 站登录接口返回了意外的数据", kind="decode")
    code = _code_int(response.get("code"))
    message = str(response.get("message") or "")
    uid = _text_field(response, "uid")
    access_key = _text_field(response, "access_key")
    if uid and access_key:
        return LoginOutcome(
            "authorized",
            uid=uid,
            access_key=access_key,
            expires_at=_expires_at(response.get("expires")),
        )
    if code == NEED_CAPTCHA_CODE:
        return LoginOutcome("need_captcha")
    if code == CAPTCHA_FAILED_CODE:
        raise BiliAuthError("验证码未通过，请重新点击“登录并绑定”再试一次。", kind="captcha", code=code)
    if code == RISK_CONTROL_CODE:
        raise BiliAuthError(
            "B 站风控拦截了本次登录" + (f"：{_short_preview(message)}" if message else "") + "。请稍后再试或改用官方客户端登录。",
            kind="risk",
            code=code,
        )
    if "密码错误" in message or "账号不存在" in message:
        raise BiliAuthError("B 站账号或密码不正确。", kind="password", code=code)
    if code == 0:
        raise BiliAuthError(
            "登录返回成功但没有拿到 access_key；该账号可能有短信/实名等额外验证要求。",
            kind="extra",
            code=code,
        )
    detail = f"：{_short_preview(message)}" if message else ""
    raise BiliAuthError(f"B 站登录失败（code={code}）{detail}", kind="api", code=code)


class SdkClient:
    """B 站游戏 SDK 登录（同步网络调用；调用方放到线程里执行）。"""

    def __init__(self, *, timeout: float = HTTP_TIMEOUT_SECONDS) -> None:
        self._timeout = timeout

    def _post_form(self, path: str, body: str) -> dict[str, Any]:
        url = SDK_BASE + path
        request = urllib.request.Request(
            url,
            data=body.encode("utf-8"),
            headers={
                "User-Agent": SDK_USER_AGENT,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self._timeout) as response:
                raw = response.read(2 * 1024 * 1024 + 1)
        except urllib.error.HTTPError as exc:
            raise BiliAuthError(f"B 站登录接口返回 HTTP {exc.code}", kind="network") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            reason = getattr(exc, "reason", exc)
            raise BiliAuthError(f"无法连接 B 站登录接口：{_short_preview(reason)}", kind="network") from exc
        if len(raw) > 2 * 1024 * 1024:
            raise BiliAuthError("B 站登录接口响应过大", kind="decode")
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            raise BiliAuthError("B 站登录接口返回了非 JSON 数据", kind="decode") from exc
        if not isinstance(data, dict):
            raise BiliAuthError("B 站登录接口返回了意外的数据", kind="decode")
        return data

    def fetch_cipher(self) -> tuple[str, str]:
        """取 RSA 公钥和 hash。"""
        body = signed_body(MODOL_RSA)
        response = self._post_form("api/client/rsa", body)
        public_key = response.get("rsa_key")
        hash_value = response.get("hash")
        if not isinstance(public_key, str) or not public_key.strip() or not isinstance(hash_value, str) or not hash_value.strip():
            raise BiliAuthError("B 站 RSA 接口响应缺少公钥或 hash", kind="decode")
        return public_key, hash_value

    def start_captcha(self) -> CaptchaChallenge:
        body = signed_body(MODOL_CAPTCHA)
        response = self._post_form("api/client/start_captcha", body)

        def field(name: str) -> str:
            value = response.get(name)
            if not isinstance(value, str) or not value:
                raise BiliAuthError(f"B 站验证码接口响应缺少 {name}", kind="decode")
            return value

        return CaptchaChallenge(gt=field("gt"), challenge=field("challenge"), gt_user_id=field("gt_user_id"))

    def login(self, account: str, password: str, captcha: CaptchaAnswer | None = None) -> LoginOutcome:
        """执行一次账号密码登录；密码只在本次调用的内存中使用。"""
        account = str(account or "").strip()
        if not account or not password:
            raise BiliAuthError("B 站账号和密码都不能为空。", kind="input")
        public_key, hash_value = self.fetch_cipher()
        encrypted_password = _rsa_encrypt(f"{hash_value}{password}", public_key)
        overrides: list[tuple[str, Any]] = [
            ("access_key", ""),
            ("uid", ""),
            ("user_id", account),
            ("pwd", encrypted_password),
        ]
        if captcha is None:
            overrides.extend(
                [
                    ("gt_user_id", ""),
                    ("challenge", ""),
                    ("validate", ""),
                    ("seccode", ""),
                ]
            )
        else:
            overrides.extend(
                [
                    ("gt_user_id", captcha.gt_user_id),
                    ("challenge", captcha.challenge),
                    ("validate", captcha.validate),
                    ("seccode", captcha.seccode),
                ]
            )
        body = signed_body(MODOL_LOGIN, overrides)
        response = self._post_form("api/client/login", body)
        return interpret_login(response)
