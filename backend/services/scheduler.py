import asyncio
from datetime import datetime, timezone
from db import connect_db


async def cleanup_expired_records() -> None:
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        with connect_db() as db:
            db.execute("DELETE FROM stories WHERE expires_at < ?", (now_iso,))
            db.execute("DELETE FROM auth_email_otps WHERE expires_at < ?", (now_iso,))
            db.execute("DELETE FROM sessions WHERE expires_at < ?", (now_iso,))
    except Exception:
        pass


async def background_cleanup_loop(interval_seconds: int = 3600) -> None:
    while True:
        await asyncio.sleep(interval_seconds)
        await cleanup_expired_records()
