import os
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from psycopg import Connection, sql
from psycopg_pool import ConnectionPool
from psycopg.rows import dict_row
from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
SQLITE_PATH = Path(os.environ.get("ONCHATT_DB_PATH", str(BASE_DIR / "onchatt.db")))
DATABASE_URL = os.environ.get("ONCHATT_DATABASE_URL", "").strip()
USING_POSTGRES = DATABASE_URL.startswith(("postgres://", "postgresql://"))
_pool = None


class DictCursor:
    def __init__(self, cursor):
        self._cursor = cursor
        self.lastrowid = None
        self.rowcount = 0

    def execute(self, query, params=None):
        normalized = normalize_sql(query)
        had_returning = " returning " in normalized.lower()

        if (
            normalized.lstrip().lower().startswith("insert ")
            and not had_returning
            and " returning " not in normalized.lower()
        ):
            normalized = normalized.rstrip().rstrip(";")
            table_match = re.search(r"\b(?:INTO)\s+([a-zA-Z_][a-zA-Z0-9_]*)", normalized, re.I)
            table_name = table_match.group(1).lower() if table_match else ""
            primary_key = "user_id" if table_name == "profiles" else "id"
            if table_name == "auth_email_otps":
                primary_key = "email"
            no_id_tables = {
                "follows",
                "community_members",
                "story_views",
                "schema_migrations",
                "blocks",
                "mutes",
                "saved_posts",
                "hashtag_follows",
                "call_participants",
                "user_settings",
                "device_tokens",
                "post_hashtags",
                "media_blobs",
            }
            if table_name in no_id_tables:
                primary_key = None
            if primary_key is None:
                normalized = normalized.rstrip().rstrip(";")
            else:
                normalized = f"{normalized} RETURNING {primary_key}"

        result = self._cursor.execute(normalized, params)
        self.rowcount = getattr(result, "rowcount", 0)
        if normalized.lstrip().lower().startswith(("insert ", "update ", "delete ")) and had_returning is False:
            try:
                row = self._cursor.fetchone()
                if row:
                    self.lastrowid = row.get("id")
            except Exception:
                pass
        return result

    def executemany(self, query, params_seq):
        return self._cursor.executemany(normalize_sql(query), params_seq)

    def fetchone(self):
        row = self._cursor.fetchone()
        return PostgresRow(row) if row is not None else None

    def fetchall(self):
        return [PostgresRow(row) for row in self._cursor.fetchall()]


class PostgresConnection:
    def __init__(self, connection):
        self._connection = connection

    def execute(self, query, params=None):
        cursor = DictCursor(self._connection.cursor())
        cursor.execute(query, params)
        return cursor

    def executemany(self, query, params_seq):
        cursor = DictCursor(self._connection.cursor())
        cursor.executemany(query, params_seq)
        return cursor

    def executescript(self, script):
        with self._connection.cursor() as cursor:
            cursor.execute(script)

    def commit(self):
        self._connection.commit()

    def rollback(self):
        self._connection.rollback()

    def close(self):
        self._connection.close()


class PostgresRow(dict):
    def __getitem__(self, key):
        if isinstance(key, int):
            keys = list(self.keys())
            if key < 0:
                key = len(keys) + key
            if key < 0 or key >= len(keys):
                raise IndexError(key)
            key = keys[key]
        return super().__getitem__(key)


def normalize_sql(query):
    normalized = str(query).replace("?", "%s")
    normalized = normalized.replace("ORDER BY rowid DESC", "ORDER BY created_at DESC")
    normalized = normalized.replace("ORDER BY rowid", "ORDER BY id")
    if "INSERT OR IGNORE INTO" in normalized.upper():
        normalized = normalized.replace("INSERT OR IGNORE INTO", "INSERT INTO")
        normalized = f"{normalized.rstrip().rstrip(';')} ON CONFLICT DO NOTHING"
    if "INSERT OR REPLACE INTO" in normalized.upper():
        normalized = normalized.replace("INSERT OR REPLACE INTO", "INSERT INTO")
    normalized = normalized.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "BIGSERIAL PRIMARY KEY")
    normalized = normalized.replace("INTEGER NOT NULL DEFAULT", "BIGINT NOT NULL DEFAULT")
    return normalized


@contextmanager
def connect_db() -> Iterator[object]:
    if not USING_POSTGRES:
        SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(SQLITE_PATH, timeout=10.0)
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
        return

    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            conninfo=DATABASE_URL,
            min_size=1,
            max_size=20,
            kwargs={"row_factory": dict_row},
        )
    connection = _pool.getconn()
    try:
        yield PostgresConnection(connection)
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        _pool.putconn(connection)


POSTGRES_SCHEMA = """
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
    specialty TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    banner_url TEXT NOT NULL DEFAULT '',
    public_key TEXT NOT NULL DEFAULT '',
    last_seen TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS auth_accounts (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    phone TEXT UNIQUE,
    password_hash TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL DEFAULT 'phone',
    google_subject TEXT UNIQUE,
    email TEXT UNIQUE,
    mobile_verified INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auth_email_otps (
    email TEXT PRIMARY KEY,
    phone TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    purpose TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL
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
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    joined_at TEXT NOT NULL,
    PRIMARY KEY (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS community_posts (
    id BIGSERIAL PRIMARY KEY,
    community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_handle TEXT NOT NULL,
    author_role TEXT NOT NULL DEFAULT 'Member',
    kind TEXT NOT NULL DEFAULT 'Update',
    text TEXT NOT NULL,
    media_url TEXT NULL,
    media_type TEXT NOT NULL DEFAULT 'image',
    likes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (follower_id, target_id)
);

CREATE TABLE IF NOT EXISTS profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    handle TEXT NOT NULL,
    bio TEXT NOT NULL,
    link TEXT NOT NULL,
    avatar TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Creator',
    verified INTEGER NOT NULL DEFAULT 1,
    avatar_url TEXT NOT NULL DEFAULT '',
    banner_url TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#1D9BF0'
);

CREATE TABLE IF NOT EXISTS messages (
    id BIGSERIAL PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    text TEXT,
    meme_url TEXT,
    media_type TEXT NOT NULL DEFAULT 'image',
    reply_to_text TEXT NULL,
    reply_to_sender TEXT NULL,
    reaction TEXT NULL,
    created_at TEXT NOT NULL,
    seen INTEGER NOT NULL DEFAULT 0,
    seen_at TEXT NULL
);

CREATE TABLE IF NOT EXISTS feed_posts (
    id BIGSERIAL PRIMARY KEY,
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
    id BIGSERIAL PRIMARY KEY,
    post_id BIGINT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
    parent_id BIGINT NULL REFERENCES post_comments(id) ON DELETE CASCADE,
    reply_to_author TEXT NULL,
    author TEXT NOT NULL,
    text TEXT NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stories (
    id BIGSERIAL PRIMARY KEY,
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
    story_id BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    viewer_id TEXT NOT NULL,
    viewed_at TEXT NOT NULL,
    PRIMARY KEY (story_id, viewer_id)
);

CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_post ON post_comments(post_id, id);
CREATE INDEX IF NOT EXISTS idx_comments_parent ON post_comments(parent_id, id);
CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
CREATE INDEX IF NOT EXISTS idx_follows_target ON follows(target_id);
CREATE INDEX IF NOT EXISTS idx_community_posts_comm ON community_posts(community_id, id);
CREATE INDEX IF NOT EXISTS idx_community_members_user ON community_members(user_id);
CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories(expires_at, id);
CREATE INDEX IF NOT EXISTS idx_feed_author ON feed_posts(author_id, created_at);
CREATE INDEX IF NOT EXISTS idx_feed_category ON feed_posts(category, id);
CREATE INDEX IF NOT EXISTS idx_auth_phone ON auth_accounts(phone);
"""


def init_postgres():
    if not USING_POSTGRES:
        return
    with connect_db() as db:
        db.executescript(POSTGRES_SCHEMA)
        db.execute("ALTER TABLE auth_accounts ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'phone'")
        db.execute("ALTER TABLE auth_accounts ADD COLUMN IF NOT EXISTS google_subject TEXT")
        db.execute("ALTER TABLE auth_accounts ADD COLUMN IF NOT EXISTS email TEXT")
        db.execute("ALTER TABLE auth_accounts ADD COLUMN IF NOT EXISTS mobile_verified INTEGER NOT NULL DEFAULT 0")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_google_subject ON auth_accounts(google_subject)")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_email ON auth_accounts(email)")
        from migrations import run_migrations
        run_migrations(db, True)

