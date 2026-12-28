# OnChatt Architecture & Autonomous Build Decisions

- **2026-12-20**: Following `MASTER_PLAN.md` autonomous mode. Keeping FastAPI modular monolith with `/api` prefix, SQLite + PostgreSQL dual compatibility, and Expo SDK 58 6-page pager architecture.
- **2026-12-20**: Third-party credentials (SMS OTP, Expo Push, LiveKit, S3, Redis) default to mock/in-memory fallbacks when env vars are unset so local dev and tests run with zero external keys.
- **2026-12-20**: All new tables use `TEXT` UUIDv4 hex IDs, ISO-8601 UTC timestamps, and soft deletes (`deleted_at`) where applicable.
- **2026-12-20**: Removed 403-returning external sample MP4 URLs from `seedData.js`; kept 4 local `/media/videos/meme_loop_*.mp4` loops + MDN `flower.mp4` (all verified HTTP 200).
