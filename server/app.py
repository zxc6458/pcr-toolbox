#!/usr/bin/env python3
"""PCR Toolbox 独立后端服务（静态网页 + 网页直接登录/极验 + 个人中心全套 API）。

不依赖任何机器人框架，单进程同时提供：
- `/` 与 `/assets/*`：Vite 构建后的前端静态文件 `dist/`；
- `POST /api/account/login-password`：B 站账号密码登录（触发极验时返回 gt/challenge/gt_user_id）；
- `POST /api/account/login-verify`：提交极验校验结果完成登录；
- `POST /api/account/logout`：退出当前浏览器会话；
- `POST /api/account/unbind`：删除本机加密保存的账号凭据并退出；
- `GET  /api/account/data`：个人中心总览（资料/Box/资源/进度/支援）；
- `POST /api/account/support`：支援角色上架/下架/更换；
- `GET  /api/account/ex_equip` / `POST /api/account/ex_equip` / `POST /api/account/ex_equip/batch`：EX 装备查询与单个/批量切换；
- `GET  /api/account/clan_battle`：公会战实时看板（1~5 王血量/周目、剩余刀数、补偿刀、公会可借支援）。

用法：
    python server/app.py --host 127.0.0.1 --port 3100
"""

from __future__ import annotations

import argparse
import json
import logging
import mimetypes
import sys
import threading
import time
from collections import deque
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from urllib.parse import unquote, urlsplit

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from server.pcr_accounts import ACCOUNT_FILE_NAME, Account, AccountStore, AccountStoreError  # noqa: E402
from server.pcr_auth import BiliAuthError, CaptchaAnswer, SdkClient  # noqa: E402
from server.pcr_game import (  # noqa: E402
    ExEquipSettingError,
    PcrGameError,
    SupportSettingError,
    fetch_clan_battle,
    fetch_ex_equip,
    fetch_game_calendar,
    fetch_my_profile,
    fetch_web_data,
    update_ex_equip_batch,
    update_ex_equip_setting,
    update_support_setting,
)
from server.pcr_master import fetch_official_master_characters  # noqa: E402
from server.pcr_web import (  # noqa: E402
    SESSION_COOKIE_NAME,
    WEB_SESSION_TTL_SECONDS,
    WebLoginManager,
)

MAX_JSON_BODY = 32 * 1024
OWNER_PLATFORM = "web"


class RateLimiter:
    """按 (bucket, ip) 的滑动窗口限流器。"""

    def __init__(self, rules: dict[str, tuple[int, float]]) -> None:
        self._rules = dict(rules)
        self._buckets: dict[tuple[str, str], deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, bucket: str, ip: str) -> tuple[bool, int]:
        limit, window = self._rules[bucket]
        now = time.monotonic()
        with self._lock:
            events = self._buckets.setdefault((bucket, ip), deque())
            cutoff = now - window
            while events and events[0] <= cutoff:
                events.popleft()
            if len(events) >= limit:
                retry_after = max(1, int(window - (now - events[0])) + 1)
                return False, retry_after
            events.append(now)
            return True, 0


class StandaloneApp:
    """独立 Web 应用状态容器（可注入 mock 方便单元测试）。"""

    def __init__(
        self,
        *,
        dist_dir: Path,
        data_dir: Path,
        public_origin: str = "",
        bili_factory: Callable[[], Any] | None = None,
        profile_fetcher: Callable[[str, str], dict[str, Any]] | None = None,
        web_data_fetcher: Callable[[str, str], dict[str, Any]] | None = None,
        support_updater: Callable[..., dict[str, Any]] | None = None,
        ex_equip_fetcher: Callable[[str, str], dict[str, Any]] | None = None,
        ex_equip_updater: Callable[..., dict[str, Any]] | None = None,
        ex_equip_batch_updater: Callable[..., dict[str, Any]] | None = None,
        clan_battle_fetcher: Callable[..., dict[str, Any]] | None = None,
        calendar_fetcher: Callable[..., dict[str, Any]] | None = None,
        master_characters_fetcher: Callable[[], dict[str, Any]] | None = None,
        logger: logging.Logger | None = None,
    ) -> None:
        self.dist_dir = Path(dist_dir).resolve()
        self.data_dir = Path(data_dir).resolve()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.public_origin = str(public_origin or "").strip().rstrip("/").lower()
        self.store = AccountStore(self.data_dir / ACCOUNT_FILE_NAME)
        self.sessions = WebLoginManager(
            session_ttl=WEB_SESSION_TTL_SECONDS,
            state_path=self.data_dir / "web_sessions.sqlite3",
        )
        self.rate_limiter = RateLimiter({"auth": (15, 300.0), "api": (120, 60.0)})
        self.bili_factory = bili_factory or SdkClient
        self.profile_fetcher = profile_fetcher or fetch_my_profile
        self.web_data_fetcher = web_data_fetcher or fetch_web_data
        self.support_updater = support_updater or update_support_setting
        self.ex_equip_fetcher = ex_equip_fetcher or fetch_ex_equip
        self.ex_equip_updater = ex_equip_updater or update_ex_equip_setting
        self.ex_equip_batch_updater = ex_equip_batch_updater or update_ex_equip_batch
        self.clan_battle_fetcher = clan_battle_fetcher or fetch_clan_battle
        self.calendar_fetcher = calendar_fetcher or fetch_game_calendar
        self.master_characters_fetcher = master_characters_fetcher or (
            lambda: fetch_official_master_characters(self.data_dir / "master_cache")
        )
        self.logger = logger or logging.getLogger("pcr-toolbox-server")

    def close(self) -> None:
        self.sessions.close()

    @property
    def cookie_secure(self) -> bool:
        return self.public_origin.startswith("https://")

    def session_cookie(self, token: str) -> str:
        parts = [
            f"{SESSION_COOKIE_NAME}={token}",
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            f"Max-Age={int(self.sessions.session_ttl)}",
        ]
        if self.cookie_secure:
            parts.append("Secure")
        return "; ".join(parts)

    def expired_cookie(self) -> str:
        parts = [
            f"{SESSION_COOKIE_NAME}=",
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            "Max-Age=0",
        ]
        if self.cookie_secure:
            parts.append("Secure")
        return "; ".join(parts)

    def origin_allowed(self, origin: str, host: str) -> bool:
        if not origin:
            return True
        parsed = urlsplit(origin)
        if parsed.scheme == "capacitor" and (parsed.hostname or "").lower() == "localhost":
            return True
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            return False
        origin_norm = f"{parsed.scheme}://{parsed.netloc}".lower()
        if self.public_origin and origin_norm == self.public_origin:
            return True
        host_norm = str(host or "").strip().lower()
        if host_norm and parsed.netloc.lower() == host_norm:
            return True
        return (parsed.hostname or "").lower() in {"127.0.0.1", "localhost", "::1"}

    def _validate_credentials(self, account: Any, password: Any) -> tuple[str, str]:
        acc = str(account or "").strip()
        pwd = str(password or "")
        if not acc or not pwd:
            raise ValueError("B 站账号和密码都不能为空。")
        if len(acc) > 128 or len(pwd) > 512:
            raise ValueError("B 站账号或密码过长。")
        return acc, pwd

    def _finish_login(self, outcome: Any) -> tuple[dict[str, Any], str]:
        profile = self.profile_fetcher(outcome.uid, outcome.access_key)
        if not isinstance(profile, dict):
            raise PcrGameError("游戏服务器返回了意外的资料格式", kind="decode")
        viewer_id = int(profile.get("viewer_id") or 0)
        user_name = str(profile.get("user_name") or "")
        uid_str = str(outcome.uid)
        account = Account(
            uid=uid_str,
            access_key=str(outcome.access_key),
            viewer_id=viewer_id,
            user_name=user_name,
            bound_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            expires_at=getattr(outcome, "expires_at", None),
        )
        self.store.save(OWNER_PLATFORM, uid_str, account)
        owner_key = f"{OWNER_PLATFORM}:{uid_str}"
        session_token = self.sessions.create_session(owner_key)
        return (
            {
                "status": "ok",
                "viewer_id": viewer_id,
                "user_name": user_name,
                "message": "登录成功。",
            },
            session_token,
        )

    def login_with_password(self, account: Any, password: Any) -> tuple[dict[str, Any], str | None]:
        acc, pwd = self._validate_credentials(account, password)
        client = self.bili_factory()
        try:
            outcome = client.login(acc, pwd, None)
            if outcome.kind == "need_captcha":
                challenge = client.start_captcha()
                return (
                    {
                        "status": "captcha",
                        "gt": challenge.gt,
                        "challenge": challenge.challenge,
                        "gt_user_id": challenge.gt_user_id,
                    },
                    None,
                )
            return self._finish_login(outcome)
        finally:
            pwd = ""
            del pwd

    def verify_captcha(
        self, account: Any, password: Any, gt_user_id: Any, challenge: Any, validate: Any
    ) -> tuple[dict[str, Any], str]:
        acc, pwd = self._validate_credentials(account, password)
        gt_uid = str(gt_user_id or "").strip()
        chal = str(challenge or "").strip()
        val = str(validate or "").strip()
        if not gt_uid or not chal or not val:
            raise ValueError("极验参数不完整，请重新点击登录。")
        client = self.bili_factory()
        try:
            outcome = client.login(
                acc,
                pwd,
                CaptchaAnswer(challenge=chal, gt_user_id=gt_uid, validate=val),
            )
            if outcome.kind != "authorized":
                raise BiliAuthError("验证码未通过，请重新点击登录获取新验证码。", kind="captcha")
            return self._finish_login(outcome)
        finally:
            pwd = ""
            del pwd

    def load_account(self, owner_key: str) -> Account | None:
        if ":" not in owner_key:
            return None
        platform, user_id = owner_key.split(":", 1)
        return self.store.get(platform, user_id)

    def unbind_owner(self, owner_key: str) -> None:
        if ":" in owner_key:
            platform, user_id = owner_key.split(":", 1)
            self.store.delete(platform, user_id)
        self.sessions.invalidate_owner(owner_key)


class _StandaloneHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    app: StandaloneApp


class StandaloneHandler(BaseHTTPRequestHandler):
    server: _StandaloneHTTPServer
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # 不记录请求头、Cookie、密码或凭据。
        return

    @property
    def app(self) -> StandaloneApp:
        return self.server.app

    def _client_ip(self) -> str:
        forwarded = str(self.headers.get("CF-Connecting-IP") or "").strip()
        if forwarded:
            return forwarded[:64]
        try:
            return str(self.client_address[0])
        except Exception:  # noqa: BLE001
            return "unknown"

    def _send_bytes(
        self,
        status: int,
        body: bytes,
        content_type: str,
        *,
        cache_control: str = "no-store",
        extra_headers: list[tuple[str, str]] | None = None,
    ) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache_control)
        self.send_header("Pragma", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        origin = str(self.headers.get("Origin") or "").strip()
        host = str(self.headers.get("Host") or "").strip()
        if origin and self.app.origin_allowed(origin, host):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Credentials", "true")
            self.send_header("Vary", "Origin")
        for name, value in extra_headers or []:
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass

    def _send_json(
        self,
        status: int,
        payload: dict[str, Any],
        *,
        extra_headers: list[tuple[str, str]] | None = None,
    ) -> None:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self._send_bytes(
            status,
            body,
            "application/json; charset=utf-8",
            extra_headers=extra_headers,
        )

    def _read_json(self) -> dict[str, Any]:
        raw_len = self.headers.get("Content-Length")
        try:
            length = int(raw_len) if raw_len is not None else 0
        except (TypeError, ValueError):
            raise ValueError("请求体长度不合法")
        if length < 0 or length > MAX_JSON_BODY:
            raise ValueError("请求体过大")
        raw = self.rfile.read(length) if length else b""
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            raise ValueError("请求格式不正确") from exc
        if not isinstance(data, dict):
            raise ValueError("请求格式不正确")
        return data

    def _session_token(self) -> str:
        header_token = str(self.headers.get("X-Session-Token") or "").strip()
        if header_token:
            return header_token
        raw = str(self.headers.get("Cookie") or "")
        if not raw:
            return ""
        cookie = SimpleCookie()
        try:
            cookie.load(raw)
        except Exception:  # noqa: BLE001
            return ""
        morsel = cookie.get(SESSION_COOKIE_NAME)
        return str(morsel.value) if morsel is not None else ""

    def _require_account(self) -> tuple[str, Account] | None:
        token = self._session_token()
        owner_key = self.app.sessions.get_session_owner(token) if token else None
        if owner_key is None:
            self._send_json(
                401,
                {
                    "status": "error",
                    "code": "unauthenticated",
                    "message": "尚未登录或会话已过期，请使用 B 站账号登录。",
                },
            )
            return None
        try:
            account = self.app.load_account(owner_key)
        except AccountStoreError as exc:
            self._send_json(500, {"status": "error", "message": f"读取本地凭据失败：{exc}"})
            return None
        if account is None:
            self._send_json(
                401,
                {
                    "status": "error",
                    "code": "unauthenticated",
                    "message": "本地未找到已保存的账号凭据，请重新登录。",
                },
            )
            return None
        return owner_key, account

    def _check_api_guard(self, path: str) -> bool:
        origin = str(self.headers.get("Origin") or "").strip()
        host = str(self.headers.get("Host") or "").strip()
        if not self.app.origin_allowed(origin, host):
            self._send_json(403, {"status": "error", "message": "请求来源校验失败"})
            return False
        bucket = "auth" if path in {"/api/account/login-password", "/api/account/login-verify"} else "api"
        allowed, retry_after = self.app.rate_limiter.check(bucket, self._client_ip())
        if not allowed:
            self._send_json(
                429,
                {
                    "status": "error",
                    "code": "rate_limited",
                    "message": f"请求过于频繁，请 {retry_after} 秒后再试。",
                },
                extra_headers=[("Retry-After", str(retry_after))],
            )
            return False
        return True

    def _serve_static(self, path: str) -> None:
        rel = unquote(path).lstrip("/")
        target = (self.app.dist_dir / (rel or "index.html")).resolve()
        try:
            target.relative_to(self.app.dist_dir)
        except ValueError:
            self._send_json(403, {"status": "error", "message": "Forbidden"})
            return
        if not target.is_file():
            # SPA 路由回退到 index.html
            if "." not in Path(rel).name:
                target = self.app.dist_dir / "index.html"
        if not target.is_file():
            self._send_bytes(
                503,
                "前端尚未构建。请先在项目根目录运行 npm install && npm run sync:data".encode("utf-8"),
                "text/plain; charset=utf-8",
            )
            return
        content_type, _enc = mimetypes.guess_type(str(target))
        if not content_type:
            content_type = "application/octet-stream"
        if content_type.startswith("text/") or content_type in ("application/javascript", "application/json"):
            content_type += "; charset=utf-8"
        cache_control = "public, max-age=31536000, immutable" if rel.startswith("assets/") else "no-cache"
        self._send_bytes(200, target.read_bytes(), content_type, cache_control=cache_control)

    def do_OPTIONS(self) -> None:  # noqa: N802
        origin = str(self.headers.get("Origin") or "").strip()
        host = str(self.headers.get("Host") or "").strip()
        if not self.app.origin_allowed(origin, host):
            self._send_json(403, {"status": "error", "message": "请求来源校验失败"})
            return
        self._send_bytes(
            204,
            b"",
            "text/plain; charset=utf-8",
            extra_headers=[
                ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
                ("Access-Control-Allow-Headers", "Content-Type, X-Session-Token"),
                ("Access-Control-Max-Age", "600"),
            ],
        )

    def do_HEAD(self) -> None:  # noqa: N802
        self.do_GET()

    def do_GET(self) -> None:  # noqa: N802
        path = urlsplit(self.path).path
        if not path.startswith("/api/"):
            self._serve_static(path)
            return
        if not self._check_api_guard(path):
            return
        if path == "/api/master/characters":
            try:
                data = self.app.master_characters_fetcher()
                self._send_json(200, {"status": "ok", "data": data})
            except PcrGameError as exc:
                self._send_json(502, {"status": "error", "message": f"拉取官方角色主数据失败：{exc}"})
            except Exception as exc:  # noqa: BLE001
                self.app.logger.warning("GET %s 异常：%s", path, type(exc).__name__)
                self._send_json(502, {"status": "error", "message": "拉取官方角色主数据失败，请稍后重试。"})
            return
        auth = self._require_account()
        if auth is None:
            return
        _owner_key, account = auth
        try:
            if path == "/api/account/data":
                data = self.app.web_data_fetcher(account.uid, account.access_key)
                self._send_json(200, {"status": "ok", "data": data})
                return
            if path == "/api/account/ex_equip":
                data = self.app.ex_equip_fetcher(account.uid, account.access_key)
                self._send_json(200, {"status": "ok", "data": data})
                return
            if path == "/api/account/clan_battle":
                data = self.app.clan_battle_fetcher(account.uid, account.access_key, include_supports=True)
                self._send_json(200, {"status": "ok", "data": data})
                return
            if path == "/api/account/calendar":
                data = self.app.calendar_fetcher(account.uid, account.access_key)
                self._send_json(200, {"status": "ok", "data": data})
                return
        except PcrGameError as exc:
            self._send_json(
                502,
                {
                    "status": "error",
                    "code": "game_session" if exc.invalid_session else "game",
                    "message": f"读取游戏数据失败：{exc}"
                    + ("。请退出后重新用 B 站账号登录。" if exc.invalid_session else ""),
                },
            )
            return
        except Exception as exc:  # noqa: BLE001
            self.app.logger.warning("GET %s 异常：%s", path, type(exc).__name__)
            self._send_json(502, {"status": "error", "message": "读取游戏数据失败，请稍后重试。"})
            return
        self._send_json(404, {"status": "error", "message": "未知接口"})

    def do_POST(self) -> None:  # noqa: N802
        path = urlsplit(self.path).path
        if not path.startswith("/api/"):
            self._send_json(404, {"status": "error", "message": "未知接口"})
            return
        if not self._check_api_guard(path):
            return

        if path == "/api/account/login-password":
            try:
                body = self._read_json()
                result, session_token = self.app.login_with_password(
                    body.get("account"), body.get("password")
                )
            except (ValueError, BiliAuthError) as exc:
                self._send_json(400, {"status": "error", "message": str(exc)})
                return
            except PcrGameError as exc:
                self._send_json(502, {"status": "error", "message": f"游戏登录失败：{exc}"})
                return
            except AccountStoreError as exc:
                self._send_json(500, {"status": "error", "message": f"保存凭据失败：{exc}"})
                return
            if session_token and body.get("return_token"):
                result = {**result, "session_token": session_token}
            headers = [("Set-Cookie", self.app.session_cookie(session_token))] if session_token else None
            self._send_json(200, result, extra_headers=headers)
            return

        if path == "/api/account/login-verify":
            try:
                body = self._read_json()
                result, session_token = self.app.verify_captcha(
                    body.get("account"),
                    body.get("password"),
                    body.get("gt_user_id"),
                    body.get("challenge"),
                    body.get("validate"),
                )
            except (ValueError, BiliAuthError) as exc:
                self._send_json(400, {"status": "error", "message": str(exc)})
                return
            except PcrGameError as exc:
                self._send_json(502, {"status": "error", "message": f"游戏登录失败：{exc}"})
                return
            except AccountStoreError as exc:
                self._send_json(500, {"status": "error", "message": f"保存凭据失败：{exc}"})
                return
            if session_token and body.get("return_token"):
                result = {**result, "session_token": session_token}
            self._send_json(
                200,
                result,
                extra_headers=[("Set-Cookie", self.app.session_cookie(session_token))],
            )
            return

        if path == "/api/account/logout":
            token = self._session_token()
            if token:
                self.app.sessions.delete_session(token)
            self._send_json(
                200,
                {"status": "ok"},
                extra_headers=[("Set-Cookie", self.app.expired_cookie())],
            )
            return

        if path == "/api/account/unbind":
            token = self._session_token()
            owner_key = self.app.sessions.get_session_owner(token) if token else None
            if owner_key:
                self.app.unbind_owner(owner_key)
            self._send_json(
                200,
                {"status": "ok"},
                extra_headers=[("Set-Cookie", self.app.expired_cookie())],
            )
            return

        auth = self._require_account()
        if auth is None:
            return
        _owner_key, account = auth
        try:
            body = self._read_json()
        except ValueError as exc:
            self._send_json(400, {"status": "error", "code": "invalid_request", "message": str(exc)})
            return

        try:
            if path == "/api/account/support":
                result = self.app.support_updater(
                    account.uid,
                    account.access_key,
                    group_key=str(body.get("group") or ""),
                    position=body.get("position"),
                    action=str(body.get("action") or ""),
                    unit_id=body.get("unit_id"),
                )
                self._send_json(200, {"status": "ok", "data": result})
                return
            if path == "/api/account/ex_equip":
                result = self.app.ex_equip_updater(
                    account.uid,
                    account.access_key,
                    unit_id=body.get("unit_id"),
                    frame=str(body.get("frame") or ""),
                    position=body.get("position"),
                    serial_id=body.get("serial_id"),
                )
                self._send_json(200, {"status": "ok", "data": result})
                return
            if path == "/api/account/ex_equip/batch":
                changes = body.get("changes")
                result = self.app.ex_equip_batch_updater(
                    account.uid,
                    account.access_key,
                    changes=changes if isinstance(changes, list) else [],
                )
                self._send_json(200, {"status": "ok", "data": result})
                return
        except (SupportSettingError, ExEquipSettingError) as exc:
            self._send_json(
                400,
                {"status": "error", "code": exc.code or "invalid_setting", "message": str(exc)},
            )
            return
        except PcrGameError as exc:
            if exc.code == 205:
                self._send_json(
                    422,
                    {
                        "status": "error",
                        "code": "ex_equip_rejected",
                        "message": "游戏服务器拒绝了这次 EX 装备操作：请刷新后重试。",
                    },
                )
                return
            self._send_json(
                502,
                {
                    "status": "error",
                    "code": "game_session" if exc.invalid_session else "game",
                    "message": f"操作失败：{exc}"
                    + ("。请退出后重新登录。" if exc.invalid_session else ""),
                },
            )
            return
        except Exception as exc:  # noqa: BLE001
            self.app.logger.warning("POST %s 异常：%s", path, type(exc).__name__)
            self._send_json(502, {"status": "error", "message": "操作失败，请稍后重试。"})
            return

        self._send_json(404, {"status": "error", "message": "未知接口"})


def start_server(
    app: StandaloneApp, *, host: str = "127.0.0.1", port: int = 3100
) -> _StandaloneHTTPServer:
    httpd = _StandaloneHTTPServer((host, int(port)), StandaloneHandler)
    httpd.app = app
    return httpd


def main() -> None:
    parser = argparse.ArgumentParser(description="PCR Toolbox 独立后端服务")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址（默认 127.0.0.1）")
    parser.add_argument("--port", type=int, default=3100, help="监听端口（默认 3100）")
    parser.add_argument("--dist", default=str(ROOT_DIR / "dist"), help="前端构建目录")
    parser.add_argument("--data-dir", default=str(ROOT_DIR / "server" / "data"), help="本地凭据与会话目录")
    parser.add_argument("--public-origin", default="", help="可选公网 Origin，如 https://example.com")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    app = StandaloneApp(
        dist_dir=Path(args.dist),
        data_dir=Path(args.data_dir),
        public_origin=args.public_origin,
    )
    httpd = start_server(app, host=args.host, port=args.port)
    print(f"PCR Toolbox server running at http://{args.host}:{args.port}/")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        app.close()


if __name__ == "__main__":
    main()
