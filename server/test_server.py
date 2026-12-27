"""独立后端 server/app.py 的离线单元测试。"""

from __future__ import annotations

import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

from server.app import StandaloneApp, start_server


class FakeBiliClient:
    def __init__(self, *, need_captcha: bool = False) -> None:
        self.need_captcha = need_captcha

    def login(self, account: str, password: str, captcha: object = None) -> object:
        del account, password
        if self.need_captcha and captcha is None:
            return type("Out", (), {"kind": "need_captcha"})()
        return type(
            "Out",
            (),
            {"kind": "authorized", "uid": "100001", "access_key": "fake-key", "expires_at": None},
        )()

    def start_captcha(self) -> object:
        return type("Chal", (), {"gt": "gt-test", "challenge": "chal-test", "gt_user_id": "uid-test"})()


class StandaloneServerTest(unittest.TestCase):
    def _run_server(self, *, need_captcha: bool = False):
        tmp = tempfile.TemporaryDirectory()
        dist_dir = Path(tmp.name) / "dist"
        dist_dir.mkdir()
        (dist_dir / "index.html").write_text("<html>ok</html>", encoding="utf-8")
        app = StandaloneApp(
            dist_dir=dist_dir,
            data_dir=Path(tmp.name) / "data",
            bili_factory=lambda: FakeBiliClient(need_captcha=need_captcha),
            profile_fetcher=lambda uid, key: {"viewer_id": 123456, "user_name": "测试骑士"},
            web_data_fetcher=lambda uid, key: {"profile": {"viewer_id": 123456, "user_name": "测试骑士"}},
            clan_battle_fetcher=lambda uid, key, include_supports=True: {
                "profile": {"clan_name": "测试公会"},
                "detail": {"available": True, "bosses": []},
            },
            calendar_fetcher=lambda uid, key: {
                "source": "game_server",
                "fetched_at": "2026-12-27T11:00:00+08:00",
                "events": [{"id": "e1", "title": "普通掉落 3 倍", "kind": "福利", "start": "2026-12-26T05:00:00+08:00", "end": "2026-12-30T04:59:59+08:00", "description": ""}],
                "gacha_pools": [],
                "errors": {"home": "", "gacha": ""},
            },
            master_characters_fetcher=lambda: {
                "source": "official_master_mdb",
                "manifest_ver": "202612111840",
                "fetched_at": "2026-12-27T11:00:00+08:00",
                "total": 1,
                "characters": [{"id": "1058", "name": "佩可莉姆"}],
            },
            ex_equip_batch_updater=lambda uid, key, changes: {
                "applied": len(changes),
                "skipped": 0,
                "ex_equip": {"available": True, "units": [], "inventory": [], "restriction": [], "categories": {}},
            },
        )
        httpd = start_server(app, host="127.0.0.1", port=0)
        port = int(httpd.server_address[1])
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        return tmp, app, httpd, thread, port

    def test_login_session_clan_battle_batch_ex_and_unbind(self) -> None:
        tmp, app, httpd, thread, port = self._run_server(need_captcha=False)
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            # 1) 未登录访问 /api/master/characters 无需登录即返回 200
            conn.request("GET", "/api/master/characters")
            rm = conn.getresponse()
            dm = json.loads(rm.read().decode("utf-8"))
            self.assertEqual(rm.status, 200)
            self.assertEqual(dm["data"]["total"], 1)

            # 2) 未登录访问 /api/account/data 返回 401
            conn.request("GET", "/api/account/data")
            r1 = conn.getresponse()
            r1.read()
            self.assertEqual(r1.status, 401)

            # 2) 网页账密直接登录拿 Cookie 与 APK session_token
            body = json.dumps({"account": "user@example.com", "password": "secret", "return_token": True}).encode("utf-8")
            conn.request(
                "POST",
                "/api/account/login-password",
                body=body,
                headers={
                    "Content-Type": "application/json",
                    "Content-Length": str(len(body)),
                    "Origin": "https://localhost",
                },
            )
            r2 = conn.getresponse()
            data2 = json.loads(r2.read().decode("utf-8"))
            self.assertEqual(r2.status, 200)
            self.assertEqual(data2["status"], "ok")
            self.assertEqual(r2.getheader("Access-Control-Allow-Origin"), "https://localhost")
            apk_token = data2.get("session_token") or ""
            self.assertTrue(len(apk_token) > 10)
            cookie = r2.getheader("Set-Cookie") or ""
            self.assertIn("pcr_web_session=", cookie)
            cookie_pair = cookie.split(";", 1)[0]

            # 2b) APK 通过 X-Session-Token 访问 /api/account/data（无需 Cookie）
            conn.request("GET", "/api/account/data", headers={"X-Session-Token": apk_token, "Origin": "https://localhost"})
            r_tok = conn.getresponse()
            r_tok.read()
            self.assertEqual(r_tok.status, 200)

            # 3) 带 Cookie 读取 /api/account/clan_battle 与批量 EX
            conn.request("GET", "/api/account/clan_battle", headers={"Cookie": cookie_pair})
            r3 = conn.getresponse()
            data3 = json.loads(r3.read().decode("utf-8"))
            self.assertEqual(r3.status, 200)
            self.assertEqual(data3["data"]["profile"]["clan_name"], "测试公会")

            conn.request("GET", "/api/account/calendar", headers={"Cookie": cookie_pair})
            r_cal = conn.getresponse()
            data_cal = json.loads(r_cal.read().decode("utf-8"))
            self.assertEqual(r_cal.status, 200)
            self.assertEqual(data_cal["data"]["events"][0]["title"], "普通掉落 3 倍")

            batch = json.dumps({"changes": [{"unit_id": 100101, "frame": "clan_battle", "position": 1, "serial_id": 10}]}).encode("utf-8")
            conn.request(
                "POST",
                "/api/account/ex_equip/batch",
                body=batch,
                headers={"Cookie": cookie_pair, "Content-Type": "application/json", "Content-Length": str(len(batch))},
            )
            r4 = conn.getresponse()
            data4 = json.loads(r4.read().decode("utf-8"))
            self.assertEqual(r4.status, 200)
            self.assertEqual(data4["data"]["applied"], 1)

            # 4) 解除绑定后 Cookie 立即失效
            conn.request("POST", "/api/account/unbind", headers={"Cookie": cookie_pair})
            r5 = conn.getresponse()
            r5.read()
            self.assertEqual(r5.status, 200)

            conn.request("GET", "/api/account/data", headers={"Cookie": cookie_pair})
            r6 = conn.getresponse()
            r6.read()
            self.assertEqual(r6.status, 401)
            conn.close()
        finally:
            httpd.shutdown()
            httpd.server_close()
            app.close()
            thread.join(timeout=2)
            tmp.cleanup()

    def test_captcha_flow(self) -> None:
        tmp, app, httpd, thread, port = self._run_server(need_captcha=True)
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            body = json.dumps({"account": "user@example.com", "password": "secret"}).encode("utf-8")
            conn.request(
                "POST",
                "/api/account/login-password",
                body=body,
                headers={"Content-Type": "application/json", "Content-Length": str(len(body))},
            )
            r1 = conn.getresponse()
            d1 = json.loads(r1.read().decode("utf-8"))
            self.assertEqual(r1.status, 200)
            self.assertEqual(d1["status"], "captcha")
            self.assertEqual(d1["gt"], "gt-test")

            verify = json.dumps(
                {
                    "account": "user@example.com",
                    "password": "secret",
                    "gt_user_id": d1["gt_user_id"],
                    "challenge": d1["challenge"],
                    "validate": "val-ok",
                }
            ).encode("utf-8")
            conn.request(
                "POST",
                "/api/account/login-verify",
                body=verify,
                headers={"Content-Type": "application/json", "Content-Length": str(len(verify))},
            )
            r2 = conn.getresponse()
            d2 = json.loads(r2.read().decode("utf-8"))
            self.assertEqual(r2.status, 200)
            self.assertEqual(d2["status"], "ok")
            self.assertIn("pcr_web_session=", r2.getheader("Set-Cookie") or "")
            conn.close()
        finally:
            httpd.shutdown()
            httpd.server_close()
            app.close()
            thread.join(timeout=2)
            tmp.cleanup()


if __name__ == "__main__":
    unittest.main()
