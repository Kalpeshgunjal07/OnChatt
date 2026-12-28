import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import create_access_token, require_user
from db import connect_db

router = APIRouter(tags=["sessions"])


def _hash_refresh(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_session_for_user(db, user_id: str, device_name: str = "mobile") -> str:
    raw_refresh = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=30)
    db.execute(
        """INSERT INTO sessions (id, user_id, refresh_hash, device_name, created_at, expires_at)
           VALUES (?,?,?,?,?,?)""",
        (
            uuid.uuid4().hex,
            user_id,
            _hash_refresh(raw_refresh),
            device_name[:64],
            now.isoformat(),
            expires.isoformat(),
        ),
    )
    return raw_refresh


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=16, max_length=256)


@router.post("/api/auth/refresh")
def refresh_session(payload: RefreshRequest):
    rhash = _hash_refresh(payload.refresh_token.strip())
    now_iso = datetime.now(timezone.utc).isoformat()
    with connect_db() as db:
        row = db.execute(
            """SELECT id, user_id, expires_at, revoked_at
               FROM sessions WHERE refresh_hash=?""",
            (rhash,),
        ).fetchone()
        if not row or row["revoked_at"] or row["expires_at"] < now_iso:
            raise HTTPException(status_code=401, detail="Invalid or expired refresh token")
        user = db.execute("SELECT id, name, handle FROM users WHERE id=?", (row["user_id"],)).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        new_refresh = secrets.token_urlsafe(32)
        new_expires = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
        db.execute(
            "UPDATE sessions SET refresh_hash=?, expires_at=? WHERE id=?",
            (_hash_refresh(new_refresh), new_expires, row["id"]),
        )
    access_token = create_access_token(user["id"], user["handle"])
    return {
        "access_token": access_token,
        "refresh_token": new_refresh,
        "token_type": "bearer",
    }


@router.post("/api/auth/logout")
def logout_session(payload: RefreshRequest):
    rhash = _hash_refresh(payload.refresh_token.strip())
    now_iso = datetime.now(timezone.utc).isoformat()
    with connect_db() as db:
        db.execute("UPDATE sessions SET revoked_at=? WHERE refresh_hash=?", (now_iso, rhash))
    return {"ok": True}


@router.get("/api/auth/sessions")
def list_sessions(current_user: dict = Depends(require_user)):
    with connect_db() as db:
        rows = db.execute(
            """SELECT id, device_name, created_at, expires_at
               FROM sessions
               WHERE user_id=? AND revoked_at IS NULL
               ORDER BY created_at DESC""",
            (current_user["id"],),
        ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.delete("/api/auth/sessions/{session_id}")
def revoke_session(session_id: str, current_user: dict = Depends(require_user)):
    now_iso = datetime.now(timezone.utc).isoformat()
    with connect_db() as db:
        cur = db.execute(
            "UPDATE sessions SET revoked_at=? WHERE id=? AND user_id=?",
            (now_iso, session_id, current_user["id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Session not found")
    return {"revoked": True, "id": session_id}
