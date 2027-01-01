import uuid
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import require_user
from db import connect_db
from services.notifications import create_notification
from services.ws import broadcast_ws

router = APIRouter(tags=["community-v2"])


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_community_v2_schema(db) -> None:
    """Idempotently add v2 community columns and join_requests table."""
    for col, col_def in (
        ("banner_url", "TEXT NOT NULL DEFAULT ''"),
        ("privacy", "TEXT NOT NULL DEFAULT 'open'"),
        ("allow_member_posts", "INTEGER NOT NULL DEFAULT 1"),
        ("allow_comments", "INTEGER NOT NULL DEFAULT 1"),
    ):
        try:
            db.execute(f"ALTER TABLE communities ADD COLUMN {col} {col_def}")
        except Exception:
            pass
    db.execute(
        """CREATE TABLE IF NOT EXISTS community_join_requests (
               id TEXT PRIMARY KEY,
               community_id TEXT NOT NULL,
               user_id TEXT NOT NULL,
               status TEXT NOT NULL DEFAULT 'pending',
               created_at TEXT NOT NULL
           )"""
    )


class CommunitySettingsUpdate(BaseModel):
    banner_url: Optional[str] = Field(default=None, max_length=1000)
    name: Optional[str] = Field(default=None, max_length=80)
    category: Optional[str] = Field(default=None, max_length=40)
    avatar_url: Optional[str] = None
    privacy: Optional[Literal["open", "private"]] = None
    allow_member_posts: Optional[bool] = None
    allow_comments: Optional[bool] = None
    description: Optional[str] = Field(default=None, max_length=500)


@router.patch("/api/communities/{community_id}/settings")
def update_community_settings(
    community_id: str,
    payload: CommunitySettingsUpdate,
    current_user: dict = Depends(require_user),
):
    with connect_db() as db:
        _ensure_community_v2_schema(db)
        comm = db.execute(
            "SELECT id, host_id FROM communities WHERE id=?",
            (community_id,),
        ).fetchone()
        if not comm:
            raise HTTPException(status_code=404, detail="Community not found")
        if str(comm["host_id"]).lower() != str(current_user["id"]).lower():
            raise HTTPException(status_code=403, detail="Only the community owner can edit settings")

        if payload.name is not None and payload.name.strip():
            db.execute("UPDATE communities SET name=? WHERE id=?", (payload.name.strip(), community_id))
        if payload.category is not None and payload.category.strip():
            db.execute("UPDATE communities SET category=? WHERE id=?", (payload.category.strip(), community_id))
        if payload.banner_url is not None:
            db.execute("UPDATE communities SET banner_url=? WHERE id=?", (payload.banner_url.strip(), community_id))
        if payload.avatar_url is not None:
            db.execute("UPDATE communities SET avatar_url=? WHERE id=?", (payload.avatar_url.strip(), community_id))
        if payload.privacy is not None:
            db.execute("UPDATE communities SET privacy=? WHERE id=?", (payload.privacy, community_id))
        if payload.allow_member_posts is not None:
            db.execute("UPDATE communities SET allow_member_posts=? WHERE id=?", (int(payload.allow_member_posts), community_id))
        if payload.allow_comments is not None:
            db.execute("UPDATE communities SET allow_comments=? WHERE id=?", (int(payload.allow_comments), community_id))
        if payload.description is not None:
            db.execute("UPDATE communities SET description=? WHERE id=?", (payload.description.strip(), community_id))
    return {"id": community_id, "updated": True}


@router.post("/api/communities/{community_id}/request-join", status_code=201)
async def request_join_community(
    community_id: str,
    current_user: dict = Depends(require_user),
):
    uid = current_user["id"]
    with connect_db() as db:
        _ensure_community_v2_schema(db)
        comm = db.execute(
            "SELECT id, name, host_id, privacy FROM communities WHERE id=?",
            (community_id,),
        ).fetchone()
        if not comm:
            raise HTTPException(status_code=404, detail="Community not found")
        already = db.execute(
            "SELECT 1 FROM community_members WHERE community_id=? AND LOWER(user_id)=LOWER(?)",
            (community_id, uid),
        ).fetchone()
        if already:
            return {"community_id": community_id, "status": "joined", "is_joined": True}

        # Open community joins immediately
        if (comm["privacy"] or "open") != "private":
            db.execute(
                "INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?,?,?)",
                (community_id, uid, _now()),
            )
            return {"community_id": community_id, "status": "joined", "is_joined": True}

        existing_req = db.execute(
            "SELECT id, status FROM community_join_requests WHERE community_id=? AND LOWER(user_id)=LOWER(?) AND status='pending'",
            (community_id, uid),
        ).fetchone()
        if existing_req:
            return {"id": existing_req["id"], "community_id": community_id, "status": "pending", "is_joined": False}

        rid = f"creq-{uuid.uuid4().hex}"
        db.execute(
            "INSERT INTO community_join_requests (id, community_id, user_id, status, created_at) VALUES (?,?,?,?,?)",
            (rid, community_id, uid, "pending", _now()),
        )

    await create_notification(
        comm["host_id"],
        uid,
        "community_join_request",
        f"wants to join {comm['name']}",
        "community_join_request",
        rid,
    )
    return {"id": rid, "community_id": community_id, "status": "pending", "is_joined": False}


@router.post("/api/community-requests/{request_id}/{action}")
async def handle_community_join_request(
    request_id: str,
    action: str,
    current_user: dict = Depends(require_user),
):
    if action not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="Invalid action")
    with connect_db() as db:
        _ensure_community_v2_schema(db)
        req = db.execute(
            """SELECT r.id, r.community_id, r.user_id, r.status, c.name AS comm_name, c.host_id
               FROM community_join_requests r
               JOIN communities c ON c.id = r.community_id
               WHERE r.id=?""",
            (request_id,),
        ).fetchone()
        if not req:
            raise HTTPException(status_code=404, detail="Join request not found")
        if str(req["host_id"]).lower() != str(current_user["id"]).lower():
            raise HTTPException(status_code=403, detail="Only the community owner can review join requests")

        new_status = "approved" if action == "approve" else "rejected"
        db.execute(
            "UPDATE community_join_requests SET status=? WHERE id=?",
            (new_status, request_id),
        )
        if action == "approve":
            db.execute(
                "INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?,?,?)",
                (req["community_id"], req["user_id"], _now()),
            )
            members = db.execute(
                "SELECT COUNT(*) FROM community_members WHERE community_id=?",
                (req["community_id"],),
            ).fetchone()[0]
        else:
            members = None

    await create_notification(
        req["user_id"],
        current_user["id"],
        "community_join_response",
        f"{'approved' if action == 'approve' else 'rejected'} your request to join {req['comm_name']}",
        "community",
        req["community_id"],
    )
    return {
        "id": request_id,
        "community_id": req["community_id"],
        "status": new_status,
        **({"members_count": members} if members is not None else {}),
    }


class CommunityPostUpdate(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    kind: Optional[str] = Field(default=None, max_length=32)


@router.patch("/api/community-posts/{post_id}")
async def update_community_post(
    post_id: int,
    payload: CommunityPostUpdate,
    current_user: dict = Depends(require_user),
):
    clean_text = payload.text.strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Post text cannot be empty")
    uid = str(current_user["id"]).lower()
    with connect_db() as db:
        post = db.execute(
            "SELECT id, community_id, author_id, kind FROM community_posts WHERE id=?",
            (post_id,),
        ).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="Community post not found")
        if str(post["author_id"] or "").lower() != uid:
            raise HTTPException(status_code=403, detail="Only the post author can edit this post")
        next_kind = (payload.kind or "").strip() or post["kind"] or "Update"
        db.execute(
            "UPDATE community_posts SET text=?, kind=? WHERE id=?",
            (clean_text, next_kind, post_id),
        )
    updated = {
        "id": post_id,
        "community_id": post["community_id"],
        "text": clean_text,
        "kind": next_kind,
    }
    await broadcast_ws({"type": "community_post_updated", "post": updated})
    return updated


@router.delete("/api/community-posts/{post_id}")
async def delete_community_post(
    post_id: int,
    current_user: dict = Depends(require_user),
):
    uid = str(current_user["id"]).lower()
    with connect_db() as db:
        post = db.execute(
            """SELECT p.id, p.community_id, p.author_id, c.host_id
               FROM community_posts p
               LEFT JOIN communities c ON c.id = p.community_id
               WHERE p.id=?""",
            (post_id,),
        ).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="Community post not found")
        is_author = str(post["author_id"] or "").lower() == uid
        is_owner = str(post["host_id"] or "").lower() == uid
        if not (is_author or is_owner):
            raise HTTPException(status_code=403, detail="Only the post author or community owner can delete this post")
        try:
            db.execute("DELETE FROM community_post_comments WHERE post_id=?", (post_id,))
        except Exception:
            pass
        db.execute("DELETE FROM community_posts WHERE id=?", (post_id,))
        remaining_count = db.execute(
            "SELECT COUNT(*) FROM community_posts WHERE community_id=?",
            (post["community_id"],),
        ).fetchone()[0]

    await broadcast_ws(
        {
            "type": "community_post_deleted",
            "post_id": post_id,
            "community_id": post["community_id"],
            "posts_count": remaining_count,
        }
    )
    return {
        "deleted": True,
        "id": post_id,
        "community_id": post["community_id"],
        "posts_count": remaining_count,
    }
