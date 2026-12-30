from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from auth import get_current_user, require_user
from db import connect_db
from services.notifications import _format_rel_time, create_notification
from services.ws import broadcast_ws

router = APIRouter(tags=["community-feed"])


def _ensure_comments_table(db) -> None:
    db.execute(
        """CREATE TABLE IF NOT EXISTS community_post_comments (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               post_id INTEGER NOT NULL,
               author_id TEXT NOT NULL,
               author_name TEXT NOT NULL,
               author_handle TEXT NOT NULL,
               text TEXT NOT NULL,
               created_at TEXT NOT NULL
           )"""
    )


class CommunityCommentCreate(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


@router.get("/api/community-feed")
def list_community_feed(
    limit: int = Query(default=40, ge=1, le=100),
    current_user: Optional[dict] = Depends(get_current_user),
):
    viewer_id = (current_user or {}).get("id") or ""
    with connect_db() as db:
        _ensure_comments_table(db)
        rows = db.execute(
            """SELECT p.id, p.community_id, p.author_id,
                      COALESCE(NULLIF(u.name,''), p.author_name) AS author_name,
                      COALESCE(NULLIF(u.handle,''), p.author_handle) AS author_handle,
                      COALESCE(u.avatar_url, '') AS avatar_url,
                      COALESCE(NULLIF(u.color,''), '#1D9BF0') AS author_color,
                      COALESCE(u.verified, 0) AS author_verified,
                      p.author_role, p.kind, p.text, p.media_url, p.media_type, p.likes,
                      p.created_at,
                      c.name AS community_name, c.category AS community_category,
                      c.banner_color AS community_color,
                      (SELECT COUNT(*) FROM community_post_comments cm WHERE cm.post_id = p.id) AS comments_count
               FROM community_posts p
               LEFT JOIN communities c ON c.id = p.community_id
               LEFT JOIN users u ON LOWER(u.id) = LOWER(p.author_id)
               WHERE NOT EXISTS (
                   SELECT 1 FROM reports r
                   WHERE r.entity_type = 'community_post'
                     AND r.entity_id = CAST(p.id AS TEXT)
                     AND LOWER(r.reporter_id) = LOWER(?)
               )
               ORDER BY p.id DESC
               LIMIT ?""",
            (viewer_id, limit),
        ).fetchall()
    return {
        "items": [
            {
                "id": r["id"],
                "community_id": r["community_id"],
                "community_name": r["community_name"] or r["community_id"],
                "community_category": r["community_category"] or "Open",
                "community_color": r["community_color"] or "#1D9BF0",
                "author_id": r["author_id"],
                "author_name": r["author_name"],
                "author_handle": r["author_handle"],
                "avatar_url": r["avatar_url"] or "",
                "author_color": r["author_color"] or "#1D9BF0",
                "author_verified": bool(r["author_verified"]),
                "author_role": r["author_role"] or "Member",
                "kind": r["kind"] or "Update",
                "text": r["text"],
                "meme": r["media_url"],
                "media_url": r["media_url"],
                "media_type": r["media_type"] or "image",
                "likes": r["likes"] or 0,
                "comments_count": r["comments_count"] or 0,
                "created_at": r["created_at"],
                "time": _format_rel_time(r["created_at"]),
            }
            for r in rows
        ]
    }


@router.get("/api/community-posts/{post_id}/comments")
def list_community_post_comments(post_id: int):
    with connect_db() as db:
        _ensure_comments_table(db)
        rows = db.execute(
            """SELECT id, post_id, author_id, author_name, author_handle, text, created_at
               FROM community_post_comments
               WHERE post_id=?
               ORDER BY id ASC""",
            (post_id,),
        ).fetchall()
    return {
        "items": [
            {
                "id": r["id"],
                "post_id": r["post_id"],
                "author_id": r["author_id"],
                "author": r["author_name"],
                "handle": r["author_handle"],
                "text": r["text"],
                "likes": 0,
                "created_at": r["created_at"],
                "time": _format_rel_time(r["created_at"]),
            }
            for r in rows
        ]
    }


@router.post("/api/community-posts/{post_id}/comments", status_code=201)
async def create_community_post_comment(
    post_id: int,
    payload: CommunityCommentCreate,
    current_user: dict = Depends(require_user),
):
    clean_text = payload.text.strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Reply cannot be empty")
    now = datetime.now(timezone.utc).isoformat()
    with connect_db() as db:
        _ensure_comments_table(db)
        post = db.execute(
            "SELECT id, community_id, author_id FROM community_posts WHERE id=?",
            (post_id,),
        ).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="Community post not found")
        cur = db.execute(
            """INSERT INTO community_post_comments
               (post_id, author_id, author_name, author_handle, text, created_at)
               VALUES (?,?,?,?,?,?)""",
            (
                post_id,
                current_user["id"],
                current_user["user"]["name"],
                current_user["user"]["handle"],
                clean_text,
                now,
            ),
        )
        cid = cur.lastrowid
        count = db.execute(
            "SELECT COUNT(*) FROM community_post_comments WHERE post_id=?",
            (post_id,),
        ).fetchone()[0]
    comment = {
        "id": cid,
        "post_id": post_id,
        "community_id": post["community_id"],
        "author_id": current_user["id"],
        "author": current_user["user"]["name"],
        "handle": current_user["user"]["handle"],
        "text": clean_text,
        "likes": 0,
        "created_at": now,
        "time": "Just now",
        "comments_count": count,
    }
    await broadcast_ws(
        {"type": "community_post_comment", "post_id": post_id, "comment": comment}
    )
    if post["author_id"]:
        await create_notification(
            post["author_id"],
            current_user["id"],
            "comment",
            "replied to your community post",
            "community_post",
            str(post_id),
        )
    return comment
