from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Query

from auth import require_user
from db import connect_db

router = APIRouter(tags=["hashtags"])


@router.get("/api/hashtags/trending")
def trending_hashtags(limit: int = Query(default=15, ge=1, le=50)):
    with connect_db() as db:
        rows = db.execute(
            "SELECT id, tag_lower, display, post_count FROM hashtags ORDER BY post_count DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.get("/api/hashtags/suggest")
def suggest_hashtags(q: str = Query(default="", max_length=50)):
    clean = q.lstrip("#").strip().lower()
    with connect_db() as db:
        rows = db.execute(
            "SELECT id, tag_lower, display, post_count FROM hashtags WHERE tag_lower LIKE ? ORDER BY post_count DESC LIMIT 15",
            (f"{clean}%",),
        ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.get("/api/hashtags/{tag}")
def get_hashtag(tag: str, sort: str = "top"):
    low = tag.lstrip("#").strip().lower()
    order = "f.likes DESC, f.id DESC" if sort == "top" else "f.id DESC"
    with connect_db() as db:
        info = db.execute("SELECT id, tag_lower, display, post_count FROM hashtags WHERE tag_lower=?", (low,)).fetchone()
        posts = db.execute(
            f"""SELECT f.id, f.author_id, f.name, f.handle, f.meme_url AS meme, f.media_type, f.caption, f.likes, f.comments, f.category, f.created_at
                FROM feed_posts f
                WHERE LOWER(f.caption) LIKE ?
                ORDER BY {order} LIMIT 40""",
            (f"%#{low}%",),
        ).fetchall()
    return {
        "tag": dict(info) if info else {"tag_lower": low, "display": tag, "post_count": len(posts)},
        "items": [dict(p) for p in posts],
    }


@router.post("/api/hashtags/{tag}/follow")
def toggle_follow_hashtag(tag: str, following: bool = True, current_user: dict = Depends(require_user)):
    low = tag.lstrip("#").strip().lower()
    now = datetime.now(timezone.utc).isoformat()
    with connect_db() as db:
        if following:
            db.execute(
                "INSERT OR IGNORE INTO hashtag_follows (user_id, tag_lower, created_at) VALUES (?,?,?)",
                (current_user["id"], low, now),
            )
        else:
            db.execute(
                "DELETE FROM hashtag_follows WHERE user_id=? AND tag_lower=?",
                (current_user["id"], low),
            )
    return {"tag": low, "following": following}
