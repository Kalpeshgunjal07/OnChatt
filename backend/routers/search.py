from fastapi import APIRouter, Query
from db import connect_db

router = APIRouter(tags=["search"])


@router.get("/api/search")
def unified_search(
    q: str = Query(default="", max_length=80),
    tab: str = Query(default="all", pattern="^(all|accounts|tags|posts|communities)$"),
    limit: int = Query(default=20, ge=1, le=50),
):
    clean = q.strip().lower()
    like = f"%{clean}%"
    with connect_db() as db:
        accounts = []
        tags = []
        posts = []
        communities = []
        if tab in ("all", "accounts"):
            accounts = [
                dict(r)
                for r in db.execute(
                    "SELECT id, name, handle, avatar_url, verified, role FROM users WHERE LOWER(name) LIKE ? OR LOWER(handle) LIKE ? LIMIT ?",
                    (like, like, limit),
                ).fetchall()
            ]
        if tab in ("all", "tags"):
            tags = [
                dict(r)
                for r in db.execute(
                    "SELECT id, tag_lower, display, post_count FROM hashtags WHERE tag_lower LIKE ? ORDER BY post_count DESC LIMIT ?",
                    (like, limit),
                ).fetchall()
            ]
        if tab in ("all", "posts"):
            posts = [
                dict(r)
                for r in db.execute(
                    "SELECT id, author_id, name, handle, meme_url AS meme, media_type, caption, likes, comments FROM feed_posts WHERE LOWER(caption) LIKE ? OR LOWER(name) LIKE ? ORDER BY id DESC LIMIT ?",
                    (like, like, limit),
                ).fetchall()
            ]
        if tab in ("all", "communities"):
            communities = [
                dict(r)
                for r in db.execute(
                    "SELECT id, name, category, description, members_count FROM communities WHERE LOWER(name) LIKE ? OR LOWER(description) LIKE ? LIMIT ?",
                    (like, like, limit),
                ).fetchall()
            ]
    return {"accounts": accounts, "tags": tags, "posts": posts, "communities": communities}
