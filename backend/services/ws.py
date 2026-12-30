import json
from typing import Dict
from fastapi import WebSocket

connections: Dict[str, WebSocket] = {}


def is_user_online(user_id: str) -> bool:
    if not user_id:
        return False
    target = str(user_id).lower()
    return any(str(k).lower() == target for k in connections)


async def broadcast_ws(payload: dict) -> None:
    if not connections:
        return
    serialized = json.dumps(payload)
    dead = []
    for user_id, websocket in list(connections.items()):
        try:
            await websocket.send_text(serialized)
        except Exception:
            dead.append(user_id)
    for user_id in dead:
        connections.pop(user_id, None)


async def send_to_users(user_ids, payload: dict) -> None:
    if not connections or not user_ids:
        return
    targets = {str(u).lower() for u in user_ids if u}
    serialized = json.dumps(payload)
    dead = []
    for conn_uid, ws in list(connections.items()):
        if str(conn_uid).lower() not in targets:
            continue
        try:
            await ws.send_text(serialized)
        except Exception:
            dead.append(conn_uid)
    for conn_uid in dead:
        connections.pop(conn_uid, None)
