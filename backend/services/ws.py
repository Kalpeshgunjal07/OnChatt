import json
from typing import Dict
from fastapi import WebSocket

connections: Dict[str, WebSocket] = {}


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
    serialized = json.dumps(payload)
    dead = []
    for uid in set(str(u) for u in user_ids if u):
        ws = connections.get(uid)
        if not ws:
            continue
        try:
            await ws.send_text(serialized)
        except Exception:
            dead.append(uid)
    for uid in dead:
        connections.pop(uid, None)
