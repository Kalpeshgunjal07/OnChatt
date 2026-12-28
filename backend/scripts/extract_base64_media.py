"""Safely extract inline data:image/... base64 blobs from feed_posts and stories
into real files under backend/media/uploads/ and update DB URLs to /media/uploads/...

Zero data is deleted; every image remains served identically at /media/uploads/<file>.
Idempotent: skips rows that already store regular URLs.
"""
import base64
import hashlib
import mimetypes
import re
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from db import connect_db  # noqa: E402

UPLOADS_DIR = BACKEND_DIR / "media" / "uploads"
DATA_URI_RE = re.compile(r"^data:([^;]+);base64,(.+)$", re.DOTALL)


def save_data_uri(uri: str, prefix: str) -> str | None:
    match = DATA_URI_RE.match(uri.strip())
    if not match:
        return None
    mime, b64_data = match.group(1).lower(), match.group(2)
    ext = mimetypes.guess_extension(mime) or ".jpg"
    if ext == ".jpe":
        ext = ".jpg"
    try:
        raw = base64.b64decode(b64_data)
    except Exception:
        return None
    digest = hashlib.sha256(raw).hexdigest()[:16]
    filename = f"{prefix}_{digest}{ext}"
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    target = UPLOADS_DIR / filename
    if not target.exists():
        target.write_bytes(raw)
    return f"/media/uploads/{filename}"


def run():
    migrated = 0
    with connect_db() as db:
        for row in db.execute("SELECT id, meme_url FROM feed_posts").fetchall():
            url = row["meme_url"] or ""
            if url.startswith("data:"):
                new_url = save_data_uri(url, f"post_{row['id']}")
                if new_url:
                    db.execute("UPDATE feed_posts SET meme_url=? WHERE id=?", (new_url, row["id"]))
                    migrated += 1
                    print(f"feed_posts#{row['id']} -> {new_url} (was {len(url)}B)")
        for row in db.execute("SELECT id, media_url FROM stories").fetchall():
            url = row["media_url"] or ""
            if url.startswith("data:"):
                new_url = save_data_uri(url, f"story_{row['id']}")
                if new_url:
                    db.execute("UPDATE stories SET media_url=? WHERE id=?", (new_url, row["id"]))
                    migrated += 1
                    print(f"stories#{row['id']} -> {new_url} (was {len(url)}B)")
    print(f"Total migrated: {migrated}")


if __name__ == "__main__":
    run()
