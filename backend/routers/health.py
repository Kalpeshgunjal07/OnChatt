import os
from fastapi import APIRouter

from db import USING_POSTGRES, connect_db

router = APIRouter(tags=["health"])


@router.get("/api/health")
def health():
    with connect_db() as db:
        row = db.execute("SELECT 1 AS ok").fetchone()
    return {
        "status": "ok",
        "service": "OnChatt API",
        "database": "connected" if row and row["ok"] == 1 else "error",
        "database_type": "postgresql" if USING_POSTGRES else "sqlite",
        "video_memes_enabled": True,
        "smtp_configured": bool(
            os.environ.get("ONCHATT_SMTP_HOST")
            and os.environ.get("ONCHATT_SMTP_USER")
            and os.environ.get("ONCHATT_SMTP_PASSWORD")
        ),
    }
