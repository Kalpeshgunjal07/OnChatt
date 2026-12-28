import os
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import require_user
from db import connect_db
from services.ws import send_to_users

router = APIRouter(tags=["calls-settings"])


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class CallStartPayload(BaseModel):
    conversation_id: str = Field(min_length=1, max_length=120)
    type: str = Field(default="audio", pattern="^(audio|video)$")


@router.post("/api/calls", status_code=201)
async def start_call(payload: CallStartPayload, current_user: dict = Depends(require_user)):
    uid = current_user["id"]
    participants = [p.strip() for p in payload.conversation_id.split(":") if p.strip()]
    if len(participants) < 2 or uid not in participants:
        raise HTTPException(status_code=403, detail="Cannot start a call for another conversation")
    cid = uuid.uuid4().hex
    now = _now()
    with connect_db() as db:
        db.execute(
            """INSERT INTO calls (id, type, conversation_id, initiator_id, status, started_at)
               VALUES (?,?,?,?,?,?)""",
            (cid, payload.type, payload.conversation_id, uid, "ringing", now),
        )
        db.execute(
            "INSERT OR IGNORE INTO call_participants (call_id, user_id, joined_at) VALUES (?,?,?)",
            (cid, uid, now),
        )
    peers = [p for p in participants if p.lower() != uid.lower()]
    await send_to_users(
        peers,
        {"type": "call_incoming", "call_id": cid, "call_type": payload.type, "initiator_id": uid, "conversation_id": payload.conversation_id},
    )
    return {"id": cid, "status": "ringing", "type": payload.type, "conversation_id": payload.conversation_id}


@router.post("/api/calls/{call_id}/token")
def get_call_token(call_id: str, current_user: dict = Depends(require_user)):
    lk_url = os.environ.get("ONCHATT_LIVEKIT_URL", "").strip()
    if not lk_url:
        return {"mock": True, "url": "", "token": f"mock-{call_id}-{current_user['id']}"}
    return {"mock": False, "url": lk_url, "token": f"lk-{call_id}-{current_user['id']}"}


@router.post("/api/calls/{call_id}/{action}")
async def update_call(call_id: str, action: str, current_user: dict = Depends(require_user)):
    if action not in ("accept", "decline", "end"):
        raise HTTPException(status_code=400, detail="Invalid call action")
    now = _now()
    status_map = {"accept": "active", "decline": "declined", "end": "ended"}
    new_status = status_map[action]
    with connect_db() as db:
        row = db.execute("SELECT id, conversation_id FROM calls WHERE id=?", (call_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Call not found")
        participants = [p.strip() for p in str(row["conversation_id"] or "").split(":") if p.strip()]
        if current_user["id"] not in participants:
            raise HTTPException(status_code=403, detail="Not a participant in this call")
        if action == "accept":
            db.execute("UPDATE calls SET status=?, answered_at=? WHERE id=?", (new_status, now, call_id))
        else:
            db.execute("UPDATE calls SET status=?, ended_at=? WHERE id=?", (new_status, now, call_id))
    await send_to_users(participants, {"type": f"call_{new_status}", "call_id": call_id, "user_id": current_user["id"]})
    return {"id": call_id, "status": new_status}


@router.get("/api/calls/history")
def call_history(current_user: dict = Depends(require_user)):
    uid = current_user["id"]
    with connect_db() as db:
        rows = db.execute(
            """SELECT id, type, conversation_id, initiator_id, status, started_at, answered_at, ended_at
               FROM calls WHERE conversation_id LIKE ? ORDER BY started_at DESC LIMIT 100""",
            (f"%{uid}%",),
        ).fetchall()
    items = [
        dict(r)
        for r in rows
        if uid in [p.strip() for p in str(r["conversation_id"] or "").split(":")]
    ][:50]
    return {"items": items}


class SettingsPayload(BaseModel):
    language: str = Field(default="en", pattern="^(en|hi|mr)$")
    data_saver: bool = False
    last_seen_privacy: str = Field(default="everyone", pattern="^(everyone|contacts|nobody)$")
    push_enabled: bool = True


@router.get("/api/me/settings")
def get_settings(current_user: dict = Depends(require_user)):
    uid = current_user["id"]
    with connect_db() as db:
        row = db.execute("SELECT * FROM user_settings WHERE user_id=?", (uid,)).fetchone()
    if not row:
        return {"user_id": uid, "language": "en", "data_saver": False, "last_seen_privacy": "everyone", "push_enabled": True}
    return {
        "user_id": uid,
        "language": row["language"],
        "data_saver": bool(row["data_saver"]),
        "last_seen_privacy": row["last_seen_privacy"],
        "push_enabled": bool(row["push_enabled"]),
    }


@router.put("/api/me/settings")
def update_settings(payload: SettingsPayload, current_user: dict = Depends(require_user)):
    uid = current_user["id"]
    now = _now()
    with connect_db() as db:
        db.execute(
            """INSERT INTO user_settings (user_id, language, data_saver, last_seen_privacy, push_enabled, updated_at)
               VALUES (?,?,?,?,?,?)
               ON CONFLICT(user_id) DO UPDATE SET
               language=excluded.language, data_saver=excluded.data_saver,
               last_seen_privacy=excluded.last_seen_privacy, push_enabled=excluded.push_enabled,
               updated_at=excluded.updated_at""",
            (uid, payload.language, int(payload.data_saver), payload.last_seen_privacy, int(payload.push_enabled), now),
        )
    return {"user_id": uid, **payload.model_dump()}


@router.post("/api/me/export")
def export_data(current_user: dict = Depends(require_user)):
    return {"status": "queued", "user_id": current_user["id"], "requested_at": _now()}


@router.delete("/api/me")
def soft_delete_account(current_user: dict = Depends(require_user)):
    now = _now()
    with connect_db() as db:
        db.execute("UPDATE users SET deleted_at=? WHERE id=?", (now, current_user["id"]))
    return {"scheduled_deletion": True, "deleted_at": now}
