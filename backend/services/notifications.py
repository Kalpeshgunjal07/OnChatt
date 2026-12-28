import uuid
from datetime import datetime, timezone
from typing import Optional

from db import connect_db
from services.ws import send_to_users


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _format_rel_time(iso_str: Optional[str]) -> str:
    if not iso_str:
        return "Now"
    try:
        dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        secs = max(0, int((datetime.now(timezone.utc) - dt).total_seconds()))
        if secs < 60:
            return "Just now"
        if secs < 3600:
            return f"{secs // 60}m ago"
        if secs < 86400:
            return f"{secs // 3600}h ago"
        return f"{secs // 86400}d ago"
    except Exception:
        return "Now"


async def create_notification(
    user_id: Optional[str],
    actor_id: Optional[str],
    ntype: str,
    text: str,
    entity_type: str = "",
    entity_id: str = "",
) -> Optional[dict]:
    target = (user_id or "").strip()
    actor = (actor_id or "").strip()
    if not target or not actor or target.lower() == actor.lower():
        return None

    nid = f"notif-{uuid.uuid4().hex}"
    created_at = _now_iso()
    actor_row = None
    try:
        with connect_db() as db:
            db.execute(
                """INSERT INTO notifications
                   (id, user_id, actor_id, type, entity_type, entity_id, text, read_at, created_at)
                   VALUES (?,?,?,?,?,?,?,NULL,?)""",
                (nid, target, actor, ntype, entity_type, str(entity_id), text, created_at),
            )
            actor_row = db.execute(
                "SELECT id, name, avatar, color, avatar_url FROM users WHERE LOWER(id)=LOWER(?)",
                (actor,),
            ).fetchone()
    except Exception:
        return None

    actor_name = actor_row["name"] if actor_row else actor
    notif = {
        "id": nid,
        "user_id": target,
        "actor_id": actor,
        "actor": actor_name,
        "avatar": actor_row["avatar"] if actor_row else actor_name[:1].upper(),
        "color": actor_row["color"] if actor_row else "#1D9BF0",
        "avatar_url": (actor_row["avatar_url"] or "") if actor_row else "",
        "type": ntype,
        "entity_type": entity_type,
        "entity_id": str(entity_id),
        "action": text,
        "text": text,
        "read_at": None,
        "unread": True,
        "created_at": created_at,
        "time": "Just now",
    }
    try:
        await send_to_users([target], {"type": "notification", "notification": notif})
    except Exception:
        pass
    return notif
