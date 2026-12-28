import os
import time
from collections import defaultdict
from threading import Lock
from fastapi.responses import JSONResponse


class TokenBucketLimiter:
    def __init__(self):
        self._buckets = defaultdict(lambda: [0.0, time.monotonic()])
        self._lock = Lock()

    def allow(self, key: str, capacity: float, refill_per_sec: float) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            tokens, last = self._buckets[key]
            if last == 0.0:
                tokens = capacity
            else:
                tokens = min(capacity, tokens + (now - last) * refill_per_sec)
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
    if not path.startswith("/api/"):
        return await call_next(request)
    client_ip = request.client.host if request.client else "unknown"
    method = request.method.upper()
    if path.startswith("/api/auth/"):
        cap, rate, tier = 25.0, 25.0 / 60.0, "auth"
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
