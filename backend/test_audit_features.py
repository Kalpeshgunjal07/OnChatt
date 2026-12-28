import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from urllib import error, request

BACKEND_DIR = Path(__file__).resolve().parent


def _free_port() -> int:
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _req(url: str, method: str = "GET", body=None, token: str = ""):
    headers = {}
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = request.Request(url, data=data, headers=headers, method=method)
    try:
        with request.urlopen(req, timeout=8) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except error.HTTPError as exc:
        raw = exc.read().decode("utf-8")
        try:
            return exc.code, json.loads(raw)
        except Exception:
            return exc.code, {"raw": raw}


class AuditFeaturesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.db_path = Path(cls.tmp.name) / "audit_test.db"
        cls.port = _free_port()
        cls.base = f"http://127.0.0.1:{cls.port}"

        env = os.environ.copy()
        env["ONCHATT_DB_PATH"] = str(cls.db_path)
        env["ONCHATT_DATABASE_URL"] = ""
        env["ONCHATT_TESTING"] = "1"
        env["ONCHATT_DISABLE_SCHEDULER"] = "1"

        cls.proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(cls.port)],
            cwd=str(BACKEND_DIR),
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        deadline = time.time() + 15
        while time.time() < deadline:
            try:
                st, _ = _req(f"{cls.base}/api/health")
                if st == 200:
                    break
            except Exception:
                time.sleep(0.25)
        else:
            cls.tearDownClass()
            raise RuntimeError("Test server did not start in time")

        sys.path.insert(0, str(BACKEND_DIR))
        import sqlite3
        from auth import create_access_token

        conn = sqlite3.connect(str(cls.db_path))
        try:
            for uid, email in (("maya", "maya@audit.test"), ("zoya", "zoya@audit.test")):
                conn.execute(
                    """INSERT OR IGNORE INTO auth_accounts
                       (user_id, phone, email, mobile_verified, password_hash, provider, created_at, updated_at)
                       VALUES (?,?,?,1,'test','email',datetime('now'),datetime('now'))""",
                    (uid, None, email),
                )
            conn.commit()
        finally:
            conn.close()

        cls.tok_kalpesh = create_access_token("kalpesh", "@kalpesh")
        cls.tok_maya = create_access_token("maya", "@mayamood")
        cls.tok_zoya = create_access_token("zoya", "@zoyaworld")

    @classmethod
    def tearDownClass(cls):
        proc = getattr(cls, "proc", None)
        if proc:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except Exception:
                proc.kill()
        tmp = getattr(cls, "tmp", None)
        if tmp:
            tmp.cleanup()

    def test_01_health_and_search(self):
        st, health = _req(f"{self.base}/api/health")
        self.assertEqual(st, 200)
        self.assertEqual(health["status"], "ok")

        st, res = _req(f"{self.base}/api/search?q=maya&tab=accounts")
        self.assertEqual(st, 200)
        self.assertTrue(any(u["id"] == "maya" for u in res["accounts"]))
        self.assertEqual(res["posts"], [])

        st, res_all = _req(f"{self.base}/api/search?q=a&tab=all&limit=5")
        self.assertEqual(st, 200)
        for key in ("accounts", "tags", "posts", "communities"):
            self.assertIn(key, res_all)

    def test_02_hashtags_endpoints(self):
        st, tr = _req(f"{self.base}/api/hashtags/trending?limit=10")
        self.assertEqual(st, 200)
        self.assertIn("items", tr)

        st, sug = _req(f"{self.base}/api/hashtags/suggest?q=on")
        self.assertEqual(st, 200)
        self.assertIn("items", sug)

        st, tag_data = _req(f"{self.base}/api/hashtags/memes?sort=recent")
        self.assertEqual(st, 200)
        self.assertEqual(tag_data["tag"]["tag_lower"], "memes")

        st, fol = _req(f"{self.base}/api/hashtags/memes/follow?following=true", "POST", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertTrue(fol["following"])

        st, unfol = _req(f"{self.base}/api/hashtags/memes/follow?following=false", "POST", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertFalse(unfol["following"])

    def test_03_social_block_mute_saved_reports_notifications(self):
        st, _ = _req(f"{self.base}/api/users/kalpesh/block", "POST", token=self.tok_kalpesh)
        self.assertEqual(st, 400)

        st, b = _req(f"{self.base}/api/users/zoya/block", "POST", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertTrue(b["blocked"])

        st, bl = _req(f"{self.base}/api/me/blocks", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertTrue(any(x["blocked_id"] == "zoya" for x in bl["items"]))

        st, ub = _req(f"{self.base}/api/users/zoya/block", "DELETE", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertFalse(ub["blocked"])

        st, m = _req(f"{self.base}/api/users/zoya/mute", "POST", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertTrue(m["muted"])
        st, um = _req(f"{self.base}/api/users/zoya/mute", "DELETE", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertFalse(um["muted"])

        # Saved posts CRUD
        url = "https://example.com/audit-meme.jpg"
        st, sv = _req(
            f"{self.base}/api/me/saved",
            "POST",
            {"url": url, "media_type": "image", "title": "Audit meme", "author": "Maya"},
            token=self.tok_kalpesh,
        )
        self.assertEqual(st, 201)
        self.assertTrue(sv["saved"])
        st, sv_list = _req(f"{self.base}/api/me/saved", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertTrue(any(x["url"] == url for x in sv_list["items"]))
        st, unsv = _req(f"{self.base}/api/me/saved?url={url}", "DELETE", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertFalse(unsv["saved"])

        # Reports & Notifications
        st, rep = _req(
            f"{self.base}/api/reports",
            "POST",
            {"entity_type": "post", "entity_id": "1", "reason": "Spam"},
            token=self.tok_kalpesh,
        )
        self.assertEqual(st, 201)
        self.assertEqual(rep["status"], "open")

        st, notifs = _req(f"{self.base}/api/notifications", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertIn("items", notifs)
        st, read_ok = _req(f"{self.base}/api/notifications/read-all", "POST", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertTrue(read_ok["ok"])

    def test_04_call_participant_authorization_and_history(self):
        # Non-participant cannot start a call between maya and zoya
        st, _ = _req(
            f"{self.base}/api/calls",
            "POST",
            {"conversation_id": "maya:zoya", "type": "audio"},
            token=self.tok_kalpesh,
        )
        self.assertEqual(st, 403)

        # Maya starts a call with Zoya
        st, call = _req(
            f"{self.base}/api/calls",
            "POST",
            {"conversation_id": "maya:zoya", "type": "video"},
            token=self.tok_maya,
        )
        self.assertEqual(st, 201)
        call_id = call["id"]

        # Kalpesh (non-participant) cannot end Maya & Zoya's call
        st, _ = _req(f"{self.base}/api/calls/{call_id}/end", "POST", token=self.tok_kalpesh)
        self.assertEqual(st, 403)

        # Zoya (participant) can accept and end
        st, acc = _req(f"{self.base}/api/calls/{call_id}/accept", "POST", token=self.tok_zoya)
        self.assertEqual(st, 200)
        self.assertEqual(acc["status"], "active")
        st, end = _req(f"{self.base}/api/calls/{call_id}/end", "POST", token=self.tok_zoya)
        self.assertEqual(st, 200)
        self.assertEqual(end["status"], "ended")

        # Kalpesh's history does not include Maya:Zoya call
        st, kh = _req(f"{self.base}/api/calls/history", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertFalse(any(c["id"] == call_id for c in kh["items"]))
        st, zh = _req(f"{self.base}/api/calls/history", token=self.tok_zoya)
        self.assertEqual(st, 200)
        self.assertTrue(any(c["id"] == call_id for c in zh["items"]))

    def test_05_post_ownership_and_message_client_id(self):
        # Maya creates a post
        st, post = _req(
            f"{self.base}/api/feed",
            "POST",
            {
                "author_id": "maya",
                "name": "Maya",
                "handle": "@mayamood",
                "meme_url": "https://i.imgflip.com/30b1gx.jpg",
                "media_type": "image",
                "caption": "Audit test post",
                "category": "Image",
            },
            token=self.tok_maya,
        )
        self.assertEqual(st, 201)
        pid = post["id"]

        # Kalpesh cannot edit or delete Maya's post
        st, _ = _req(f"{self.base}/api/feed/{pid}", "PATCH", {"caption": "Hacked"}, token=self.tok_kalpesh)
        self.assertEqual(st, 403)
        st, _ = _req(f"{self.base}/api/feed/{pid}", "DELETE", token=self.tok_kalpesh)
        self.assertEqual(st, 403)

        # Maya can edit and delete her own post
        st, upd = _req(f"{self.base}/api/feed/{pid}", "PATCH", {"caption": "Updated audit post"}, token=self.tok_maya)
        self.assertEqual(st, 200)
        self.assertEqual(upd["caption"], "Updated audit post")
        st, deleted = _req(f"{self.base}/api/feed/{pid}", "DELETE", token=self.tok_maya)
        self.assertEqual(st, 200)
        self.assertTrue(deleted["deleted"])

        # Message echoes client_id for deduplication
        st, msg = _req(
            f"{self.base}/api/messages",
            "POST",
            {
                "conversation_id": "kalpesh:maya",
                "sender_id": "kalpesh",
                "text": "Audit dedup ping",
                "client_id": "local-audit-123",
            },
            token=self.tok_kalpesh,
        )
        self.assertEqual(st, 201)
        self.assertEqual(msg.get("client_id"), "local-audit-123")

    def test_06_settings_and_export(self):
        st, updated = _req(
            f"{self.base}/api/me/settings",
            "PUT",
            {"language": "hi", "data_saver": True, "last_seen_privacy": "contacts", "push_enabled": False},
            token=self.tok_kalpesh,
        )
        self.assertEqual(st, 200)
        self.assertEqual(updated["language"], "hi")
        self.assertTrue(updated["data_saver"])

        st, got = _req(f"{self.base}/api/me/settings", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertEqual(got["language"], "hi")
        self.assertFalse(got["push_enabled"])

        st, exp = _req(f"{self.base}/api/me/export", "POST", token=self.tok_kalpesh)
        self.assertEqual(st, 200)
        self.assertEqual(exp["status"], "queued")


if __name__ == "__main__":
    unittest.main()
