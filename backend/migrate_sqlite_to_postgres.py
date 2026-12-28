import os
import sqlite3
from pathlib import Path

from db import USING_POSTGRES, init_postgres, normalize_sql
from psycopg import connect


TABLES = [
    "users",
    "communities",
    "community_members",
    "community_posts",
    "follows",
    "profiles",
    "messages",
    "feed_posts",
    "post_comments",
    "stories",
    "story_views",
]


def migrate():
    if not USING_POSTGRES:
        raise RuntimeError("Set ONCHATT_DATABASE_URL to a PostgreSQL URL")

    sqlite_path = Path(os.environ.get("ONCHATT_DB_PATH", Path(__file__).parent / "onchatt.db"))
    if not sqlite_path.exists():
        raise RuntimeError(f"SQLite database not found: {sqlite_path}")

    init_postgres()
    source = sqlite3.connect(sqlite_path)
    source.row_factory = sqlite3.Row
    destination = connect(os.environ["ONCHATT_DATABASE_URL"])

    try:
        with destination.cursor() as pg_cursor:
            missing_user_ids = set()
            profile_map = {}
            if source.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='profiles'"
            ).fetchone():
                for row in source.execute(
                    "SELECT user_id,name,handle FROM profiles"
                ).fetchall():
                    missing_user_ids.add(row["user_id"])
                    profile_map[row["user_id"]] = (row["name"], row["handle"])

            for table, column in (
                ("communities", "host_id"),
                ("community_posts", "author_id"),
                ("messages", "sender_id"),
                ("feed_posts", "author_id"),
                ("stories", "author_id"),
            ):
                exists = source.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
                ).fetchone()
                if exists:
                    for row in source.execute(
                        f'SELECT DISTINCT "{column}" AS user_id FROM "{table}" '
                        f'WHERE "{column}" IS NOT NULL AND "{column}" <> ""'
                    ).fetchall():
                        missing_user_ids.add(row["user_id"])

            for user_id in sorted(missing_user_ids):
                name, handle = profile_map.get(
                    user_id,
                    (user_id.replace("_", " ").replace("-", " ").title(),
                     f"@{user_id[:28]}"),
                )
                pg_cursor.execute(
                    """INSERT INTO users
                       (id,name,handle,status,color,avatar,unread,bio,followers_count,
                        role,verified,specialty)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                       ON CONFLICT (id) DO NOTHING""",
                    (user_id, name, handle, "Offline", "#1D9BF0",
                     name[:2].upper(), 0, "", 0, "Member", 0, ""),
                )

            for table in TABLES:
                exists = source.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
                ).fetchone()
                if not exists:
                    continue

                rows = source.execute(f'SELECT * FROM "{table}"').fetchall()
                if not rows:
                    continue

                columns = list(rows[0].keys())
                column_sql = ", ".join(f'"{column}"' for column in columns)
                placeholder_sql = ", ".join(["%s"] * len(columns))
                conflict_sql = ""
                if table in {"users", "communities", "profiles"}:
                    conflict_sql = f' ON CONFLICT ("{"id" if table != "profiles" else "user_id"}") DO NOTHING'
                elif table in {"community_members", "follows", "story_views"}:
                    conflict_sql = " ON CONFLICT DO NOTHING"

                insert_sql = (
                    f'INSERT INTO "{table}" ({column_sql}) VALUES ({placeholder_sql})'
                    f"{conflict_sql}"
                )
                values = [tuple(row[column] for column in columns) for row in rows]
                pg_cursor.executemany(insert_sql, values)
                print(f"Migrated {len(values)} rows from {table}")

            sequence_tables = [
                "community_posts",
                "messages",
                "feed_posts",
                "post_comments",
                "stories",
            ]
            for table in sequence_tables:
                pg_cursor.execute(
                    f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                    f"COALESCE((SELECT MAX(id) FROM \"{table}\"), 1), "
                    f"EXISTS(SELECT 1 FROM \"{table}\"))"
                )
        destination.commit()
    finally:
        destination.close()
        source.close()

    print("SQLite data migration complete.")


if __name__ == "__main__":
    migrate()
