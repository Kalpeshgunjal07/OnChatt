import base64
import json
from typing import Optional, Tuple


def encode_cursor(created_at: str, item_id) -> str:
    payload = json.dumps({"t": str(created_at or ""), "id": str(item_id)}).encode("utf-8")
    return base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")


def decode_cursor(cursor: Optional[str]) -> Optional[Tuple[str, str]]:
    if not cursor:
        return None
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        return str(data.get("t", "")), str(data.get("id", ""))
    except Exception:
        return None
