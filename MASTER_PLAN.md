# ONCHATT MASTER PLAN (SINGLE SOURCE OF TRUTH, AUTONOMOUS MODE)

You are the lead engineer of OnChatt, an Indian social platform (Instagram + WhatsApp + Facebook Communities in one app). Stack: Expo/React Native (Android-first) + FastAPI + Postgres (SQLite fallback). `project.md` describes the repo. Goal: turn this prototype into a mature, polished, production-grade app that looks and feels like Instagram/WhatsApp.

**This is the only task list. Ignore any older plan files or task orders.**

---

## 0. OPERATING RULES (OBEY ALWAYS)

1. **NEVER ask the user questions. NEVER wait for approval.** The user is asleep. If unsure, pick the default from this file, log one line in `DECISIONS.md`, continue.
2. **Resume protocol.** On start, read `PROGRESS.md`. Continue from the first `[ ]` task in section 3. After finishing a task, tick it `[x]` with a one-line note. If blocked after 2 attempts, mark `[!]` with the reason and move to the next task.
3. **DO NOT STOP, DO NOT WRITE A SUMMARY until every task is `[x]` or `[!]`.** One line of chat per task, then start the next one immediately. Writing a "complete summary" midway is a failure.
4. **EVERY TASK MUST PRODUCE A VISIBLE CHANGE IN THE MOBILE APP.** Work in **vertical slices**: the small backend piece AND the full mobile screen/component in the same task. A task is not done until the screen is wired into navigation and works in the running app with real data. No more infrastructure-only work.
5. **Token discipline.** Read only the files a task touches. Don't re-read known files. Use targeted edits, not full rewrites. Don't paste large code in chat.
6. **Never break what works.** Keep existing endpoints backward compatible. After each task run: `python -m py_compile backend/*.py`, `python -m unittest -v backend/test_main.py backend/test_phase_routers.py`, and `npx expo lint App.js src` in `mobile/`. Fix failures before moving on. Add 1 to 3 backend tests per new feature area.
7. **No secrets in code.** Env vars + `.env.example`. Third-party services (SMS, push, LiveKit, S3) must have a mock/local fallback so the app runs with zero keys.
8. **Mobile rules.** Keep the 6-page pager. Must run on low-end phones (2 to 3 GB RAM): `FlatList` with `windowSize`, `removeClippedSubviews`, memoized rows, thumbnails in lists, `expo-image` disk cache. Dark and light theme on every screen (`themes.js`). Every screen needs loading skeleton, empty state, error state.
9. **Code structure.** Do NOT add more code to `App.js` except navigation hookups. New state goes in `mobile/src/context` and `mobile/src/hooks`; API calls go through `mobile/src/api/client.js`; new screens in `src/screens`, components in `src/components`. Backend new code goes in `backend/routers/*.py` and `backend/services/*.py`. Move remaining routes out of `main.py` gradually when touching them.
10. **Visual quality target:** Instagram + WhatsApp. Radii 12 to 20px, spacing scale 4/8/12/16/24, Plus Jakarta Sans headings, Inter body, accent `#1D9BF0`, Pressable press-scale 0.97, smooth transitions, optimistic updates with rollback, pull-to-refresh, infinite scroll, no layout jumps, no console errors.

---

## 1. ARCHITECTURE DECISIONS (DEFAULTS, DON'T REOPEN)

- **Backend:** FastAPI modular monolith, `/api` prefix, `psycopg_pool`. Migrations via `schema_migrations` + numbered idempotent functions in `backend/migrations/` (must work on Postgres and SQLite). New migrations continue the numbering after `0004`.
- **Pagination:** keyset cursors `?cursor=&limit=` returning `{items, next_cursor}` (helper exists in `services/pagination.py`). Keep old params working until mobile is migrated.
- **Counters:** denormalized counts (likes, comments, followers, following, posts) updated transactionally; repair script `backend/scripts/recount.py`.
- **Realtime:** WebSocket with per-user rooms via `services/ws.py` `send_to_users`. Private events (chat, typing, calls, follow requests, notifications) go only to involved users. Client: heartbeat, reconnect with backoff, refetch on reconnect. Optional Redis pub/sub if `ONCHATT_REDIS_URL` set.
- **Media:** `StorageBackend` (local | S3-compatible). Thumbnails (Pillow), client compression (`expo-image-manipulator`). API returns `{url, thumb_url, width, height, duration}`.
- **Auth:** access JWT + refresh token + sessions (done). Phone OTP primary (provider interface `mock|msg91|twilio`), email OTP, password. Unique `@handle`.
- **Push:** `expo-notifications` + `device_tokens`; mock = log only.
- **Calls:** LiveKit (WebRTC). Backend `/api/calls/*` exists in mock mode. Native module needs a dev build (`expo-dev-client`, `@livekit/react-native`, `@livekit/react-native-webrtc`, `@livekit/react-native-expo-plugin`); guard imports so Expo Go still launches. Env `ONCHATT_LIVEKIT_URL/KEY/SECRET`. Mock mode must show a clearly labelled working UI.
- **Search:** Postgres `pg_trgm` + `tsvector('simple')` for Unicode/Indic text; SQLite `LIKE` fallback.
- **Deep links:** `onchatt://` and `https://onchatt.app/...`: `/u/{handle}`, `/p/{id}`, `/c/{id}`, `/s/{id}`, `/t/{tag}`, `/m/{conversation_id}`, `/g/{code}`.
- **i18n:** `mobile/src/i18n` (English, Hindi, Marathi) with `t()`; all new strings use `t()`.

---

## 2. CURRENT STATUS (ALREADY DONE, DO NOT REDO)

Done: `DECISIONS.md`, `PROGRESS.md`, `QA_CHECKLIST.md`, `KNOWN_GAPS.md`; migration system (0001 to 0004); services `ws.py`, `ratelimit.py`, `pagination.py`, `storage.py`, `scheduler.py`; routers `health.py`, `sessions.py` (refresh/logout/sessions), `social.py` (handle check, block/mute, saved posts API, notifications API, reports, `/s/{type}/{id}` share page), `calls_and_settings.py` (calls API mock, `/api/me/settings`, export, delete account); JWT secret enforced in production; `render.yaml` fixed; security headers; self-only public-key route; mobile `api/client.js` with 401 refresh, `AuthContext`, `SocketContext`, hardened `e2ee.js`, `i18n/index.js`; 9 backend tests pass.

Known unfinished carry-over (fold into the tasks below; tick when done): `main.py` still contains most routes; membership check on `GET /api/conversations/{id}/messages`; CORS allowlist; owner/authorization checks on all write routes; WS heartbeat + reconnect; `App.js` not migrated to contexts and still has ~16 lint warnings; cursor pagination not used by endpoints; thumbnails/compression missing; blocks may not filter feeds/comments/chat; notifications may not be generated on events; no UI built for any of the done backend pieces.

---

## 3. TASK LIST (EXECUTE IN ORDER)

Copy into `PROGRESS.md` if not present. Each task = backend + mobile UI + test.

### UI FOUNDATION
- [ ] U1. **Shared UI kit** in `src/components/ui/`: Button, IconButton, Chip, SkeletonBox, EmptyState, ErrorState, ListRow, Sheet (bottom sheet with 1:1 swipe-down), Avatar with story ring, VerifiedBadge, `RichText` (clickable `#hashtag`, `@mention`, URLs). Replace ad-hoc buttons on existing screens. Switch image lists to `expo-image`. Also: wire `AuthContext`/`SocketContext` into `App.js`, remove the 16 `exhaustive-deps` warnings, add WS heartbeat + reconnect with backoff + refetch on reconnect, add CORS allowlist from env.

### SOCIAL CORE
- [ ] U2. **Hashtags end to end.** Backend: parse `#tag` (Unicode incl. Indic scripts) in captions, comments, bios, community posts on create/edit; tables `hashtags(id, tag_lower, display, post_count)`, `post_hashtags`, `hashtag_follows`; endpoints `GET /api/hashtags/{tag}` (info + top/recent cursor), `GET /api/hashtags/trending` (24h/7d score), `GET /api/hashtags/suggest?q=`. UI: clickable hashtags everywhere text shows; Hashtag screen (header, post count, Follow, Top/Recent tabs, grid); trending strip on top of Explore; `#` autocomplete in composer.
- [ ] U3. **Follow system.** Backend: private accounts, `follow_requests` (accept/decline/cancel), remove follower, followers/following lists with search + cursor, mutuals ("Followed by X and N others"), suggested users (mutuals/same community/popular), counters in sync, apply **blocks and mutes everywhere** (feed, search, comments, chat, communities, profile). UI: Followers/Following lists with search and Follow/Following/Follow back/Requested buttons, private account toggle in Settings, Follow Requests screen (from Notifications), Suggested users carousel on Explore and after following, optimistic counts.
- [x] U4. **Post composer v2 and CRUD.** Backend: `post_media` (up to 10 mixed items), caption up to 2200, location text, alt text, hide like count, comments off, pin (max 3), archive/unarchive, soft delete + 30-day restore, edit with `edited_at`, authorization on all post writes, cursor on feed. UI: multi-photo/video picker with reorder/remove, caption with `#`/`@` autocomplete, location, toggles; post detail with swipeable carousel + dots; owner menu (Edit, Pin, Archive, Delete with confirm sheet); Archive and Recently Deleted screens with Restore; "Edited" label. Thumbnails + upload progress (client-side pre-compression deferred).
- [ ] U5. **Comments v2.** Backend: edit, delete (owner or post owner), pin, report, like, reply threads, cursor pagination, mention + hashtag parsing, rate limit. UI: Instagram-style comment sheet: "View N replies" collapse, like, reply, edit, delete, pin, report, `@mention` autocomplete, optimistic send, load-more, Author badge.
- [ ] U6. **Notifications rebuilt.** Backend: actually generate notifications on like, comment, reply, mention, follow, follow request, request accepted, tag, community events, missed call, story reaction/reply; grouping; per-type settings; push via `device_tokens` (mock = log). UI: real data screen, grouped ("A and 5 others liked…"), sections Today/This week/Earlier, post thumbnail on right, inline Follow back, unread badge from server on the tab, tap deep-links to post/profile/chat/community.
- [ ] U7. **Search v2.** Backend unified search (accounts, tags, posts, communities) with trigram/tsvector. UI: tabs Top / Accounts / Tags / Posts / Communities, recent searches with clear, trending, debounce, skeletons; entry from Explore header.
- [ ] U8. **Profile overhaul.** Backend: user fields (`handle`, `bio`, `website`, `is_private`, `is_verified`, `last_seen`), handle change with 14-day cooldown. UI: Highlights row, tabs Posts / Reels / Tagged (Liked for self), pinned first, Message/Follow/Share buttons, QR code profile (`react-native-qrcode-svg`), Edit Profile screen (avatar/banner, bio, handle, links), private lock view, verified badge, own-post basic insights (views/likes).
- [ ] U9. **Universal Share sheet.** One `ShareSheet` for post, reel, story, profile, community, hashtag. Search + multi-select chats, "Add to story", "Copy link", "Share via…" (OS share with `/s/{type}/{id}` link), track `shares`. Shared items render as rich preview cards in chat that open in-app. Use it on every share button including community posts and profiles.

### CHAT AND CALLS
- [ ] U10. **Chat overhaul (WhatsApp feel).** Backend: `conversations` + `conversation_members`, extend `messages` (`type`, `client_id` idempotency, `edited_at`, `deleted_for_all`, `forwarded`, `reply_to_id`, `meta`, delivery/read receipts, `seq`), membership check on message reads, cursor history, link previews (SSRF-safe), push for messages. UI: date separators, grouping, ticks (sending/sent/delivered/read), swipe-to-reply, long-press action bar (react, reply, forward, copy, delete for me/everyone, star), edit within 15 min, voice notes (`expo-audio`, hold to record, slide to cancel, waveform, 1x/1.5x/2x), file/location sharing, link previews, jump-to-bottom with unread count, pinned/archived/muted chats, in-chat search, offline outbox with retry, typing and online presence scoped to the conversation, last-seen privacy.
- [ ] U11. **Group chats.** Backend: groups with roles, add/remove, leave, invite link `/g/{code}`, system messages, max 256. UI: New Group flow (pick members, name, photo), Group Info (members, admins, add/remove, leave, mute, invite link), system rows, `@mentions`, message requests tab (non-followed senders: accept/decline/block), disappearing messages option (24h/7d).
- [ ] U12. **Calls UI.** Wire to existing `/api/calls/*` and WS events. Call buttons (audio/video) in chat header and profile; outgoing ringing screen; full-screen incoming call screen (high-priority push, accept/decline, 45s timeout then missed + system message); in-call screen (mute, camera, flip, speaker/bluetooth, timer, end, draggable self preview, poor-connection indicator); group call grid (up to 8) with active speaker; Calls log inside Chats. Install `expo-dev-client` and LiveKit packages, update `app.json` plugins and Android permissions (CAMERA, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, BLUETOOTH_CONNECT, POST_NOTIFICATIONS, USE_FULL_SCREEN_INTENT, FOREGROUND_SERVICE*), add `livekit` to `docker-compose.yml`, document `npx expo prebuild` + `npx expo run:android` in `mobile/README.md`. Mock mode must work and be labelled; Expo Go must still open the app.

### STORIES, FEED, COMMUNITIES
- [ ] U13. **Stories v2.** Backend: replies (create DM), emoji reactions, stickers (poll, question, mention), `close_friends`, `highlights` + `highlight_items`, archive, hide-from list. UI: reply bar opening chat, quick emoji reactions, poll/mention stickers in creator, close-friends list + green ring, create/view Highlights, Story Archive, viewers list with likes.
- [ ] U14. **Communities rebuild (large).** Backend: extend `communities` (`handle`, `description`, `avatar_url`, `banner_url`, `privacy public|private|secret`, `category`, `rules`, `requires_approval`, `posting_permission`), `community_members` (`role owner|admin|moderator|member`, `status active|pending|banned|muted`), invites, post comments/likes via the shared comment engine, pins, polls, events with RSVP, audit log, community chat room (reuse group conversations). UI: Discover tab (categories, trending, search, cards with member avatars); Create wizard (name, handle, photo, category, privacy, rules); Community home (banner, Join/Leave/Request, tabs Posts / About / Members / Events / Chat); posts with images/video/polls/comments/likes/pin/announcements/edit/delete/report; admin tools (members with role badges, promote/kick/ban/mute, join-request queue, rules editor, settings, reports queue); invite link + share; "Your communities" feed in Explore; events with RSVP.
- [ ] U15. **Feed and Reels upgrade.** Backend: `GET /api/feed?mode=for_you|following|video|hashtag`, scoring (recency decay x engagement x affinity, exclude seen/blocked/muted), `post_views` batching, `GET /api/explore` mixed grid, saved collections server-side (`collections`, `collection_items`). UI: "For you / Following" switch, pull-to-refresh, cursor infinite scroll, seen tracking, new-posts pill, Explore staggered grid, Reels tab with next-video preload, mute persistence, 3s view count; Saved screen with collections (create/rename/delete) synced to the server.

### PLATFORM MATURITY (STILL USER-VISIBLE)
- [ ] U16. **Settings hub.** Grouped screen: Account, Privacy (private account, activity status, who can message/tag/mention), Notifications (per type), Language, Data saver, Saved, Archive, Blocked, Muted, Close friends, Devices/Sessions (uses `/api/auth/sessions`), Help, About, Logout, Delete account / Download my data (uses existing endpoints). Wired to `/api/me/settings`. Language switcher applies `t()` across all major screens in English/Hindi/Marathi. Data saver: lower image quality, no video autoplay on mobile data (`expo-network`), cached feed readable offline with banner.
- [ ] U17. **Onboarding and legal.** Flow: phone (+91 default) → OTP (resend timer) → handle (live availability check) → name/photo → pick interests (hashtags/communities) → follow suggestions → permissions. Terms, Privacy Policy, Community Guidelines, Grievance Officer screens (placeholder text under `legal/`), consent checkbox, 13+ age gate (dob). Optional contact discovery (`expo-contacts`, hashed matching via `POST /api/contacts/match`) and invite-via-WhatsApp referral link. Phone OTP provider interface `mock|msg91|twilio`.
- [ ] U18. **Moderation, creator basics, ops, final polish.** Report flows from every content type (UI sheet with reasons), admin endpoints via `ONCHATT_ADMIN_IDS`, banned-word filter, "Content removed" tombstones, verified badge flag, per-post analytics, structured JSON logs + request id, deep `/api/health` (db, redis, storage), Sentry hook behind `SENTRY_DSN`, index review (`(author_id, created_at desc)`, `(conversation_id, seq)`, `(user_id, read_at, created_at)`, trigram on handle/name, GIN on hashtags), `backend/scripts/seed_demo.py` (100 users, posts, hashtags, communities), update `Dockerfile` (non-root), `docker-compose.yml` (postgres, redis, livekit, mailpit), `render.yaml`, `.env.example`, `DEPLOY.md` (EAS APK/AAB build, Play Console checklist, backups, scaling notes). Then: remove all leftover `seedData` usage, fix every lint warning, verify dark/light on all new screens, finish moving remaining routes out of `main.py`, update `project.md` (accurate tables, endpoints, versions) and `mobile/README.md`, extend `QA_CHECKLIST.md` (calls, push, camera, voice notes, deep links) and `KNOWN_GAPS.md` for any `[!]`.

---

## 4. DEFINITION OF DONE (PER TASK)

Migration applied on both SQLite and Postgres paths; authorization checked (owner/member/blocked); mobile screen reachable by navigation, uses real data, handles loading/empty/error/offline, supports dark + light; WS events sent only to the right audience; endpoints listed in `project.md` (one line each); lint, compile, tests pass; no new console warnings. Only then tick `[x]`.

## 5. DEFAULTS WHEN UNSURE

- snake_case DB/JSON, camelCase JS, ISO-8601 UTC, text UUID4 IDs for new tables.
- Page size 20 (feeds), 30 (comments), 50 (messages), max 100.
- Limits: bio 150, caption 2200, comment 1000, message 4000, handle 3 to 30 `[a-z0-9._]`.
- Delete = soft delete (`deleted_at`) with tombstones; purge by scheduler.
- Prefer libraries already in `package.json`; use `npx expo install` for native modules compatible with Expo SDK 58. Guard native modules so Expo Go still launches.
- Missing third-party credentials: use mock mode and continue.
- Keep the current brand look and improve spacing, typography and motion.

## 6. FINISH

Only when no `[ ]` remain, write a final summary at the top of `PROGRESS.md` (what shipped, what is `[!]`, how to run, env vars needed) and stop. Until then: one line per task, then continue to the next. Never ask for anything.