import html
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from auth import require_user
from db import connect_db
from services.notifications import _format_rel_time, create_notification
from services.ws import broadcast_ws

router = APIRouter(tags=["social"])


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


@router.get("/api/users/handle-available")
def handle_available(handle: str = Query(min_length=3, max_length=30)):
    clean = "@" + handle.lstrip("@").strip().lower()
    with connect_db() as db:
        row = db.execute("SELECT id FROM users WHERE LOWER(handle)=?", (clean,)).fetchone()
    return {"handle": clean, "available": row is None}


@router.post("/api/users/{target_id}/block")
def block_user(target_id: str, current_user: dict = Depends(require_user)):
    uid = current_user["id"]
    if uid.lower() == target_id.lower():
        raise HTTPException(status_code=400, detail="Cannot block yourself")
    with connect_db() as db:
        db.execute(
            "INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)",
            (uid, target_id, _now()),
        )
        db.execute("DELETE FROM follows WHERE follower_id=? AND target_id=?", (uid, target_id))
        db.execute("DELETE FROM follows WHERE follower_id=? AND target_id=?", (target_id, uid))
    return {"blocked": True, "target_id": target_id}


@router.delete("/api/users/{target_id}/block")
def unblock_user(target_id: str, current_user: dict = Depends(require_user)):
    with connect_db() as db:
        db.execute(
            "DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?",
            (current_user["id"], target_id),
        )
    return {"blocked": False, "target_id": target_id}


@router.get("/api/me/blocks")
def list_blocks(current_user: dict = Depends(require_user)):
    with connect_db() as db:
        rows = db.execute(
            "SELECT blocked_id, created_at FROM blocks WHERE blocker_id=? ORDER BY created_at DESC",
            (current_user["id"],),
        ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.post("/api/users/{target_id}/mute")
def mute_user(target_id: str, current_user: dict = Depends(require_user)):
    with connect_db() as db:
        db.execute(
            "INSERT OR IGNORE INTO mutes (muter_id, muted_id, mute_posts, mute_stories, created_at) VALUES (?,?,1,1,?)",
            (current_user["id"], target_id, _now()),
        )
    return {"muted": True, "target_id": target_id}


@router.delete("/api/users/{target_id}/mute")
def unmute_user(target_id: str, current_user: dict = Depends(require_user)):
    with connect_db() as db:
        db.execute(
            "DELETE FROM mutes WHERE muter_id=? AND muted_id=?",
            (current_user["id"], target_id),
        )
    return {"muted": False, "target_id": target_id}


class SavePostPayload(BaseModel):
    url: str = Field(min_length=1, max_length=1000)
    media_type: str = Field(default="image", max_length=16)
    title: str = Field(default="", max_length=280)
    author: str = Field(default="", max_length=80)


@router.get("/api/me/saved")
def list_saved_posts(current_user: dict = Depends(require_user)):
    with connect_db() as db:
        rows = db.execute(
            "SELECT post_url AS url, media_type, title, author, created_at FROM saved_posts WHERE user_id=? ORDER BY created_at DESC",
            (current_user["id"],),
        ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.post("/api/me/saved", status_code=201)
def save_post(payload: SavePostPayload, current_user: dict = Depends(require_user)):
    with connect_db() as db:
        db.execute(
            """INSERT OR IGNORE INTO saved_posts (user_id, post_url, media_type, title, author, created_at)
               VALUES (?,?,?,?,?,?)""",
            (current_user["id"], payload.url.strip(), payload.media_type, payload.title, payload.author, _now()),
        )
    return {"saved": True, "url": payload.url.strip()}


@router.delete("/api/me/saved")
def unsave_post(url: str = Query(min_length=1), current_user: dict = Depends(require_user)):
    with connect_db() as db:
        db.execute(
            "DELETE FROM saved_posts WHERE user_id=? AND post_url=?",
            (current_user["id"], url.strip()),
        )
    return {"saved": False, "url": url.strip()}


@router.get("/api/notifications")
def list_notifications(current_user: dict = Depends(require_user)):
    with connect_db() as db:
        rows = db.execute(
            """SELECT n.id, n.actor_id, n.type, n.entity_type, n.entity_id, n.text, n.read_at, n.created_at,
                      u.name AS actor_name, u.avatar AS actor_avatar, u.color AS actor_color, u.avatar_url AS actor_avatar_url
               FROM notifications n
               LEFT JOIN users u ON LOWER(u.id)=LOWER(n.actor_id)
               WHERE LOWER(n.user_id)=LOWER(?) AND n.type != 'message'
               ORDER BY n.created_at DESC LIMIT 60""",
            (current_user["id"],),
        ).fetchall()
    items = []
    for r in rows:
        actor_name = r["actor_name"] or r["actor_id"]
        items.append({
            "id": r["id"],
            "actor_id": r["actor_id"],
            "actor": actor_name,
            "avatar": r["actor_avatar"] or actor_name[:1].upper(),
            "color": r["actor_color"] or "#1D9BF0",
            "avatar_url": r["actor_avatar_url"] or "",
            "type": r["type"],
            "entity_type": r["entity_type"] or "",
            "entity_id": r["entity_id"] or "",
            "action": r["text"],
            "text": r["text"],
            "read_at": r["read_at"],
            "unread": r["read_at"] is None,
            "created_at": r["created_at"],
            "time": _format_rel_time(r["created_at"]),
        })
    return {"items": items}


@router.post("/api/notifications/read-all")
def read_all_notifications(current_user: dict = Depends(require_user)):
    with connect_db() as db:
        db.execute(
            "UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL",
            (_now(), current_user["id"]),
        )
    return {"ok": True}


class ReportPayload(BaseModel):
    entity_type: str = Field(min_length=2, max_length=32)
    entity_id: str = Field(min_length=1, max_length=120)
    reason: str = Field(min_length=2, max_length=280)
    details: str = Field(default="", max_length=500)


@router.post("/api/reports", status_code=201)
async def create_report(payload: ReportPayload, current_user: dict = Depends(require_user)):
    rid = uuid.uuid4().hex
    etype = payload.entity_type.strip().lower()
    eid = payload.entity_id.strip()
    reason = payload.reason.strip()
    now = _now()
    removed_globally = False
    report_count = 1

    with connect_db() as db:
        existing = db.execute(
            """SELECT id FROM reports
               WHERE LOWER(reporter_id)=LOWER(?) AND entity_type=? AND entity_id=?""",
            (current_user["id"], etype, eid),
        ).fetchone()
        if not existing:
            db.execute(
                """INSERT INTO reports (id, reporter_id, entity_type, entity_id, reason, status, created_at)
                   VALUES (?,?,?,?,?,?,?)""",
                (rid, current_user["id"], etype, eid, reason, "open", now),
            )
        else:
            rid = existing["id"]

        if etype in ("post", "community_post"):
            cnt_row = db.execute(
                "SELECT COUNT(DISTINCT LOWER(reporter_id)) AS cnt FROM reports WHERE entity_type=? AND entity_id=?",
                (etype, eid),
            ).fetchone()
            report_count = int(cnt_row["cnt"] if cnt_row else 1)
            if report_count > 10:
                try:
                    pid = int(eid)
                    if etype == "post":
                        db.execute(
                            "UPDATE feed_posts SET deleted_at=? WHERE id=? AND deleted_at IS NULL",
                            (now, pid),
                        )
                    else:
                        db.execute("DELETE FROM community_posts WHERE id=?", (pid,))
                    removed_globally = True
                except ValueError:
                    pass

    if removed_globally:
        try:
            await broadcast_ws({"type": "feed_post_deleted", "post_id": int(eid)})
        except Exception:
            pass

    return {
        "id": rid,
        "status": "open",
        "report_count": report_count,
        "removed_globally": removed_globally,
    }


@router.get("/api/me/follow-requests")
def list_follow_requests(current_user: dict = Depends(require_user)):
    with connect_db() as db:
        rows = db.execute(
            """SELECT fr.id, fr.requester_id, fr.created_at, u.name, u.handle, u.avatar_url
               FROM follow_requests fr
               LEFT JOIN users u ON LOWER(u.id)=LOWER(fr.requester_id)
               WHERE LOWER(fr.target_id)=LOWER(?) AND fr.status='pending'
               ORDER BY fr.created_at DESC""",
            (current_user["id"],),
        ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.post("/api/me/follow-requests/{req_id}/{action}")
async def handle_follow_request(req_id: str, action: str, current_user: dict = Depends(require_user)):
    if action not in ("accept", "decline"):
        raise HTTPException(status_code=400, detail="Invalid action")
    with connect_db() as db:
        row = db.execute(
            "SELECT id, requester_id, target_id FROM follow_requests WHERE id=? AND LOWER(target_id)=LOWER(?)",
            (req_id, current_user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Follow request not found")
        db.execute("UPDATE follow_requests SET status=? WHERE id=?", (action + "ed", req_id))
        if action == "accept":
            db.execute(
                "INSERT OR IGNORE INTO follows (follower_id, target_id, created_at) VALUES (?,?,?)",
                (row["requester_id"], row["target_id"], _now()),
            )
    if action == "accept":
        await create_notification(
            row["requester_id"],
            current_user["id"],
            "follow_accept",
            "accepted your follow request",
            "user",
            current_user["id"],
        )
    return {"id": req_id, "status": action + "ed"}


@router.get("/s/{entity_type}/{entity_id}", response_class=HTMLResponse)
def share_opengraph(entity_type: str, entity_id: str):
    safe_type = html.escape(entity_type)
    safe_id = html.escape(entity_id)
    return f"""<!doctype html><html><head><meta charset="utf-8"/>
<meta property="og:title" content="OnChatt {safe_type}"/>
<meta property="og:description" content="Open in OnChatt"/>
<meta http-equiv="refresh" content="0;url=onchatt://{safe_type}/{safe_id}"/>
<title>OnChatt</title></head><body>Opening OnChatt...</body></html>"""
