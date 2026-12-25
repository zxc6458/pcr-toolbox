"""网页个人中心会话管理（SQLite 持久化，仅保存 token 的 SHA-256 哈希）。"""

from __future__ import annotations

import hashlib
import secrets
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Callable

WEB_SESSION_TTL_SECONDS = 90 * 24 * 60 * 60
SESSION_COOKIE_NAME = "pcr_web_session"


class WebLoginManager:
    """会话表，使用 SQLite 持久化；只保存 token 的 SHA-256 哈希、用户标识和过期时间。"""

    def __init__(
        self,
        *,
        session_ttl: float = WEB_SESSION_TTL_SECONDS,
        clock: Callable[[], float] = time.time,
        state_path: str | Path | None = None,
    ) -> None:
        self.session_ttl = float(session_ttl)
        self._clock = clock
        self._lock = threading.Lock()
        if state_path is not None:
            db_path = Path(state_path)
            db_path.parent.mkdir(parents=True, exist_ok=True)
            self._db = sqlite3.connect(
                str(db_path),
                timeout=10.0,
                check_same_thread=False,
                isolation_level=None,
            )
        else:
            self._db = sqlite3.connect(
                ":memory:",
                check_same_thread=False,
                isolation_level=None,
            )
        self._db.execute("PRAGMA busy_timeout = 10000")
        with self._lock:
            self._db.execute(
                "CREATE TABLE IF NOT EXISTS web_sessions ("
                "token_hash TEXT PRIMARY KEY, owner_key TEXT NOT NULL, expires_at REAL NOT NULL)"
            )
            self._db.execute(
                "CREATE INDEX IF NOT EXISTS idx_web_sessions_owner "
                "ON web_sessions(owner_key)"
            )

    @staticmethod
    def _digest(token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def close(self) -> None:
        with self._lock:
            try:
                self._db.close()
            except Exception:  # noqa: BLE001
                pass

    def _prune_locked(self, now: float) -> None:
        self._db.execute("DELETE FROM web_sessions WHERE expires_at <= ?", (now,))

    def _write_transaction(self, work: Callable[[], Any]) -> Any:
        self._db.execute("BEGIN IMMEDIATE")
        try:
            result = work()
            self._db.execute("COMMIT")
            return result
        except Exception:
            try:
                self._db.execute("ROLLBACK")
            except Exception:  # noqa: BLE001
                pass
            raise

    def create_session(self, owner_key: str) -> str:
        owner = str(owner_key or "").strip()
        if not owner:
            raise ValueError("缺少用户标识")
        now = self._clock()
        token = secrets.token_urlsafe(32)

        def work() -> None:
            self._prune_locked(now)
            self._db.execute(
                "INSERT OR REPLACE INTO web_sessions "
                "(token_hash, owner_key, expires_at) VALUES (?, ?, ?)",
                (self._digest(token), owner, now + self.session_ttl),
            )

        with self._lock:
            self._write_transaction(work)
        return token

    def get_session_owner(self, token: str) -> str | None:
        value = str(token or "").strip()
        if not value:
            return None
        digest = self._digest(value)
        now = self._clock()
        with self._lock:
            row = self._db.execute(
                "SELECT owner_key, expires_at FROM web_sessions WHERE token_hash = ?",
                (digest,),
            ).fetchone()
            if row is None:
                return None
            if float(row[1]) <= now:
                self._db.execute(
                    "DELETE FROM web_sessions WHERE token_hash = ?",
                    (digest,),
                )
                return None
            return str(row[0])

    def delete_session(self, token: str) -> None:
        value = str(token or "").strip()
        if not value:
            return
        with self._lock:
            self._db.execute(
                "DELETE FROM web_sessions WHERE token_hash = ?",
                (self._digest(value),),
            )

    def invalidate_owner(self, owner_key: str) -> None:
        owner = str(owner_key or "").strip()
        if not owner:
            return

        def work() -> None:
            self._db.execute("DELETE FROM web_sessions WHERE owner_key = ?", (owner,))

        with self._lock:
            self._write_transaction(work)
