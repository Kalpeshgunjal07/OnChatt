# OnChatt — Verified Project Documentation

OnChatt is an Android-first social messaging, stories, meme feed, and community platform built with **React Native (Expo SDK 58)** and a **FastAPI** backend backed by **PostgreSQL** (with **SQLite** fallback for local/isolated testing).

This document reflects the verified state of the repository, including exact package versions, database tables, API routes, WebSocket events, test results, current single-node bottlenecks, and the architecture required to scale toward millions of concurrent users.

---

## 1. System Architecture

```mermaid
flowchart LR
    Mobile["Android App (Expo / React Native 0.88.2)"] -->|"REST JSON + Bearer JWT"| API["FastAPI Backend (uvicorn :8000)"]
    Mobile -->|"WebSocket /ws/{user_id}?token=..."| API
    Mobile -->|"Multipart upload + Bearer JWT"| API
    API -->|"psycopg_pool (1..20) or SQLite"| DB[("PostgreSQL 16 / SQLite")]
    API -->|"Static files /media/*"| Disk[("Local Media Disk")]
    API -->|"Optional SMTP OTP"| SMTP["SMTP / Mailpit (:1025)"]
    Mobile -->|"Local cache + keys"| Storage[("AsyncStorage")]
```

---

## 2. Verified Tech Stack

### Mobile (`mobile/package.json`)
| Layer | Package | Version |
| --- | --- | --- |
| Runtime / Framework | `expo` | `~58.1.3` |
| UI Runtime | `react` / `react-native` | `19.3.0` / `0.88.2` |
| Layout & Safe Area | `react-native-safe-area-context` | `~5.11.1` |
| Icons & Typography | `@expo/vector-icons` | `^15.1.1` |
| Fonts | `expo-font`, `@expo-google-fonts/inter`, `@expo-google-fonts/plus-jakarta-sans` | `~58.0.12`, `^0.4.3`, `^0.4.2` |
| Local Persistence | `@react-native-async-storage/async-storage` | `2.2.0` |
| Camera & Media | `expo-camera`, `expo-image-picker`, `expo-media-library` | `~58.0.15`, `~58.0.10`, `~58.0.15` |
| Video Playback | `expo-video` | `~58.0.14` |
| App Config / Build | `expo-constants`, `expo-build-properties`, `expo-status-bar` | `~58.0.16`, `~58.0.12`, `~58.0.6` |
| E2EE Primitives | `tweetnacl` | `^1.0.3` |
| Linting | `eslint`, `eslint-config-expo` | `^9.0.0`, `~58.0.4` |

### Backend (`backend/requirements.txt`)
| Layer | Package | Version |
| --- | --- | --- |
| API Framework | `fastapi` | `0.115.6` |
| ASGI Server | `uvicorn[standard]` | `0.34.0` |
| Multipart Uploads | `python-multipart` | `0.0.6` |
| PostgreSQL Driver | `psycopg[binary]` | `3.2.10` |
| Connection Pooling | `psycopg-pool` | `3.2.6` |
| Password Hashing | `bcrypt` | `4.2.1` |
| Auth Tokens | `PyJWT` | `2.10.1` |
| Env Loading | `python-dotenv` | `1.0.1` |
| Container Runtime | `python:3.12-slim` (`backend/Dockerfile`) | Python 3.12 |

### Local Infrastructure (`docker-compose.yml`)
- **PostgreSQL**: `postgres:16-alpine` on `127.0.0.1:55432:5432` (volume `onchatt_postgres`)
- **Mailpit (dev SMTP)**: `axllent/mailpit:latest` on HTTP `127.0.0.1:8025` and SMTP `127.0.0.1:1025`
- **Live Android Preview**: Expo Go + `scrcpy` v5.0.1 over ADB

### Platform Notes
- In **Expo Go** on Android, `expo-media-library` cannot enumerate the full device gallery due to Android/Play policy restrictions; the Story/Post creator triggers the **native Android Photo Picker** via `expo-image-picker` directly on swipe-up or gallery tap.
- `mobile/app.json` enables `usesCleartextTraffic: true` via `expo-build-properties` for local LAN API development (`extra.apiUrl`).

---

## 3. Application Flow

### Startup & Authentication
1. On launch, `App.js` loads bundled Inter & Plus Jakarta Sans fonts, restores theme, API URL, auth session token, and E2EE keypair from `AsyncStorage`.
2. Unauthenticated users see `AuthScreen` supporting:
   - Email OTP signup/login (`/api/auth/email/request` + `/api/auth/email/verify`)
   - Phone + password registration/login (`/api/auth/register` + `/api/auth/login`)
   - Session validation via `/api/auth/me`
3. When signed in, the app hydrates users, follows, profile, personal posts, communities, feed, and stories from the backend and opens an authenticated WebSocket (`/ws/{user_id}?token=<jwt>`).

### Primary Navigation — Always-Mounted 6-Page Horizontal Pager
To prevent double-renders, tab flicker, and lazy-load lag, `mobile/App.js` keeps a 6-page native horizontal paging `ScrollView` always mounted:

`[0: AddStory | 1: Chats | 2: Explore | 3: Notifications | 4: Community | 5: Profile]`

- Swiping **left** from `Chats` (index 1) glides into the full-screen `InstagramStoryCreator` (index 0).
- All 5 main tabs support smooth horizontal swiping and bottom tab bar switching (tracked via `onScrollBeginDrag`, `onScroll`, and `programmaticTargetIdxRef`).

### Core Feature Flows
- **Stories & Creator (`StoriesBar.jsx`, `StoryModals.jsx`, `InstagramStoryCreator.jsx`)**:
  - `POST` and `STORY` modes with full-screen `CameraView`, flash/flip/shutter controls, and native Photo Picker gallery trigger on swipe-up/tap.
  - 10 filter presets, draggable text overlay toggled via `Aa` button on media, text styling controls (color, size, align, pill), and solid background swatches for text-only stories.
  - Unified `PanResponder` story viewer with animated top progress bars (`5.5s` photo/text, `10s` video), tap left/right navigation, swipe down to close, smooth transitions, and `pointerEvents="none"` on video surfaces.
  - Photo/video stories render on a pure `#000000` background (`bg_color` applies only to text-only stories). Swiping at the first/last story resists and springs back instead of closing.
  - Tapping **`N views`** on your own story pauses playback and opens an animated in-place **Viewers** bottom sheet (with swipe-down-to-close).
  - Author ownership matching is case-insensitive (`groupStoriesByAuthor` and viewer delete controls).
- **Direct Chats, E2EE & In-Chat Explore (`ChatsListScreen.jsx`, `ChatRoomScreen.jsx`, `ChatMemeExploreModal.jsx`, `e2ee.js`)**:
  - Clean chat rows showing avatar presence dot, last message time, and unread count badge; header shows `Online`, `Typing...`, or `Last seen recently` (no lock icon or E2EE label in UI).
  - Full-screen **Start a chat** (`NewChatModal` in `Modals.jsx`) with fixed search bar and full-height contact list.
  - Message composer supports text, replies, emoji reactions, image/video uploads (authenticated `Bearer` JWT), and meme picker (`ChatMemeExploreModal`).
  - Tapping any shared image/video in chat opens `ChatMemeExploreModal` with that post at index `0` followed by infinite-scrolling memes/videos.
  - `ChatMemeExploreModal` cards feature: author header (`Avatar`, name, `@handle`, `Follow/Following`, tap to open `UserProfileModal`), `300px` image / `480px` `textureView` video (tap to pause/play, bottom `Video` badge, centered minimal `play`, mute/unmute), **`Send to chat`** pill (stays open and turns blue `Sent`), **Like** pill, **Comments** pill (opens tall `CommentsSheet`), **Share** button (opens tall `ShareMemeSheet`), **Save** bookmark button (`#1D9BF0` when saved), and 3-comment preview.
  - Client-side `tweetnacl` box encryption (`e2ee:v1:<nonce>:<ciphertext>`) using recipient `public_key` stored on `users.public_key`.
- **Explore Feed, Full-Height Video Tab & Post CRUD (`ExploreScreen.jsx`, `PostDetailModal.jsx`, `VideoMemePlayer.jsx`, `CommentsSheet.jsx`, `ShareMemeSheet.jsx`)**:
  - Filter tabs: `All`, `Following`, `Video` (plus `Liked`).
  - In `All` / `Following`: rounded `20px` cards with unified pill action bar (**Like** pill, **Comments** pill, **Share** pill, right-aligned **Save** bookmark), double-tap to like with `HeartBurstOverlay`, and `Comments` preview.
  - In **`Video`** tab: full-height **1-by-1 vertical paging** (`pagingEnabled`, `snapToInterval={listHeight}`, `disableIntervalMomentum`) stopping cleanly above the floating bottom navbar (`marginBottom: 76`), showing all backend + `12` `videoMemeCatalog` videos with bold white right-side controls and bottom-left author/Follow/caption.
  - Full CRUD for post owners via an Instagram-style bottom-sheet menu (`⋮`): **Share**, **Profile**, **Edit post** (`PATCH /api/feed/{id}`), and **Delete post** (`DELETE /api/feed/{id}`), synced live via WebSocket (`feed_post_created`, `feed_post_updated`, `feed_post_deleted`).
  - Threaded comments with likes, replies, and `Most Liked` / `Most Recent` sorting.
- **Saved Collection (`App.js`, `Modals.jsx` `SavedCollectionScreen`)**:
  - Bookmarked posts persist in `AsyncStorage` (`onchatt_saved_posts_v1`).
  - Accessible from **Settings → Saved**, opening a full-screen **3×3 grid**; tapping any tile opens that single post with the full unified card UI (author, Follow, `textureView` video controls, Comments, Share, and blue unsave bookmark).
- **Communities (`FriendsScreen.jsx`)**:
  - Create communities, join/leave, post text/images/videos (authenticated upload), and like community posts with real-time WebSocket updates.
- **Profiles & Connections (`ProfileScreen.jsx`, `UserProfileModal.jsx`)**:
  - Identical `heroCard` (`borderRadius: 22`), `coverBanner` (`height: 96, padding: 12`), and `coverGlow` layout across own profile and every visited user profile.
  - Clean 3×3 post grid with `Posts`, `Liked`, and `Tagged` tabs and bottom-border active indicator.
  - Clicking **Followers** or **Following** on any user opens a real backend-driven connections modal (`GET /api/users/{id}/connections?kind=followers|following`) with loading and empty states.
- **Consistent UI & Swipe Gestures (`useSwipeBack.js`, `themes.js`)**:
  - Floating transparent bottom navbar (`tabBarWrap` `position: 'absolute'`, `navCapsule` with compact `46×38` `borderRadius: 19` active pill and `zIndex: 10` notification badge).
  - Shared module-scope `createSwipeBackResponder` drives 1:1 native `translateX` slide-back dismissal across `ChatRoomScreen`, `UserProfileModal`, `PostDetailModal`, and `ChatMemeExploreModal`.
  - Bottom sheets (`ShareMemeSheet`, `CommentsSheet`, Story `Viewers` sheet) support 1:1 swipe-down-to-close.
  - `VideoMemePlayer` uses `surfaceType="textureView"` on Android so videos clip cleanly inside scrollables without punching through headers.

---

## 4. Verified Project Layout

```text
Offchatt/
├── docker-compose.yml              # Local Postgres 16 + Mailpit
├── render.yaml                     # Render web service + Postgres blueprint
├── project.md                      # This documentation
├── backend/
│   ├── Dockerfile                  # python:3.12-slim + uvicorn
│   ├── requirements.txt            # Pinned Python dependencies
│   ├── .env.example                # Backend env template
│   ├── auth.py                     # bcrypt, HS256 JWT, OTP hashing, SMTP sender
│   ├── db.py                       # SQLite / PostgreSQL adapter, schema & migrations
│   ├── main.py                     # FastAPI app (38 HTTP + 1 WS endpoint)
│   ├── migrate_sqlite_to_postgres.py
│   └── test_main.py                # 8 isolated end-to-end backend tests
└── mobile/
    ├── App.js                      # Root state, auth, WS, 6-page pager, modal orchestration
    ├── app.json                    # Expo config & native permissions/plugins
    ├── package.json                # Verified JS dependencies & scripts
    ├── index.js                    # Expo entry point
    ├── README.md                   # Mobile-specific notes
    ├── android/                    # Native Android project (Gradle configured for low-RAM/Windows)
    └── src/                        # 28 active source files (0 unreferenced)
        ├── components/             # 16 files
        │   ├── AuthScreen.jsx
        │   ├── Avatar.jsx
        │   ├── BentoCards.jsx
        │   ├── ChatMemeExploreModal.jsx
        │   ├── CommentsSheet.jsx
        │   ├── HeartBurstOverlay.jsx
        │   ├── InstagramStoryCreator.jsx
        │   ├── Modals.jsx
        │   ├── PostDetailModal.jsx
        │   ├── ReelsViewerModal.jsx
        │   ├── ShareMemeSheet.jsx
        │   ├── StoriesBar.jsx
        │   ├── StoryModals.jsx
        │   ├── ToastBanner.jsx
        │   ├── UserProfileModal.jsx
        │   └── VideoMemePlayer.jsx
        ├── data/                   # 5 files
        │   ├── e2ee.js
        │   ├── followUtils.js
        │   ├── memeService.js
        │   ├── seedData.js
        │   └── threadUtils.js
        ├── hooks/                  # 1 file
        │   └── useSwipeBack.js
        ├── screens/                # 6 files
        │   ├── ChatRoomScreen.jsx
        │   ├── ChatsListScreen.jsx
        │   ├── ExploreScreen.jsx
        │   ├── FriendsScreen.jsx
        │   ├── NotificationsScreen.jsx
        │   └── ProfileScreen.jsx
        └── theme/                  # 2 files
            ├── fonts.js
            └── themes.js
```

> Note: `hs_err_pid22576.log` and `replay_pid22576.log` in the workspace root are leftover JVM crash logs from an earlier Gradle APK build attempt. They are not used by the app and can be removed manually whenever you want a cleaner root folder.

---

## 5. Database Schema (13 Tables)

Defined in `backend/db.py` (`POSTGRES_SCHEMA`, with matching SQLite schema in `backend/main.py` `init_db()`):

| Table | Purpose |
| --- | --- |
| `users` | User directory, profile metadata, `avatar_url`, `banner_url`, `public_key`, role/verified flags |
| `auth_accounts` | Login credentials (`phone`, `email`, `provider`, `google_subject`, `password_hash`) |
| `auth_email_otps` | Hashed 6-digit email OTP challenges with expiry and attempt counter |
| `communities` | Community metadata, banner color, host info, member counts |
| `community_members` | Join table (`community_id`, `user_id`) |
| `community_posts` | Community text/image/video posts and like counts |
| `follows` | Directed social graph (`follower_id` → `target_id`) |
| `profiles` | Extended editable user profile record |
| `messages` | Direct conversation messages (ciphertext/plaintext, media, reply ref, reaction) |
| `feed_posts` | Explore & profile posts (`author_id`, media, caption, category, likes, comments) |
| `post_comments` | Threaded comments (`post_id`, `parent_id`, `reply_to_author`, likes) |
| `stories` | Ephemeral stories (`media_type`, `bg_color`, `expires_at`) |
| `story_views` | Per-viewer story seen tracking (`story_id`, `viewer_id`) |

### Key Indexes (`backend/db.py`)
`idx_messages_conv`, `idx_messages_sender`, `idx_comments_post`, `idx_comments_parent`, `idx_follows_follower`, `idx_follows_target`, `idx_community_posts_comm`, `idx_community_members_user`, `idx_stories_expires`, `idx_feed_author`, `idx_feed_category`, `idx_auth_phone`, `idx_auth_google_subject` (unique), `idx_auth_email` (unique).

---

## 6. API Endpoints (38 HTTP + 1 WebSocket)

### Authentication (5)
- `POST /api/auth/email/request`
- `POST /api/auth/email/verify`
- `POST /api/auth/register` (`201`)
- `POST /api/auth/login`
- `GET /api/auth/me` *(JWT)*

### Health, Catalog & Media (3)
- `GET /api/health`
- `GET /api/memes/catalog`
- `POST /api/media/upload` (`201`, *(JWT)*, magic-byte validation, max size enforcement)

### Users, Social Graph & Profiles (9)
- `GET /api/users`
- `GET /api/users/{user_id}`
- `PUT /api/users/{user_id}/public-key`
- `GET /api/follows/{user_id}`
- `GET /api/users/{user_id}/connections?kind=followers|following&limit=100`
- `POST /api/users/{target_id}/follow` *(JWT)*
- `GET /api/profile/{user_id}`
- `PUT /api/profile/{user_id}` *(JWT)*
- `GET /api/profile/{user_id}/posts`

### Communities (6)
- `GET /api/communities`
- `POST /api/communities` (`201`, *(JWT)*)
- `POST /api/communities/{community_id}/join` *(JWT)*
- `GET /api/communities/{community_id}/posts`
- `POST /api/communities/{community_id}/posts` (`201`, *(JWT)*)
- `POST /api/community-posts/{post_id}/like` *(JWT)*

### Conversations & Messages (3)
- `GET /api/conversations/{conversation_id}/messages`
- `POST /api/messages` (`201`, *(JWT)*)
- `POST /api/messages/{message_id}/react` *(JWT)*

### Feed Posts & Threaded Comments (8)
- `GET /api/feed`
- `POST /api/feed` (`201`, *(JWT)*)
- `PATCH /api/feed/{post_id}` *(JWT, owner only)*
- `DELETE /api/feed/{post_id}` *(JWT, owner only)*
- `POST /api/feed/{post_id}/like` *(JWT)*
- `GET /api/feed/{post_id}/comments`
- `POST /api/feed/{post_id}/comments` (`201`, *(JWT)*)
- `POST /api/comments/{comment_id}/like` *(JWT)*

### Stories (4)
- `GET /api/stories`
- `POST /api/stories` (`201`, *(JWT)*)
- `POST /api/stories/{story_id}/view` *(JWT)*
- `DELETE /api/stories/{story_id}` *(JWT, owner only)*

### Real-Time WebSocket (1)
- `WS /ws/{user_id}?token=<jwt>` — rejects missing/mismatched token with close code `1008`.
- **Client → Server messages**: `ping` (replies `pong`), `typing`.
- **Server broadcast event types**: `follow_update`, `community_created`, `community_join`, `community_post`, `community_post_like`, `message`, `message_react`, `feed_post_created`, `feed_post_updated`, `feed_post_deleted`, `feed_like`, `feed_comment`, `comment_like`, `story_added`, `story_deleted`, `typing`.

---

## 7. Security & Code Quality Audit Findings

Fixed during this verification cycle:
1. **Unauthenticated media uploads**: All 6 mobile `/api/media/upload` callers (`InstagramStoryCreator.jsx`, `Modals.jsx`, `StoryModals.jsx`, `ChatRoomScreen.jsx`, `ExploreScreen.jsx`, `FriendsScreen.jsx`) now attach `Authorization: Bearer <token>`.
2. **PostgreSQL missing column crash (`500` on `GET /api/users`)**: Existing Postgres DB lacked `users.public_key` (and incremental column checks were only running in SQLite). Added `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` migrations for `users.public_key`, `users.avatar_url`, `users.banner_url`, `profiles.avatar_url`, `profiles.banner_url`, `profiles.color`, and `idx_feed_category` inside `init_postgres()`.
3. **Missing `Query` import & duplicate `import re`**: Fixed `NameError: name 'Query' is not defined` on `GET /api/users/{user_id}/connections` and removed duplicate `import re` in `backend/main.py`.
4. **Wrong table name in `DELETE /api/feed/{post_id}`**: Fixed `feed_comments` → `post_comments` in `backend/main.py`.
5. **Test isolation bug**: `backend/test_main.py` previously inherited `ONCHATT_DATABASE_URL` from `backend/.env` and wrote to live Postgres instead of its temp SQLite DB. Added `env["ONCHATT_DATABASE_URL"] = ""` in `_start_server()`.

Open items to address before public production launch:
- **`backend/auth.py`**: Replace the development fallback secret (`onchatt-development-secret-change-me`) with a mandatory environment-injected `ONCHATT_JWT_SECRET` (fail fast if unset in production).
- **`render.yaml`**: Remove `ONCHATT_TESTING=1` in production so dev OTP codes are never returned in API responses.
- **`backend/main.py` `broadcast_ws()`**: Currently broadcasts all events (including `message` and `typing`) to every connected socket. Must route messages strictly to conversation participants for privacy and efficiency.
- **`backend/main.py` authorization review**: Ensure read/write routes such as `GET /api/conversations/{id}/messages` and `PUT /api/users/{user_id}/public-key` enforce `Depends(require_user)` and membership checks before public release.
- **`mobile/src/data/e2ee.js`**: Replace the `Math.random()` PRNG fallback with a CSPRNG (`react-native-get-random-values` / `expo-crypto`) and store secret keys in `expo-secure-store` instead of plain `AsyncStorage`.
- **`mobile/App.js` modularity**: Currently `2,466` lines with 16 `react-hooks/exhaustive-deps` ESLint warnings (`authFetch` / `currentUserId`). Refactor into domain hooks/context (Auth, Feed, Chats, Stories, Communities) as the next maintainability milestone.

---

## 8. Scalability Roadmap (Current Dev Stack → Millions of Users)

The current codebase runs cleanly as a **single-instance prototype/MVP**. Scaling to millions of concurrent users requires the following architectural upgrades:

| Subsystem | Current Bottleneck | Target Architecture for Millions of Users |
| --- | --- | --- |
| **WebSocket Layer** | In-memory `connections: Dict[str, WebSocket]` inside one process | Stateless WS gateway fleet behind L7 load balancer + **Redis Pub/Sub / Streams** or **NATS / Kafka** for targeted user/room fan-out |
| **Media Storage** | Local disk `MEDIA_DIR/uploads` served by FastAPI | Direct client **pre-signed uploads** to **S3 / Cloudflare R2 / GCS** + global **CDN** + async FFmpeg transcoding (HLS/adaptive bitrate) & thumbnail generation |
| **Database** | Single Postgres instance, `psycopg_pool` `max_size=20` per process | **PgBouncer** transaction pooling, primary + read replicas, time/hash partitioning for `messages` and `feed_posts`, then horizontal sharding or Cassandra/ScyllaDB for message history |
| **Feeds & Pagination** | Offset/limit queries & `SELECT *` style loads | **Cursor/keyset pagination** (`created_at, id`), denormalized counters, **Redis caching** for hot feeds/profiles/counts, push/pull hybrid fan-out |
| **API & Compute** | Single `uvicorn` process | Horizontally autoscaled containerized FastAPI pods (Kubernetes / ECS / Cloud Run) with readiness/liveness probes |
| **Background Jobs** | Inline request handling | **Celery / RQ / Kafka consumers** for push notifications (FCM), video processing, moderation, email delivery, and story expiry cleanup |
| **Abuse & Security** | No distributed rate limiting | API Gateway / WAF + Redis token-bucket **rate limiting**, strict CORS, JWT rotation + refresh tokens, object-level authorization everywhere |
| **Observability** | Stdout logs only | OpenTelemetry tracing, Prometheus metrics, Grafana dashboards, Sentry error tracking, structured JSON logs |

---

## 9. Run, Test & Preview Instructions

### Start Local Infrastructure (Optional Docker)
```powershell
docker compose up -d
```

### Start FastAPI Backend
```powershell
Set-Location backend
python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

### Start Mobile App (Expo Go + Android)
```powershell
Set-Location mobile
npx expo start --lan --port 8081
```
Mirror a connected Android device with `scrcpy`:
```powershell
& "C:\Users\Kalpesh\AppData\Local\Microsoft\WinGet\Packages\Genymobile.scrcpy_Microsoft.Winget.Source_8wekyb3d8bbwe\scrcpy-win64-v5.0.1\scrcpy.exe"
```

### Run Verification Checks
```powershell
# Backend syntax + isolated end-to-end tests
Set-Location backend
python -m py_compile main.py db.py auth.py
python -m unittest -v test_main.py

# Mobile lint
Set-Location mobile
npx expo lint App.js src
```

### Deployment Files
- `backend/Dockerfile`: Builds container running `uvicorn main:app --host 0.0.0.0 --port ${PORT}`.
- `render.yaml`: Defines `onchatt-api` web service (health check `/api/health`) and `onchatt-db` managed Postgres database.

---

## 10. Verified Check Results (Latest Run)

- **Backend syntax (`py_compile`)**: `python -m py_compile main.py db.py auth.py` → `py_compile_exit=0`.
- **Backend tests (`test_main.py`, isolated SQLite)**: `Ran 8 tests in 4.152s — OK`
  - `test_01_email_otp_signup_and_login` — `ok`
  - `test_01_health_users_and_profile` — `ok`
  - `test_02_video_catalog_and_static_serving` — `ok`
  - `test_03_feed_videos_likes_and_comments` — `ok`
  - `test_04_media_upload_validation_and_video_messages` — `ok`
  - `test_04b_communities_and_creator_roles` — `ok`
  - `test_04c_stories_lifecycle` — `ok`
  - `test_05_persistence_after_restart` — `ok`
- **Live PostgreSQL API smoke test (`http://127.0.0.1:8000`)**:
  - `200 /api/health` → `{"status":"ok","service":"OnChatt API","database":"connected","database_type":"postgresql","video_memes_enabled":true,"smtp_configured":false}`
  - `200 /api/users?viewer_id=kalpesh` → `10` users (fixed prior `500 UndefinedColumn: public_key`; stray test user created before test isolation fix was cleaned up)
  - `200 /api/users/kalpesh/connections?kind=followers` → `4` users
  - `200 /api/users/kalpesh/connections?kind=following` → `5` users
  - `200 /api/feed` → `12` posts
- **Mobile ESLint (`npx expo lint App.js src`)**: `0 errors, 16 warnings` (all 16 warnings are `react-hooks/exhaustive-deps` in `App.js`; `0 errors, 0 warnings` across all 28 files in `mobile/src/`).
- **Mobile dead-file scan**: `0` unreferenced files across all 28 files in `mobile/src/`.
