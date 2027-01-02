from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timedelta, timezone
import json
import hmac
import os
from pathlib import Path
import re
import sqlite3
from typing import Dict, Iterator, List, Literal, Optional
from urllib.parse import urlparse
import uuid

from fastapi import FastAPI, File, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect
from fastapi import Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from db import USING_POSTGRES, connect_db as database_connect, init_postgres
from auth import hash_password, verify_password, normalize_phone, create_access_token, require_user, decode_access_token, get_current_user, otp_code, hash_otp, send_email_otp
from services.ws import connections, broadcast_ws, send_to_users, is_user_online
from services.notifications import create_notification
from services.ratelimit import rate_limit_middleware
from routers.health import router as health_router
from routers.sessions import router as sessions_router
from routers.social import router as social_router
from routers.calls_and_settings import router as calls_settings_router
from routers.hashtags import router as hashtags_router
from routers.search import router as search_router
from routers.community_feed import router as community_feed_router
from routers.community_v2 import router as community_v2_router

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("ONCHATT_DB_PATH", str(BASE_DIR / "onchatt.db")))
MEDIA_DIR = Path(os.environ.get("ONCHATT_MEDIA_DIR", str(BASE_DIR / "media")))
VIDEOS_DIR = MEDIA_DIR / "videos"
UPLOADS_DIR = MEDIA_DIR / "uploads"

MEDIA_DIR.mkdir(parents=True, exist_ok=True)
VIDEOS_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_IMAGE_EXTS = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
}
ALLOWED_VIDEO_EXTS = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".m4v": "video/x-m4v",
    ".3gp": "video/3gpp",
    ".mkv": "video/x-matroska",
}
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_VIDEO_BYTES = 150 * 1024 * 1024  # Up to ~5 min HD video
MAX_DB_MEDIA_BYTES = 25 * 1024 * 1024  # Persist uploads <=25MB in Postgres across Render restarts


def persist_media_blob(filename: str, content_type: str, content: bytes) -> None:
    if not filename or not content or len(content) > MAX_DB_MEDIA_BYTES:
        return
    try:
        with connect_db() as db:
            db.execute(
                """INSERT INTO media_blobs (filename, content_type, data, created_at)
                   VALUES (?,?,?,?)
                   ON CONFLICT (filename) DO NOTHING""",
                (filename, content_type or "application/octet-stream", content, utc_now_iso()),
            )
    except Exception:
        pass

VIDEO_MEME_TEMPLATES = [
    {
        "url": "/media/videos/meme_loop_1.mp4",
        "title": "Drake Choice (Video Loop)",
        "tag": "Video",
        "media_type": "video",
    },
    {
        "url": "/media/videos/meme_loop_2.mp4",
        "title": "Two Buttons Panic (Video)",
        "tag": "Video",
        "media_type": "video",
    },
    {
        "url": "/media/videos/meme_loop_3.mp4",
        "title": "UNO Draw 25 (Video)",
        "tag": "Video",
        "media_type": "video",
    },
    {
        "url": "/media/videos/meme_loop_4.mp4",
        "title": "Distracted Dev (Video)",
        "tag": "Video",
        "media_type": "video",
    },
]

IMAGE_MEME_TEMPLATES = [
    {"url": "https://i.imgflip.com/30b1gx.jpg", "title": "Drake Hotline Bling", "tag": "Image", "media_type": "image"},
    {"url": "https://i.imgflip.com/1otk96.jpg", "title": "Distracted Boyfriend", "tag": "Image", "media_type": "image"},
    {"url": "https://i.imgflip.com/26am.jpg", "title": "One Does Not Simply", "tag": "Image", "media_type": "image"},
    {"url": "https://i.imgflip.com/3lmzyx.jpg", "title": "UNO Draw 25 Cards", "tag": "Image", "media_type": "image"},
    {"url": "https://i.imgflip.com/1bhk.jpg", "title": "First World Problems", "tag": "Image", "media_type": "image"},
    {"url": "https://i.imgflip.com/1g8my4.jpg", "title": "Two Buttons", "tag": "Image", "media_type": "image"},
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def utc_minutes_ago_iso(minutes: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat()


def format_relative_time(iso_val: Optional[str]) -> str:
    if not iso_val:
        return "Just now"
    try:
        dt = datetime.fromisoformat(iso_val)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        delta_sec = max(0, int((datetime.now(timezone.utc) - dt).total_seconds()))
        if delta_sec < 45:
            return "Just now"
        if delta_sec < 3600:
            return f"{delta_sec // 60}m"
        if delta_sec < 86400:
            return f"{delta_sec // 3600}h"
        return f"{delta_sec // 86400}d"
    except ValueError:
        return "Just now"


def infer_media_type(url: Optional[str], declared: Optional[str] = None) -> str:
    if declared in ("image", "video"):
        return declared
    if url:
        lower = url.lower().split("?")[0]
        if lower.endswith((".mp4", ".webm", ".mov", ".m4v", ".3gp", ".mkv")) or "/videos/" in lower:
            return "video"
    return "image"


def is_safe_media_url(url: str) -> bool:
    trimmed = url.strip()
    if not trimmed or len(trimmed) > 2_800_000:
        return False
    if trimmed.startswith("/media/"):
        return ".." not in trimmed
    if trimmed.startswith("data:image/"):
        return True
    parsed = urlparse(trimmed)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def detect_media_ext_from_magic(header: bytes) -> Optional[str]:
    if len(header) >= 3 and header[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if len(header) >= 8 and header[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if len(header) >= 6 and header[:6] in (b"GIF87a", b"GIF89a"):
        return ".gif"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return ".webp"
    if len(header) >= 8 and header[4:8] in (b"ftyp", b"moov", b"wide", b"mdat"):
        return ".mp4"
    if len(header) >= 4 and header[:4] == b"\x1a\x45\xdf\xa3":
        return ".webm"
    return None


def verify_magic_bytes(header: bytes, ext: str) -> bool:
    if ext in (".jpg", ".jpeg"):
        return len(header) >= 3 and header[:3] == b"\xff\xd8\xff"
    if ext == ".png":
        return len(header) >= 8 and header[:8] == b"\x89PNG\r\n\x1a\n"
    if ext == ".gif":
        return len(header) >= 6 and header[:6] in (b"GIF87a", b"GIF89a")
    if ext == ".webp":
        return len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP"
    if ext in (".mp4", ".mov", ".m4v", ".3gp"):
        return len(header) >= 8 and (header[4:8] == b"ftyp" or header[4:8] == b"moov" or header[4:8] == b"wide" or header[4:8] == b"mdat")
    if ext in (".webm", ".mkv"):
        return len(header) >= 4 and header[:4] == b"\x1a\x45\xdf\xa3"
    return False


@contextmanager
def connect_db() -> Iterator[sqlite3.Connection]:
    if USING_POSTGRES:
        with database_connect() as db:
            yield db
        return

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH, timeout=10.0)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA journal_mode=WAL;")
    connection.execute("PRAGMA busy_timeout=5000;")
    connection.execute("PRAGMA foreign_keys=ON;")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def ensure_column(db: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    cols = {row["name"] for row in db.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def init_db() -> None:
    if USING_POSTGRES:
        init_postgres()
        if os.environ.get("ONCHATT_AUTO_MIGRATE", "").lower() in ("1", "true", "yes"):
            from migrate_sqlite_to_postgres import migrate
            migrate()
        return

    with connect_db() as db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS auth_accounts (
                   id INTEGER PRIMARY KEY AUTOINCREMENT,
                   user_id TEXT UNIQUE,
                   phone TEXT UNIQUE,
                   password_hash TEXT NOT NULL,
                   provider TEXT NOT NULL DEFAULT 'phone',
                   google_subject TEXT UNIQUE,
                   email TEXT UNIQUE,
                   mobile_verified INTEGER NOT NULL DEFAULT 0,
                   created_at TEXT NOT NULL,
                   updated_at TEXT NOT NULL
               )"""
        )
        ensure_column(db, "auth_accounts", "mobile_verified", "INTEGER NOT NULL DEFAULT 0")
        ensure_column(db, "auth_accounts", "provider", "TEXT NOT NULL DEFAULT 'phone'")
        ensure_column(db, "auth_accounts", "google_subject", "TEXT")
        ensure_column(db, "auth_accounts", "email", "TEXT")
        db.execute(
            """CREATE TABLE IF NOT EXISTS auth_email_otps (
                   email TEXT PRIMARY KEY,
                   phone TEXT NOT NULL,
                   name TEXT NOT NULL DEFAULT '',
                   purpose TEXT NOT NULL,
                   code_hash TEXT NOT NULL,
                   expires_at TEXT NOT NULL,
                   attempts INTEGER NOT NULL DEFAULT 0,
                   created_at TEXT NOT NULL
               )"""
        )
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                handle TEXT NOT NULL,
                status TEXT NOT NULL,
                color TEXT NOT NULL,
                avatar TEXT NOT NULL,
                unread INTEGER NOT NULL DEFAULT 0,
                bio TEXT NOT NULL DEFAULT '',
                followers_count INTEGER NOT NULL DEFAULT 0,
                role TEXT NOT NULL DEFAULT 'Member',
                verified INTEGER NOT NULL DEFAULT 0,
                specialty TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS communities (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'Open',
                description TEXT NOT NULL DEFAULT '',
                banner_color TEXT NOT NULL DEFAULT '#6258e8',
                host_id TEXT NOT NULL DEFAULT 'kalpesh',
                host_name TEXT NOT NULL DEFAULT 'Kalpesh Singh',
                host_role TEXT NOT NULL DEFAULT 'Creator',
                members_count INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS community_members (
                community_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                joined_at TEXT NOT NULL,
                PRIMARY KEY (community_id, user_id),
                FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS community_posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                community_id TEXT NOT NULL,
                author_id TEXT NOT NULL,
                author_name TEXT NOT NULL,
                author_handle TEXT NOT NULL,
                author_role TEXT NOT NULL DEFAULT 'Member',
                kind TEXT NOT NULL DEFAULT 'Update',
                text TEXT NOT NULL,
                media_url TEXT NULL,
                media_type TEXT NOT NULL DEFAULT 'image',
                likes INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS follows (
                follower_id TEXT NOT NULL,
                target_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (follower_id, target_id)
            );

            CREATE TABLE IF NOT EXISTS profiles (
                user_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                handle TEXT NOT NULL,
                bio TEXT NOT NULL,
                link TEXT NOT NULL,
                avatar TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'Creator',
                verified INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id TEXT NOT NULL,
                sender_id TEXT NOT NULL,
                text TEXT,
                meme_url TEXT,
                media_type TEXT NOT NULL DEFAULT 'image',
                reply_to_text TEXT NULL,
                reply_to_sender TEXT NULL,
                reaction TEXT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS feed_posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                author_id TEXT NOT NULL DEFAULT '',
                name TEXT NOT NULL,
                handle TEXT NOT NULL,
                time TEXT NOT NULL,
                meme_url TEXT NOT NULL,
                media_type TEXT NOT NULL DEFAULT 'image',
                caption TEXT NOT NULL,
                likes INTEGER NOT NULL DEFAULT 0,
                comments INTEGER NOT NULL DEFAULT 0,
                category TEXT NOT NULL DEFAULT 'Image',
                created_at TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS post_comments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                post_id INTEGER NOT NULL,
                parent_id INTEGER NULL,
                reply_to_author TEXT NULL,
                author TEXT NOT NULL,
                text TEXT NOT NULL,
                likes INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE,
                FOREIGN KEY (parent_id) REFERENCES post_comments(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS stories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                author_id TEXT NOT NULL,
                author_name TEXT NOT NULL,
                author_handle TEXT NOT NULL,
                author_avatar TEXT NOT NULL,
                author_color TEXT NOT NULL DEFAULT '#6258e8',
                caption TEXT NOT NULL DEFAULT '',
                media_url TEXT NULL,
                media_type TEXT NOT NULL DEFAULT 'text',
                bg_color TEXT NOT NULL DEFAULT '#6258e8',
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS story_views (
                story_id INTEGER NOT NULL,
                viewer_id TEXT NOT NULL,
                viewed_at TEXT NOT NULL,
                PRIMARY KEY (story_id, viewer_id),
                FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);
            CREATE INDEX IF NOT EXISTS idx_comments_post ON post_comments(post_id, id);
            CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
            CREATE INDEX IF NOT EXISTS idx_follows_target ON follows(target_id);
            CREATE INDEX IF NOT EXISTS idx_community_posts_comm ON community_posts(community_id, id);
            CREATE INDEX IF NOT EXISTS idx_community_members_user ON community_members(user_id);
            CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories(expires_at, id);
            """
        )

        # Safe incremental column upgrades for pre-existing DBs
        ensure_column(db, "users", "bio", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "users", "followers_count", "INTEGER NOT NULL DEFAULT 0")
        ensure_column(db, "users", "role", "TEXT NOT NULL DEFAULT 'Member'")
        ensure_column(db, "users", "verified", "INTEGER NOT NULL DEFAULT 0")
        ensure_column(db, "users", "specialty", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "users", "avatar_url", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "users", "banner_url", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "users", "public_key", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "profiles", "role", "TEXT NOT NULL DEFAULT 'Creator'")
        ensure_column(db, "profiles", "verified", "INTEGER NOT NULL DEFAULT 1")
        ensure_column(db, "profiles", "avatar_url", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "profiles", "banner_url", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "profiles", "color", "TEXT NOT NULL DEFAULT '#1D9BF0'")
        ensure_column(db, "messages", "media_type", "TEXT NOT NULL DEFAULT 'image'")
        ensure_column(db, "messages", "reply_to_text", "TEXT NULL")
        ensure_column(db, "messages", "reply_to_sender", "TEXT NULL")
        ensure_column(db, "messages", "reaction", "TEXT NULL")
        ensure_column(db, "messages", "seen", "INTEGER NOT NULL DEFAULT 0")
        ensure_column(db, "messages", "seen_at", "TEXT NULL")
        ensure_column(db, "users", "last_seen", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "feed_posts", "author_id", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "feed_posts", "media_type", "TEXT NOT NULL DEFAULT 'image'")
        ensure_column(db, "feed_posts", "category", "TEXT NOT NULL DEFAULT 'Image'")
        ensure_column(db, "feed_posts", "created_at", "TEXT NOT NULL DEFAULT ''")
        ensure_column(db, "post_comments", "parent_id", "INTEGER NULL")
        ensure_column(db, "post_comments", "reply_to_author", "TEXT NULL")
        ensure_column(db, "post_comments", "likes", "INTEGER NOT NULL DEFAULT 0")
        db.execute("CREATE INDEX IF NOT EXISTS idx_comments_parent ON post_comments(parent_id, id)")
        db.execute("CREATE INDEX IF NOT EXISTS idx_feed_author ON feed_posts(author_id, handle)")
        from migrations import run_migrations
        run_migrations(db, False)

        starter_users = [
            ("kalpesh", "Kalpesh Singh", "@kalpesh", "Online", "#1D9BF0", "KS", 0,
             "Professional meme curator | Community host & builder", 0, "Creator", 1, "Community & Memes"),
            ("aarav", "Aarav", "@aarav.exe", "Online", "#6258e8", "A", 3,
             "Debugging life one meme at a time", 184, "Creator", 1, "Tech & Memes"),
            ("maya", "Maya", "@mayamood", "Typing...", "#17181c", "M", 0,
             "Matcha, lo-fi beats & reaction gifs", 241, "Influencer", 1, "Lifestyle & Beats"),
            ("kabir", "Kabir", "@kabirrr", "2m ago", "#4f46c8", "K", 1,
             "Indie actor, table reads & late night gamer", 167, "Actor", 1, "Indie Film & Stage"),
            ("zoya", "Zoya", "@zoyaworld", "Online", "#0f766e", "Z", 0,
             "Visual storyteller, coffee & community puns", 312, "Creator", 1, "Visual Art & Humor"),
            ("rohan", "Rohan", "@rohan.jpg", "Online", "#db2777", "R", 0,
             "Trendspotter & campus pop culture host", 429, "Influencer", 1, "Campus & Trends"),
            ("naina", "Naina", "@nainachip", "5m ago", "#ea580c", "N", 0,
             "Community builder & sprint standup regular", 518, "Member", 0, "Open Community"),
            ("meera", "Meera Kapoor", "@meerakapoor", "Online", "#9333ea", "MK", 0,
             "Stage & indie film actor · Behind-the-scenes clips", 892, "Actor", 1, "Film & Theatre"),
            ("dev", "Dev Verma", "@devcreates", "Online", "#0284c7", "DV", 0,
             "Short-form director & creator lab co-host", 645, "Creator", 1, "Filmmaking & Edits"),
        ]
        db.executemany(
            """INSERT OR IGNORE INTO users
               (id,name,handle,status,color,avatar,unread,bio,followers_count,role,verified,specialty)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            starter_users,
        )
        for (
            uid, _name, _handle, _status, _color, _av, _unread,
            u_bio, u_base_followers, u_role, u_verified, u_spec,
        ) in starter_users:
            db.execute(
                """UPDATE users
                   SET bio = CASE WHEN bio = '' THEN ? ELSE bio END,
                       followers_count = CASE WHEN followers_count = 0 THEN ? ELSE followers_count END,
                       role = CASE WHEN specialty = '' AND role = 'Member' THEN ? ELSE role END,
                       verified = CASE WHEN specialty = '' AND verified = 0 THEN ? ELSE verified END,
                       specialty = CASE WHEN specialty = '' THEN ? ELSE specialty END
                   WHERE id=?""",
                (u_bio, u_base_followers, u_role, u_verified, u_spec, uid),
            )

        if db.execute("SELECT COUNT(*) FROM follows").fetchone()[0] == 0:
            starter_follows = [
                ("kalpesh", "aarav", utc_minutes_ago_iso(120)),
                ("kalpesh", "maya", utc_minutes_ago_iso(95)),
                ("kalpesh", "kabir", utc_minutes_ago_iso(70)),
                ("aarav", "kalpesh", utc_minutes_ago_iso(115)),
                ("maya", "kalpesh", utc_minutes_ago_iso(80)),
                ("zoya", "kalpesh", utc_minutes_ago_iso(35)),
                ("rohan", "kalpesh", utc_minutes_ago_iso(18)),
                ("aarav", "maya", utc_minutes_ago_iso(60)),
                ("kabir", "rohan", utc_minutes_ago_iso(45)),
            ]
            db.executemany(
                "INSERT OR IGNORE INTO follows (follower_id, target_id, created_at) VALUES (?,?,?)",
                starter_follows,
            )

        if db.execute("SELECT COUNT(*) FROM profiles").fetchone()[0] == 0:
            db.execute(
                """INSERT INTO profiles
                   (user_id,name,handle,bio,link,avatar,role,verified)
                   VALUES ('kalpesh','Kalpesh Singh','@kalpesh',
                   'Professional meme curator | Community host & builder',
                   'onchatt.app/kalpesh','KS','Creator',1)"""
            )

        if os.environ.get("ONCHATT_TESTING") == "1":
            if not db.execute(
                    "SELECT 1 FROM auth_accounts WHERE user_id=?",
                    ("kalpesh",),
            ).fetchone():
                    now = utc_now_iso()
                    db.execute(
                        "INSERT INTO auth_accounts (user_id,phone,password_hash,created_at,updated_at) "
                        "VALUES (?,?,?,?,?)",
                        ("kalpesh", "+910000000001", hash_password("TestPass123"), now, now),
                    )

        if db.execute("SELECT COUNT(*) FROM communities").fetchone()[0] == 0:
            starter_communities = [
                (
                    "creators-lab",
                    "Creators Studio Lab",
                    "Creator",
                    "Short-form hooks, camera rigs, editing breakdowns & collab pitches for creators.",
                    "#6258e8",
                    "aarav",
                    "Aarav",
                    "Creator",
                    412,
                    utc_minutes_ago_iso(360),
                ),
                (
                    "actors-loft",
                    "Indie Actors & Stage",
                    "Actor",
                    "Audition tapes, script table-reads, monologue notes & indie casting calls.",
                    "#9333ea",
                    "meera",
                    "Meera Kapoor",
                    "Actor",
                    318,
                    utc_minutes_ago_iso(300),
                ),
                (
                    "influencer-house",
                    "Influence & Culture House",
                    "Influencer",
                    "Moodboards, creator collabs, brand kits & behind-the-scenes daily moments.",
                    "#db2777",
                    "maya",
                    "Maya",
                    "Influencer",
                    529,
                    utc_minutes_ago_iso(240),
                ),
                (
                    "for-all-lounge",
                    "Open Community Lounge",
                    "Open",
                    "A welcoming hangout for fans, artists, creators, actors & everyday people.",
                    "#0f766e",
                    "kalpesh",
                    "Kalpesh Singh",
                    "Creator",
                    840,
                    utc_minutes_ago_iso(180),
                ),
            ]
            db.executemany(
                """INSERT INTO communities
                   (id,name,category,description,banner_color,host_id,host_name,host_role,members_count,created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                starter_communities,
            )
            starter_members = [
                ("creators-lab", "kalpesh", utc_minutes_ago_iso(150)),
                ("for-all-lounge", "kalpesh", utc_minutes_ago_iso(140)),
                ("creators-lab", "aarav", utc_minutes_ago_iso(350)),
                ("creators-lab", "dev", utc_minutes_ago_iso(220)),
                ("actors-loft", "meera", utc_minutes_ago_iso(295)),
                ("actors-loft", "kabir", utc_minutes_ago_iso(260)),
                ("influencer-house", "maya", utc_minutes_ago_iso(235)),
                ("influencer-house", "rohan", utc_minutes_ago_iso(190)),
                ("for-all-lounge", "naina", utc_minutes_ago_iso(110)),
            ]
            db.executemany(
                "INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?,?,?)",
                starter_members,
            )
            starter_cposts = [
                (
                    "creators-lab", "aarav", "Aarav", "@aarav.exe", "Creator", "Collab",
                    "Drop your latest 15s hook below — pairing up 2 creators for a weekend edit sprint!",
                    "https://i.imgflip.com/1bij.jpg", "image", 64, utc_minutes_ago_iso(48),
                ),
                (
                    "creators-lab", "dev", "Dev Verma", "@devcreates", "Creator", "Drop",
                    "New looped reaction pack from tonight's studio edit:",
                    "/media/videos/meme_loop_1.mp4", "video", 91, utc_minutes_ago_iso(22),
                ),
                (
                    "actors-loft", "meera", "Meera Kapoor", "@meerakapoor", "Actor", "Update",
                    "Hosting an open Sunday voice & monologue table read at 7 PM — beginners & indie actors welcome!",
                    None, "image", 118, utc_minutes_ago_iso(55),
                ),
                (
                    "actors-loft", "kabir", "Kabir", "@kabirrr", "Actor", "Collab",
                    "Looking for a cinematographer + sound designer for a 4-minute drama short.",
                    None, "image", 47, utc_minutes_ago_iso(19),
                ),
                (
                    "influencer-house", "maya", "Maya", "@mayamood", "Influencer", "Drop",
                    "Golden hour coffee + clean workflow check-in. What are you filming today?",
                    "https://i.imgflip.com/30b1gx.jpg", "image", 142, utc_minutes_ago_iso(36),
                ),
                (
                    "for-all-lounge", "naina", "Naina", "@nainachip", "Member", "Question",
                    "Favorite small creator or indie actor we should spotlight in this week's community thread?",
                    None, "image", 53, utc_minutes_ago_iso(14),
                ),
            ]
            db.executemany(
                """INSERT INTO community_posts
                   (community_id,author_id,author_name,author_handle,author_role,kind,text,media_url,media_type,likes,created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                starter_cposts,
            )

        if db.execute("SELECT COUNT(*) FROM feed_posts").fetchone()[0] == 0:
            posts = [
                ("rohan", "Rohan", "@rohan.jpg", "12m", "https://i.imgflip.com/30b1gx.jpg", "image",
                 "When the group project is due tomorrow", 284, 18, "Image", utc_minutes_ago_iso(12)),
                ("naina", "Naina", "@nainachip", "28m", "https://i.imgflip.com/26am.jpg", "image",
                 "Me pretending to understand the assignment", 612, 43, "Image", utc_minutes_ago_iso(28)),
                ("kabir", "Kabir", "@kabirrr", "1h", "https://i.imgflip.com/3lmzyx.jpg", "image",
                 "Monday has entered the chat", 441, 27, "Image", utc_minutes_ago_iso(60)),
            ]
            db.executemany(
                """INSERT INTO feed_posts
                   (author_id,name,handle,time,meme_url,media_type,caption,likes,comments,category,created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                posts,
            )

        # Ensure video meme posts exist in feed_posts (even on upgraded DBs)
        video_count = db.execute(
            "SELECT COUNT(*) FROM feed_posts WHERE media_type='video'"
        ).fetchone()[0]
        if video_count == 0:
            video_posts = [
                ("aarav", "Aarav", "@aarav.exe", "8m", "/media/videos/meme_loop_1.mp4", "video",
                 "Video loop: Choosing dark mode over going outside", 392, 24, "Video", utc_minutes_ago_iso(8)),
                ("maya", "Maya", "@mayamood", "22m", "/media/videos/meme_loop_2.mp4", "video",
                 "Video meme: Fix one bug vs create three new features", 518, 31, "Video", utc_minutes_ago_iso(22)),
                ("zoya", "Zoya", "@zoyaworld", "45m", "/media/videos/meme_loop_3.mp4", "video",
                 "Video meme: Write unit tests or draw 25 cards", 467, 19, "Video", utc_minutes_ago_iso(45)),
            ]
            db.executemany(
                """INSERT INTO feed_posts
                   (author_id,name,handle,time,meme_url,media_type,caption,likes,comments,category,created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                video_posts,
            )

        # Backfill author_id for pre-existing feed_posts rows
        handle_owner_map = {
            "@kalpesh": "kalpesh",
            "@rohan.jpg": "rohan",
            "@nainachip": "naina",
            "@kabirrr": "kabir",
            "@aarav.exe": "aarav",
            "@mayamood": "maya",
            "@zoyaworld": "zoya",
            "@meerakapoor": "meera",
            "@devcreates": "dev",
        }
        for prow in db.execute("SELECT user_id, handle FROM profiles").fetchall():
            if prow["handle"]:
                handle_owner_map[prow["handle"].strip().lower()] = prow["user_id"]
        for urow in db.execute("SELECT id, handle FROM users").fetchall():
            if urow["handle"]:
                handle_owner_map[urow["handle"].strip().lower()] = urow["id"]
        for frow in db.execute(
            "SELECT id, handle FROM feed_posts WHERE author_id IS NULL OR author_id = ''"
        ).fetchall():
            hkey = (frow["handle"] or "").strip().lower()
            derived_owner = handle_owner_map.get(hkey) or re.sub(r"[^a-z0-9_]", "", hkey.lstrip("@")) or "member"
            db.execute("UPDATE feed_posts SET author_id=? WHERE id=?", (derived_owner, frow["id"]))

        # Seed starter personal posts for Kalpesh if none exist yet
        if db.execute("SELECT COUNT(*) FROM feed_posts WHERE LOWER(author_id)='kalpesh'").fetchone()[0] == 0:
            k_prof = db.execute("SELECT name, handle FROM profiles WHERE user_id='kalpesh'").fetchone()
            k_name = k_prof["name"] if k_prof else "Kalpesh Singh"
            k_handle = k_prof["handle"] if k_prof else "@kalpesh"
            personal_seeds = [
                (
                    "kalpesh", k_name, k_handle, "18m", "/media/videos/meme_loop_4.mp4",
                    "video", "Weekend coffee + clean dark mode flow", 164, 2, "Video",
                    utc_minutes_ago_iso(18),
                ),
                (
                    "kalpesh", k_name, k_handle, "2h", "https://i.imgflip.com/1otk96.jpg",
                    "image", "When the clean build passes on the very first run", 219, 2, "Image",
                    utc_minutes_ago_iso(120),
                ),
            ]
            for row_vals in personal_seeds:
                cur_p = db.execute(
                    """INSERT INTO feed_posts
                       (author_id,name,handle,time,meme_url,media_type,caption,likes,comments,category,created_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                    row_vals,
                )
                k_pid = cur_p.lastrowid
                db.executemany(
                    "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                    [
                        (k_pid, None, None, "Aarav", "Clean drop! Sharing this to our crew 🔥", 28, utc_minutes_ago_iso(12)),
                        (k_pid, None, None, "Maya", "Too real every single week 😂", 14, utc_minutes_ago_iso(6)),
                    ],
                )

        # Ensure indie actor/creator starter posts exist so every creator profile has posts
        creator_extras = [
            (
                "meera", "Meera Kapoor", "@meerakapoor", "36m", "https://i.imgflip.com/1g8my4.jpg",
                "image", "Me trying to pick between two monologue scripts before audition", 348, 2, "Image",
                utc_minutes_ago_iso(36),
            ),
            (
                "dev", "Dev Verma", "@devcreates", "52m", "/media/videos/meme_loop_2.mp4",
                "video", "Behind the scenes editing night at Studio Lab", 275, 2, "Video",
                utc_minutes_ago_iso(52),
            ),
        ]
        for extra_row in creator_extras:
            c_uid = extra_row[0]
            if db.execute("SELECT COUNT(*) FROM feed_posts WHERE LOWER(author_id)=LOWER(?)", (c_uid,)).fetchone()[0] == 0:
                cur_e = db.execute(
                    """INSERT INTO feed_posts
                       (author_id,name,handle,time,meme_url,media_type,caption,likes,comments,category,created_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                    extra_row,
                )
                e_pid = cur_e.lastrowid
                db.executemany(
                    "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                    [
                        (e_pid, None, None, "Kalpesh Singh", "This is gold 🔥", 21, utc_minutes_ago_iso(14)),
                        (e_pid, None, None, "Kabir", "See you at table read tonight!", 11, utc_minutes_ago_iso(5)),
                    ],
                )

        # Backfill created_at for pre-existing feed_posts rows
        missing_ts_posts = db.execute(
            "SELECT id FROM feed_posts WHERE created_at IS NULL OR created_at = '' ORDER BY id ASC"
        ).fetchall()
        for idx, mrow in enumerate(missing_ts_posts):
            db.execute(
                "UPDATE feed_posts SET created_at=? WHERE id=?",
                (utc_minutes_ago_iso(10 + idx * 14), mrow["id"]),
            )

        if db.execute("SELECT COUNT(*) FROM post_comments").fetchone()[0] == 0:
            post_rows = db.execute("SELECT id, media_type FROM feed_posts ORDER BY id ASC").fetchall()
            for prow in post_rows:
                pid = prow["id"]
                if prow["media_type"] == "video":
                    c1 = db.execute(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        (pid, None, None, "Kabir", "This video loop lives rent free in my head 😂", 142, utc_minutes_ago_iso(42)),
                    ).lastrowid
                    c2 = db.execute(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        (pid, None, None, "Zoya", "Sending this straight to the group chat 🔥", 89, utc_minutes_ago_iso(27)),
                    ).lastrowid
                    db.execute(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        (pid, None, None, "Naina", "Too real every single sprint", 19, utc_minutes_ago_iso(12)),
                    )
                    db.execute(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        (pid, None, None, "Aarav", "Best video meme today 💯", 6, utc_minutes_ago_iso(2)),
                    )
                    db.executemany(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        [
                            (pid, c1, "Kabir", "Zoya", "I have watched it six times already 💀", 34, utc_minutes_ago_iso(38)),
                            (pid, c1, "Zoya", "Rohan", "The timing on the cut is perfection", 15, utc_minutes_ago_iso(16)),
                            (pid, c2, "Zoya", "Aarav", "Our standup channel needs this pinned", 22, utc_minutes_ago_iso(19)),
                        ],
                    )
                else:
                    c1 = db.execute(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        (pid, None, None, "Aarav", "Sleep is optional anyway 😭", 96, utc_minutes_ago_iso(48)),
                    ).lastrowid
                    c2 = db.execute(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        (pid, None, None, "Maya", "Why is this so accurate every single week", 54, utc_minutes_ago_iso(31)),
                    ).lastrowid
                    db.execute(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        (pid, None, None, "Kabir", "Classic meme format right here", 14, utc_minutes_ago_iso(14)),
                    )
                    db.execute(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        (pid, None, None, "Zoya", "Saving this immediately 🙌", 5, utc_minutes_ago_iso(3)),
                    )
                    db.executemany(
                        "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                        [
                            (pid, c1, "Aarav", "Maya", "2 AM slide edits hit different 😩", 28, utc_minutes_ago_iso(41)),
                            (pid, c1, "Maya", "Kabir", "Coffee inventory critically low", 11, utc_minutes_ago_iso(21)),
                            (pid, c2, "Maya", "Rohan", "Every Monday at 9:05 AM sharp", 19, utc_minutes_ago_iso(17)),
                        ],
                    )
        else:
            # Upgrade legacy seeded comments (if all had 0 likes and zero replies)
            has_threads = db.execute(
                "SELECT COUNT(*) FROM post_comments WHERE parent_id IS NOT NULL OR likes > 0"
            ).fetchone()[0]
            if has_threads == 0:
                legacy_rows = db.execute(
                    "SELECT id, post_id, author FROM post_comments ORDER BY post_id ASC, id ASC"
                ).fetchall()
                by_post: Dict[int, list] = {}
                for lrow in legacy_rows:
                    by_post.setdefault(lrow["post_id"], []).append(lrow)
                like_ladder = [118, 63, 27, 12, 4]
                age_ladder = [46, 33, 19, 9, 2]
                for pid, clist in by_post.items():
                    for idx, crow in enumerate(clist):
                        db.execute(
                            "UPDATE post_comments SET likes=?, created_at=? WHERE id=?",
                            (
                                like_ladder[idx % len(like_ladder)],
                                utc_minutes_ago_iso(age_ladder[idx % len(age_ladder)]),
                                crow["id"],
                            ),
                        )
                    if clist:
                        root = clist[0]
                        db.executemany(
                            "INSERT INTO post_comments (post_id, parent_id, reply_to_author, author, text, likes, created_at) VALUES (?,?,?,?,?,?,?)",
                            [
                                (pid, root["id"], root["author"], "Zoya", "Fr this thread summed up my week 💀", 31, utc_minutes_ago_iso(24)),
                                (pid, root["id"], "Zoya", "Rohan", "100% facts right here 🔥", 14, utc_minutes_ago_iso(7)),
                            ],
                        )

        if db.execute("SELECT COUNT(*) FROM stories").fetchone()[0] == 0:
            exp_24h = (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat()
            starter_stories = [
                (
                    "aarav", "Aarav", "@aarav.exe", "A", "#6258e8",
                    "Night coding + chai — anyone up to chat?",
                    "https://i.imgflip.com/1bij.jpg", "image", "#6258e8",
                    utc_minutes_ago_iso(25), exp_24h,
                ),
                (
                    "maya", "Maya", "@mayamood", "M", "#17181c",
                    "Morning matcha walk ☕",
                    None, "text", "#db2777",
                    utc_minutes_ago_iso(48), exp_24h,
                ),
                (
                    "kabir", "Kabir", "@kabirrr", "K", "#4f46c8",
                    "Rehearsal loop from today",
                    "/media/videos/meme_loop_1.mp4", "video", "#4f46c8",
                    utc_minutes_ago_iso(75), exp_24h,
                ),
                (
                    "zoya", "Zoya", "@zoyaworld", "Z", "#0f766e",
                    "Fresh UI drops incoming ✨",
                    None, "text", "#0f766e",
                    utc_minutes_ago_iso(110), exp_24h,
                ),
            ]
            db.executemany(
                """INSERT INTO stories
                   (author_id,author_name,author_handle,author_avatar,author_color,
                    caption,media_url,media_type,bg_color,created_at,expires_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                starter_stories,
            )


def _migrate_inline_base64_media() -> None:
    """Convert legacy data:image/... base64 blobs stored in DB URL columns into /media/uploads/... files."""
    import hashlib

    cache: dict[str, str] = {}

    def _convert(raw_val: str) -> Optional[str]:
        digest = hashlib.sha256(raw_val.encode("utf-8")).hexdigest()
        if digest in cache:
            return cache[digest]
        saved = save_base64_image(raw_val)
        if saved and saved.startswith("/media/uploads/"):
            cache[digest] = saved
            return saved
        return None

    targets = [
        ("feed_posts", "id", "meme_url"),
        ("post_media", "id", "url"),
        ("stories", "id", "media_url"),
        ("community_posts", "id", "media_url"),
        ("messages", "id", "meme_url"),
        ("users", "id", "avatar_url"),
        ("users", "id", "banner_url"),
        ("profiles", "user_id", "avatar_url"),
        ("profiles", "user_id", "banner_url"),
        ("communities", "id", "banner_url"),
    ]
    for table, pk_col, url_col in targets:
        try:
            with connect_db() as db:
                rows = db.execute(
                    f"SELECT {pk_col} AS pk, {url_col} AS val FROM {table} WHERE {url_col} LIKE 'data:image/%'"
                ).fetchall()
                for row in rows:
                    val = row["val"]
                    if not isinstance(val, str) or not val.startswith("data:image/"):
                        continue
                    new_url = _convert(val)
                    if new_url:
                        db.execute(
                            f"UPDATE {table} SET {url_col}=? WHERE {pk_col}=?",
                            (new_url, row["pk"]),
                        )
        except Exception:
            continue


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    _migrate_inline_base64_media()
    yield


app = FastAPI(title="OnChatt API", version="2.0.0", lifespan=lifespan)
app.include_router(health_router)
app.include_router(sessions_router)
app.include_router(social_router)
app.include_router(calls_settings_router)
app.include_router(hashtags_router)
app.include_router(search_router)
app.include_router(community_feed_router)
app.include_router(community_v2_router)

default_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:8081",
    "http://127.0.0.1:8081",
]
extra_origins = [
    o.strip() for o in os.environ.get("ONCHATT_CORS_ORIGINS", "").split(",") if o.strip()
]

@app.middleware("http")
async def _rate_limit(request, call_next):
    return await rate_limit_middleware(request, call_next)


@app.middleware("http")
async def _gzip_json_responses(request, call_next):
    response = await call_next(request)
    if (
        response.status_code == 200
        and "gzip" in (request.headers.get("accept-encoding") or "").lower()
        and "content-encoding" not in response.headers
        and (response.headers.get("content-type") or "").startswith("application/json")
    ):
        if hasattr(response, "body_iterator"):
            chunks = []
            async for chunk in response.body_iterator:
                chunks.append(chunk)
            raw = b"".join(chunks)
        elif hasattr(response, "body") and isinstance(response.body, (bytes, bytearray)):
            raw = bytes(response.body)
        else:
            return response
        if len(raw) >= 1024:
            import gzip
            from fastapi.responses import Response

            compressed = gzip.compress(raw, compresslevel=5)
            headers = dict(response.headers)
            headers["content-encoding"] = "gzip"
            headers["content-length"] = str(len(compressed))
            headers["vary"] = "Accept-Encoding"
            return Response(content=compressed, status_code=200, headers=headers, media_type="application/json")
        from fastapi.responses import Response

        headers = dict(response.headers)
        headers["content-length"] = str(len(raw))
        return Response(content=raw, status_code=200, headers=headers, media_type="application/json")
    return response


@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=default_origins + extra_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_MEDIA_CACHE_HEADERS = {
    "Cache-Control": "public, max-age=31536000, immutable",
}


@app.get("/media/uploads/{filename}")
def serve_uploaded_media(filename: str):
    if not filename or Path(filename).name != filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    target_path = (UPLOADS_DIR / filename).resolve()
    if UPLOADS_DIR.resolve() not in target_path.parents:
        raise HTTPException(status_code=403, detail="Forbidden")
    ext = target_path.suffix.lower()
    guessed_mime = ALLOWED_IMAGE_EXTS.get(ext) or ALLOWED_VIDEO_EXTS.get(ext) or "application/octet-stream"
    if target_path.is_file():
        return FileResponse(str(target_path), media_type=guessed_mime, headers=_MEDIA_CACHE_HEADERS)
    # Restore from persistent media_blobs table (survives Render ephemeral disk resets)
    try:
        with connect_db() as db:
            row = db.execute(
                "SELECT content_type, data FROM media_blobs WHERE filename=?",
                (filename,),
            ).fetchone()
    except Exception:
        row = None
    if not row or not row["data"]:
        raise HTTPException(status_code=404, detail="Media file not found")
    raw_bytes = bytes(row["data"])
    target_path.write_bytes(raw_bytes)
    return FileResponse(str(target_path), media_type=row["content_type"] or guessed_mime, headers=_MEDIA_CACHE_HEADERS)


app.mount("/media", StaticFiles(directory=str(MEDIA_DIR)), name="media")


class ProfileUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    handle: Optional[str] = Field(default=None, max_length=40)
    bio: str = Field(default="", max_length=240)
    link: str = Field(default="", max_length=120)
    role: Optional[Literal["Creator", "Influencer", "Actor", "Member"]] = None
    avatar_url: Optional[str] = Field(default=None, max_length=5000000)
    banner_url: Optional[str] = Field(default=None, max_length=5000000)
    color: Optional[str] = Field(default=None, max_length=24)

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Name cannot be empty")
        return trimmed


class CommunityCreate(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    category: str = Field(default="Open", min_length=1, max_length=40)
    description: str = Field(default="", max_length=500)
    banner_color: str = Field(default="#000000", max_length=24)
    banner_url: str = Field(default="", max_length=5000000)
    privacy: Literal["open", "private"] = "open"
    allow_member_posts: bool = True
    allow_comments: bool = True
    host_id: str = Field(default="kalpesh", min_length=1, max_length=80)
    host_name: str = Field(default="Kalpesh Singh", min_length=1, max_length=80)
    host_role: Literal["Creator", "Influencer", "Actor", "Member"] = "Creator"

    @field_validator("name")
    @classmethod
    def clean_comm_name(cls, v: str) -> str:
        trimmed = v.strip()
        if len(trimmed) < 2:
            raise ValueError("Community name must be at least 2 characters")
        return trimmed


class CommunityJoinUpdate(BaseModel):
    user_id: str = Field(default="kalpesh", min_length=1, max_length=80)
    joined: bool


class CommunityPostCreate(BaseModel):
    author_id: str = Field(default="kalpesh", min_length=1, max_length=80)
    author_name: str = Field(default="Kalpesh Singh", min_length=1, max_length=80)
    author_handle: str = Field(default="@kalpesh", min_length=1, max_length=40)
    author_role: Literal["Creator", "Influencer", "Actor", "Member"] = "Member"
    kind: Literal["Update", "Drop", "Collab", "Question"] = "Update"
    text: str = Field(min_length=1, max_length=1000)
    media_url: Optional[str] = None
    media_type: Literal["image", "video"] = "image"

    @field_validator("text")
    @classmethod
    def clean_post_text(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Post text cannot be empty")
        return trimmed


class MessageCreate(BaseModel):
    conversation_id: str = Field(min_length=1, max_length=80)
    sender_id: str = Field(min_length=1, max_length=80)
    text: Optional[str] = Field(default=None, max_length=2000)
    meme_url: Optional[str] = None
    media_type: Optional[Literal["image", "video"]] = None
    reply_to_text: Optional[str] = Field(default=None, max_length=200)
    reply_to_sender: Optional[str] = Field(default=None, max_length=80)
    client_id: Optional[str] = Field(default=None, max_length=100)


class MessageReact(BaseModel):
    reaction: Optional[str] = Field(default=None, max_length=12)


class MediaItemCreate(BaseModel):
    url: str = Field(min_length=1, max_length=2_800_000)
    media_type: Optional[Literal["image", "video"]] = None
    alt_text: Optional[str] = Field(default=None, max_length=500)
    width: Optional[int] = Field(default=None, ge=1)
    height: Optional[int] = Field(default=None, ge=1)
    duration: Optional[float] = Field(default=None, ge=0)


class FeedPostCreate(BaseModel):
    author_id: Optional[str] = Field(default=None, max_length=80)
    name: str = Field(min_length=1, max_length=80)
    handle: str = Field(min_length=1, max_length=40)
    meme_url: Optional[str] = Field(default=None, max_length=2_800_000)
    media_type: Literal["image", "video"] = "image"
    media_items: Optional[List[MediaItemCreate]] = Field(default=None, max_length=10)
    caption: str = Field(min_length=1, max_length=2200)
    category: str = Field(default="Image", max_length=40)
    location: Optional[str] = Field(default=None, max_length=120)
    alt_text: Optional[str] = Field(default=None, max_length=500)
    hide_like_count: bool = False
    comments_disabled: bool = False

    @field_validator("media_items")
    @classmethod
    def limit_media_items(cls, v: Optional[list]) -> Optional[list]:
        if v is not None and len(v) > 10:
            raise ValueError("A post can contain up to 10 media items")
        return v


class LikeUpdate(BaseModel):
    liked: bool


class FollowUpdate(BaseModel):
    follower_id: str = Field(default="kalpesh", min_length=1, max_length=80)
    following: bool


class StoryCreate(BaseModel):
    author_id: str = Field(default="kalpesh", min_length=1, max_length=80)
    author_name: str = Field(default="Kalpesh Singh", min_length=1, max_length=80)
    author_handle: str = Field(default="@kalpesh", min_length=1, max_length=40)
    author_avatar: str = Field(default="KS", min_length=1, max_length=8)
    author_color: str = Field(default="#6258e8", max_length=24)
    caption: str = Field(default="", max_length=280)
    media_url: Optional[str] = None
    media_type: Literal["text", "image", "video"] = "text"
    bg_color: str = Field(default="#6258e8", max_length=24)


class StoryViewUpdate(BaseModel):
    viewer_id: str = Field(default="kalpesh", min_length=1, max_length=80)


class CommentCreate(BaseModel):
    author: str = Field(default="You", min_length=1, max_length=60)
    text: str = Field(min_length=1, max_length=500)
    parent_id: Optional[int] = None
    reply_to_author: Optional[str] = Field(default=None, max_length=60)

    @field_validator("text")
    @classmethod
    def clean_text(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("Comment cannot be empty")
        return trimmed


class RegisterRequest(BaseModel):
    phone: str = Field(min_length=7, max_length=20)
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=1, max_length=80)

    @field_validator("phone")
    @classmethod
    def clean_phone(cls, v: str) -> str:
        normalized = normalize_phone(v)
        digits = normalized.lstrip("+")
        if len(digits) < 7:
            raise ValueError("A valid phone number is required")
        return normalized


class LoginRequest(BaseModel):
    phone: str = Field(min_length=7, max_length=20)
    password: str = Field(min_length=1, max_length=128)


class EmailOtpRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    phone: Optional[str] = Field(default=None, min_length=7, max_length=20)
    name: str = Field(default="", max_length=80)
    purpose: Literal["signup", "login"] = "signup"

    @field_validator("email")
    @classmethod
    def clean_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}", cleaned):
            raise ValueError("A valid email address is required")
        return cleaned


class EmailOtpVerify(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    code: str = Field(min_length=6, max_length=6)


def _parse_iso(value) -> datetime:
    if isinstance(value, datetime):
        parsed = value
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


@app.post("/api/auth/email/request")
def request_email_otp(payload: EmailOtpRequest):
    email = payload.email.strip().lower()
    phone = normalize_phone(payload.phone) if payload.phone else ""

    if payload.purpose == "signup" and not phone:
        raise HTTPException(status_code=400, detail="Mobile number is required for signup")
    if phone:
        digits = phone.lstrip("+")
        if len(digits) < 7:
            raise HTTPException(status_code=400, detail="A valid mobile number is required")

    with connect_db() as db:
        account = db.execute(
            "SELECT user_id FROM auth_accounts WHERE email=?",
            (email,),
        ).fetchone()
        if payload.purpose == "signup" and account:
            raise HTTPException(status_code=409, detail="Email is already registered")
        if payload.purpose == "login" and not account:
            raise HTTPException(status_code=404, detail="No account found for this email")

        previous = db.execute(
            "SELECT created_at FROM auth_email_otps WHERE email=?",
            (email,),
        ).fetchone()
        if previous and os.environ.get("ONCHATT_TESTING") != "1":
            try:
                previous_at = _parse_iso(previous["created_at"])
                if datetime.now(timezone.utc) - previous_at < timedelta(seconds=60):
                    raise HTTPException(status_code=429, detail="Wait 60 seconds before requesting another code")
            except ValueError:
                pass

        code = otp_code()
        now = utc_now_iso()
        expires_at = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
        db.execute("DELETE FROM auth_email_otps WHERE email=?", (email,))
        db.execute(
            """INSERT INTO auth_email_otps
               (email,phone,name,purpose,code_hash,expires_at,attempts,created_at)
               VALUES (?,?,?,?,?,?,0,?)""",
            (email, phone, payload.name.strip(), payload.purpose,
             hash_otp(code), expires_at, now),
        )

    emailed = send_email_otp(email, code)
    response = {"sent": True, "purpose": payload.purpose}
    if not emailed or os.environ.get("ONCHATT_TESTING") == "1":
        response["dev_code"] = code
    return response


@app.post("/api/auth/email/verify")
async def verify_email_otp(payload: EmailOtpVerify):
    email = payload.email.strip().lower()
    is_new_signup = False
    with connect_db() as db:
        otp_row = db.execute(
            "SELECT email,phone,name,purpose,code_hash,expires_at,attempts "
            "FROM auth_email_otps WHERE email=?",
            (email,),
        ).fetchone()
        if not otp_row:
            raise HTTPException(status_code=400, detail="Request a new verification code")
        if otp_row["attempts"] >= 5:
            db.execute("DELETE FROM auth_email_otps WHERE email=?", (email,))
            raise HTTPException(status_code=429, detail="Too many attempts. Request a new code")
        if datetime.now(timezone.utc) > _parse_iso(otp_row["expires_at"]):
            db.execute("DELETE FROM auth_email_otps WHERE email=?", (email,))
            raise HTTPException(status_code=400, detail="Verification code has expired")

        if not hmac.compare_digest(hash_otp(payload.code), otp_row["code_hash"]):
            db.execute(
                "UPDATE auth_email_otps SET attempts=? WHERE email=?",
                (int(otp_row["attempts"]) + 1, email),
            )
            raise HTTPException(status_code=401, detail="Invalid verification code")

        purpose = otp_row["purpose"]
        account = db.execute(
            "SELECT user_id FROM auth_accounts WHERE email=?",
            (email,),
        ).fetchone()

        if purpose == "signup":
            if account:
                db.execute("DELETE FROM auth_email_otps WHERE email=?", (email,))
                raise HTTPException(status_code=409, detail="Email is already registered")
            name = otp_row["name"].strip() or email.split("@")[0]
            phone = otp_row["phone"].strip()
            if phone:
                existing_phone = db.execute(
                    "SELECT user_id FROM auth_accounts WHERE phone=?",
                    (phone,),
                ).fetchone()
                if existing_phone:
                    raise HTTPException(
                        status_code=409,
                        detail="This phone number is already linked to another account.",
                    )
            user_id = f"user-{uuid.uuid4().hex[:16]}"
            handle = "@" + re.sub(r"[^a-z0-9]+", "", name.lower())[:28]
            if not handle or handle == "@":
                handle = "@onchattuser"
            now = utc_now_iso()
            db.execute(
                """INSERT INTO users
                   (id,name,handle,status,color,avatar,unread,bio,followers_count,role,verified,specialty)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (user_id, name, handle, "Online", "#1D9BF0", name[:2].upper(), 0,
                 "", 0, "Member", 0, ""),
            )
            db.execute(
                "INSERT INTO profiles (user_id,name,handle,bio,link,avatar,role,verified) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (user_id, name, handle, "", "onchatt.app/" + handle.lstrip("@"),
                 name[:2].upper(), "Member", 0),
            )
            db.execute(
                """INSERT INTO auth_accounts
                   (user_id,phone,email,password_hash,provider,mobile_verified,created_at,updated_at)
                   VALUES (?,?,?,?,?,?,?,?)""",
                (user_id, phone, email, "", "email", 0, now, now),
            )
            is_new_signup = True
        else:
            if not account:
                db.execute("DELETE FROM auth_email_otps WHERE email=?", (email,))
                raise HTTPException(status_code=404, detail="No account found for this email")
            user_id = account["user_id"]

        db.execute("DELETE FROM auth_email_otps WHERE email=?", (email,))
        user = db.execute(
            "SELECT id,name,handle,status,color,avatar,bio,followers_count,role,verified,specialty,avatar_url,banner_url "
            "FROM users WHERE id=?",
            (user_id,),
        ).fetchone()
        account_phone = db.execute(
            "SELECT phone,mobile_verified FROM auth_accounts WHERE user_id=?",
            (user_id,),
        ).fetchone()
        account_phone = dict(account_phone) if account_phone else {}

    token = create_access_token(user_id, email)
    user_data = dict(user)
    user_data["phone"] = account_phone.get("phone") or ""
    user_data["mobile_verified"] = bool(account_phone.get("mobile_verified", 0))
    if is_new_signup:
        await broadcast_ws({
            "type": "user_created",
            "user": {
                "id": user_data["id"],
                "name": user_data["name"],
                "handle": user_data["handle"],
                "status": "Online",
                "color": user_data.get("color") or "#1D9BF0",
                "avatar": user_data.get("avatar") or user_data["name"][:2].upper(),
                "avatar_url": user_data.get("avatar_url") or "",
                "banner_url": user_data.get("banner_url") or "",
                "bio": user_data.get("bio") or "",
                "role": user_data.get("role") or "Member",
                "verified": bool(user_data.get("verified")),
                "specialty": user_data.get("specialty") or "",
                "followers_count": 0,
                "following_count": 0,
                "posts_count": 0,
                "unread": 0,
                "is_following": False,
                "follows_viewer": False,
            },
        })
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user_data,
    }


@app.post("/api/auth/register", status_code=201)
async def register(payload: RegisterRequest):
    phone = normalize_phone(payload.phone)
    name = payload.name.strip()
    user_id = f"user-{uuid.uuid4().hex[:16]}"
    handle = "@" + re.sub(r"[^a-z0-9]+", "", name.lower())[:28]
    if not handle or handle == "@":
        handle = "@onchattuser"

    with connect_db() as db:
        existing = db.execute(
            "SELECT user_id FROM auth_accounts WHERE phone=?",
            (phone,),
        ).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="Phone number is already registered")

        now = utc_now_iso()
        db.execute(
            """INSERT INTO users
               (id,name,handle,status,color,avatar,unread,bio,followers_count,role,verified,specialty)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            (user_id, name, handle, "Online", "#1D9BF0", name[:2].upper(), 0,
             "", 0, "Member", 0, ""),
        )
        db.execute(
            "INSERT INTO profiles (user_id,name,handle,bio,link,avatar,role,verified) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (user_id, name, handle, "", "onchatt.app/" + handle.lstrip("@"),
             name[:2].upper(), "Member", 0),
        )
        db.execute(
            "INSERT INTO auth_accounts (user_id,phone,password_hash,created_at,updated_at) "
            "VALUES (?,?,?,?,?)",
            (user_id, phone, hash_password(payload.password), now, now),
        )

    token = create_access_token(user_id, phone)
    await broadcast_ws({
        "type": "user_created",
        "user": {
            "id": user_id,
            "name": name,
            "handle": handle,
            "status": "Online",
            "color": "#1D9BF0",
            "avatar": name[:2].upper(),
            "avatar_url": "",
            "banner_url": "",
            "bio": "",
            "role": "Member",
            "verified": False,
            "specialty": "",
            "followers_count": 0,
            "following_count": 0,
            "posts_count": 0,
            "unread": 0,
            "is_following": False,
            "follows_viewer": False,
        },
    })
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user_id,
            "name": name,
            "handle": handle,
            "phone": phone,
        },
    }


@app.post("/api/auth/login")
def login(payload: LoginRequest):
    phone = normalize_phone(payload.phone)
    with connect_db() as db:
        account = db.execute(
            "SELECT user_id,password_hash FROM auth_accounts WHERE phone=?",
            (phone,),
        ).fetchone()
        if not account or not verify_password(payload.password, account["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid phone number or password")
        user = db.execute(
            "SELECT id,name,handle,status,color,avatar,bio,followers_count,role,verified,specialty,avatar_url,banner_url "
            "FROM users WHERE id=?",
            (account["user_id"],),
        ).fetchone()

    if not user:
        raise HTTPException(status_code=401, detail="Account no longer exists")
    token = create_access_token(account["user_id"], phone)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": dict(user),
    }


@app.get("/api/auth/me")
def auth_me(current_user: dict = Depends(require_user)):
    return current_user


def format_message_time(iso_val: Optional[str]) -> str:
    if not iso_val:
        return ""
    try:
        return datetime.fromisoformat(iso_val).strftime("%I:%M %p")
    except ValueError:
        return ""


@app.get("/api/memes/catalog")
def get_meme_catalog():
    try:
        with connect_db() as db:
            vid_rows = db.execute(
                """SELECT id, author_id, name, handle, meme_url AS url, media_type, caption AS title, likes, comments
                   FROM feed_posts
                   WHERE deleted_at IS NULL AND archived_at IS NULL AND media_type='video' AND meme_url != ''
                   ORDER BY RANDOM() LIMIT 400"""
            ).fetchall()
            img_rows = db.execute(
                """SELECT id, author_id, name, handle, meme_url AS url, media_type, caption AS title, likes, comments
                   FROM feed_posts
                   WHERE deleted_at IS NULL AND archived_at IS NULL AND media_type='image' AND meme_url != ''
                   ORDER BY RANDOM() LIMIT 400"""
            ).fetchall()
        videos = [{**dict(r), "tag": "Video"} for r in vid_rows] or VIDEO_MEME_TEMPLATES
        images = [{**dict(r), "tag": "Image"} for r in img_rows] or IMAGE_MEME_TEMPLATES
    except Exception:
        videos = VIDEO_MEME_TEMPLATES
        images = IMAGE_MEME_TEMPLATES
    combined = []
    for i in range(max(len(videos), len(images))):
        if i < len(videos):
            combined.append(videos[i])
        if i < len(images):
            combined.append(images[i])
    return {
        "videos": videos,
        "images": images,
        "all": combined,
    }


@app.post("/api/media/upload", status_code=201)
async def upload_media(
    file: UploadFile = File(...),
    current_user: dict = Depends(require_user),
):
    original_name = file.filename or "upload"
    ext = Path(original_name).suffix.lower()
    content_type = (file.content_type or "").lower()

    if not ext:
        if content_type.startswith("video/"):
            ext = ".mp4"
        elif content_type.startswith("image/"):
            ext = ".png" if "png" in content_type else ".webp" if "webp" in content_type else ".jpg"

    sniff_needed = False
    if ext in ALLOWED_IMAGE_EXTS:
        media_type = "image"
        max_bytes = MAX_IMAGE_BYTES
    elif ext in ALLOWED_VIDEO_EXTS or content_type.startswith("video/"):
        media_type = "video"
        max_bytes = MAX_VIDEO_BYTES
        if ext not in ALLOWED_VIDEO_EXTS:
            ext = ".mp4"
    elif content_type in ("", "application/octet-stream", "binary/octet-stream"):
        # Defer format decision until we inspect magic bytes from the first chunk.
        media_type = "video"
        max_bytes = MAX_VIDEO_BYTES
        sniff_needed = True
    else:
        raise HTTPException(
            status_code=400,
            detail="Unsupported media format. Allowed: JPG, PNG, WEBP, GIF, MP4, WEBM, MOV, M4V, 3GP, MKV.",
        )

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_path = (UPLOADS_DIR / f".tmp_{uuid.uuid4().hex}").resolve()
    if UPLOADS_DIR.resolve() not in tmp_path.parents:
        raise HTTPException(status_code=403, detail="Invalid target path.")

    header = bytearray()
    total_size = 0
    try:
        with tmp_path.open("wb") as out_fp:
            while True:
                chunk = await file.read(1024 * 256)
                if not chunk:
                    break
                if len(header) < 64:
                    header.extend(chunk[: 64 - len(header)])
                total_size += len(chunk)
                if total_size > max_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds maximum size ({max_bytes // (1024 * 1024)} MB).",
                    )
                out_fp.write(chunk)

        if total_size == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        header_bytes = bytes(header)
        if sniff_needed:
            detected_ext = detect_media_ext_from_magic(header_bytes)
            if detected_ext in ALLOWED_IMAGE_EXTS:
                ext = detected_ext
                media_type = "image"
                if total_size > MAX_IMAGE_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds maximum size ({MAX_IMAGE_BYTES // (1024 * 1024)} MB).",
                    )
            elif detected_ext in ALLOWED_VIDEO_EXTS:
                ext = detected_ext
                media_type = "video"
            else:
                raise HTTPException(
                    status_code=400,
                    detail="Unsupported media format. Allowed: JPG, PNG, WEBP, GIF, MP4, WEBM, MOV, M4V, 3GP, MKV.",
                )
        elif not verify_magic_bytes(header_bytes, ext):
            detected_ext = detect_media_ext_from_magic(header_bytes)
            if detected_ext and (
                (media_type == "image" and detected_ext in ALLOWED_IMAGE_EXTS)
                or (media_type == "video" and detected_ext in ALLOWED_VIDEO_EXTS)
            ):
                ext = detected_ext
            elif media_type == "video" and (content_type.startswith("video/") or ext in ALLOWED_VIDEO_EXTS):
                # Allow valid mobile video containers whose header atom is past byte 64
                pass
            else:
                raise HTTPException(
                    status_code=400,
                    detail="File content does not match its declared extension.",
                )

        stored_name = f"{uuid.uuid4().hex}{ext}"
        target_path = (UPLOADS_DIR / stored_name).resolve()
        if UPLOADS_DIR.resolve() not in target_path.parents:
            raise HTTPException(status_code=403, detail="Invalid target path.")

        tmp_path.replace(target_path)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise

    mime_out = ALLOWED_IMAGE_EXTS.get(ext) or ALLOWED_VIDEO_EXTS.get(ext) or content_type or "application/octet-stream"
    if total_size <= MAX_DB_MEDIA_BYTES:
        persist_media_blob(stored_name, mime_out, target_path.read_bytes())

    thumb_url = None
    if media_type == "image":
        try:
            from PIL import Image as PILImage

            with PILImage.open(target_path) as img:
                img = img.convert("RGB")
                img.thumbnail((640, 640))
                thumb_name = f"{uuid.uuid4().hex}_thumb.jpg"
                thumb_path = UPLOADS_DIR / thumb_name
                img.save(thumb_path, "JPEG", quality=82)
                persist_media_blob(thumb_name, "image/jpeg", thumb_path.read_bytes())
            thumb_url = f"/media/uploads/{thumb_name}"
        except Exception:
            thumb_url = None

    return {
        "url": f"/media/uploads/{stored_name}",
        "thumb_url": thumb_url,
        "media_type": media_type,
        "size": total_size,
        "filename": original_name,
    }


def save_base64_image(data_uri: str) -> Optional[str]:
    if not data_uri or not isinstance(data_uri, str):
        return None
    raw_val = data_uri.strip()
    if not raw_val.startswith("data:image/"):
        return raw_val
    try:
        header, b64_part = raw_val.split(",", 1)
    except ValueError:
        return None
    import base64

    try:
        content = base64.b64decode(b64_part, validate=False)
    except Exception:
        return None
    if not content or len(content) > MAX_IMAGE_BYTES:
        return None
    detected_ext = detect_media_ext_from_magic(content[:32])
    if detected_ext not in ALLOWED_IMAGE_EXTS:
        header_low = header.lower()
        if "png" in header_low:
            detected_ext = ".png"
        elif "webp" in header_low:
            detected_ext = ".webp"
        elif "gif" in header_low:
            detected_ext = ".gif"
        else:
            detected_ext = ".jpg"
    stored_name = f"{uuid.uuid4().hex}{detected_ext}"
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    target_path = (UPLOADS_DIR / stored_name).resolve()
    if UPLOADS_DIR.resolve() not in target_path.parents:
        return None
    target_path.write_bytes(content)
    persist_media_blob(stored_name, ALLOWED_IMAGE_EXTS.get(detected_ext, "image/jpeg"), content)
    return f"/media/uploads/{stored_name}"


class Base64ImageUpload(BaseModel):
    data_uri: str = Field(min_length=20, max_length=15_000_000)
    filename: Optional[str] = Field(default="upload.jpg", max_length=120)


@app.post("/api/media/upload-base64", status_code=201)
def upload_media_base64(
    payload: Base64ImageUpload,
    current_user: dict = Depends(require_user),
):
    saved_url = save_base64_image(payload.data_uri)
    if not saved_url or not saved_url.startswith("/media/uploads/"):
        raise HTTPException(status_code=400, detail="Invalid or unsupported image data.")
    return {
        "url": saved_url,
        "media_type": "image",
        "filename": payload.filename or "upload.jpg",
    }


def _get_user_counts(db, user_id: str) -> dict:
    row = db.execute(
        "SELECT id, followers_count FROM users WHERE LOWER(id)=LOWER(?)",
        (user_id,),
    ).fetchone()
    uid = row["id"] if row else user_id
    base_followers = (row["followers_count"] or 0) if row else 0
    live_followers = db.execute(
        "SELECT COUNT(*) FROM follows WHERE LOWER(target_id)=LOWER(?)",
        (uid,),
    ).fetchone()[0]
    following_count = db.execute(
        "SELECT COUNT(*) FROM follows WHERE LOWER(follower_id)=LOWER(?)",
        (uid,),
    ).fetchone()[0]
    posts_count = db.execute(
        """SELECT COUNT(*) FROM feed_posts
           WHERE LOWER(author_id)=LOWER(?)
             AND deleted_at IS NULL
             AND archived_at IS NULL""",
        (uid,),
    ).fetchone()[0]
    return {
        "user_id": uid,
        "followers_count": base_followers + live_followers,
        "following_count": following_count,
        "posts_count": posts_count,
    }


def _is_blocked(db, a: str, b: str) -> bool:
    if not a or not b or a.lower() == b.lower():
        return False
    row = db.execute(
        """SELECT 1 FROM blocks
           WHERE (LOWER(blocker_id)=LOWER(?) AND LOWER(blocked_id)=LOWER(?))
              OR (LOWER(blocker_id)=LOWER(?) AND LOWER(blocked_id)=LOWER(?))
           LIMIT 1""",
        (a, b, b, a),
    ).fetchone()
    return row is not None


def _is_connected(db, a: str, b: str) -> bool:
    if not a or not b or a.lower() == b.lower():
        return False
    row = db.execute(
        """SELECT 1 FROM follows
           WHERE (LOWER(follower_id)=LOWER(?) AND LOWER(target_id)=LOWER(?))
              OR (LOWER(follower_id)=LOWER(?) AND LOWER(target_id)=LOWER(?))
           LIMIT 1""",
        (a, b, b, a),
    ).fetchone()
    return row is not None


def _is_blocked_by(db, blocker: str, blocked: str) -> bool:
    if not blocker or not blocked or blocker.lower() == blocked.lower():
        return False
    row = db.execute(
        """SELECT 1 FROM blocks
           WHERE LOWER(blocker_id)=LOWER(?) AND LOWER(blocked_id)=LOWER(?)
           LIMIT 1""",
        (blocker, blocked),
    ).fetchone()
    return row is not None


def _get_connected_and_blocked_sets(db, user_id: str) -> tuple[set[str], set[str]]:
    uid_low = (user_id or "").lower()
    if not uid_low:
        return set(), set()
    following_rows = db.execute(
        "SELECT LOWER(target_id) AS pid FROM follows WHERE LOWER(follower_id)=?",
        (uid_low,),
    ).fetchall()
    follower_rows = db.execute(
        "SELECT LOWER(follower_id) AS pid FROM follows WHERE LOWER(target_id)=?",
        (uid_low,),
    ).fetchall()
    blocked_rows = db.execute(
        """SELECT LOWER(blocked_id) AS pid FROM blocks WHERE LOWER(blocker_id)=?
           UNION
           SELECT LOWER(blocker_id) AS pid FROM blocks WHERE LOWER(blocked_id)=?""",
        (uid_low, uid_low),
    ).fetchall()
    connected = {r["pid"] for r in following_rows if r["pid"] and r["pid"] != uid_low} | {
        r["pid"] for r in follower_rows if r["pid"] and r["pid"] != uid_low
    }
    blocked = {r["pid"] for r in blocked_rows if r["pid"] and r["pid"] != uid_low}
    return connected, blocked


@app.get("/api/users")
def get_users(viewer_id: str = "kalpesh"):
    viewer_low = (viewer_id or "").lower()
    with connect_db() as db:
        rows = db.execute(
            """SELECT id,name,handle,status,color,avatar,unread,bio,followers_count,
                      role,verified,specialty,avatar_url,banner_url,public_key,last_seen
               FROM users
               WHERE deleted_at IS NULL
               ORDER BY rowid"""
        ).fetchall()
        following_rows = db.execute(
            "SELECT target_id FROM follows WHERE LOWER(follower_id)=LOWER(?)",
            (viewer_id,),
        ).fetchall()
        follower_rows = db.execute(
            "SELECT follower_id FROM follows WHERE LOWER(target_id)=LOWER(?)",
            (viewer_id,),
        ).fetchall()
        blocked_by_me_rows = db.execute(
            "SELECT LOWER(blocked_id) AS pid FROM blocks WHERE LOWER(blocker_id)=LOWER(?)",
            (viewer_id,),
        ).fetchall()
        blocked_me_rows = db.execute(
            "SELECT LOWER(blocker_id) AS pid FROM blocks WHERE LOWER(blocked_id)=LOWER(?)",
            (viewer_id,),
        ).fetchall()
        follow_counts_rows = db.execute(
            "SELECT target_id, COUNT(*) AS cnt FROM follows GROUP BY target_id"
        ).fetchall()
        following_counts_rows = db.execute(
            "SELECT follower_id, COUNT(*) AS cnt FROM follows GROUP BY follower_id"
        ).fetchall()
        post_counts_rows = db.execute(
            """SELECT LOWER(author_id) AS aid, COUNT(*) AS cnt
               FROM feed_posts
               WHERE author_id != '' AND deleted_at IS NULL AND archived_at IS NULL
               GROUP BY LOWER(author_id)"""
        ).fetchall()
        unread_rows = db.execute(
            """SELECT LOWER(sender_id) AS sid, COUNT(*) AS cnt
               FROM messages
               WHERE (LOWER(conversation_id) LIKE ? OR LOWER(conversation_id) LIKE ?)
                 AND LOWER(sender_id) != LOWER(?)
                 AND (seen IS NULL OR seen = 0)
               GROUP BY LOWER(sender_id)""",
            (f"{viewer_low}:%", f"%:{viewer_low}", viewer_id),
        ).fetchall()

    following_low = {str(r["target_id"]).lower() for r in following_rows if r["target_id"]}
    followers_low = {str(r["follower_id"]).lower() for r in follower_rows if r["follower_id"]}
    blocked_by_me_low = {str(r["pid"]).lower() for r in blocked_by_me_rows if r["pid"]}
    blocked_me_low = {str(r["pid"]).lower() for r in blocked_me_rows if r["pid"]}
    blocked_low = blocked_by_me_low | blocked_me_low
    connected_low = (following_low | followers_low) - blocked_low
    extra_followers = {r["target_id"]: r["cnt"] for r in follow_counts_rows}
    following_totals = {r["follower_id"]: r["cnt"] for r in following_counts_rows}
    posts_totals = {r["aid"]: r["cnt"] for r in post_counts_rows}
    unread_totals = {
        r["sid"]: r["cnt"]
        for r in unread_rows
        if r["sid"] != viewer_low and r["sid"] in connected_low
    }

    now_dt = datetime.now(timezone.utc)
    result = []
    for row in rows:
        uid = row["id"]
        uid_low = uid.lower()
        item = dict(row)
        is_online = is_user_online(uid)
        if not is_online and row["last_seen"]:
            try:
                ls_dt = datetime.fromisoformat(str(row["last_seen"]).replace("Z", "+00:00"))
                if ls_dt.tzinfo is None:
                    ls_dt = ls_dt.replace(tzinfo=timezone.utc)
                if 0 <= (now_dt - ls_dt).total_seconds() <= 120:
                    is_online = True
            except Exception:
                pass
        item["status"] = "Online" if is_online else "Offline"
        item["verified"] = bool(row["verified"])
        item["role"] = row["role"] or "Member"
        item["specialty"] = row["specialty"] or ""
        item["is_following"] = uid_low in following_low
        item["follows_viewer"] = uid_low in followers_low
        item["is_blocked"] = uid_low in blocked_low
        item["blocked_by_me"] = uid_low in blocked_by_me_low
        item["blocked_me"] = uid_low in blocked_me_low
        item["followers_count"] = (row["followers_count"] or 0) + extra_followers.get(uid, 0)
        item["following_count"] = following_totals.get(uid, 0)
        item["posts_count"] = posts_totals.get(uid_low, 0)
        item["unread"] = unread_totals.get(uid_low, 0)
        result.append(item)
    return result


@app.get("/api/users/{user_id}")
def get_user_profile(user_id: str, viewer_id: str = "kalpesh"):
    """Fetch public profile summary and social stats for any user or creator."""
    with connect_db() as db:
        row = db.execute(
            """SELECT id,name,handle,status,color,avatar,unread,bio,followers_count,
                      role,verified,specialty,avatar_url,banner_url,public_key
               FROM users WHERE LOWER(id)=LOWER(?)""",
            (user_id,),
        ).fetchone()
        if not row:
            prof = db.execute(
                "SELECT user_id AS id,name,handle,'Online' AS status,color,avatar,0 AS unread,bio,0 AS followers_count,role,verified,'' AS specialty,avatar_url,banner_url FROM profiles WHERE LOWER(user_id)=LOWER(?)",
                (user_id,),
            ).fetchone()
            row = prof
        if not row:
            raise HTTPException(status_code=404, detail="User not found")

        uid = row["id"]
        is_following = bool(
            db.execute(
                "SELECT 1 FROM follows WHERE follower_id=? AND target_id=?",
                (viewer_id, uid),
            ).fetchone()
        )
        follows_viewer = bool(
            db.execute(
                "SELECT 1 FROM follows WHERE follower_id=? AND target_id=?",
                (uid, viewer_id),
            ).fetchone()
        )
        extra_followers = db.execute(
            "SELECT COUNT(*) FROM follows WHERE target_id=?",
            (uid,),
        ).fetchone()[0]
        following_count = db.execute(
            "SELECT COUNT(*) FROM follows WHERE follower_id=?",
            (uid,),
        ).fetchone()[0]
        posts_count = db.execute(
            """SELECT COUNT(*) FROM feed_posts
               WHERE (LOWER(author_id)=LOWER(?) OR (author_id='' AND LOWER(handle)=LOWER(?)))
                 AND deleted_at IS NULL
                 AND archived_at IS NULL""",
            (uid, row["handle"]),
        ).fetchone()[0]

    item = dict(row)
    item["verified"] = bool(row["verified"])
    item["role"] = row["role"] or "Member"
    item["specialty"] = row["specialty"] or ""
    item["is_following"] = is_following
    item["follows_viewer"] = follows_viewer
    item["followers_count"] = (row["followers_count"] or 0) + extra_followers
    item["following_count"] = following_count
    item["posts_count"] = posts_count
    return item


class PublicKeyUpdate(BaseModel):
    public_key: str = Field(min_length=16, max_length=256)


@app.put("/api/users/{user_id}/public-key")
def update_public_key(
    user_id: str,
    payload: PublicKeyUpdate,
    current_user: dict = Depends(require_user),
):
    if str(current_user["id"]).lower() != user_id.lower():
        raise HTTPException(status_code=403, detail="Can only update your own public key")
    with connect_db() as db:
        db.execute(
            "UPDATE users SET public_key=? WHERE LOWER(id)=LOWER(?)",
            (payload.public_key.strip(), user_id),
        )
    return {"user_id": user_id, "public_key": payload.public_key.strip()}


@app.get("/api/follows/{user_id}")
def get_follows(user_id: str):
    with connect_db() as db:
        following_rows = db.execute(
            "SELECT target_id FROM follows WHERE follower_id=? ORDER BY created_at DESC",
            (user_id,),
        ).fetchall()
        follower_rows = db.execute(
            "SELECT follower_id FROM follows WHERE target_id=? ORDER BY created_at DESC",
            (user_id,),
        ).fetchall()
    following_ids = [r["target_id"] for r in following_rows]
    follower_ids = [r["follower_id"] for r in follower_rows]
    return {
        "user_id": user_id,
        "following_ids": following_ids,
        "follower_ids": follower_ids,
        "following_count": len(following_ids),
        "followers_count": len(follower_ids),
    }


@app.get("/api/users/{user_id}/connections")
def get_user_connections(
    user_id: str,
    kind: Literal["followers", "following", "mutuals"] = "followers",
    viewer_id: str = Query(default=""),
    limit: int = Query(default=100, ge=1, le=200),
):
    with connect_db() as db:
        if kind == "mutuals":
            if not viewer_id or viewer_id.lower() == user_id.lower():
                rows = []
            else:
                rows = db.execute(
                    """SELECT u.id, u.name, u.handle, u.status, u.color, u.avatar,
                              u.bio, u.role, u.verified, u.specialty, u.avatar_url, u.banner_url
                       FROM follows f1
                       JOIN follows f2 ON LOWER(f1.target_id) = LOWER(f2.follower_id)
                       JOIN users u ON LOWER(u.id) = LOWER(f1.target_id)
                       WHERE LOWER(f1.follower_id) = LOWER(?)
                         AND LOWER(f2.target_id) = LOWER(?)
                         AND LOWER(u.id) != LOWER(?)
                         AND LOWER(u.id) != LOWER(?)
                       ORDER BY f2.created_at DESC
                       LIMIT ?""",
                    (viewer_id, user_id, viewer_id, user_id, limit),
                ).fetchall()
        elif kind == "following":
            rows = db.execute(
                """SELECT u.id, u.name, u.handle, u.status, u.color, u.avatar,
                          u.bio, u.role, u.verified, u.specialty, u.avatar_url, u.banner_url
                   FROM follows f
                   JOIN users u ON LOWER(u.id) = LOWER(f.target_id)
                   WHERE LOWER(f.follower_id) = LOWER(?)
                   ORDER BY f.created_at DESC
                   LIMIT ?""",
                (user_id, limit),
            ).fetchall()
        else:
            rows = db.execute(
                """SELECT u.id, u.name, u.handle, u.status, u.color, u.avatar,
                          u.bio, u.role, u.verified, u.specialty, u.avatar_url, u.banner_url
                   FROM follows f
                   JOIN users u ON LOWER(u.id) = LOWER(f.follower_id)
                   WHERE LOWER(f.target_id) = LOWER(?)
                   ORDER BY f.created_at DESC
                   LIMIT ?""",
                (user_id, limit),
            ).fetchall()
    return {
        "user_id": user_id,
        "kind": kind,
        "users": [
            {
                "id": r["id"],
                "name": r["name"],
                "handle": r["handle"],
                "status": r["status"],
                "color": r["color"],
                "avatar": r["avatar"],
                "bio": r["bio"] or "",
                "role": r["role"] or "Member",
                "verified": bool(r["verified"]),
                "specialty": r["specialty"] or "",
                "avatar_url": r["avatar_url"] or "",
                "banner_url": r["banner_url"] or "",
            }
            for r in rows
        ],
    }


@app.post("/api/users/{target_id}/follow")
async def toggle_follow(
    target_id: str,
    payload: FollowUpdate,
    current_user: dict = Depends(require_user),
):
    payload.follower_id = current_user["id"]
    follower_id = payload.follower_id.strip()
    if follower_id == target_id:
        raise HTTPException(status_code=400, detail="Cannot follow yourself")

    with connect_db() as db:
        target = db.execute(
            "SELECT id, followers_count FROM users WHERE id=?",
            (target_id,),
        ).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="User not found")

        if payload.following:
            db.execute(
                "INSERT OR IGNORE INTO follows (follower_id, target_id, created_at) VALUES (?,?,?)",
                (follower_id, target_id, utc_now_iso()),
            )
        else:
            db.execute(
                "DELETE FROM follows WHERE follower_id=? AND target_id=?",
                (follower_id, target_id),
            )

        target_counts = _get_user_counts(db, target_id)
        follower_counts = _get_user_counts(db, follower_id)
        follows_back = db.execute(
            "SELECT 1 FROM follows WHERE LOWER(follower_id)=LOWER(?) AND LOWER(target_id)=LOWER(?)",
            (target_id, follower_id),
        ).fetchone() is not None

    res_payload = {
        "type": "follow_update",
        "target_id": target_id,
        "follower_id": follower_id,
        "is_following": payload.following,
        "follows_viewer": follows_back,
        "followers_count": target_counts["followers_count"],
        "following_count": follower_counts["following_count"],
        "target_following_count": target_counts["following_count"],
        "follower_followers_count": follower_counts["followers_count"],
    }
    await send_to_users([target_id, follower_id], res_payload)
    await broadcast_ws({
        "type": "counts_update",
        "users": [target_counts, follower_counts],
    })
    if payload.following:
        await create_notification(
            target_id,
            follower_id,
            "follow",
            "started following you",
            "user",
            follower_id,
        )
    return res_payload


@app.get("/api/profile/{user_id}")
def get_profile(user_id: str):
    with connect_db() as db:
        row = db.execute(
            "SELECT user_id,name,handle,bio,link,avatar,role,verified,avatar_url,banner_url,color FROM profiles WHERE user_id=?",
            (user_id,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Profile not found")
    item = dict(row)
    item["verified"] = bool(item.get("verified", 1))
    item["role"] = item.get("role") or "Creator"
    item["avatar_url"] = item.get("avatar_url") or ""
    item["banner_url"] = item.get("banner_url") or ""
    item["color"] = item.get("color") or "#1D9BF0"
    return item


@app.put("/api/profile/{user_id}")
async def update_profile(
    user_id: str,
    payload: ProfileUpdate,
    current_user: dict = Depends(require_user),
):
    if current_user["id"] != user_id:
        raise HTTPException(status_code=403, detail="Cannot edit another account's profile")
    clean_handle = payload.handle.strip() if payload.handle else None
    clean_avatar_url = payload.avatar_url.strip() if payload.avatar_url is not None else None
    clean_banner_url = payload.banner_url.strip() if payload.banner_url is not None else None
    if clean_avatar_url and clean_avatar_url.startswith("data:image/"):
        persisted_avatar = save_base64_image(clean_avatar_url)
        if not persisted_avatar:
            raise HTTPException(status_code=400, detail="Invalid profile photo image data.")
        clean_avatar_url = persisted_avatar
    if clean_banner_url and clean_banner_url.startswith("data:image/"):
        persisted_banner = save_base64_image(clean_banner_url)
        if not persisted_banner:
            raise HTTPException(status_code=400, detail="Invalid banner image data.")
        clean_banner_url = persisted_banner
    clean_color = payload.color.strip() if payload.color else None
    with connect_db() as db:
        result = db.execute(
            """UPDATE profiles
               SET name=?, handle=COALESCE(?,handle), bio=?, link=?,
                   role=COALESCE(?,role),
                   avatar_url=COALESCE(?,avatar_url),
                   banner_url=COALESCE(?,banner_url),
                   color=COALESCE(?,color)
               WHERE user_id=?""",
            (
                payload.name,
                clean_handle,
                payload.bio.strip(),
                payload.link.strip(),
                payload.role,
                clean_avatar_url,
                clean_banner_url,
                clean_color,
                user_id,
            ),
        )
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Profile not found")
        db.execute(
            """UPDATE feed_posts
               SET name=?, handle=COALESCE(?, handle)
               WHERE LOWER(author_id)=LOWER(?)""",
            (payload.name, clean_handle, user_id),
        )
        db.execute(
            """UPDATE users
               SET name=?, handle=COALESCE(?,handle), bio=?,
                   avatar_url=COALESCE(?,avatar_url),
                   banner_url=COALESCE(?,banner_url),
                   color=?,
                   role=COALESCE(?,role)
               WHERE id=?""",
            (
                payload.name,
                clean_handle,
                payload.bio.strip(),
                clean_avatar_url,
                clean_banner_url,
                clean_color or "#1D9BF0",
                payload.role,
                user_id,
            ),
        )
        row = db.execute(
            "SELECT user_id,name,handle,bio,link,avatar,role,verified,avatar_url,banner_url,color FROM profiles WHERE user_id=?",
            (user_id,),
        ).fetchone()
    item = dict(row)
    item["verified"] = bool(item.get("verified", 1))
    item["role"] = item.get("role") or "Creator"
    item["avatar_url"] = item.get("avatar_url") or ""
    item["banner_url"] = item.get("banner_url") or ""
    item["color"] = item.get("color") or "#1D9BF0"
    await broadcast_ws({
        "type": "profile_updated",
        "user": {
            "id": user_id,
            "name": item["name"],
            "handle": item["handle"],
            "bio": item["bio"],
            "link": item["link"],
            "role": item["role"],
            "verified": item["verified"],
            "avatar_url": item["avatar_url"],
            "banner_url": item["banner_url"],
            "color": item["color"],
        },
    })
    return item


@app.get("/api/profile/{user_id}/posts")
def get_profile_posts(
    user_id: str,
    limit: int = 50,
    offset: int = 0,
    media_type: Optional[str] = None,
    sort: Optional[Literal["top", "recent"]] = "recent",
):
    """Fetch only posts authored by the specified user."""
    with connect_db() as db:
        prof = db.execute(
            "SELECT user_id, handle FROM profiles WHERE LOWER(user_id)=LOWER(?)",
            (user_id,),
        ).fetchone()
        if not prof:
            prof = db.execute(
                "SELECT id AS user_id, handle FROM users WHERE LOWER(id)=LOWER(?)",
                (user_id,),
            ).fetchone()
    if not prof:
        raise HTTPException(status_code=404, detail="Profile not found")
    return query_feed_posts(
        limit=limit,
        offset=offset,
        media_type=media_type,
        sort=sort,
        author_id=prof["user_id"],
        author_handle=prof["handle"],
    )


@app.get("/api/communities")
def list_communities(viewer_id: str = "kalpesh", category: Optional[str] = None):
    with connect_db() as db:
        if category and category != "All":
            rows = db.execute(
                """SELECT id,name,category,description,banner_color,banner_url,privacy,
                          allow_member_posts,allow_comments,host_id,
                          host_name,host_role,members_count,created_at
                   FROM communities WHERE category=? ORDER BY rowid DESC""",
                (category,),
            ).fetchall()
        else:
            rows = db.execute(
                """SELECT id,name,category,description,banner_color,banner_url,privacy,
                          allow_member_posts,allow_comments,host_id,
                          host_name,host_role,members_count,created_at
                   FROM communities ORDER BY rowid DESC"""
            ).fetchall()
        joined_rows = db.execute(
            "SELECT community_id FROM community_members WHERE user_id=?",
            (viewer_id,),
        ).fetchall()
        member_counts_rows = db.execute(
            "SELECT community_id, COUNT(*) AS cnt FROM community_members GROUP BY community_id"
        ).fetchall()
        post_counts_rows = db.execute(
            "SELECT community_id, COUNT(*) AS cnt FROM community_posts GROUP BY community_id"
        ).fetchall()

    joined_set = {r["community_id"] for r in joined_rows}
    extra_members = {r["community_id"]: r["cnt"] for r in member_counts_rows}
    post_counts = {r["community_id"]: r["cnt"] for r in post_counts_rows}

    return [
        {
            **dict(r),
            "is_joined": r["id"] in joined_set,
            "members_count": (r["members_count"] or 0) + extra_members.get(r["id"], 0),
            "posts_count": post_counts.get(r["id"], 0),
        }
        for r in rows
    ]


@app.post("/api/communities", status_code=201)
async def create_community(
    payload: CommunityCreate,
    current_user: dict = Depends(require_user),
):
    slug = re.sub(r"[^a-z0-9]+", "-", payload.name.lower()).strip("-") or "community"
    community_id = f"{slug}-{uuid.uuid4().hex[:6]}"
    created_at = utc_now_iso()
    clean_color = payload.banner_color.strip() or "#000000"
    clean_banner_url = payload.banner_url.strip() if payload.banner_url else ""
    if clean_banner_url.startswith("data:image/"):
        saved_banner = save_base64_image(clean_banner_url)
        clean_banner_url = saved_banner or ""
    clean_privacy = payload.privacy if payload.privacy in ("open", "private") else "open"
    allow_posts_val = int(bool(payload.allow_member_posts))
    allow_comments_val = int(bool(payload.allow_comments))

    with connect_db() as db:
        db.execute(
            """INSERT INTO communities
               (id,name,category,description,banner_color,banner_url,privacy,
                allow_member_posts,allow_comments,host_id,host_name,host_role,members_count,created_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?)""",
            (
                community_id,
                payload.name,
                payload.category.strip(),
                payload.description.strip(),
                clean_color,
                clean_banner_url,
                clean_privacy,
                allow_posts_val,
                allow_comments_val,
                current_user["id"],
                current_user["user"]["name"],
                current_user["user"]["role"] or "Member",
                created_at,
            ),
        )
        db.execute(
            "INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?,?,?)",
            (community_id, current_user["id"], created_at),
        )

    community_obj = {
        "id": community_id,
        "name": payload.name,
        "category": payload.category.strip(),
        "description": payload.description.strip(),
        "banner_color": clean_color,
        "banner_url": clean_banner_url,
        "privacy": clean_privacy,
        "allow_member_posts": bool(allow_posts_val),
        "allow_comments": bool(allow_comments_val),
        "host_id": current_user["id"],
        "host_name": current_user["user"]["name"],
        "host_role": current_user["user"]["role"] or "Member",
        "members_count": 2,
        "posts_count": 0,
        "is_joined": True,
        "created_at": created_at,
    }
    await broadcast_ws({"type": "community_created", "community": community_obj})
    return community_obj


@app.post("/api/communities/{community_id}/join")
async def toggle_community_join(
    community_id: str,
    payload: CommunityJoinUpdate,
    current_user: dict = Depends(require_user),
):
    uid = current_user["id"]
    with connect_db() as db:
        comm = db.execute(
            "SELECT id, members_count FROM communities WHERE id=?",
            (community_id,),
        ).fetchone()
        if not comm:
            raise HTTPException(status_code=404, detail="Community not found")

        if payload.joined:
            db.execute(
                "INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?,?,?)",
                (community_id, uid, utc_now_iso()),
            )
        else:
            db.execute(
                "DELETE FROM community_members WHERE community_id=? AND user_id=?",
                (community_id, uid),
            )
        live_members = db.execute(
            "SELECT COUNT(*) FROM community_members WHERE community_id=?",
            (community_id,),
        ).fetchone()[0]

    total_members = (comm["members_count"] or 0) + live_members
    res = {
        "type": "community_join",
        "community_id": community_id,
        "user_id": uid,
        "is_joined": payload.joined,
        "members_count": total_members,
    }
    await broadcast_ws(res)
    return res


@app.get("/api/communities/{community_id}/posts")
def list_community_posts(community_id: str):
    with connect_db() as db:
        comm = db.execute("SELECT id, host_id FROM communities WHERE id=?", (community_id,)).fetchone()
        if not comm:
            raise HTTPException(status_code=404, detail="Community not found")
        rows = db.execute(
            """SELECT id,community_id,author_id,author_name,author_handle,author_role,
                      kind,text,media_url,media_type,likes,created_at
               FROM community_posts WHERE community_id=? ORDER BY id DESC""",
            (community_id,),
        ).fetchall()
    return [
        {
            "id": r["id"],
            "community_id": r["community_id"],
            "author_id": r["author_id"],
            "author_name": r["author_name"],
            "author_handle": r["author_handle"],
            "author_role": r["author_role"] or "Member",
            "kind": r["kind"] or "Update",
            "text": r["text"],
            "meme": r["media_url"],
            "media_url": r["media_url"],
            "media_type": r["media_type"] or "image",
            "likes": r["likes"] or 0,
            "created_at": r["created_at"],
            "time": format_relative_time(r["created_at"]),
        }
        for r in rows
    ]


@app.post("/api/communities/{community_id}/posts", status_code=201)
async def create_community_post(
    community_id: str,
    payload: CommunityPostCreate,
    current_user: dict = Depends(require_user),
):
    media_url = payload.media_url.strip() if payload.media_url else None
    if media_url and media_url.startswith("data:image/"):
        saved_comm_media = save_base64_image(media_url)
        if not saved_comm_media:
            raise HTTPException(status_code=400, detail="Invalid media image data")
        media_url = saved_comm_media
    if media_url and not validate_media_url(media_url):
        raise HTTPException(status_code=400, detail="Invalid media URL")
    created_at = utc_now_iso()
    resolved_type = infer_media_type(media_url, payload.media_type) if media_url else "image"

    with connect_db() as db:
        comm = db.execute("SELECT id, host_id FROM communities WHERE id=?", (community_id,)).fetchone()
        if not comm:
            raise HTTPException(status_code=404, detail="Community not found")
        is_owner = str(comm["host_id"] or "").lower() == str(current_user["id"]).lower()
        is_member = db.execute(
            "SELECT 1 FROM community_members WHERE community_id=? AND LOWER(user_id)=LOWER(?)",
            (community_id, current_user["id"]),
        ).fetchone() is not None
        if not is_owner and not is_member:
            raise HTTPException(status_code=403, detail="Join this community first to post")
        cursor = db.execute(
            """INSERT INTO community_posts
               (community_id,author_id,author_name,author_handle,author_role,kind,text,media_url,media_type,likes,created_at)
               VALUES (?,?,?,?,?,?,?,?,?,0,?)""",
            (
                community_id,
                current_user["id"],
                current_user["user"]["name"],
                current_user["user"]["handle"],
                current_user["user"]["role"] or "Member",
                payload.kind,
                payload.text,
                media_url,
                resolved_type,
                created_at,
            ),
        )
        post_id = cursor.lastrowid
        comm_posts_count = db.execute(
            "SELECT COUNT(*) FROM community_posts WHERE community_id=?",
            (community_id,),
        ).fetchone()[0]

    post_obj = {
        "id": post_id,
        "community_id": community_id,
        "author_id": current_user["id"],
        "author_name": current_user["user"]["name"],
        "author_handle": current_user["user"]["handle"],
        "author_role": current_user["user"]["role"] or "Member",
        "kind": payload.kind,
        "text": payload.text,
        "meme": media_url,
        "media_url": media_url,
        "media_type": resolved_type,
        "likes": 0,
        "created_at": created_at,
        "time": "Just now",
        "posts_count": comm_posts_count,
    }
    await broadcast_ws({
        "type": "community_post",
        "community_id": community_id,
        "post": post_obj,
        "posts_count": comm_posts_count,
    })
    return post_obj


@app.post("/api/community-posts/{post_id}/like")
async def update_community_post_like(
    post_id: int,
    payload: LikeUpdate,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute(
            "SELECT id, community_id, likes FROM community_posts WHERE id=?",
            (post_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Community post not found")
        likes = max(0, (row["likes"] or 0) + (1 if payload.liked else -1))
        db.execute("UPDATE community_posts SET likes=? WHERE id=?", (likes, post_id))
        comm_id = row["community_id"]
    await broadcast_ws({
        "type": "community_post_like",
        "post_id": post_id,
        "community_id": comm_id,
        "likes": likes,
    })
    return {"id": post_id, "community_id": comm_id, "likes": likes}


@app.get("/api/conversations/previews")
def get_conversation_previews(
    current_user: dict = Depends(require_user),
):
    uid = current_user["id"].strip()
    uid_low = uid.lower()
    with connect_db() as db:
        connected_low, blocked_low = _get_connected_and_blocked_sets(db, uid)
        blocked_by_me_rows = db.execute(
            "SELECT LOWER(blocked_id) AS pid FROM blocks WHERE LOWER(blocker_id)=LOWER(?)",
            (uid,),
        ).fetchall()
        blocked_by_me_low = {str(r["pid"]).lower() for r in blocked_by_me_rows if r["pid"]}
        rows = db.execute(
            """SELECT id,conversation_id,sender_id,text,meme_url,media_type,created_at,seen
               FROM messages
               WHERE LOWER(conversation_id) LIKE ?
               ORDER BY id DESC LIMIT 500""",
            (f"%{uid_low}%",),
        ).fetchall()
    previews: dict = {}
    seen_keys: set[str] = set()
    for row in rows:
        parts = [p.strip() for p in (row["conversation_id"] or "").split(":") if p.strip()]
        if len(parts) != 2:
            continue
        p0_low, p1_low = parts[0].lower(), parts[1].lower()
        if uid_low not in (p0_low, p1_low):
            continue
        is_saved = p0_low == uid_low and p1_low == uid_low
        peer_id = uid if is_saved else (parts[1] if p0_low == uid_low else parts[0])
        peer_low = peer_id.lower()
        if peer_low in seen_keys:
            continue
        is_blocked_by_me = peer_low in blocked_by_me_low
        # Keep saved messages, threads blocked by me, and existing threads where the peer has not blocked me.
        # Unblocking deletes follows in both directions, so requiring connected_low here would make unblocked chats vanish.
        if not is_saved and not is_blocked_by_me and peer_low in blocked_low:
            continue
        seen_keys.add(peer_low)
        previews[peer_id] = {
            "id": row["id"],
            "sender_id": row["sender_id"],
            "from": "me" if (row["sender_id"] or "").lower() == uid_low else "them",
            "text": row["text"],
            "meme": row["meme_url"],
            "media_type": infer_media_type(row["meme_url"], row["media_type"]),
            "seen": True if (is_saved or is_blocked_by_me) else bool(row["seen"]),
            "is_saved_messages": is_saved,
            "is_connected": True if is_saved else (peer_low in connected_low),
            "blocked_by_me": is_blocked_by_me,
            "time": format_message_time(row["created_at"]),
            "created_at": row["created_at"],
        }
    return previews


@app.get("/api/conversations/{conversation_id}/messages")
def get_messages(
    conversation_id: str,
    limit: int = 100,
    offset: int = 0,
    current_user: dict = Depends(require_user),
):
    uid = current_user["id"].strip()
    uid_low = uid.lower()
    participants = [p.strip() for p in conversation_id.split(":") if p.strip()]
    if len(participants) != 2 or uid_low not in (participants[0].lower(), participants[1].lower()):
        raise HTTPException(status_code=403, detail="This conversation is not assigned to the active account")
    is_saved = participants[0].lower() == uid_low and participants[1].lower() == uid_low
    peer_id = uid if is_saved else (participants[1] if participants[0].lower() == uid_low else participants[0])
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    with connect_db() as db:
        if not is_saved:
            is_blocked_by_me = _is_blocked_by(db, uid, peer_id)
            if not is_blocked_by_me:
                if _is_blocked(db, uid, peer_id):
                    raise HTTPException(status_code=403, detail="You cannot view messages with this user")
                if not _is_connected(db, uid, peer_id):
                    has_history = db.execute(
                        "SELECT 1 FROM messages WHERE LOWER(conversation_id)=LOWER(?) LIMIT 1",
                        (conversation_id.strip(),),
                    ).fetchone() is not None
                    if not has_history:
                        raise HTTPException(status_code=403, detail="You can only chat with your followers or people you follow")
        rows = db.execute(
            """SELECT id,sender_id,text,meme_url,media_type,reply_to_text,reply_to_sender,reaction,created_at,seen,seen_at
               FROM messages WHERE LOWER(conversation_id)=LOWER(?)
               ORDER BY id ASC LIMIT ? OFFSET ?""",
            (conversation_id.strip(), safe_limit, safe_offset),
        ).fetchall()
    return [
        {
            "id": row["id"],
            "from": "me" if (row["sender_id"] or "").lower() == uid_low else "them",
            "text": row["text"],
            "meme": row["meme_url"],
            "media_type": infer_media_type(row["meme_url"], row["media_type"]),
            "reply_to_text": row["reply_to_text"],
            "reply_to_sender": row["reply_to_sender"],
            "reaction": row["reaction"],
            "seen": True if is_saved else bool(row["seen"]),
            "seen_at": row["seen_at"],
            "created_at": row["created_at"],
            "time": format_message_time(row["created_at"]),
        }
        for row in rows
    ]


@app.post("/api/messages", status_code=201)
async def create_message(
    payload: MessageCreate,
    current_user: dict = Depends(require_user),
):
    uid = current_user["id"].strip()
    uid_low = uid.lower()
    payload.sender_id = uid
    conv_id = payload.conversation_id.strip()
    participants = [p.strip() for p in conv_id.split(":") if p.strip()]
    if len(participants) != 2 or uid_low not in (participants[0].lower(), participants[1].lower()):
        raise HTTPException(status_code=403, detail="Cannot post to another user's conversation")
    is_saved = participants[0].lower() == uid_low and participants[1].lower() == uid_low
    peer_id = uid if is_saved else (participants[1] if participants[0].lower() == uid_low else participants[0])
    clean_text = payload.text.strip() if payload.text else None
    clean_meme = payload.meme_url.strip() if payload.meme_url else None
    clean_reply_text = payload.reply_to_text.strip() if payload.reply_to_text else None
    clean_reply_sender = payload.reply_to_sender.strip() if payload.reply_to_sender else None

    if not clean_text and not clean_meme:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if clean_meme and clean_meme.startswith("data:image/"):
        saved_msg_media = save_base64_image(clean_meme)
        if not saved_msg_media:
            raise HTTPException(status_code=400, detail="Invalid media image data")
        clean_meme = saved_msg_media
    if clean_meme and not is_safe_media_url(clean_meme):
        raise HTTPException(status_code=400, detail="Invalid media URL")

    media_type = infer_media_type(clean_meme, payload.media_type)
    created_at = utc_now_iso()
    seen_val = 1 if is_saved else 0
    seen_at_val = created_at if is_saved else None

    with connect_db() as db:
        if not is_saved:
            if _is_blocked(db, uid, peer_id):
                raise HTTPException(status_code=403, detail="You cannot message this user")
            if not _is_connected(db, uid, peer_id):
                raise HTTPException(status_code=403, detail="You can only chat with your followers or people you follow")
        cursor = db.execute(
            """INSERT INTO messages
               (conversation_id,sender_id,text,meme_url,media_type,reply_to_text,reply_to_sender,reaction,created_at,seen,seen_at)
               VALUES (?,?,?,?,?,?,?,NULL,?,?,?)""",
            (
                f"{uid}:{uid}" if is_saved else conv_id,
                uid,
                clean_text,
                clean_meme,
                media_type,
                clean_reply_text,
                clean_reply_sender,
                created_at,
                seen_val,
                seen_at_val,
            ),
        )
        message_id = cursor.lastrowid

    message = {
        "type": "message",
        "id": message_id,
        "conversation_id": f"{uid}:{uid}" if is_saved else conv_id,
        "sender_id": uid,
        "text": clean_text,
        "meme": clean_meme,
        "media_type": media_type,
        "reply_to_text": clean_reply_text,
        "reply_to_sender": clean_reply_sender,
        "reaction": None,
        "seen": bool(is_saved),
        "is_saved_messages": is_saved,
        "time": format_message_time(created_at),
        "created_at": created_at,
        **({"client_id": payload.client_id.strip()} if payload.client_id else {}),
    }
    recipients = [uid] if is_saved else participants
    await send_to_users(recipients, message)
    return message


class MarkMessagesSeenPayload(BaseModel):
    peer_id: str = Field(..., min_length=1, max_length=120)


@app.post("/api/messages/seen")
async def mark_messages_seen(
    payload: MarkMessagesSeenPayload,
    current_user: dict = Depends(require_user),
):
    me = current_user["id"].strip()
    peer = payload.peer_id.strip()
    if peer.lower() == me.lower():
        return {"ok": True, "updated": 0}
    conv_a = f"{me}:{peer}"
    conv_b = f"{peer}:{me}"
    now_iso = utc_now_iso()
    with connect_db() as db:
        cur = db.execute(
            """UPDATE messages
               SET seen = 1, seen_at = ?
               WHERE (LOWER(conversation_id) = LOWER(?) OR LOWER(conversation_id) = LOWER(?))
                 AND LOWER(sender_id) != LOWER(?)
                 AND (seen IS NULL OR seen = 0)""",
            (now_iso, conv_a, conv_b, me),
        )
        updated_count = getattr(cur, "rowcount", 0) or 0
    if updated_count > 0:
        sorted_conv = ":".join(sorted([me, peer]))
        await send_to_users(
            [me, peer],
            {
                "type": "messages_seen",
                "conversation_id": sorted_conv,
                "reader_id": me,
                "peer_id": peer,
                "seen_at": now_iso,
            },
        )
    return {"ok": True, "updated": updated_count}


@app.post("/api/messages/{message_id}/react")
async def react_to_message(
    message_id: int,
    payload: MessageReact,
    current_user: dict = Depends(require_user),
):
    uid = current_user["id"].strip()
    uid_low = uid.lower()
    clean_reaction = payload.reaction.strip() if payload.reaction else None
    with connect_db() as db:
        row = db.execute(
            "SELECT id, conversation_id, reaction FROM messages WHERE id=?",
            (message_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Message not found")
        participants = [p.strip() for p in (row["conversation_id"] or "").split(":") if p.strip()]
        if len(participants) != 2 or uid_low not in (participants[0].lower(), participants[1].lower()):
            raise HTTPException(status_code=403, detail="Cannot react in another user's conversation")
        next_reaction = None if row["reaction"] == clean_reaction else clean_reaction
        db.execute("UPDATE messages SET reaction=? WHERE id=?", (next_reaction, message_id))
        conv_id = row["conversation_id"]
    res = {
        "type": "message_react",
        "id": message_id,
        "conversation_id": conv_id,
        "reaction": next_reaction,
    }
    await send_to_users(participants, res)
    if next_reaction:
        for rid in participants:
            if rid and rid.lower() != uid_low:
                await create_notification(
                    rid,
                    uid,
                    "reaction",
                    f"reacted {next_reaction} to your message",
                    "chat",
                    uid,
                )
    return res


def _parse_iso_utc(raw_val: Optional[str], end_of_day: bool = False) -> Optional[datetime]:
    if not raw_val:
        return None
    s = str(raw_val).strip()
    if not s:
        return None
    try:
        # Date-only string (YYYY-MM-DD)
        if len(s) == 10 and s[4] == "-" and s[7] == "-":
            dt = datetime.strptime(s, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            if end_of_day:
                return dt.replace(hour=23, minute=59, second=59, microsecond=999999)
            return dt
        norm = s.replace(" ", "T").replace("Z", "+00:00")
        dt = datetime.fromisoformat(norm)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


class DeleteMessagesPayload(BaseModel):
    mode: Literal["1h", "24h", "7d", "30d", "all", "custom", "selected"]
    from_iso: Optional[str] = None
    to_iso: Optional[str] = None
    message_ids: Optional[List[int]] = None


@app.delete("/api/messages/{message_id}")
async def delete_single_message(
    message_id: int,
    current_user: dict = Depends(require_user),
):
    uid = current_user["id"].strip()
    uid_low = uid.lower()
    with connect_db() as db:
        row = db.execute(
            "SELECT id, conversation_id, sender_id FROM messages WHERE id=?",
            (message_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Message not found")
        conv_id = (row["conversation_id"] or "").strip()
        participants = [p.strip() for p in conv_id.split(":") if p.strip()]
        if len(participants) != 2 or uid_low not in (participants[0].lower(), participants[1].lower()):
            raise HTTPException(status_code=403, detail="Cannot delete messages in another user's conversation")
        db.execute("DELETE FROM messages WHERE id=?", (message_id,))
    is_saved = participants[0].lower() == uid_low and participants[1].lower() == uid_low
    recipients = [uid] if is_saved else participants
    res = {
        "type": "messages_deleted",
        "conversation_id": conv_id,
        "ids": [message_id],
        "deleted_by": uid,
    }
    await send_to_users(recipients, res)
    return {"ok": True, "deleted_count": 1, "ids": [message_id]}


@app.post("/api/conversations/{conversation_id}/messages/delete")
async def delete_conversation_messages(
    conversation_id: str,
    payload: DeleteMessagesPayload,
    current_user: dict = Depends(require_user),
):
    uid = current_user["id"].strip()
    uid_low = uid.lower()
    conv_id = conversation_id.strip()
    participants = [p.strip() for p in conv_id.split(":") if p.strip()]
    if len(participants) != 2 or uid_low not in (participants[0].lower(), participants[1].lower()):
        raise HTTPException(status_code=403, detail="Cannot delete messages in another user's conversation")
    is_saved = participants[0].lower() == uid_low and participants[1].lower() == uid_low
    now_utc = datetime.now(timezone.utc)

    mode = payload.mode
    from_dt: Optional[datetime] = None
    to_dt: Optional[datetime] = None
    selected_set: set[int] = set()

    if mode == "1h":
        from_dt = now_utc - timedelta(hours=1)
    elif mode == "24h":
        from_dt = now_utc - timedelta(hours=24)
    elif mode == "7d":
        from_dt = now_utc - timedelta(days=7)
    elif mode == "30d":
        from_dt = now_utc - timedelta(days=30)
    elif mode == "custom":
        from_dt = _parse_iso_utc(payload.from_iso, end_of_day=False)
        to_dt = _parse_iso_utc(payload.to_iso, end_of_day=True)
        if from_dt is None and to_dt is None:
            raise HTTPException(status_code=400, detail="Select a valid start or end date")
        if from_dt and to_dt and from_dt > to_dt:
            raise HTTPException(status_code=400, detail="Start date must be before end date")
    elif mode == "selected":
        selected_set = {int(mid) for mid in (payload.message_ids or []) if isinstance(mid, int) and mid > 0}
        if not selected_set:
            raise HTTPException(status_code=400, detail="No messages selected")

    with connect_db() as db:
        rows = db.execute(
            "SELECT id, created_at FROM messages WHERE LOWER(conversation_id)=LOWER(?)",
            (conv_id,),
        ).fetchall()
        deleted_ids: list[int] = []
        for r in rows:
            mid = int(r["id"])
            if mode == "all":
                deleted_ids.append(mid)
            elif mode == "selected":
                if mid in selected_set:
                    deleted_ids.append(mid)
            else:
                msg_dt = _parse_iso_utc(r["created_at"])
                if msg_dt is None:
                    continue
                if from_dt and msg_dt < from_dt:
                    continue
                if to_dt and msg_dt > to_dt:
                    continue
                deleted_ids.append(mid)
        for i in range(0, len(deleted_ids), 200):
            chunk = deleted_ids[i : i + 200]
            placeholders = ",".join(["?"] * len(chunk))
            db.execute(f"DELETE FROM messages WHERE id IN ({placeholders})", chunk)

    if deleted_ids:
        recipients = [uid] if is_saved else participants
        await send_to_users(
            recipients,
            {
                "type": "messages_deleted",
                "conversation_id": conv_id,
                "ids": deleted_ids,
                "deleted_by": uid,
            },
        )
    return {"ok": True, "deleted_count": len(deleted_ids), "ids": deleted_ids}


def query_feed_posts(
    limit: int = 20,
    offset: int = 0,
    media_type: Optional[str] = None,
    sort: Optional[Literal["top", "recent"]] = None,
    author_id: Optional[str] = None,
    author_handle: Optional[str] = None,
    mode: Optional[str] = None,
    viewer_id: Optional[str] = None,
    before_id: Optional[int] = None,
    include_archived: bool = False,
    include_deleted: bool = False,
) -> list:
    """Query community, following, video, or author-scoped feed posts together with comments."""
    limit = max(1, min(limit, 800))
    offset = max(0, offset)
    order_sql = "ORDER BY fp.id DESC"
    if sort == "top":
        order_sql = "ORDER BY fp.likes DESC, fp.id DESC"
    elif sort == "recent":
        order_sql = "ORDER BY fp.created_at DESC, fp.id DESC"

    conditions = []
    params = []
    if not include_deleted:
        conditions.append("fp.deleted_at IS NULL")
    if not include_archived:
        conditions.append("fp.archived_at IS NULL")
    if mode == "video":
        conditions.append("fp.media_type='video'")
    elif media_type in ("image", "video"):
        conditions.append("fp.media_type=?")
        params.append(media_type)
    if mode == "following" and viewer_id:
        conditions.append(
            "LOWER(fp.author_id) IN (SELECT LOWER(target_id) FROM follows WHERE LOWER(follower_id)=LOWER(?))"
        )
        params.append(viewer_id.strip())
    if before_id is not None and before_id > 0:
        conditions.append("fp.id < ?")
        params.append(before_id)
    if viewer_id:
        conditions.append(
            "NOT EXISTS (SELECT 1 FROM reports r WHERE r.entity_type='post' AND r.entity_id = CAST(fp.id AS TEXT) AND LOWER(r.reporter_id) = LOWER(?))"
        )
        params.append(viewer_id.strip())
    if author_id and author_handle:
        conditions.append("(LOWER(fp.author_id)=LOWER(?) OR (fp.author_id='' AND LOWER(fp.handle)=LOWER(?)))")
        params.extend([author_id.strip(), author_handle.strip()])
    elif author_id:
        conditions.append("LOWER(fp.author_id)=LOWER(?)")
        params.append(author_id.strip())
    elif author_handle:
        conditions.append("LOWER(fp.handle)=LOWER(?)")
        params.append(author_handle.strip())

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.extend([limit, offset])

    with connect_db() as db:
        rows = db.execute(
            f"""SELECT fp.id,fp.author_id,
                       COALESCE(NULLIF(u.name,''), fp.name) AS name,
                       COALESCE(NULLIF(u.handle,''), fp.handle) AS handle,
                       COALESCE(u.avatar_url, '') AS avatar_url,
                       COALESCE(NULLIF(u.color,''), '#1D9BF0') AS author_color,
                       COALESCE(u.verified, 0) AS author_verified,
                       fp.time,fp.meme_url,fp.media_type,fp.caption,fp.likes,fp.comments,fp.category,fp.created_at,
                       fp.location,fp.alt_text,fp.edited_at,fp.archived_at,fp.deleted_at,fp.pinned_at,fp.hide_like_count,fp.comments_disabled
                FROM feed_posts fp
                LEFT JOIN users u ON LOWER(u.id)=LOWER(fp.author_id)
                {where_sql}
                {order_sql} LIMIT ? OFFSET ?""",
            params,
        ).fetchall()

        post_ids = [row["id"] for row in rows]
        media_by_post: Dict[int, list] = {pid: [] for pid in post_ids}
        if post_ids:
            media_placeholders = ",".join("?" for _ in post_ids)
            media_rows = db.execute(
                f"""SELECT id,post_id,media_type,url,thumb_url,position,width,height,duration,alt_text
                    FROM post_media
                    WHERE post_id IN ({media_placeholders})
                    ORDER BY position ASC, id ASC""",
                post_ids,
            ).fetchall()
            for mrow in media_rows:
                media_by_post.setdefault(mrow["post_id"], []).append(dict(mrow))

        comments_by_post: Dict[int, list] = {pid: [] for pid in post_ids}
        if post_ids:
            placeholders = ",".join("?" for _ in post_ids)
            comment_rows = db.execute(
                f"""SELECT id,post_id,parent_id,reply_to_author,author,text,likes,created_at
                    FROM post_comments
                    WHERE post_id IN ({placeholders})
                    ORDER BY likes DESC, created_at DESC, id DESC""",
                post_ids,
            ).fetchall()
            for crow in comment_rows:
                comments_by_post[crow["post_id"]].append(crow)

    return [
        _serialize_post_row(row, media_by_post.get(row["id"], []), comments_by_post.get(row["id"], []))
        for row in rows
    ]


@app.get("/api/feed")
def get_feed(
    limit: int = 20,
    offset: int = 0,
    media_type: Optional[str] = None,
    sort: Optional[Literal["top", "recent"]] = None,
    author_id: Optional[str] = None,
    author_handle: Optional[str] = None,
    mode: Optional[Literal["all", "following", "video"]] = None,
    viewer_id: Optional[str] = None,
    before_id: Optional[int] = None,
    current_user: Optional[dict] = Depends(get_current_user),
):
    resolved_viewer = (current_user["id"] if current_user else None) or viewer_id
    return query_feed_posts(
        limit=limit,
        offset=offset,
        media_type=media_type,
        sort=sort,
        author_id=author_id,
        author_handle=author_handle,
        mode=mode,
        viewer_id=resolved_viewer,
        before_id=before_id,
    )


def _post_media_rows(db: sqlite3.Connection, post_id: int) -> list:
    rows = db.execute(
        """SELECT id,post_id,media_type,url,thumb_url,position,width,height,duration,alt_text
           FROM post_media WHERE post_id=? ORDER BY position ASC, id ASC""",
        (post_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def _ensure_media_items(
    db: sqlite3.Connection,
    post_id: int,
    items: Optional[list],
    fallback_url: Optional[str] = None,
    fallback_type: Optional[str] = None,
) -> list:
    rows = _post_media_rows(db, post_id)
    if not rows and fallback_url:
        rows = [
            {
                "id": None,
                "post_id": post_id,
                "media_type": infer_media_type(fallback_url, fallback_type),
                "url": fallback_url,
                "thumb_url": None,
                "position": 0,
                "width": None,
                "height": None,
                "duration": None,
                "alt_text": None,
            }
        ]
    if not rows and items:
        for idx, item in enumerate(items[:10]):
            url = str(item.get("url") or "").strip()
            if not url or not is_safe_media_url(url):
                continue
            db.execute(
                """INSERT INTO post_media
                   (post_id,media_type,url,thumb_url,position,width,height,duration,alt_text)
                   VALUES (?,?,?,?,?,?,?,?,?)""",
                (
                    post_id,
                    item.get("media_type") or infer_media_type(url),
                    url,
                    item.get("thumb_url"),
                    idx,
                    item.get("width"),
                    item.get("height"),
                    item.get("duration"),
                    item.get("alt_text"),
                ),
            )
        rows = _post_media_rows(db, post_id)
    if not rows and fallback_url:
        rows = [
            {
                "id": None,
                "post_id": post_id,
                "media_type": infer_media_type(fallback_url, fallback_type),
                "url": fallback_url,
                "thumb_url": None,
                "position": 0,
                "width": None,
                "height": None,
                "duration": None,
                "alt_text": None,
            }
        ]
    return rows


def _serialize_post_row(
    row: sqlite3.Row,
    media_rows: list,
    comment_rows: list,
) -> dict:
    media = [
        {
            "id": r["id"],
            "url": r["url"],
            "thumb_url": r["thumb_url"],
            "media_type": r["media_type"],
            "position": r["position"],
            "width": r["width"],
            "height": r["height"],
            "duration": r["duration"],
            "alt_text": r["alt_text"],
        }
        for r in media_rows
    ]
    if not media and row["meme_url"]:
        media = [
            {
                "id": None,
                "url": row["meme_url"],
                "thumb_url": None,
                "media_type": infer_media_type(row["meme_url"], row["media_type"]),
                "position": 0,
                "width": None,
                "height": None,
                "duration": None,
                "alt_text": None,
            }
        ]
    comments = [
        {
            "id": c["id"],
            "post_id": c["post_id"],
            "parent_id": c["parent_id"],
            "reply_to_author": c["reply_to_author"],
            "author": c["author"],
            "text": c["text"],
            "likes": c["likes"] or 0,
            "created_at": c["created_at"],
            "time": format_relative_time(c["created_at"]),
        }
        for c in comment_rows
    ]
    hide_like = bool(row["hide_like_count"]) if "hide_like_count" in row.keys() else False
    return {
        "id": row["id"],
        "author_id": row["author_id"]
        or re.sub(r"[^a-z0-9_]", "", (row["handle"] or "").lstrip("@").lower()),
        "name": row["name"],
        "handle": row["handle"],
        "avatar_url": row["avatar_url"] if "avatar_url" in row.keys() and row["avatar_url"] else "",
        "author_color": row["author_color"] if "author_color" in row.keys() and row["author_color"] else "#1D9BF0",
        "author_verified": bool(row["author_verified"]) if "author_verified" in row.keys() else False,
        "time": row["time"],
        "created_at": row["created_at"] or utc_now_iso(),
        "meme": media[0]["url"] if media else row["meme_url"],
        "media_type": media[0]["media_type"] if media else infer_media_type(row["meme_url"], row["media_type"]),
        "caption": row["caption"],
        "likes": 0 if hide_like else (row["likes"] or 0),
        "comments": row["comments"] or 0,
        "category": row["category"] or "Image",
        "location": row["location"] if "location" in row.keys() else None,
        "alt_text": row["alt_text"] if "alt_text" in row.keys() else None,
        "edited_at": row["edited_at"] if "edited_at" in row.keys() else None,
        "archived_at": row["archived_at"] if "archived_at" in row.keys() else None,
        "deleted_at": row["deleted_at"] if "deleted_at" in row.keys() else None,
        "pinned_at": row["pinned_at"] if "pinned_at" in row.keys() else None,
        "hide_like_count": hide_like,
        "comments_disabled": bool(row["comments_disabled"]) if "comments_disabled" in row.keys() else False,
        "is_edited": bool(row["edited_at"]) if "edited_at" in row.keys() else False,
        "media_items": media,
        "sampleComments": comments,
    }


def _load_post_with_media(db: sqlite3.Connection, post_id: int) -> Optional[dict]:
    row = db.execute(
        """SELECT fp.id,fp.author_id,
                  COALESCE(NULLIF(u.name,''), fp.name) AS name,
                  COALESCE(NULLIF(u.handle,''), fp.handle) AS handle,
                  COALESCE(u.avatar_url, '') AS avatar_url,
                  COALESCE(NULLIF(u.color,''), '#1D9BF0') AS author_color,
                  COALESCE(u.verified, 0) AS author_verified,
                  fp.time,fp.meme_url,fp.media_type,fp.caption,fp.likes,fp.comments,
                  fp.category,fp.created_at,fp.location,fp.alt_text,fp.edited_at,fp.archived_at,fp.deleted_at,fp.pinned_at,
                  fp.hide_like_count,fp.comments_disabled
           FROM feed_posts fp
           LEFT JOIN users u ON LOWER(u.id)=LOWER(fp.author_id)
           WHERE fp.id=?""",
        (post_id,),
    ).fetchone()
    if not row:
        return None
    media_rows = _post_media_rows(db, post_id)
    comment_rows = db.execute(
        """SELECT id,post_id,parent_id,reply_to_author,author,text,likes,created_at
           FROM post_comments WHERE post_id=? ORDER BY likes DESC, created_at DESC, id DESC""",
        (post_id,),
    ).fetchall()
    return _serialize_post_row(row, media_rows, comment_rows)


def _clean_media_items(
    items: Optional[list],
    fallback_url: Optional[str] = None,
    fallback_type: Optional[str] = None,
) -> list:
    cleaned = []
    source = items or []
    if not source and fallback_url:
        source = [{"url": fallback_url, "media_type": fallback_type}]
    for idx, item in enumerate(source[:10]):
        url = str(item.get("url") or "").strip()
        if url.startswith("data:image/"):
            saved_url = save_base64_image(url)
            if not saved_url:
                raise HTTPException(status_code=400, detail=f"Invalid media image data at position {idx}")
            url = saved_url
        if not url or not is_safe_media_url(url):
            raise HTTPException(status_code=400, detail=f"Invalid media URL at position {idx}")
        thumb_url = item.get("thumb_url")
        if isinstance(thumb_url, str) and thumb_url.strip().startswith("data:image/"):
            thumb_url = save_base64_image(thumb_url.strip()) or None
        cleaned.append(
            {
                "url": url,
                "media_type": item.get("media_type") or infer_media_type(url),
                "alt_text": item.get("alt_text"),
                "width": item.get("width"),
                "height": item.get("height"),
                "duration": item.get("duration"),
                "thumb_url": thumb_url,
            }
        )
    if not cleaned:
        raise HTTPException(status_code=400, detail="A post needs at least one media item")
    return cleaned


@app.get("/api/feed/cursor")
def get_feed_cursor(
    mode: Optional[str] = None,
    media_type: Optional[str] = None,
    author_id: Optional[str] = None,
    sort: str = "recent",
    limit: int = 20,
    cursor: Optional[int] = None,
):
    rows = query_feed_posts(
        limit=max(1, min(limit, 100)),
        offset=0,
        sort=sort,
        mode=mode,
        media_type=media_type,
        author_id=author_id,
        before_id=cursor,
    )
    next_cursor = rows[-1]["id"] if rows else None
    return {
        "items": rows,
        "next_cursor": next_cursor,
        "has_more": next_cursor is not None,
    }


@app.get("/api/feed/{post_id}")
def get_single_feed_post(
    post_id: int,
    current_user: Optional[dict] = Depends(get_current_user),
):
    with connect_db() as db:
        post = _load_post_with_media(db, post_id)
    if not post or post.get("deleted_at") or post.get("archived_at"):
        raise HTTPException(status_code=404, detail="Post not found")
    return post


@app.post("/api/feed", status_code=201)
async def create_feed_post(
    payload: FeedPostCreate,
    current_user: dict = Depends(require_user),
):
    author_id = current_user["id"]
    user = current_user["user"]
    media = _clean_media_items(
        [item.model_dump() for item in payload.media_items] if payload.media_items else None,
        payload.meme_url,
        payload.media_type,
    )
    clean_handle = (user.get("handle") or "").strip() or "@kalpesh"
    clean_name = (user.get("name") or "").strip() or "Kalpesh Singh"
    resolved_type = media[0]["media_type"]
    clean_category = payload.category.strip() or ("Video" if resolved_type == "video" else "Image")
    created_at = utc_now_iso()
    with connect_db() as db:
        cursor = db.execute(
            """INSERT INTO feed_posts
               (author_id,name,handle,time,meme_url,media_type,caption,likes,comments,category,created_at,
                location,alt_text,edited_at,archived_at,deleted_at,pinned_at,hide_like_count,comments_disabled)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                author_id,
                clean_name,
                clean_handle,
                "Just now",
                media[0]["url"],
                resolved_type,
                payload.caption.strip(),
                0,
                0,
                clean_category,
                created_at,
                (payload.location or "").strip() or None,
                (payload.alt_text or "").strip() or None,
                None,
                None,
                None,
                None,
                1 if payload.hide_like_count else 0,
                1 if payload.comments_disabled else 0,
            ),
        )
        new_id = cursor.lastrowid
        for idx, item in enumerate(media):
            db.execute(
                """INSERT INTO post_media
                   (post_id,media_type,url,thumb_url,position,width,height,duration,alt_text)
                   VALUES (?,?,?,?,?,?,?,?,?)""",
                (
                    new_id,
                    item["media_type"],
                    item["url"],
                    item.get("thumb_url"),
                    idx,
                    item.get("width"),
                    item.get("height"),
                    item.get("duration"),
                    item.get("alt_text"),
                ),
            )
        created_post = _load_post_with_media(db, new_id)
        author_counts = _get_user_counts(db, current_user["id"])
    await broadcast_ws({"type": "feed_post_created", "post": created_post})
    await broadcast_ws({"type": "counts_update", "users": [author_counts]})
    return created_post


class FeedPostUpdate(BaseModel):
    caption: Optional[str] = Field(default=None, min_length=1, max_length=2200)
    category: Optional[str] = Field(default=None, max_length=40)
    location: Optional[str] = Field(default=None, max_length=120)
    alt_text: Optional[str] = Field(default=None, max_length=500)
    hide_like_count: Optional[bool] = None
    comments_disabled: Optional[bool] = None
    pinned: Optional[bool] = None
    media_items: Optional[List[MediaItemCreate]] = Field(default=None, max_length=10)


@app.patch("/api/feed/{post_id}")
async def update_feed_post(
    post_id: int,
    payload: FeedPostUpdate,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute(
            """SELECT id,author_id,category,caption,deleted_at,archived_at,pinned_at
               FROM feed_posts WHERE id=?""",
            (post_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Post not found")
        if row["deleted_at"]:
            raise HTTPException(status_code=404, detail="Post not found")
        if row["archived_at"]:
            raise HTTPException(status_code=403, detail="Archived posts can be restored before editing")
        if str(row["author_id"]).lower() != str(current_user["id"]).lower():
            raise HTTPException(status_code=403, detail="You can only edit your own posts")

        sets = []
        values = []
        clean_caption = payload.caption.strip() if payload.caption is not None else None
        if clean_caption is not None:
            if not clean_caption:
                raise HTTPException(status_code=400, detail="Caption cannot be empty")
            sets.append("caption=?")
            values.append(clean_caption)
            if clean_caption != row["caption"]:
                sets.append("edited_at=?")
                values.append(utc_now_iso())
        if payload.category is not None:
            sets.append("category=?")
            values.append(payload.category.strip() or row["category"])
        if payload.location is not None:
            sets.append("location=?")
            values.append(payload.location.strip() or None)
        if payload.alt_text is not None:
            sets.append("alt_text=?")
            values.append(payload.alt_text.strip() or None)
        if payload.hide_like_count is not None:
            sets.append("hide_like_count=?")
            values.append(1 if payload.hide_like_count else 0)
        if payload.comments_disabled is not None:
            sets.append("comments_disabled=?")
            values.append(1 if payload.comments_disabled else 0)
        if payload.pinned is not None:
            if payload.pinned:
                pinned_count = db.execute(
                    """SELECT COUNT(*) AS cnt FROM feed_posts
                       WHERE author_id=? AND pinned_at IS NOT NULL AND id<>?
                         AND deleted_at IS NULL AND archived_at IS NULL""",
                    (current_user["id"], post_id),
                ).fetchone()["cnt"]
                if pinned_count >= 3:
                    raise HTTPException(status_code=400, detail="You can pin at most 3 posts")
                sets.append("pinned_at=?")
                values.append(utc_now_iso())
            else:
                sets.append("pinned_at=NULL")
        if payload.media_items is not None:
            media = _clean_media_items(
                [item.model_dump() for item in payload.media_items],
                None,
                None,
            )
            db.execute("DELETE FROM post_media WHERE post_id=?", (post_id,))
            for idx, item in enumerate(media):
                db.execute(
                    """INSERT INTO post_media
                       (post_id,media_type,url,thumb_url,position,width,height,duration,alt_text)
                       VALUES (?,?,?,?,?,?,?,?,?)""",
                    (
                        post_id,
                        item["media_type"],
                        item["url"],
                        item.get("thumb_url"),
                        idx,
                        item.get("width"),
                        item.get("height"),
                        item.get("duration"),
                        item.get("alt_text"),
                    ),
                )
            sets.append("meme_url=?")
            values.append(media[0]["url"])
            sets.append("media_type=?")
            values.append(media[0]["media_type"])

        if not sets:
            updated = _load_post_with_media(db, post_id)
        else:
            values.append(post_id)
            db.execute(f"UPDATE feed_posts SET {', '.join(sets)} WHERE id=?", values)
            updated = _load_post_with_media(db, post_id)
    await broadcast_ws({"type": "feed_post_updated", "post": updated})
    return updated


@app.post("/api/feed/{post_id}/archive")
async def archive_feed_post(
    post_id: int,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute(
            "SELECT id,author_id,deleted_at FROM feed_posts WHERE id=?", (post_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Post not found")
        if row["deleted_at"]:
            raise HTTPException(status_code=400, detail="Deleted posts cannot be archived")
        if str(row["author_id"]).lower() != str(current_user["id"]).lower():
            raise HTTPException(status_code=403, detail="You can only archive your own posts")
        db.execute("UPDATE feed_posts SET archived_at=? WHERE id=?", (utc_now_iso(), post_id))
        updated = _load_post_with_media(db, post_id)
        author_counts = _get_user_counts(db, row["author_id"])
    await broadcast_ws({"type": "feed_post_updated", "post": updated})
    await broadcast_ws({"type": "counts_update", "users": [author_counts]})
    return updated


@app.post("/api/feed/{post_id}/unarchive")
async def unarchive_feed_post(
    post_id: int,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute(
            "SELECT id,author_id,archived_at FROM feed_posts WHERE id=?", (post_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Post not found")
        if str(row["author_id"]).lower() != str(current_user["id"]).lower():
            raise HTTPException(status_code=403, detail="You can only unarchive your own posts")
        db.execute("UPDATE feed_posts SET archived_at=NULL WHERE id=?", (post_id,))
        updated = _load_post_with_media(db, post_id)
        author_counts = _get_user_counts(db, row["author_id"])
    await broadcast_ws({"type": "feed_post_updated", "post": updated})
    await broadcast_ws({"type": "counts_update", "users": [author_counts]})
    return updated


@app.post("/api/feed/{post_id}/restore")
async def restore_feed_post(
    post_id: int,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute(
            "SELECT id,author_id,deleted_at,archived_at FROM feed_posts WHERE id=?", (post_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Post not found")
        if str(row["author_id"]).lower() != str(current_user["id"]).lower():
            raise HTTPException(status_code=403, detail="You can only restore your own posts")
        if row["deleted_at"]:
            deleted_at = _parse_iso(row["deleted_at"])
            if datetime.now(timezone.utc) - deleted_at > timedelta(days=30):
                raise HTTPException(status_code=400, detail="Deletion window has expired")
            db.execute("UPDATE feed_posts SET deleted_at=NULL WHERE id=?", (post_id,))
        if row["archived_at"]:
            db.execute("UPDATE feed_posts SET archived_at=NULL WHERE id=?", (post_id,))
        updated = _load_post_with_media(db, post_id)
        author_counts = _get_user_counts(db, row["author_id"])
    await broadcast_ws({"type": "feed_post_updated", "post": updated})
    await broadcast_ws({"type": "counts_update", "users": [author_counts]})
    return updated


@app.get("/api/me/archived-posts")
def get_archived_posts(
    limit: int = 50,
    offset: int = 0,
    current_user: dict = Depends(require_user),
):
    posts = [
        post
        for post in query_feed_posts(
            limit=max(1, min(limit, 100)),
            offset=max(0, offset),
            author_id=current_user["id"],
            include_archived=True,
            include_deleted=True,
        )
        if post.get("archived_at") or post.get("deleted_at")
    ]
    return {"items": posts}


@app.delete("/api/feed/{post_id}")
async def delete_feed_post(
    post_id: int,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute(
            "SELECT id,author_id FROM feed_posts WHERE id=?", (post_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Post not found")
        if str(row["author_id"]).lower() != str(current_user["id"]).lower():
            raise HTTPException(status_code=403, detail="You can only delete your own posts")
        db.execute(
            "UPDATE feed_posts SET deleted_at=COALESCE(deleted_at, ?) WHERE id=?",
            (utc_now_iso(), post_id),
        )
        author_counts = _get_user_counts(db, row["author_id"])
    await broadcast_ws({"type": "feed_post_deleted", "post_id": post_id})
    await broadcast_ws({"type": "counts_update", "users": [author_counts]})
    return {"deleted": True, "id": post_id, "posts_count": author_counts["posts_count"]}


@app.post("/api/feed/{post_id}/like")
async def update_like(
    post_id: int,
    payload: LikeUpdate,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute("SELECT likes, author_id FROM feed_posts WHERE id=?", (post_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Post not found")
        likes = max(0, row["likes"] + (1 if payload.liked else -1))
        db.execute("UPDATE feed_posts SET likes=? WHERE id=?", (likes, post_id))
    await broadcast_ws({"type": "feed_like", "post_id": post_id, "likes": likes})
    if payload.liked and row["author_id"]:
        await create_notification(
            row["author_id"],
            current_user["id"],
            "like",
            "liked your post",
            "post",
            str(post_id),
        )
    return {"id": post_id, "likes": likes}


@app.get("/api/feed/{post_id}/comments")
def list_post_comments(post_id: int, sort: Literal["top", "recent"] = "top"):
    order_sql = "ORDER BY likes DESC, created_at DESC, id DESC"
    if sort == "recent":
        order_sql = "ORDER BY created_at DESC, id DESC"

    with connect_db() as db:
        post = db.execute("SELECT id FROM feed_posts WHERE id=?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="Post not found")
        rows = db.execute(
            f"""SELECT id,post_id,parent_id,reply_to_author,author,text,likes,created_at
                FROM post_comments
                WHERE post_id=?
                {order_sql}""",
            (post_id,),
        ).fetchall()
    return [
        {
            "id": r["id"],
            "post_id": r["post_id"],
            "parent_id": r["parent_id"],
            "reply_to_author": r["reply_to_author"],
            "author": r["author"],
            "text": r["text"],
            "likes": r["likes"] or 0,
            "created_at": r["created_at"],
            "time": format_relative_time(r["created_at"]),
        }
        for r in rows
    ]


@app.post("/api/feed/{post_id}/comments", status_code=201)
async def create_post_comment(
    post_id: int,
    payload: CommentCreate,
    current_user: dict = Depends(require_user),
):
    created_at = utc_now_iso()
    reply_to_clean = payload.reply_to_author.strip() if payload.reply_to_author else None
    with connect_db() as db:
        post = db.execute(
            "SELECT id, comments, author_id, comments_disabled FROM feed_posts WHERE id=?",
            (post_id,),
        ).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="Post not found")
        if post["comments_disabled"]:
            raise HTTPException(status_code=403, detail="Comments are turned off for this post")

        parent_id = payload.parent_id
        if parent_id is not None:
            parent_row = db.execute(
                "SELECT id, post_id, author FROM post_comments WHERE id=?",
                (parent_id,),
            ).fetchone()
            if not parent_row or parent_row["post_id"] != post_id:
                raise HTTPException(status_code=400, detail="Invalid parent comment for this post")
            if not reply_to_clean:
                reply_to_clean = parent_row["author"]

        cursor = db.execute(
            """INSERT INTO post_comments
               (post_id, parent_id, reply_to_author, author, text, likes, created_at)
               VALUES (?,?,?,?,?,0,?)""",
            (post_id, parent_id, reply_to_clean, current_user["user"]["name"], payload.text, created_at),
        )
        comment_id = cursor.lastrowid
        new_count = db.execute(
            "SELECT COUNT(*) FROM post_comments WHERE post_id=?",
            (post_id,),
        ).fetchone()[0]
        db.execute("UPDATE feed_posts SET comments=? WHERE id=?", (new_count, post_id))

    comment_obj = {
        "id": comment_id,
        "post_id": post_id,
        "parent_id": parent_id,
        "reply_to_author": reply_to_clean,
        "author": current_user["user"]["name"],
        "text": payload.text,
        "likes": 0,
        "created_at": created_at,
        "time": format_relative_time(created_at),
        "comments_count": new_count,
    }
    await broadcast_ws({"type": "feed_comment", "post_id": post_id, "comment": comment_obj})
    if post["author_id"]:
        await create_notification(
            post["author_id"],
            current_user["id"],
            "comment",
            "replied on your post" if parent_id is not None else "commented on your post",
            "post",
            str(post_id),
        )
    return comment_obj


@app.post("/api/comments/{comment_id}/like")
async def update_comment_like(
    comment_id: int,
    payload: LikeUpdate,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute(
            "SELECT id, post_id, likes FROM post_comments WHERE id=?",
            (comment_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Comment not found")
        likes = max(0, (row["likes"] or 0) + (1 if payload.liked else -1))
        db.execute("UPDATE post_comments SET likes=? WHERE id=?", (likes, comment_id))
        post_id = row["post_id"]
    await broadcast_ws({
        "type": "comment_like",
        "comment_id": comment_id,
        "post_id": post_id,
        "likes": likes,
    })
    return {"id": comment_id, "post_id": post_id, "likes": likes}


def _serialize_story(row: sqlite3.Row, viewed_by_me: bool, views_count: int) -> dict:
    clean_media = row["media_url"] or None
    mtype = row["media_type"] or "text"
    if clean_media and mtype == "text":
        mtype = infer_media_type(clean_media, None)
    return {
        "id": row["id"],
        "author_id": row["author_id"],
        "author_name": row["author_name"],
        "author_handle": row["author_handle"],
        "author_avatar": row["author_avatar"],
        "author_color": row["author_color"] or "#6258e8",
        "caption": row["caption"] or "",
        "media": clean_media,
        "media_url": clean_media,
        "media_type": mtype,
        "bg_color": row["bg_color"] or "#6258e8",
        "created_at": row["created_at"],
        "expires_at": row["expires_at"],
        "time": format_relative_time(row["created_at"]),
        "viewed_by_me": viewed_by_me,
        "views_count": views_count,
    }


@app.get("/api/stories")
def list_stories(viewer_id: str = "kalpesh"):
    """Return active non-expired stories ordered newest-first with view state."""
    now_iso = utc_now_iso()
    with connect_db() as db:
        rows = db.execute(
            """SELECT id,author_id,author_name,author_handle,author_avatar,author_color,
                      caption,media_url,media_type,bg_color,created_at,expires_at
               FROM stories
               WHERE expires_at > ?
               ORDER BY id DESC""",
            (now_iso,),
        ).fetchall()
        viewed_rows = db.execute(
            "SELECT story_id FROM story_views WHERE viewer_id=?",
            (viewer_id,),
        ).fetchall()
        viewed_set = {r["story_id"] for r in viewed_rows}
        count_rows = db.execute(
            "SELECT story_id, COUNT(*) AS cnt FROM story_views GROUP BY story_id"
        ).fetchall()
        counts_map = {r["story_id"]: r["cnt"] for r in count_rows}
        own_story_ids = [
            r["id"] for r in rows if (r["author_id"] or "").lower() == viewer_id.lower()
        ]
        viewers_map: dict[int, list] = {}
        if own_story_ids:
            placeholders = ",".join(["?"] * len(own_story_ids))
            vrows = db.execute(
                f"""SELECT sv.story_id, sv.viewer_id, sv.viewed_at,
                           u.name, u.handle, u.avatar, u.color, u.avatar_url
                    FROM story_views sv
                    LEFT JOIN users u ON LOWER(u.id) = LOWER(sv.viewer_id)
                    WHERE sv.story_id IN ({placeholders})
                    ORDER BY sv.viewed_at DESC""",
                tuple(own_story_ids),
            ).fetchall()
            for vr in vrows:
                vname = vr["name"] or vr["viewer_id"]
                viewers_map.setdefault(vr["story_id"], []).append({
                    "id": vr["viewer_id"],
                    "name": vname,
                    "handle": vr["handle"] or f"@{vr['viewer_id']}",
                    "avatar": vr["avatar"] or vname[:1].upper(),
                    "color": vr["color"] or "#1D9BF0",
                    "avatar_url": vr["avatar_url"] or "",
                    "viewed_at": format_message_time(vr["viewed_at"]),
                })

    result = []
    for row in rows:
        item = _serialize_story(
            row,
            viewed_by_me=(row["id"] in viewed_set or row["author_id"] == viewer_id),
            views_count=counts_map.get(row["id"], 0),
        )
        if row["id"] in viewers_map:
            item["viewers"] = viewers_map[row["id"]]
        result.append(item)
    return result


@app.post("/api/stories", status_code=201)
async def create_story(
    payload: StoryCreate,
    current_user: dict = Depends(require_user),
):
    clean_caption = payload.caption.strip()
    clean_media = payload.media_url.strip() if payload.media_url else None
    if clean_media and clean_media.startswith("data:image/"):
        saved_story_media = save_base64_image(clean_media)
        if not saved_story_media:
            raise HTTPException(status_code=400, detail="Invalid story image data")
        clean_media = saved_story_media
    if not clean_caption and not clean_media:
        raise HTTPException(status_code=400, detail="Add text or media to share a story")
    if clean_media and not is_safe_media_url(clean_media):
        raise HTTPException(status_code=400, detail="Invalid story media URL")

    mtype = infer_media_type(clean_media, None) if clean_media else "text"
    created_at = utc_now_iso()
    expires_at = (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat()

    with connect_db() as db:
        cursor = db.execute(
            """INSERT INTO stories
               (author_id,author_name,author_handle,author_avatar,author_color,
                caption,media_url,media_type,bg_color,created_at,expires_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
            (
                current_user["id"],
                current_user["user"]["name"],
                current_user["user"]["handle"],
                current_user["user"]["avatar"] or current_user["user"]["name"][:2].upper(),
                current_user["user"]["color"] or "#6258e8",
                clean_caption,
                clean_media,
                mtype,
                payload.bg_color.strip() or "#6258e8",
                created_at,
                expires_at,
            ),
        )
        new_id = cursor.lastrowid
        row = db.execute(
            """SELECT id,author_id,author_name,author_handle,author_avatar,author_color,
                      caption,media_url,media_type,bg_color,created_at,expires_at
               FROM stories WHERE id=?""",
            (new_id,),
        ).fetchone()

    story_obj = _serialize_story(row, viewed_by_me=True, views_count=0)
    await broadcast_ws({"type": "story_added", "story": story_obj})
    return story_obj


@app.post("/api/stories/{story_id}/view")
async def mark_story_viewed(
    story_id: int,
    payload: StoryViewUpdate,
    current_user: dict = Depends(require_user),
):
    now_iso = utc_now_iso()
    is_new_view = False
    story_author = None
    with connect_db() as db:
        exists = db.execute("SELECT id, author_id FROM stories WHERE id=?", (story_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Story not found")
        story_author = exists["author_id"]
        cur = db.execute(
            "INSERT OR IGNORE INTO story_views (story_id, viewer_id, viewed_at) VALUES (?,?,?)",
            (story_id, current_user["id"], now_iso),
        )
        is_new_view = cur.rowcount > 0
        views_count = db.execute(
            "SELECT COUNT(*) FROM story_views WHERE story_id=?",
            (story_id,),
        ).fetchone()[0]
    if is_new_view and story_author:
        await send_to_users(
            [story_author],
            {
                "type": "story_view",
                "story_id": story_id,
                "views_count": views_count,
                "viewer": {
                    "id": current_user["id"],
                    "name": current_user["user"]["name"],
                    "handle": current_user["user"]["handle"],
                    "avatar": current_user["user"].get("avatar") or "",
                    "avatar_url": current_user["user"].get("avatar_url") or "",
                    "color": current_user["user"].get("color") or "#1D9BF0",
                    "viewed_at": now_iso,
                },
            },
        )
        await create_notification(
            story_author,
            current_user["id"],
            "story_view",
            "viewed your story",
            "story",
            str(story_id),
        )
    return {"story_id": story_id, "viewed_by_me": True, "views_count": views_count}


@app.delete("/api/stories/{story_id}")
async def delete_story(
    story_id: int,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        row = db.execute("SELECT id, author_id FROM stories WHERE id=?", (story_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Story not found")
        if row["author_id"] != current_user["id"]:
            raise HTTPException(status_code=403, detail="Only the story author can remove it")
        db.execute("DELETE FROM story_views WHERE story_id=?", (story_id,))
        db.execute("DELETE FROM stories WHERE id=?", (story_id,))
    await broadcast_ws({"type": "story_deleted", "story_id": story_id})
    return {"deleted": True, "story_id": story_id}


@app.websocket("/ws/{user_id}")
async def websocket_endpoint(websocket: WebSocket, user_id: str):
    token = websocket.query_params.get("token")
    if not token:
        await websocket.close(code=1008)
        return
    payload = decode_access_token(token)
    authenticated_user_id = payload.get("sub")
    if not authenticated_user_id or authenticated_user_id != user_id:
        await websocket.close(code=1008)
        return
    await websocket.accept()
    connections[user_id] = websocket
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        with connect_db() as db:
            db.execute(
                "UPDATE users SET last_seen=? WHERE LOWER(id)=LOWER(?)",
                (now_iso, user_id),
            )
    except Exception:
        pass
    await broadcast_ws({
        "type": "presence_update",
        "user_id": user_id,
        "status": "Online",
        "last_seen": now_iso,
    })
    try:
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
                msg_type = data.get("type")
                if msg_type == "ping":
                    await websocket.send_text(json.dumps({"type": "pong"}))
                elif msg_type == "typing":
                    conv_id = str(data.get("conversation_id") or "")
                    targets = [p for p in conv_id.split(":") if p and p.lower() != user_id.lower()]
                    ev = {
                        "type": "typing",
                        "user_id": user_id,
                        "conversation_id": conv_id,
                        "is_typing": bool(data.get("is_typing")),
                    }
                    if targets:
                        await send_to_users(targets, ev)
            except Exception:
                pass
    except WebSocketDisconnect:
        pass
    finally:
        connections.pop(user_id, None)
        off_iso = datetime.now(timezone.utc).isoformat()
        try:
            with connect_db() as db:
                db.execute(
                    "UPDATE users SET last_seen=? WHERE LOWER(id)=LOWER(?)",
                    (off_iso, user_id),
                )
        except Exception:
            pass
        if not is_user_online(user_id):
            await broadcast_ws({
                "type": "presence_update",
                "user_id": user_id,
                "status": "Offline",
                "last_seen": off_iso,
            })
