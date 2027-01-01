from datetime import datetime, timezone
from typing import Callable, List, Tuple


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sqlite_has_column(db, table: str, column: str) -> bool:
    rows = db.execute(f"PRAGMA table_info({table})").fetchall()
    return any(r["name"] == column for r in rows)


def _add_column_if_missing(db, using_postgres: bool, table: str, column: str, pg_def: str, sqlite_def: str = None) -> None:
    if using_postgres:
        db.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {pg_def}")
    else:
        if not _sqlite_has_column(db, table, column):
            db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {sqlite_def or pg_def}")


def mig_0001_core_columns_and_indexes(db, using_postgres: bool) -> None:
    _add_column_if_missing(db, using_postgres, "users", "avatar_url", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "users", "banner_url", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "users", "public_key", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "profiles", "avatar_url", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "profiles", "banner_url", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "profiles", "color", "TEXT NOT NULL DEFAULT '#1D9BF0'")
    db.execute("CREATE INDEX IF NOT EXISTS idx_feed_category ON feed_posts(category, id)")


def mig_0002_sessions_and_security(db, using_postgres: bool) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS sessions (
               id TEXT PRIMARY KEY,
               user_id TEXT NOT NULL,
               refresh_hash TEXT NOT NULL,
               device_name TEXT NOT NULL DEFAULT 'mobile',
               created_at TEXT NOT NULL,
               expires_at TEXT NOT NULL,
               revoked_at TEXT NULL
           )"""
    )
    db.execute("CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_sessions_hash ON sessions(refresh_hash)")


def mig_0003_social_core(db, using_postgres: bool) -> None:
    _add_column_if_missing(db, using_postgres, "users", "is_private", "INTEGER NOT NULL DEFAULT 0")
    _add_column_if_missing(db, using_postgres, "users", "website", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "users", "last_seen", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "users", "deleted_at", "TEXT NULL")
    db.execute(
        """CREATE TABLE IF NOT EXISTS blocks (
               blocker_id TEXT NOT NULL,
               blocked_id TEXT NOT NULL,
               created_at TEXT NOT NULL,
               PRIMARY KEY (blocker_id, blocked_id)
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS mutes (
               muter_id TEXT NOT NULL,
               muted_id TEXT NOT NULL,
               mute_posts INTEGER NOT NULL DEFAULT 1,
               mute_stories INTEGER NOT NULL DEFAULT 1,
               created_at TEXT NOT NULL,
               PRIMARY KEY (muter_id, muted_id)
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS saved_posts (
               user_id TEXT NOT NULL,
               post_url TEXT NOT NULL,
               media_type TEXT NOT NULL DEFAULT 'image',
               title TEXT NOT NULL DEFAULT '',
               author TEXT NOT NULL DEFAULT '',
               created_at TEXT NOT NULL,
               PRIMARY KEY (user_id, post_url)
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS notifications (
               id TEXT PRIMARY KEY,
               user_id TEXT NOT NULL,
               actor_id TEXT NOT NULL,
               type TEXT NOT NULL,
               entity_type TEXT NOT NULL DEFAULT '',
               entity_id TEXT NOT NULL DEFAULT '',
               text TEXT NOT NULL DEFAULT '',
               read_at TEXT NULL,
               created_at TEXT NOT NULL
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS reports (
               id TEXT PRIMARY KEY,
               reporter_id TEXT NOT NULL,
               entity_type TEXT NOT NULL,
               entity_id TEXT NOT NULL,
               reason TEXT NOT NULL,
               status TEXT NOT NULL DEFAULT 'open',
               created_at TEXT NOT NULL
           )"""
    )


def mig_0004_calls_and_settings(db, using_postgres: bool) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS calls (
               id TEXT PRIMARY KEY,
               type TEXT NOT NULL DEFAULT 'audio',
               conversation_id TEXT NOT NULL,
               initiator_id TEXT NOT NULL,
               status TEXT NOT NULL DEFAULT 'ringing',
               started_at TEXT NOT NULL,
               answered_at TEXT NULL,
               ended_at TEXT NULL
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS call_participants (
               call_id TEXT NOT NULL,
               user_id TEXT NOT NULL,
               joined_at TEXT NOT NULL,
               PRIMARY KEY (call_id, user_id)
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS user_settings (
               user_id TEXT PRIMARY KEY,
               language TEXT NOT NULL DEFAULT 'en',
               data_saver INTEGER NOT NULL DEFAULT 0,
               last_seen_privacy TEXT NOT NULL DEFAULT 'everyone',
               push_enabled INTEGER NOT NULL DEFAULT 1,
               updated_at TEXT NOT NULL
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS device_tokens (
               user_id TEXT NOT NULL,
               token TEXT NOT NULL,
               platform TEXT NOT NULL DEFAULT 'android',
               updated_at TEXT NOT NULL,
               PRIMARY KEY (user_id, token)
           )"""
    )


def mig_0005_hashtags(db, using_postgres: bool) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS hashtags (
               id TEXT PRIMARY KEY,
               tag_lower TEXT UNIQUE NOT NULL,
               display TEXT NOT NULL,
               post_count INTEGER NOT NULL DEFAULT 0
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS post_hashtags (
               post_id TEXT NOT NULL,
               hashtag_id TEXT NOT NULL,
               created_at TEXT NOT NULL,
               PRIMARY KEY (post_id, hashtag_id)
           )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS hashtag_follows (
               user_id TEXT NOT NULL,
               tag_lower TEXT NOT NULL,
               created_at TEXT NOT NULL,
               PRIMARY KEY (user_id, tag_lower)
           )"""
    )


def mig_0006_follow_requests(db, using_postgres: bool) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS follow_requests (
               id TEXT PRIMARY KEY,
               requester_id TEXT NOT NULL,
               target_id TEXT NOT NULL,
               status TEXT NOT NULL DEFAULT 'pending',
               created_at TEXT NOT NULL
           )"""
    )
    db.execute("CREATE INDEX IF NOT EXISTS idx_follow_req_target ON follow_requests(target_id, status)")


def mig_0007_posts_v2(db, using_postgres: bool) -> None:
    _add_column_if_missing(db, using_postgres, "feed_posts", "location", "TEXT NULL", "TEXT NULL")
    _add_column_if_missing(db, using_postgres, "feed_posts", "alt_text", "TEXT NULL", "TEXT NULL")
    _add_column_if_missing(db, using_postgres, "feed_posts", "edited_at", "TEXT NULL", "TEXT NULL")
    _add_column_if_missing(db, using_postgres, "feed_posts", "archived_at", "TEXT NULL", "TEXT NULL")
    _add_column_if_missing(db, using_postgres, "feed_posts", "deleted_at", "TEXT NULL", "TEXT NULL")
    _add_column_if_missing(db, using_postgres, "feed_posts", "pinned_at", "TEXT NULL", "TEXT NULL")
    _add_column_if_missing(
        db, using_postgres, "feed_posts", "hide_like_count", "INTEGER NOT NULL DEFAULT 0", "INTEGER NOT NULL DEFAULT 0"
    )
    _add_column_if_missing(
        db, using_postgres, "feed_posts", "comments_disabled", "INTEGER NOT NULL DEFAULT 0", "INTEGER NOT NULL DEFAULT 0"
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS post_media (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               post_id INTEGER NOT NULL,
               media_type TEXT NOT NULL,
               url TEXT NOT NULL,
               thumb_url TEXT NULL,
               position INTEGER NOT NULL DEFAULT 0,
               width INTEGER NULL,
               height INTEGER NULL,
               duration REAL NULL,
               alt_text TEXT NULL,
               FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE
           )"""
    )
    db.execute("CREATE INDEX IF NOT EXISTS idx_post_media_post ON post_media(post_id, position)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_feed_archived ON feed_posts(archived_at, id)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_feed_deleted ON feed_posts(deleted_at, id)")
    db.execute(
        """INSERT INTO post_media (post_id, media_type, url, position)
           SELECT id, COALESCE(NULLIF(media_type, ''), 'image'), meme_url, 0
           FROM feed_posts
           WHERE meme_url IS NOT NULL AND meme_url <> ''
             AND NOT EXISTS (SELECT 1 FROM post_media pm WHERE pm.post_id = feed_posts.id)"""
    )


def mig_0008_realtime_chat_and_seen(db, using_postgres: bool) -> None:
    _add_column_if_missing(db, using_postgres, "users", "last_seen", "TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "messages", "seen", "INTEGER NOT NULL DEFAULT 0", "INTEGER NOT NULL DEFAULT 0")
    _add_column_if_missing(db, using_postgres, "messages", "seen_at", "TEXT NULL", "TEXT NULL")
    db.execute("CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(conversation_id, seen)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_reports_entity_reporter ON reports(entity_type, entity_id, reporter_id)")


def mig_0009_media_blobs(db, using_postgres: bool) -> None:
    blob_type = "BYTEA" if using_postgres else "BLOB"
    db.execute(
        f"""CREATE TABLE IF NOT EXISTS media_blobs (
               filename TEXT PRIMARY KEY,
               content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
               data {blob_type} NOT NULL,
               created_at TEXT NOT NULL
           )"""
    )


def mig_0010_communities_columns(db, using_postgres: bool) -> None:
    _add_column_if_missing(db, using_postgres, "communities", "banner_url", "TEXT NOT NULL DEFAULT ''")
    _add_column_if_missing(db, using_postgres, "communities", "privacy", "TEXT NOT NULL DEFAULT 'open'")
    _add_column_if_missing(db, using_postgres, "communities", "allow_member_posts", "INTEGER NOT NULL DEFAULT 1")
    _add_column_if_missing(db, using_postgres, "communities", "allow_comments", "INTEGER NOT NULL DEFAULT 1")


MIGRATIONS: List[Tuple[str, Callable]] = [
    ("0001_core_columns_and_indexes", mig_0001_core_columns_and_indexes),
    ("0002_sessions_and_security", mig_0002_sessions_and_security),
    ("0003_social_core", mig_0003_social_core),
    ("0004_calls_and_settings", mig_0004_calls_and_settings),
    ("0005_hashtags", mig_0005_hashtags),
    ("0006_follow_requests", mig_0006_follow_requests),
    ("0007_posts_v2", mig_0007_posts_v2),
    ("0008_realtime_chat_and_seen", mig_0008_realtime_chat_and_seen),
    ("0009_media_blobs", mig_0009_media_blobs),
    ("0010_communities_columns", mig_0010_communities_columns),
]


def run_migrations(db, using_postgres: bool) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS schema_migrations (
               version TEXT PRIMARY KEY,
               applied_at TEXT NOT NULL
           )"""
    )
    applied_rows = db.execute("SELECT version FROM schema_migrations").fetchall()
    applied = {r["version"] for r in applied_rows}
    for version, fn in MIGRATIONS:
        if version in applied:
            continue
        fn(db, using_postgres)
        db.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
            (version, _utc_now()),
        )
