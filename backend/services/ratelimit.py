import os
import time
from threading import Lock
from fastapi.responses import JSONResponse


class TokenBucketLimiter:
    def __init__(self):
        self._buckets: dict[str, list[float]] = {}
        self._lock = Lock()

    def allow(self, key: str, capacity: float, refill_per_sec: float) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            entry = self._buckets.get(key)
            if entry is None:
                tokens = capacity
            else:
                tokens = min(capacity, entry[0] + (now - entry[1]) * refill_per_sec)
            if tokens >= 1.0:
                self._buckets[key] = [tokens - 1.0, now]
                return True, 0
            retry_after = max(1, int((1.0 - tokens) / refill_per_sec))
            self._buckets[key] = [tokens, now]
            return False, retry_after


limiter = TokenBucketLimiter()


async def rate_limit_middleware(request, call_next):
    if os.environ.get("ONCHATT_TESTING") == "1":
        return await call_next(request)
    path = request.url.path
    if not path.startswith("/api/") or path == "/api/health":
        return await call_next(request)
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    client_ip = forwarded or (request.client.host if request.client else "unknown")
    method = request.method.upper()
    if path.startswith("/api/auth/"):
        cap, rate, tier = 30.0, 30.0 / 60.0, "auth"
    elif method in ("POST", "PUT", "PATCH", "DELETE"):
        cap, rate, tier = 120.0, 2.0, "write"
    else:
        cap, rate, tier = 300.0, 5.0, "read"
    ok, retry = limiter.allow(f"{tier}:{client_ip}", cap, rate)
    if not ok:
        return JSONResponse(
            status_code=429,
            content={"detail": "Too many requests. Please slow down."},
            headers={"Retry-After": str(retry)},
        )
    return await call_next(request)
