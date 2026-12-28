import os
import tempfile
import unittest
from pathlib import Path
import shutil
import subprocess
import sys
import time
import urllib.request
import urllib.error
import json
import socket

BACKEND_DIR = Path(__file__).resolve().parent


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def req_json(url: str, method: str = "GET", payload=None, token: str = ""):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if payload is not None else {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


class PhaseRoutersTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="onchatt-phase-test-"))
        cls.port = find_free_port()
        cls.base = f"http://127.0.0.1:{cls.port}"
        media = cls.tmp / "media"
        shutil.copytree(BACKEND_DIR / "media" / "videos", media / "videos")
        env = os.environ.copy()
        env["ONCHATT_DATABASE_URL"] = ""
        env["ONCHATT_DB_PATH"] = str(cls.tmp / "phase.db")
        env["ONCHATT_MEDIA_DIR"] = str(media)
        env["ONCHATT_TESTING"] = "1"
        cls.proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(cls.port)],
            cwd=str(BACKEND_DIR),
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        cls.token = ""
        for _ in range(40):
            try:
                st, _ = req_json(f"{cls.base}/api/health")
                if st == 200:
                    _, login = req_json(
                        f"{cls.base}/api/auth/login",
                        method="POST",
                        payload={"phone": "+910000000001", "password": "TestPass123"},
                    )
                    cls.token = login["access_token"]
                    break
            except Exception:
                time.sleep(0.15)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=5)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_social_calls_and_settings(self):
        st, avail = req_json(f"{self.base}/api/users/handle-available?handle=brandnewuser123")
        self.assertEqual(st, 200)
        self.assertTrue(avail["available"])

        st, saved = req_json(
            f"{self.base}/api/me/saved",
            method="POST",
            payload={"url": "/media/videos/meme_loop_1.mp4", "media_type": "video", "title": "Loop"},
            token=self.token,
        )
        self.assertEqual(st, 201)
        self.assertTrue(saved["saved"])

        st, lst = req_json(f"{self.base}/api/me/saved", token=self.token)
        self.assertEqual(st, 200)
        self.assertEqual(len(lst["items"]), 1)

        st, call = req_json(
            f"{self.base}/api/calls",
            method="POST",
            payload={"conversation_id": "kalpesh:aarav", "type": "audio"},
            token=self.token,
        )
        self.assertEqual(st, 201)
        st, tok = req_json(f"{self.base}/api/calls/{call['id']}/token", method="POST", token=self.token)
        self.assertEqual(st, 200)
        self.assertTrue(tok["mock"])

        st, upd = req_json(
            f"{self.base}/api/me/settings",
            method="PUT",
            payload={"language": "hi", "data_saver": True, "last_seen_privacy": "contacts", "push_enabled": True},
            token=self.token,
        )
        self.assertEqual(st, 200)
        self.assertEqual(upd["language"], "hi")
