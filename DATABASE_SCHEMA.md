# OnChatt — Complete Database Schema, Flows & Scripts

> **Primary Engine**: PostgreSQL (Docker container `offchatt-postgres-1`, `127.0.0.1:55432`, database `onchatt`, persistent volume `onchatt_postgres`)
> **Compatibility Adapter**: [db.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/db.py) — exposes `connect_db()` with `psycopg_pool`, rewriting SQLite `?` placeholders, `INSERT OR IGNORE`, and `AUTOINCREMENT` into PostgreSQL `ON CONFLICT DO NOTHING`, `BIGSERIAL`, and `RETURNING <pk>` automatically.

---

## 1. Database Compatibility & Indexing Behavior ([db.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/db.py))

- When `ONCHATT_DATABASE_URL` starts with `postgres://` or `postgresql://`, `DictCursor` normalizes queries transparently:
  - `?` → `%s`
  - `INSERT OR IGNORE INTO ...` → `INSERT INTO ... ON CONFLICT DO NOTHING`
  - Auto-appends `RETURNING id` (or `user_id` for `profiles`, `email` for `auth_email_otps`; omitted for composite join tables like `follows`, `blocks`, `mutes`, `saved_posts`, `story_views`, `community_members`, `hashtag_follows`, `call_participants`, `user_settings`, `device_tokens`, `post_hashtags`, `schema_migrations`).
- Composite / partial hot-path indexes created during startup DDL ensure fast feed scans, report exclusions, unread message aggregation, and nested comment lookups at scale.

---

## 2. Live Schema Catalog (All 31 Tables)

### A. Authentication, Sessions & User Settings (6 Tables)

| Table (Live Rows) | Columns & Data Types | Indexes & Constraints | Purpose & Data Flow |
|---|---|---|---|
| **`auth_accounts`** (3) | `id` (`bigint`), `user_id` (`text`), `phone` (`text`), `password_hash` (`text`), `created_at` (`timestamptz`), `updated_at` (`timestamptz`), `provider` (`text`), `google_subject` (`text`), `email` (`text`), `mobile_verified` (`bigint`) | PK `id`; UNIQUE on `user_id`, `phone`, `google_subject`, `email`; `idx_auth_phone` | Links verified credentials (`email`, `phone`, `provider`) to `users.id`. Enforces unique phone & email per account on OTP signup |
| **`auth_email_otps`** (5) | `email` (`text`), `phone` (`text`), `name` (`text`), `purpose` (`text`), `code_hash` (`text`), `expires_at` (`timestamptz`), `attempts` (`integer`), `created_at` (`timestamptz`) | PK `email` | Stores hashed 6-digit OTPs (`10m` TTL) requested by login/signup before issuing JWTs |
| **`sessions`** (0) | `id` (`text`), `user_id` (`text`), `refresh_hash` (`text`), `device_name` (`text`), `created_at` (`text`), `expires_at` (`text`), `revoked_at` (`text`) | PK `id`; `idx_sessions_user`, `idx_sessions_hash` | Tracks refresh tokens per device for rotation and selective session logout |
| **`user_settings`** (1) | `user_id` (`text`), `language` (`text`), `data_saver` (`bigint`), `last_seen_privacy` (`text`), `push_enabled` (`bigint`), `updated_at` (`text`) | PK `user_id` | Stores persisted app language (`en`/`hi`/`mr`), data saver, privacy, and push preferences |
| **`device_tokens`** (0) | `user_id` (`text`), `token` (`text`), `platform` (`text`), `updated_at` (`text`) | Composite PK `(user_id, token)` | Push notification device registration tokens |
| **`schema_migrations`** (7) | `version` (`text`), `applied_at` (`text`) | PK `version` | Tracks idempotent backend schema migrations applied at startup |

---

### B. Users, Profiles & Social Safety Graph (6 Tables)

| Table (Live Rows) | Columns & Data Types | Indexes & Constraints | Purpose & Data Flow |
|---|---|---|---|
| **`users`** (123) | `id` (`text`), `name` (`text`), `handle` (`text`), `status` (`text`), `color` (`text`), `avatar` (`text`), `unread` (`integer`), `bio` (`text`), `followers_count` (`integer`), `role` (`text`), `verified` (`integer`), `specialty` (`text`), `avatar_url` (`text`), `banner_url` (`text`), `public_key` (`text`), `is_private` (`bigint`), `website` (`text`), `last_seen` (`text`), `deleted_at` (`text`) | PK `id` | Core account directory (3 owner/auth + 20 initial creators + 100 dummy users `dummy_u001..100`). **Important**: `followers_count` is summed with `COUNT(follows)` on read so seeded accounts store `0` to avoid double-counting. `last_seen` updates on WS connect/disconnect (`120s` live Online window). `public_key` stores NaCl E2EE public key |
| **`profiles`** (3) | `user_id` (`text`), `name`, `handle`, `bio`, `link`, `avatar`, `role`, `verified`, `avatar_url`, `banner_url`, `color` | PK `user_id` | Authenticated user's editable profile fields synced alongside `users` via `PUT /api/profile/{id}` |
| **`follows`** (633) | `follower_id` (`text`), `target_id` (`text`), `created_at` (`text`) | PK `(follower_id, target_id)`; `idx_follows_follower`, `idx_follows_target` | Directed follower graph powering Following feeds, Mutual followers queries, and live counts |
| **`follow_requests`** (0) | `id` (`text`), `requester_id` (`text`), `target_id` (`text`), `status` (`text`), `created_at` (`text`) | PK `id`; `idx_follow_req_target (target_id, status)` | Pending follow requests for private user profiles (`accept` inserts into `follows`) |
| **`blocks`** (0) | `blocker_id` (`text`), `blocked_id` (`text`), `created_at` (`text`) | Composite PK `(blocker_id, blocked_id)` | Blocking another user deletes any mutual `follows` rows and hides their content |
| **`mutes`** (0) | `muter_id` (`text`), `muted_id` (`text`), `mute_posts` (`bigint`), `mute_stories` (`bigint`), `created_at` (`text`) | Composite PK `(muter_id, muted_id)` | Suppresses posts/stories/chat alerts from muted accounts |

---

### C. Feed Posts, Carousel Media, Comments, Hashtags & Saved (7 Tables)

| Table (Live Rows) | Columns & Data Types | Indexes & Constraints | Purpose & Data Flow |
|---|---|---|---|
| **`feed_posts`** (695) | `id` (`bigint`), `author_id` (`text`), `name` (`text`), `handle` (`text`), `time` (`text`), `meme_url` (`text`), `media_type` (`text`), `caption` (`text`), `likes` (`integer`), `comments` (`integer`), `category` (`text`), `created_at` (`text`), `location` (`text`), `alt_text` (`text`), `edited_at` (`text`), `archived_at` (`text`), `deleted_at` (`text`), `pinned_at` (`text`), `hide_like_count` (`bigint`), `comments_disabled` (`bigint`) | PK `id`; `idx_feed_author`, `idx_feed_category`, `idx_feed_archived`, `idx_feed_deleted`, `idx_feed_posts_active (deleted_at, archived_at, id DESC)` | Unified Explore / Discover / Profile feed (`310` videos + `385` images currently live). Soft-delete (`deleted_at`) preserves posts 30 days for Archive recovery and is set automatically if reports exceed `10` |
| **`post_media`** (400) | `id` (`bigint`), `post_id` (`integer`), `media_type` (`text`), `url` (`text`), `thumb_url` (`text`), `position` (`bigint`), `width` (`integer`), `height` (`integer`), `duration` (`real`), `alt_text` (`text`) | PK `id`; `idx_post_media_post (post_id, position)` | Multi-media carousel slides + video thumbnails (`/media/uploads/dummy_vid_thumb_001..200.jpg`), duration (`15-60s`), and dimensions (`width × height`) |
| **`post_comments`** (1404) | `id` (`bigint`), `post_id` (`bigint`), `parent_id` (`bigint`), `reply_to_author` (`text`), `author` (`text`), `text` (`text`), `likes` (`integer`), `created_at` (`text`) | PK `id`; `idx_comments_post`, `idx_comments_parent`, `idx_post_comments_post_id (post_id, id DESC)` | Top-level comments and nested replies (`parent_id` links to root comment) used across Explore, Discover, and Profile modals |
| **`saved_posts`** (0) | `user_id` (`text`), `post_url` (`text`), `media_type` (`text`), `title` (`text`), `author` (`text`), `created_at` (`text`) | Composite PK `(user_id, post_url)` | Server-synced bookmark collection (`GET/POST/DELETE /api/me/saved`) alongside client `AsyncStorage` collection |
| **`hashtags`** (0) | `id` (`text`), `tag_lower` (`text`), `display` (`text`), `post_count` (`bigint`) | PK `id`; UNIQUE `tag_lower` | Master registry of extracted `#hashtags` with frequency counts for Trending/Suggest |
| **`post_hashtags`** (0) | `post_id` (`text`), `hashtag_id` (`text`), `created_at` (`text`) | Composite PK `(post_id, hashtag_id)` | Many-to-many join between posts and hashtags |
| **`hashtag_follows`** (0) | `user_id` (`text`), `tag_lower` (`text`), `created_at` (`text`) | Composite PK `(user_id, tag_lower)` | Tracks hashtags followed by each user |

---

### D. Communities, Membership & Discussions (5 Tables)

| Table (Live Rows) | Columns & Data Types | Indexes & Constraints | Purpose & Data Flow |
|---|---|---|---|
| **`communities`** (21) | `id` (`text`), `name` (`text`), `category` (`text`), `description` (`text`), `banner_color` (`text`), `host_id` (`text`), `host_name` (`text`), `host_role` (`text`), `members_count` (`integer`), `created_at` (`text`), `banner_url` (`text`), `privacy` (`text`), `allow_member_posts` (`bigint`), `allow_comments` (`bigint`) | PK `id` | Creator & interest clubs; supports `open` or `private` mode, banner uploads, and owner posting/comment permissions |
| **`community_members`** (139) | `community_id` (`text`), `user_id` (`text`), `joined_at` (`text`) | PK `(community_id, user_id)`; `idx_community_members_user` | Active community memberships |
| **`community_join_requests`** (0) | `id` (`text`), `community_id` (`text`), `user_id` (`text`), `status` (`text`), `created_at` (`text`) | PK `id` | Pending/Approved/Rejected membership requests for `privacy='private'` communities |
| **`community_posts`** (64) | `id` (`bigint`), `community_id` (`text`), `author_id` (`text`), `author_name` (`text`), `author_handle` (`text`), `author_role` (`text`), `kind` (`text`), `text` (`text`), `media_url` (`text`), `media_type` (`text`), `likes` (`integer`), `created_at` (`text`) | PK `id`; `idx_community_posts_comm (community_id, id)` | Posts inside Community Feed & individual hubs; automatically filtered against `reports (entity_type='community_post')` and deleted globally if `> 10` distinct reporters flag one |
| **`community_post_comments`** (2) | `id` (`bigint`), `post_id` (`integer`), `author_id` (`text`), `author_name` (`text`), `author_handle` (`text`), `text` (`text`), `created_at` (`text`) | PK `id` | Threaded replies inside the inline `<CommentsSheet />` on Community Feed posts |

---

### E. Direct Messaging, Stories, Notifications, Safety & Calls (7 Tables)

| Table (Live Rows) | Columns & Data Types | Indexes & Constraints | Purpose & Data Flow |
|---|---|---|---|
| **`messages`** (35) | `id` (`bigint`), `conversation_id` (`text`), `sender_id` (`text`), `text` (`text`), `meme_url` (`text`), `media_type` (`text`), `reply_to_text` (`text`), `reply_to_sender` (`text`), `reaction` (`text`), `created_at` (`text`), `seen` (`bigint`) | PK `id`; `idx_messages_conv (conversation_id, id)`, `idx_messages_sender (sender_id, created_at)` | Stores 1:1 E2EE chat messages (`conversation_id` sorted `'a:b'`), quote replies, meme/video forwards, emoji reaction, and read state (`seen`: `0` unread → `1` read via `POST /api/messages/seen`) |
| **`stories`** (3) | `id` (`bigint`), `author_id` (`text`), `author_name` (`text`), `author_handle` (`text`), `author_avatar` (`text`), `author_color` (`text`), `caption` (`text`), `media_url` (`text`), `media_type` (`text`), `bg_color` (`text`), `created_at` (`text`), `expires_at` (`text`) | PK `id`; `idx_stories_expires (expires_at, id)` | Ephemeral 24-hour image, video, and text stories; expired rows (`expires_at <= now`) excluded from `GET /api/stories` |
| **`story_views`** (2) | `story_id` (`bigint`), `viewer_id` (`text`), `viewed_at` (`text`) | Composite PK `(story_id, viewer_id)` | Deduplicated story viewer receipts joined with `users` for story authors (`viewed_at` formatted in viewers sheet) |
| **`notifications`** (89) | `id` (`text`), `user_id` (`text`), `actor_id` (`text`), `type` (`text`), `entity_type` (`text`), `entity_id` (`text`), `text` (`text`), `read_at` (`text`), `created_at` (`text`) | PK `id` | Activity panel notifications (`like`, `comment`, `follow`, `follow_accept`, `story_view`, `community_join_request`, `community_join_response`); personal DM notifications are filtered out at read time |
| **`reports`** (6) | `id` (`text`), `reporter_id` (`text`), `entity_type` (`text`), `entity_id` (`text`), `reason` (`text`), `status` (`text`), `created_at` (`text`) | PK `id`; `idx_reports_entity_reporter (entity_type, entity_id, reporter_id)` | Safety audit log recording reporter, target entity (`post` or `community_post`), entity ID, reason, and timestamp. Drives per-user feed hiding and `> 10`-report global removal |
| **`calls`** (0) | `id` (`text`), `type` (`text`), `conversation_id` (`text`), `initiator_id` (`text`), `status` (`text`), `started_at` (`text`), `answered_at` (`text`), `ended_at` (`text`) | PK `id` | Audio/video call signaling records (`ringing`, `active`, `declined`, `ended`) |
| **`call_participants`** (0) | `call_id` (`text`), `user_id` (`text`), `joined_at` (`text`) | Composite PK `(call_id, user_id)` | Tracks users who joined a call session |

---

## 3. Core Database Action Queries (Data Flows)

1. **Feed Query & Report Suppression (`GET /api/feed`)**:
   - Reads `feed_posts` where `deleted_at IS NULL AND archived_at IS NULL`, excludes rows whose `(entity_type='post', entity_id=CAST(id AS TEXT), reporter_id=viewer)` exists in `reports`, excludes blocked/muted authors, joins ordered `post_media`, attaches nested `post_comments`, and sorts newest-first (before frontend per-session shuffle).
2. **Report Insertion & Global Purge Threshold (`POST /api/reports`)**:
   - Inserts once per `(reporter_id, entity_type, entity_id)` → immediately runs `SELECT COUNT(DISTINCT LOWER(reporter_id)) FROM reports WHERE entity_type=? AND entity_id=?` → if `> 10`, sets `feed_posts.deleted_at = now` (or deletes `community_posts` row) inside the same transaction.
3. **Unread Inbox & Top-Sorting Source (`GET /api/users`)**:
   - Aggregates `COUNT(*) FROM messages WHERE (conversation_id LIKE '{me}:%' OR '%:{me}') AND sender_id != me AND (seen IS NULL OR seen = 0) GROUP BY sender_id` so the mobile inbox immediately knows which peers have unread messages and pins them above all read threads.
4. **Profile Post Grid + Pinning (`GET /api/profile/{id}/posts`)**:
   - Returns non-archived, non-deleted posts owned by `user_id` ordered so `pinned_at IS NOT NULL` items appear first.

---

## 4. Seed, Media Pipeline & Migration Scripts (`backend/scripts/` & `backend/`)

| Script | Execution Behavior | Resulting Database & Media State |
|---|---|---|
| **[reset_and_seed_fresh.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/scripts/reset_and_seed_fresh.py)** | Preserves `auth_accounts`, wipes content/social tables cleanly, seeds 20 initial creators, 20 communities, follows, and initial posts | Clean baseline without touching verified login credentials |
| **[seed_bulk_dummy.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/scripts/seed_bulk_dummy.py)** | Idempotently inserts `+100` accounts (`dummy_u001..100` with `followers_count=0`), generates `+200` stylized JPEG cards (`dummy_img_001..200.jpg`), prepares `+200` video post slots, populates `post_media`, `post_comments`, and `follows` | Brings `users` to **123**, `feed_posts` to **695** (`310` videos + `385` images), `post_comments` to **1404**, and `follows` to **633** |
| **[fetch_real_shorts.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/scripts/fetch_real_shorts.py)** | Queries **SearchAPI.io** (`youtube_shorts` engine across comedy/travel/gaming/cars/fitness/tech/art), downloads real vertical H.264/AAC MP4s via **`yt-dlp`** into `media/videos/dummy_vid_001..200.mp4`, extracts mid-frame thumbnails via **`ffmpeg`** (`dummy_vid_thumb_001..200.jpg`), and updates `feed_posts.caption` + `post_media` duration/dimensions | Replaced synthetic dummy clips with 200 real short-form vertical videos (`15–60s`) + JPEG thumbnails |
| **[extract_base64_media.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/scripts/extract_base64_media.py)** | Converts inline `data:image/...` strings on `users`/`communities` rows into files under `/media/uploads/` | Shrinks JSON payload size over `/api/users` and `/api/communities` |
| **[migrate_sqlite_to_postgres.py](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/backend/migrate_sqlite_to_postgres.py)** | Copies historical rows from local `onchatt.db` into PostgreSQL `onchatt` | One-time migration bridge from SQLite to PostgreSQL |
