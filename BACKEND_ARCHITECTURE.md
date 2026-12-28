# OnChatt — Complete Backend Architecture, Action Flows & API Reference

> **Tech Stack**: Python `3.12` · FastAPI · Uvicorn (`0.0.0.0:8000`) · `psycopg` / `psycopg_pool` (PostgreSQL) · WebSockets · Mailpit SMTP · `ffmpeg` / `yt-dlp`
> **Root**: `backend/` · **Entry Point**: [main.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/main.py)

---

## 1. Backend Module Architecture

```text
backend/
├── main.py                      # App lifecycle, startup schema DDL, Auth, Users, Media, Feed, Chat, Stories, WS
├── db.py                        # psycopg_pool Postgres adapter + SQLite fallback + SQL normalizer
├── auth.py                      # HS256 JWT token utilities, password hashing, require_user/get_current_user, Mailpit SMTP
├── routers/
│   ├── health.py                # GET /api/health (DB check, video capability, SMTP status)
│   ├── sessions.py              # Refresh token rotation, logout, active session management
│   ├── social.py                # Handle availability, blocks, mutes, saved posts, notifications, reports, follow requests, OG share page
│   ├── calls_and_settings.py    # Call signaling & history, user settings (i18n/data_saver/privacy), GDPR export, soft-delete account
│   ├── hashtags.py              # Trending/suggest/detail hashtags, follow/unfollow tags
│   ├── search.py                # Unified search across accounts, tags, posts, and communities
│   ├── community_feed.py        # Global community feed (report-filtered) + community post comments + WS/notif fanout
│   └── community_v2.py          # Owner settings, open/private join requests, approval notifications, owner post edit/delete
├── services/
│   ├── ws.py                    # In-memory WebSocket registry (connections[user_id]), broadcast_ws(), send_to_users()
│   ├── notifications.py         # create_notification() + real-time WS delivery + _format_rel_time()
│   ├── hashtags.py              # Regex hashtag parser & post_hashtags/hashtags indexer
│   ├── pagination.py            # Base64 keyset cursor encode/decode for /api/feed/cursor
│   ├── ratelimit.py             # Request rate-limiting middleware
│   ├── scheduler.py             # Background cleanup jobs
│   └── storage.py               # Media storage & safe URL validation helpers
├── scripts/
│   ├── reset_and_seed_fresh.py  # Fresh DB wipe (preserving auth_accounts) + 20 creators, 20 clubs, 295 initial posts
│   ├── seed_bulk_dummy.py       # Idempotent scale seed: +100 accounts (dummy_u001..100), +200 images, +200 video slots, comments, follows
│   ├── fetch_real_shorts.py     # SearchAPI.io YouTube Shorts + yt-dlp downloader + ffmpeg frame thumbnail extractor
│   └── extract_base64_media.py  # Extracts legacy base64 data-URIs into static files under /media/uploads/
└── media/
    ├── uploads/                 # User avatars/banners/photos, dummy_img_001..200.jpg, dummy_vid_thumb_001..200.jpg
    └── videos/                  # Real vertical Shorts (dummy_vid_001..200.mp4) & meme loops (meme_loop_1..4.mp4)
```

---

## 2. How Every Core Feature & Action Performs

### A. Authentication, Email OTP & Sessions
1. **Request OTP (`POST /api/auth/email/request`)**:
   - Normalizes `email` (lowercase) and `phone` (`normalize_phone`).
   - Generates a random 6-digit numeric code, stores its **SHA-256 hash** in `auth_email_otps` with `expires_at = now + 10 minutes` and `attempts = 0`.
   - Dispatches verification email via `ONCHATT_SMTP_HOST` (local Mailpit on `127.0.0.1:1025`, inbox UI at `http://127.0.0.1:8025`).
2. **Verify OTP (`POST /api/auth/email/verify`)**:
   - Validates code hash, expiry (`<= 10 min`), and max attempts.
   - **Signup protection**: If `purpose == "signup"`, checks `auth_accounts` for duplicate email or duplicate normalized phone (`409 Conflict` if that phone already belongs to an existing account).
   - Creates rows in `users`, `profiles`, and `auth_accounts`, then issues an HS256 JWT (`create_access_token`).
3. **Token Refresh & Session Revocation (`backend/routers/sessions.py`)**:
   - `POST /api/auth/refresh` rotates refresh tokens stored hashed in `sessions`.
   - `GET /api/auth/sessions`, `DELETE /api/auth/sessions/{id}`, and `POST /api/auth/logout` allow per-device revocation.

### B. Dynamic 2-Minute Online Presence & User Directory (`GET /api/users` & `WS /ws/{user_id}`)
1. **WebSocket Lifecycle (`/ws/{user_id}`)**:
   - Requires valid `?token=<JWT>` whose `sub` matches `user_id` (closes with `1008` on mismatch).
   - On **connect**: Registers `connections[user_id] = websocket` and updates `users.last_seen = utc_now_iso()`.
   - Heartbeat loop handles `{"type": "ping"} -> {"type": "pong"}` and relays `{"type": "typing", "conversation_id": ..., "is_typing": ...}` directly to conversation participants via `send_to_users()`.
   - On **disconnect (`finally`)**: Removes socket from `connections` and stamps `users.last_seen = now` again.
2. **User List Resolution (`GET /api/users?viewer_id=...`)**:
   - Evaluates online status dynamically for every user:
     - `True` if `uid in connections` **OR** `(now_dt - last_seen).total_seconds() <= 120` (keeps status `"Online"` for 2 minutes after user closes the app).
     - Otherwise `"Offline"`.
   - Computes `unread` per peer from `messages` (`WHERE (conversation_id = '{me}:%' OR '%:{me}') AND sender_id != me AND (seen IS NULL OR seen = 0)`), `followers_count` (`users.followers_count + COUNT(follows)`), `following_count`, `posts_count`, `is_following`, and `follows_viewer`.

### C. Direct Messaging, E2EE, Unread Seen & Notification Separation
1. **Send Message (`POST /api/messages`)**:
   - Verifies caller is one of the 2 participants in `{userA}:{userB}`.
   - Validates `meme_url` with `is_safe_media_url()`, infers `media_type` (`image`/`video`), and stores E2EE ciphertext (`e2ee:v1:...` or plain text), optional `reply_to_text`, `reply_to_sender`, and `seen = 0` in `messages`.
   - Broadcasts `{"type": "message", ...}` to both participants (`send_to_users`) immediately. Includes `client_id` echo so the sender's optimistic bubble (`local-*`) reconciles cleanly without duplicates.
   - **Critical UX Rule**: Does **NOT** create any row in `notifications` so personal DMs never pollute the Activity bell.
2. **Mark Messages Seen (`POST /api/messages/seen`)**:
   - Called when a user opens a chat or receives a message while actively inside that chat.
   - Updates `messages SET seen = 1` for all incoming messages from `peer_id`.
3. **Message Reactions (`POST /api/messages/{message_id}/react`)**:
   - Toggles emoji reaction (`NULL` if identical emoji sent again) and pushes `{"type": "message_react", ...}` to both participants.
4. **Inbox Previews (`GET /api/conversations/previews`)**:
   - Returns the latest message per conversation for foreground sync (`AppState`).

### D. Feed Posts, Carousel Media, Meme Catalog & Media Uploads
1. **Feed Retrieval (`GET /api/feed` & `GET /api/feed/cursor`)**:
   - Supports `limit` (up to **`800`**), `offset`, `mode=following` (filters `author_id` to viewer's `follows`), `media_type` (`image`/`video`), and `category`.
   - Joins `post_media` items (`url`, `media_type`, `thumb_url`, `position`, `width`, `height`, `duration`, `alt_text`) and recent `post_comments`.
   - Filters out `deleted_at IS NOT NULL`, `archived_at IS NOT NULL`, posts by blocked/muted users, and **any post reported by `viewer_id`**.
2. **Meme Catalog (`GET /api/memes/catalog`)**:
   - Queries up to **400** random videos (`WHERE media_type = 'video'`) + **400** random images (`WHERE media_type != 'video'`) (`ORDER BY RANDOM()`), ensuring all 310+ videos and 385+ images are richly available across Explore Memes (`All`, `Images`, `Video`) and Discover.
3. **Multipart & Base64 Media Upload**:
   - `POST /api/media/upload`: Validates extension & size (up to **150 MB** for `.mp4/.mov/.webm`, **10 MB** for `.jpg/.png/.webp/.gif`), saves under `backend/media/uploads/`, and serves statically via `/media`.
   - `POST /api/media/upload-base64`: Decodes `data:image/...;base64,...` JSON payloads reliably from Android camera/cropper URIs for profile avatars & community banners.
4. **Post Creation & Full CRUD (`POST/PATCH/DELETE /api/feed`)**:
   - Creating a post validates up to 10 media items, writes `feed_posts` + `post_media`, indexes `#hashtags` (`services/hashtags.py`), and broadcasts `feed_post_created`.
   - `PATCH /api/feed/{id}` updates caption (`edited_at = now`), `location`, `hide_like_count`, `comments_disabled`, `pinned` (`pinned_at`), or `media_items`, broadcasting `feed_post_updated`.
   - `DELETE /api/feed/{id}` performs a **30-day soft-delete** (`deleted_at = now`); `/archive`, `/unarchive`, `/restore`, and `GET /api/me/archived-posts` manage archive recovery.

### E. Threaded Comments & Likes
- `POST /api/feed/{post_id}/comments`: Checks `comments_disabled`, supports nested replies via optional `parent_id` and `reply_to_author`, increments `feed_posts.comments`, creates a `comment` notification for the post author, and broadcasts updates.
- `POST /api/feed/{post_id}/like` and `POST /api/comments/{comment_id}/like`: Updates like counts and triggers a `like` notification to the post owner.
- Community equivalents live in [community_feed.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/routers/community_feed.py) (`GET/POST /api/community-posts/{post_id}/comments` + `community_post_comment` WS broadcast).

### F. Report & Global Auto-Moderation System ([social.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/routers/social.py))
When `POST /api/reports` receives `{ entity_type, entity_id, reason, details }`:
1. **Deduplication**: Checks if `(reporter_id, entity_type, entity_id)` already exists in `reports`; inserts new record with UUID `id`, `status='open'`, and UTC timestamp if new.
2. **Instant Per-User Hide**:
   - `query_feed_posts()` in `main.py` excludes `NOT EXISTS (SELECT 1 FROM reports WHERE entity_type='post' AND entity_id=CAST(feed_posts.id AS TEXT) AND LOWER(reporter_id)=LOWER(?))`.
   - `list_community_feed()` in `community_feed.py` excludes `entity_type='community_post'` for the reporter using the exact `CAST(p.id AS TEXT)` predicate (so one community report hides only that post, never the whole feed).
3. **Global Auto-Removal Threshold (`> 10` Reports)**:
   - Counts distinct reporters (`COUNT(DISTINCT LOWER(reporter_id))`).
   - Once distinct reporters reach **`11+` (`report_count > 10`)**:
     - For `entity_type == 'post'`: soft-deletes in `feed_posts` (`SET deleted_at = now`).
     - For `entity_type == 'community_post'`: deletes from `community_posts`.
     - Broadcasts `{"type": "feed_post_deleted", "post_id": int(eid)}` over WebSocket so every connected client removes the post live.

### G. Stories & Viewer Tracking
- `POST /api/stories`: Creates story expiring in **+24 hours** (`expires_at`), broadcasts `story_added`.
- `POST /api/stories/{id}/view`: Inserts `(story_id, viewer_id, viewed_at)` using `INSERT OR IGNORE` so repeat views don't duplicate; on first view (`rowcount > 0`), sends a `story_view` notification to the story author.
- `GET /api/stories?viewer_id=...`: Filters active stories (`expires_at > now`), computes `viewed_by_me` and `views_count`, and **only for stories authored by `viewer_id`**, joins `story_views` + `users` to return the full `viewers` list with localized time (`viewed_at` formatted like `'05:52 PM'`).

### H. Communities v1 & Private Approvals ([community_v2.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/routers/community_v2.py))
- Open communities join immediately via `POST /api/communities/{id}/join`.
- Private communities (`privacy='private'`) route `POST /api/communities/{id}/request-join` into `community_join_requests` (`status='pending'`) and send an interactive `community_join_request` notification to `host_id`.
- Host approval (`POST /api/community-requests/{req_id}/approve|reject`) updates request status, adds member on approve, notifies requester (`community_join_response`), and broadcasts `community_join`.
- Community owners can update banner, name, category, privacy, `allow_member_posts`, and `allow_comments` via `PATCH /api/communities/{id}/settings`, and edit/delete club posts via `PATCH/DELETE /api/community-posts/{id}`.

---

## 3. Complete HTTP & WebSocket Endpoint Reference

| Domain | Method & Path | Purpose |
|---|---|---|
| **Health** | `GET /api/health` | DB health, `has_video` flag, SMTP config status |
| **Auth** | `POST /api/auth/email/request`, `POST /api/auth/email/verify` | 6-digit email OTP login & signup |
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` | Phone/password auth & current user inspection |
| **Sessions** | `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/sessions`, `DELETE /api/auth/sessions/{id}` | Refresh rotation & device session revocation |
| **Media** | `GET /api/memes/catalog`, `POST /api/media/upload`, `POST /api/media/upload-base64`, `/media/*` | Random video/image pool, multipart/base64 uploads, static serving |
| **Users & Graph** | `GET /api/users`, `GET /api/users/{id}`, `GET /api/users/handle-available`, `PUT /api/users/{id}/public-key` | Directory (2-min online state + unread), profile summary, handle check, E2EE key |
| **Follows & Safety** | `GET /api/follows/{id}`, `GET /api/users/{id}/connections`, `POST /api/users/{id}/follow`, `GET /api/me/follow-requests`, `POST /api/me/follow-requests/{req_id}/{action}` | Following/Followers/Mutuals lists, follow toggle, private follow requests |
| **Blocks/Mutes** | `POST/DELETE /api/users/{id}/block`, `GET /api/me/blocks`, `POST/DELETE /api/users/{id}/mute` | User blocking (also severs follows) & post/story muting |
| **Profiles** | `GET /api/profile/{id}`, `PUT /api/profile/{id}`, `GET /api/profile/{id}/posts` | Read/update own profile & pinned-first posts |
| **Feed & Archive** | `GET /api/feed`, `GET /api/feed/cursor`, `GET /api/feed/{id}`, `POST /api/feed`, `PATCH /api/feed/{id}`, `DELETE /api/feed/{id}`, `POST /api/feed/{id}/archive\|unarchive\|restore`, `GET /api/me/archived-posts` | Paginated/cursor feed, multi-media post CRUD, 30-day archive/restore |
| **Engagement** | `POST /api/feed/{id}/like`, `GET/POST /api/feed/{id}/comments`, `POST /api/comments/{id}/like` | Post likes & threaded comment likes |
| **Bookmarks & Reports** | `GET/POST/DELETE /api/me/saved`, `POST /api/reports`, `GET /s/{entity_type}/{entity_id}` | Server saved bookmarks, moderation reporting, OpenGraph share redirect |
| **Notifications** | `GET /api/notifications`, `POST /api/notifications/read-all` | Non-DM Activity stream & mark-all-read |
| **Communities** | `GET/POST /api/communities`, `PATCH /api/communities/{id}/settings`, `POST /api/communities/{id}/join`, `POST /api/communities/{id}/request-join`, `POST /api/community-requests/{req_id}/{action}` | Community directory, settings, open/private membership |
| **Community Posts** | `GET /api/community-feed`, `GET/POST /api/communities/{id}/posts`, `PATCH/DELETE /api/community-posts/{id}`, `POST /api/community-posts/{id}/like`, `GET/POST /api/community-posts/{id}/comments` | Community feed, club posts, owner moderation, likes & comments |
| **Messages** | `GET /api/conversations/previews`, `GET /api/conversations/{id}/messages`, `POST /api/messages`, `POST /api/messages/seen`, `POST /api/messages/{id}/react` | Direct chat history, E2EE send, seen state, emoji reactions |
| **Stories** | `GET /api/stories`, `POST /api/stories`, `POST /api/stories/{id}/view`, `DELETE /api/stories/{id}` | 24h stories, viewer recording & list |
| **Search & Tags** | `GET /api/search`, `GET /api/hashtags/trending`, `GET /api/hashtags/suggest`, `GET /api/hashtags/{tag}`, `POST /api/hashtags/{tag}/follow` | Unified search & hashtag feeds |
| **Calls & Settings** | `POST /api/calls`, `POST /api/calls/{id}/token`, `POST /api/calls/{id}/{action}`, `GET /api/calls/history`, `GET/PUT /api/me/settings`, `POST /api/me/export`, `DELETE /api/me` | Call state/tokens, settings (`en`/`hi`/`mr`, `data_saver`, `last_seen_privacy`), GDPR export, account deletion |
| **WebSocket** | `WS /ws/{user_id}?token=...` | Bidirectional events: `ping`/`pong`, `typing`, `message`, `message_react`, `notification`, `follow_update`, `community_created`, `community_join`, `community_post`, `community_post_comment`, `story_added`, `story_deleted`, `feed_post_created`, `feed_post_updated`, `feed_post_deleted`, `call_incoming`, `call_active`, `call_declined`, `call_ended` |
