import asyncio
import base64
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

import websockets

BACKEND_DIR = Path(__file__).resolve().parent
REAL_VIDEOS_DIR = BACKEND_DIR / "media" / "videos"

VALID_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\nIDATx\x9cc\x00\x01\x00"
    b"\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)
VALID_MP4_HEADER = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
VALID_PNG_2 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGOUm/CfgYGBiYGBgYGBAQATZQGxJUKy3wAAAABJRU5ErkJggg=="
)
TEST_AUTH_TOKEN = ""


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def request_json(url: str, method: str = "GET", payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if payload is not None else {}
    if TEST_AUTH_TOKEN:
        headers["Authorization"] = f"Bearer {TEST_AUTH_TOKEN}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


def upload_multipart(url: str, filename: str, content_type: str, content: bytes):
    boundary = "----OnChattBoundary7d9f2a"
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n"
    ).encode("utf-8") + content + f"\r\n--{boundary}--\r\n".encode("utf-8")

    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            **({"Authorization": f"Bearer {TEST_AUTH_TOKEN}"} if TEST_AUTH_TOKEN else {}),
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


class OnChattBackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp_dir = Path(tempfile.mkdtemp(prefix="onchatt-backend-test-"))
        cls.db_path = cls.tmp_dir / "test.db"
        cls.media_dir = cls.tmp_dir / "media"
        shutil.copytree(REAL_VIDEOS_DIR, cls.media_dir / "videos")
        cls.port = find_free_port()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.ws_url = f"ws://127.0.0.1:{cls.port}/ws/kalpesh"
        cls.proc = cls._start_server()

    @classmethod
    def _start_server(cls):
        env = os.environ.copy()
        env["ONCHATT_DATABASE_URL"] = ""
        env["ONCHATT_DB_PATH"] = str(cls.db_path)
        env["ONCHATT_MEDIA_DIR"] = str(cls.media_dir)
        env["ONCHATT_TESTING"] = "1"
        proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(cls.port),
            ],
            cwd=str(BACKEND_DIR),
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(50):
            try:
                status, _ = request_json(f"{cls.base_url}/api/health")
                if status == 200:
                    global TEST_AUTH_TOKEN
                    status, login = request_json(
                        f"{cls.base_url}/api/auth/login",
                        method="POST",
                        payload={"phone": "+910000000001", "password": "TestPass123"},
                    )
                    if status == 200:
                        TEST_AUTH_TOKEN = login["access_token"]
                    return proc
            except Exception:
                time.sleep(0.15)
        raise RuntimeError("Test uvicorn server failed to start")

    @classmethod
    def tearDownClass(cls):
        if cls.proc and cls.proc.poll() is None:
            cls.proc.terminate()
            cls.proc.wait(timeout=5)
        shutil.rmtree(cls.tmp_dir, ignore_errors=True)

    def test_01_health_users_and_profile(self):
        status, health = request_json(f"{self.base_url}/api/health")
        self.assertEqual(status, 200)
        self.assertEqual(health["database"], "connected")
        self.assertTrue(health["video_memes_enabled"])

        status, users = request_json(f"{self.base_url}/api/users?viewer_id=kalpesh")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(users), 6)
        by_id = {u["id"]: u for u in users}
        self.assertTrue(by_id["aarav"]["is_following"])
        self.assertFalse(by_id["zoya"]["is_following"])
        self.assertTrue(by_id["zoya"]["follows_viewer"])

        st_f, follows_info = request_json(f"{self.base_url}/api/follows/kalpesh")
        self.assertEqual(st_f, 200)
        self.assertIn("aarav", follows_info["following_ids"])
        self.assertIn("zoya", follows_info["follower_ids"])

        zoya_before = by_id["zoya"]["followers_count"]
        st_follow, f_res = request_json(
            f"{self.base_url}/api/users/zoya/follow",
            method="POST",
            payload={"follower_id": "kalpesh", "following": True},
        )
        self.assertEqual(st_follow, 200)
        self.assertTrue(f_res["is_following"])
        self.assertEqual(f_res["followers_count"], zoya_before + 1)

        st_unfollow, u_res = request_json(
            f"{self.base_url}/api/users/zoya/follow",
            method="POST",
            payload={"follower_id": "kalpesh", "following": False},
        )
        self.assertEqual(st_unfollow, 200)
        self.assertFalse(u_res["is_following"])
        self.assertEqual(u_res["followers_count"], zoya_before)

        # Follow rohan and verify persistence after restart in test_05
        st_rohan, _ = request_json(
            f"{self.base_url}/api/users/rohan/follow",
            method="POST",
            payload={"follower_id": "kalpesh", "following": True},
        )
        self.assertEqual(st_rohan, 200)

        st_meera, meera_prof = request_json(f"{self.base_url}/api/users/meera?viewer_id=kalpesh")
        self.assertEqual(st_meera, 200)
        self.assertEqual(meera_prof["role"], "Actor")
        self.assertGreaterEqual(meera_prof["posts_count"], 1)

        st_mp, meera_posts = request_json(f"{self.base_url}/api/profile/meera/posts")
        self.assertEqual(st_mp, 200)
        self.assertTrue(all(p["author_id"] == "meera" for p in meera_posts))

        st_missing, _ = request_json(f"{self.base_url}/api/users/no_such_user")
        self.assertEqual(st_missing, 404)

        self_follow_st, _ = request_json(
            f"{self.base_url}/api/users/kalpesh/follow",
            method="POST",
            payload={"follower_id": "kalpesh", "following": True},
        )
        self.assertEqual(self_follow_st, 400)

        missing_follow_st, _ = request_json(
            f"{self.base_url}/api/users/ghost/follow",
            method="POST",
            payload={"follower_id": "kalpesh", "following": True},
        )
        self.assertEqual(missing_follow_st, 404)

        bad_status, _ = request_json(
            f"{self.base_url}/api/profile/kalpesh",
            method="PUT",
            payload={"name": "   ", "bio": "test", "link": "onchatt.app"},
        )
        self.assertEqual(bad_status, 422)

        prof_st, prof_updated = request_json(
            f"{self.base_url}/api/profile/kalpesh",
            method="PUT",
            payload={
                "name": "Kalpesh Singh",
                "handle": "@kalpesh",
                "bio": "Meme host",
                "link": "onchatt.app/kalpesh",
                "avatar_url": "/media/uploads/sample-avatar.png",
                "banner_url": "/media/uploads/sample-banner.png",
                "color": "#1D9BF0",
            },
        )
        self.assertEqual(prof_st, 200)
        self.assertEqual(prof_updated["avatar_url"], "/media/uploads/sample-avatar.png")
        self.assertEqual(prof_updated["banner_url"], "/media/uploads/sample-banner.png")

        prof_get_st, prof_loaded = request_json(f"{self.base_url}/api/profile/kalpesh")
        self.assertEqual(prof_get_st, 200)
        self.assertEqual(prof_loaded["avatar_url"], "/media/uploads/sample-avatar.png")
        self.assertEqual(prof_loaded["banner_url"], "/media/uploads/sample-banner.png")

        user_get_st, kalpesh_user = request_json(
            f"{self.base_url}/api/users/kalpesh?viewer_id=aarav"
        )
        self.assertEqual(user_get_st, 200)
        self.assertEqual(kalpesh_user["avatar_url"], "/media/uploads/sample-avatar.png")
        self.assertEqual(kalpesh_user["banner_url"], "/media/uploads/sample-banner.png")

    def test_01_email_otp_signup_and_login(self):
        status, requested = request_json(
            f"{self.base_url}/api/auth/email/request",
            method="POST",
            payload={
                "email": "otp-user@example.com",
                "phone": "9876543210",
                "name": "OTP User",
                "purpose": "signup",
            },
        )
        self.assertEqual(status, 200)
        code = requested["dev_code"]

        status, session = request_json(
            f"{self.base_url}/api/auth/email/verify",
            method="POST",
            payload={"email": "otp-user@example.com", "code": code},
        )
        self.assertEqual(status, 200)
        self.assertTrue(session["access_token"])
        self.assertEqual(session["user"]["phone"], "+919876543210")


    def test_02_video_catalog_and_static_serving(self):
        status, catalog = request_json(f"{self.base_url}/api/memes/catalog")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(catalog["videos"]), 4)

        first_video = catalog["videos"][0]["url"]
        with urllib.request.urlopen(f"{self.base_url}{first_video}", timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            self.assertGreater(len(resp.read()), 10000)

    def test_03_feed_videos_likes_and_comments(self):
        status, video_feed = request_json(f"{self.base_url}/api/feed?media_type=video")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(video_feed), 3)
        target_id = video_feed[0]["id"]
        initial_likes = video_feed[0]["likes"]

        status, liked_res = request_json(
            f"{self.base_url}/api/feed/{target_id}/like",
            method="POST",
            payload={"liked": True},
        )
        self.assertEqual(status, 200)
        self.assertEqual(liked_res["likes"], initial_likes + 1)

        status, comment_res = request_json(
            f"{self.base_url}/api/feed/{target_id}/comments",
            method="POST",
            payload={"author": "Kalpesh", "text": "Looping video meme is gold!"},
        )
        self.assertEqual(status, 201)
        self.assertEqual(comment_res["text"], "Looping video meme is gold!")
        self.assertEqual(comment_res["likes"], 0)
        parent_comment_id = comment_res["id"]

        # Threaded reply to the comment
        status, reply_res = request_json(
            f"{self.base_url}/api/feed/{target_id}/comments",
            method="POST",
            payload={
                "author": "Aarav",
                "text": "Agreed, replying inside this thread!",
                "parent_id": parent_comment_id,
                "reply_to_author": "Kalpesh",
            },
        )
        self.assertEqual(status, 201)
        self.assertEqual(reply_res["parent_id"], parent_comment_id)
        self.assertEqual(reply_res["reply_to_author"], "Kalpesh")

        # Invalid parent_id from another post or missing id should return 400
        bad_parent_st, _ = request_json(
            f"{self.base_url}/api/feed/{target_id}/comments",
            method="POST",
            payload={"author": "Aarav", "text": "Orphan reply", "parent_id": 999999},
        )
        self.assertEqual(bad_parent_st, 400)

        # Like the reply and verify sort=recent vs sort=top ordering
        like_st, like_body = request_json(
            f"{self.base_url}/api/comments/{parent_comment_id}/like",
            method="POST",
            payload={"liked": True},
        )
        self.assertEqual(like_st, 200)
        self.assertEqual(like_body["likes"], 1)

        st_recent, recent_comments = request_json(
            f"{self.base_url}/api/feed/{target_id}/comments?sort=recent"
        )
        self.assertEqual(st_recent, 200)
        self.assertEqual(recent_comments[0]["id"], reply_res["id"])

        st_top, top_comments = request_json(
            f"{self.base_url}/api/feed/{target_id}/comments?sort=top"
        )
        self.assertEqual(st_top, 200)
        top_likes = [c["likes"] for c in top_comments]
        self.assertEqual(top_likes, sorted(top_likes, reverse=True))
        self.assertTrue(any(c["parent_id"] == parent_comment_id for c in top_comments))

        # Feed sorting by most liked and most recent
        st_feed_top, feed_top = request_json(f"{self.base_url}/api/feed?sort=top")
        self.assertEqual(st_feed_top, 200)
        feed_likes = [p["likes"] for p in feed_top]
        self.assertEqual(feed_likes, sorted(feed_likes, reverse=True))

        st_feed_recent, feed_recent = request_json(f"{self.base_url}/api/feed?sort=recent")
        self.assertEqual(st_feed_recent, 200)
        feed_times = [p["created_at"] for p in feed_recent]
        self.assertEqual(feed_times, sorted(feed_times, reverse=True))

        # Personal profile posts endpoint returns ONLY that user's posts, not full community feed
        st_prof_posts, kalpesh_posts = request_json(
            f"{self.base_url}/api/profile/kalpesh/posts"
        )
        self.assertEqual(st_prof_posts, 200)
        self.assertGreaterEqual(len(kalpesh_posts), 2)
        self.assertLess(len(kalpesh_posts), len(feed_top))
        self.assertTrue(all(p["author_id"] == "kalpesh" for p in kalpesh_posts))

        # Creating a post as Aarav must NOT leak into Kalpesh's profile posts
        st_other, _ = request_json(
            f"{self.base_url}/api/feed",
            method="POST",
            payload={
                "author_id": "aarav",
                "name": "Aarav",
                "handle": "@aarav.exe",
                "meme_url": "https://i.imgflip.com/1bij.jpg",
                "media_type": "image",
                "caption": "Community post from Aarav",
                "category": "Trending",
            },
        )
        self.assertEqual(st_other, 201)
        st_prof_after, kalpesh_posts_after = request_json(
            f"{self.base_url}/api/profile/kalpesh/posts"
        )
        self.assertEqual(st_prof_after, 200)
        self.assertGreaterEqual(len(kalpesh_posts_after), len(kalpesh_posts))

    def test_04_media_upload_validation_and_video_messages(self):
        status, png_res = upload_multipart(
            f"{self.base_url}/api/media/upload", "meme.png", "image/png", VALID_PNG
        )
        self.assertEqual(status, 201)
        self.assertEqual(png_res["media_type"], "image")

        status, mp4_res = upload_multipart(
            f"{self.base_url}/api/media/upload", "clip.mp4", "video/mp4", VALID_MP4_HEADER
        )
        self.assertEqual(status, 201)
        self.assertEqual(mp4_res["media_type"], "video")

        bad_ext_status, _ = upload_multipart(
            f"{self.base_url}/api/media/upload", "bad.js", "application/javascript", b"alert(1)"
        )
        self.assertEqual(bad_ext_status, 400)

        spoof_status, _ = upload_multipart(
            f"{self.base_url}/api/media/upload", "fake.mp4", "video/mp4", b"MZ\x90\x00not_mp4"
        )
        self.assertEqual(spoof_status, 400)

        async def test_ws_and_send():
            async with websockets.connect(f"{self.ws_url}?token={TEST_AUTH_TOKEN}") as ws:
                await ws.send(json.dumps({"type": "ping"}))
                pong = json.loads(await ws.recv())
                self.assertEqual(pong["type"], "pong")

                st, created = request_json(
                    f"{self.base_url}/api/messages",
                    method="POST",
                    payload={
                        "conversation_id": "aarav:kalpesh",
                        "sender_id": "kalpesh",
                        "meme_url": mp4_res["url"],
                        "media_type": "video",
                        "text": "Check this video meme!",
                        "reply_to_text": "Hey!",
                        "reply_to_sender": "Aarav",
                    },
                )
                self.assertEqual(st, 201)
                self.assertEqual(created["media_type"], "video")
                self.assertEqual(created["reply_to_text"], "Hey!")
                broadcast = json.loads(await ws.recv())
                self.assertEqual(broadcast["id"], created["id"])
                self.assertEqual(broadcast["media_type"], "video")

                st_r, react_res = request_json(
                    f"{self.base_url}/api/messages/{created['id']}/react",
                    method="POST",
                    payload={"reaction": "🔥"},
                )
                self.assertEqual(st_r, 200)
                self.assertEqual(react_res["reaction"], "🔥")

        asyncio.run(test_ws_and_send())

    def test_05_persistence_after_restart(self):
        self.__class__.proc.terminate()
        self.__class__.proc.wait(timeout=5)
        self.__class__.proc = self.__class__._start_server()

        status, msgs = request_json(
            f"{self.base_url}/api/conversations/aarav:kalpesh/messages"
        )
        self.assertEqual(status, 200)
        self.assertTrue(
            any(
                m["media_type"] == "video"
                and m["text"] == "Check this video meme!"
                and m["reaction"] == "🔥"
                and m["reply_to_sender"] == "Aarav"
                for m in msgs
            )
        )

        st_vf, video_feed = request_json(f"{self.base_url}/api/feed?media_type=video")
        self.assertEqual(st_vf, 200)
        st_c, persisted_comments = request_json(
            f"{self.base_url}/api/feed/{video_feed[0]['id']}/comments?sort=recent"
        )
        self.assertEqual(st_c, 200)
        self.assertTrue(
            any(c["text"] == "Agreed, replying inside this thread!" and c["parent_id"] is not None for c in persisted_comments)
        )

        st_follows, persisted_follows = request_json(f"{self.base_url}/api/follows/kalpesh")
        self.assertEqual(st_follows, 200)
        self.assertIn("rohan", persisted_follows["following_ids"])
        self.assertNotIn("zoya", persisted_follows["following_ids"])

        st_comms, persisted_comms = request_json(f"{self.base_url}/api/communities?viewer_id=kalpesh")
        self.assertEqual(st_comms, 200)
        self.assertTrue(any(c["name"] == "Screen Actors Guild" for c in persisted_comms))
        created_comm = next(c for c in persisted_comms if c["name"] == "Screen Actors Guild")
        st_cposts, persisted_cposts = request_json(
            f"{self.base_url}/api/communities/{created_comm['id']}/posts"
        )
        self.assertEqual(st_cposts, 200)
        self.assertTrue(any(p["text"] == "Calling indie actors for Friday monologue night!" for p in persisted_cposts))

        st_stories, persisted_stories = request_json(
            f"{self.base_url}/api/stories?viewer_id=kalpesh"
        )
        self.assertEqual(st_stories, 200)
        self.assertTrue(
            any(s["author_id"] == "kalpesh" and s["caption"] == "Building late night UI magic" for s in persisted_stories)
        )

    def test_04b_communities_and_creator_roles(self):
        st_u, users = request_json(f"{self.base_url}/api/users?viewer_id=kalpesh")
        self.assertEqual(st_u, 200)
        by_id = {u["id"]: u for u in users}
        self.assertEqual(by_id["kabir"]["role"], "Actor")
        self.assertTrue(by_id["kabir"]["verified"])
        self.assertEqual(by_id["maya"]["role"], "Influencer")
        self.assertIn("meera", by_id)

        st_p, prof = request_json(
            f"{self.base_url}/api/profile/kalpesh",
            method="PUT",
            payload={
                "name": "Kalpesh Singh",
                "handle": "@kalpesh",
                "bio": "Community builder",
                "link": "onchatt.app/kalpesh",
                "role": "Actor",
            },
        )
        self.assertEqual(st_p, 200)
        self.assertEqual(prof["role"], "Actor")

        st_list, comms = request_json(f"{self.base_url}/api/communities?viewer_id=kalpesh")
        self.assertEqual(st_list, 200)
        self.assertGreaterEqual(len(comms), 4)

        actors_hub = next(c for c in comms if c["id"] == "actors-loft")
        base_members = actors_hub["members_count"]
        st_join, join_res = request_json(
            f"{self.base_url}/api/communities/actors-loft/join",
            method="POST",
            payload={"user_id": "kalpesh", "joined": True},
        )
        self.assertEqual(st_join, 200)
        self.assertTrue(join_res["is_joined"])
        self.assertEqual(join_res["members_count"], base_members + 1)

        st_create, created_comm = request_json(
            f"{self.base_url}/api/communities",
            method="POST",
            payload={
                "name": "Screen Actors Guild",
                "category": "Actor",
                "description": "Scene study and indie reels for all actors",
                "banner_color": "#9333ea",
                "host_id": "kalpesh",
                "host_name": "Kalpesh Singh",
                "host_role": "Actor",
            },
        )
        self.assertEqual(st_create, 201)
        self.assertTrue(created_comm["is_joined"])

        st_cp, created_post = request_json(
            f"{self.base_url}/api/communities/{created_comm['id']}/posts",
            method="POST",
            payload={
                "author_id": "kalpesh",
                "author_name": "Kalpesh Singh",
                "author_handle": "@kalpesh",
                "author_role": "Actor",
                "kind": "Collab",
                "text": "Calling indie actors for Friday monologue night!",
            },
        )
        self.assertEqual(st_cp, 201)
        st_like, like_res = request_json(
            f"{self.base_url}/api/community-posts/{created_post['id']}/like",
            method="POST",
            payload={"liked": True},
        )
        self.assertEqual(st_like, 200)
        self.assertEqual(like_res["likes"], 1)

    def test_04c_stories_lifecycle(self):
        st_list, starter = request_json(f"{self.base_url}/api/stories?viewer_id=kalpesh")
        self.assertEqual(st_list, 200)
        self.assertGreaterEqual(len(starter), 4)
        aarav_story = next(s for s in starter if s["author_id"] == "aarav")
        self.assertFalse(aarav_story["viewed_by_me"])

        st_view, view_res = request_json(
            f"{self.base_url}/api/stories/{aarav_story['id']}/view",
            method="POST",
            payload={"viewer_id": "kalpesh"},
        )
        self.assertEqual(st_view, 200)
        self.assertTrue(view_res["viewed_by_me"])
        self.assertGreaterEqual(view_res["views_count"], 1)

        bad_st, _ = request_json(
            f"{self.base_url}/api/stories",
            method="POST",
            payload={"author_id": "kalpesh", "caption": "   "},
        )
        self.assertEqual(bad_st, 400)

        st_create, kept_story = request_json(
            f"{self.base_url}/api/stories",
            method="POST",
            payload={
                "author_id": "kalpesh",
                "author_name": "Kalpesh Singh",
                "author_handle": "@kalpesh",
                "author_avatar": "KS",
                "author_color": "#6258e8",
                "caption": "Building late night UI magic",
                "media_type": "text",
                "bg_color": "#db2777",
            },
        )
        self.assertEqual(st_create, 201)
        self.assertEqual(kept_story["caption"], "Building late night UI magic")

        st_tmp, tmp_story = request_json(
            f"{self.base_url}/api/stories",
            method="POST",
            payload={
                "author_id": "kalpesh",
                "caption": "Temp story to delete",
            },
        )
        self.assertEqual(st_tmp, 201)

        ok_del, del_res = request_json(
            f"{self.base_url}/api/stories/{tmp_story['id']}",
            method="DELETE",
        )
        self.assertEqual(ok_del, 200)
        self.assertTrue(del_res["deleted"])


    def test_06_posts_crud_archive_restore(self):
        st, png_one = upload_multipart(
            f"{self.base_url}/api/media/upload", "one.png", "image/png", VALID_PNG_2
        )
        self.assertEqual(st, 201)
        self.assertTrue(png_one.get("thumb_url"))

        st, created = request_json(
            f"{self.base_url}/api/feed",
            method="POST",
            payload={
                "name": "Kalpesh Singh",
                "handle": "@kalpesh",
                "meme_url": png_one["url"],
                "media_type": "image",
                "media_items": [
                    {"url": png_one["url"], "media_type": "image", "alt_text": "First image"},
                    {"url": png_one["url"], "media_type": "image", "alt_text": "Second image"},
                ],
                "caption": "Multi media draft",
                "category": "Image",
                "location": "Mumbai",
                "hide_like_count": True,
                "comments_disabled": True,
            },
        )
        self.assertEqual(st, 201)
        self.assertEqual(len(created["media_items"]), 2)
        self.assertEqual(created["media_items"][0]["alt_text"], "First image")
        self.assertEqual(created["location"], "Mumbai")
        self.assertTrue(created["hide_like_count"])
        self.assertTrue(created["comments_disabled"])
        self.assertEqual(created["likes"], 0)

        # A client cannot spoof the author of a post.
        st, spoofed = request_json(
            f"{self.base_url}/api/feed",
            method="POST",
            payload={
                "author_id": "aarav",
                "name": "Aarav",
                "handle": "@aarav.exe",
                "meme_url": png_one["url"],
                "media_type": "image",
                "caption": "Spoof attempt",
            },
        )
        self.assertEqual(st, 201)
        self.assertEqual(spoofed["author_id"], "kalpesh")

        st, edited = request_json(
            f"{self.base_url}/api/feed/{created['id']}",
            method="PATCH",
            payload={"caption": "Edited with details", "location": "Pune", "pinned": True},
        )
        self.assertEqual(st, 200)
        self.assertEqual(edited["caption"], "Edited with details")
        self.assertEqual(edited["location"], "Pune")
        self.assertTrue(edited["is_edited"])
        self.assertIsNotNone(edited["edited_at"])
        self.assertIsNotNone(edited["pinned_at"])
        self.assertEqual(len(edited["media_items"]), 2)

        # Replace media with a single item.
        st, replaced = request_json(
            f"{self.base_url}/api/feed/{created['id']}",
            method="PATCH",
            payload={"media_items": [{"url": png_one["url"], "media_type": "image"}]},
        )
        self.assertEqual(st, 200)
        self.assertEqual(len(replaced["media_items"]), 1)
        self.assertEqual(replaced["meme"], png_one["url"])

        # Comments respect the post toggle.
        st, _ = request_json(
            f"{self.base_url}/api/feed/{created['id']}/comments",
            method="POST",
            payload={"author": "Kalpesh", "text": "Should be blocked"},
        )
        self.assertEqual(st, 403)

        # Pin limit is three per user.
        pin_ids = [created["id"]]
        for idx in range(2):
            st, extra = request_json(
                f"{self.base_url}/api/feed",
                method="POST",
                payload={
                    "name": "Kalpesh Singh",
                    "handle": "@kalpesh",
                    "meme_url": png_one["url"],
                    "media_type": "image",
                    "caption": f"Pin filler {idx}",
                },
            )
            self.assertEqual(st, 201)
            pin_ids.append(extra["id"])
            st_pin, _ = request_json(
                f"{self.base_url}/api/feed/{extra['id']}",
                method="PATCH",
                payload={"pinned": True},
            )
            self.assertEqual(st_pin, 200)
        st_pin, _ = request_json(
            f"{self.base_url}/api/feed/{created['id']}",
            method="PATCH",
            payload={"pinned": True},
        )
        # already pinned, still ok
        self.assertEqual(st_pin, 200)
        extra_post = request_json(
            f"{self.base_url}/api/feed",
            method="POST",
            payload={
                "name": "Kalpesh Singh",
                "handle": "@kalpesh",
                "meme_url": png_one["url"],
                "media_type": "image",
                "caption": "Fourth pin attempt",
                "hide_like_count": True,
            },
        )[1]
        st_pin, pin_body = request_json(
            f"{self.base_url}/api/feed/{extra_post['id']}",
            method="PATCH",
            payload={"pinned": True},
        )
        self.assertEqual(st_pin, 400)

        # Hiding like counts hides the count in feed reads.
        st, liked = request_json(
            f"{self.base_url}/api/feed/{extra_post['id']}/like",
            method="POST",
            payload={"liked": True},
        )
        self.assertEqual(st, 200)
        st, feed = request_json(f"{self.base_url}/api/feed?author_id=kalpesh&limit=100")
        self.assertEqual(st, 200)
        hidden = next(p for p in feed if p["id"] == extra_post["id"])
        self.assertEqual(hidden["likes"], 0)
        self.assertTrue(hidden["hide_like_count"])

        st, cursor_page = request_json(f"{self.base_url}/api/feed/cursor?limit=5")
        self.assertEqual(st, 200)
        self.assertLessEqual(len(cursor_page["items"]), 5)
        self.assertIn("next_cursor", cursor_page)
        self.assertIn("has_more", cursor_page)
        if cursor_page["items"]:
            self.assertEqual(cursor_page["next_cursor"], cursor_page["items"][-1]["id"])

        # Archive removes it from feed/profile but keeps it retrievable.
        st, archived = request_json(
            f"{self.base_url}/api/feed/{extra_post['id']}/archive",
            method="POST",
        )
        self.assertEqual(st, 200)
        self.assertIsNotNone(archived["archived_at"])
        st, feed_archived = request_json(f"{self.base_url}/api/feed?author_id=kalpesh&limit=100")
        self.assertNotIn(extra_post["id"], [p["id"] for p in feed_archived])
        st, profile_archived = request_json(f"{self.base_url}/api/profile/kalpesh/posts")
        self.assertNotIn(extra_post["id"], [p["id"] for p in profile_archived])

        # Restore brings it back.
        st, restored = request_json(
            f"{self.base_url}/api/feed/{extra_post['id']}/restore",
            method="POST",
        )
        self.assertEqual(st, 200)
        self.assertIsNone(restored["archived_at"])
        st, profile_restored = request_json(f"{self.base_url}/api/profile/kalpesh/posts")
        self.assertIn(extra_post["id"], [p["id"] for p in profile_restored])

        # Soft delete hides it but keeps it in the archive list for 30 days.
        st, deleted = request_json(
            f"{self.base_url}/api/feed/{extra_post['id']}", method="DELETE"
        )
        self.assertEqual(st, 200)
        self.assertTrue(deleted["deleted"])
        st, feed_deleted = request_json(f"{self.base_url}/api/feed?author_id=kalpesh&limit=100")
        self.assertNotIn(extra_post["id"], [p["id"] for p in feed_deleted])
        st, archived_list = request_json(f"{self.base_url}/api/me/archived-posts")
        self.assertEqual(st, 200)
        entry = next(p for p in archived_list["items"] if p["id"] == extra_post["id"])
        self.assertIsNotNone(entry["deleted_at"])
        st, restored_deleted = request_json(
            f"{self.base_url}/api/feed/{extra_post['id']}/restore",
            method="POST",
        )
        self.assertEqual(st, 200)
        self.assertIsNone(restored_deleted["deleted_at"])

        # Authorization: only the owner can edit someone else's post.
        st, meera_posts = request_json(f"{self.base_url}/api/profile/meera/posts")
        self.assertEqual(st, 200)
        meera_post = meera_posts[0]
        st, forbidden = request_json(
            f"{self.base_url}/api/feed/{meera_post['id']}",
            method="PATCH",
            payload={"caption": "Hijacked"},
        )
        self.assertEqual(st, 403)
        st, forbidden_del = request_json(
            f"{self.base_url}/api/feed/{meera_post['id']}", method="DELETE"
        )
        self.assertEqual(st, 403)
if __name__ == "__main__":
    unittest.main(verbosity=2)
