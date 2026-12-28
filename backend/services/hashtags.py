import re
import uuid
from datetime import datetime, timezone
from typing import List

HASHTAG_RE = re.compile(r"#([\w\u0900-\u097F]{1,50})")


def extract_hashtags(text: str) -> List[str]:
    if not text:
        return []
    seen = set()
    out = []
    for match in HASHTAG_RE.findall(text):
        low = match.lower()
        if low not in seen:
            seen.add(low)
            out.append(match)
    return out


def sync_post_hashtags(db, post_id: str, text: str) -> None:
    tags = extract_hashtags(text)
    now = datetime.now(timezone.utc).isoformat()
    for tag in tags:
        low = tag.lower()
        row = db.execute("SELECT id FROM hashtags WHERE tag_lower=?", (low,)).fetchone()
        if not row:
            hid = uuid.uuid4().hex
            db.execute(
                "INSERT INTO hashtags (id, tag_lower, display, post_count) VALUES (?,?,?,1)",
                (hid, low, tag),
            )
        else:
            hid = row["id"]
            db.execute("UPDATE hashtags SET post_count = post_count + 1 WHERE id=?", (hid,))
        db.execute(
            "INSERT OR IGNORE INTO post_hashtags (post_id, hashtag_id, created_at) VALUES (?,?,?)",
            (str(post_id), hid, now),
        )
