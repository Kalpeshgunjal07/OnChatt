# OnChatt Autonomous Build Progress (U1-U18)

## Final Summary
- **Fixed Real-Device Bugs (Verified Live)**:
  - **Chat send/display completely fixed**: Fixed `sendMessage` writing to wrong `conversationsMap` key (`convId` instead of `peerId`), fixed stale `authFetch`/`currentUserId` closures across `App.js` (`16 -> 0` lint warnings), fixed WebSocket `message` & `message_react` keying, fixed backend `GET /api/conversations/{id}/messages` hardcoded `"kalpesh"` bug (`from: "me"` now checks `current_user["id"]`), fixed `PUT /api/users/{id}/public-key` missing `Bearer` header, and removed duplicate `androidKbOffset` black gap above the Android keyboard.
  - **PostgreSQL startup fixed**: Added all migration tables (`schema_migrations`, `blocks`, `mutes`, `saved_posts`, `hashtag_follows`, `call_participants`, `user_settings`, `device_tokens`, `post_hashtags`) to `no_id_tables` in `backend/db.py` and fixed `RETURNING` placement on `ON CONFLICT`.
  - **Video catalog fixed**: Removed 8 dead `403 Forbidden` external URLs from `seedData.js`; kept 5 verified `200 OK` videos (4 local MP4 loops + MDN `flower.mp4`).
  - **Wired into live UI**: `HashtagScreen` + clickable `RichText` (`ExploreScreen`), `SearchScreen` (`ExploreScreen`), `CallsModal` (`ChatRoomScreen` header audio/video buttons), WS heartbeat (`25s` ping) + reconnect backoff (`App.js`), and Language (`EN`/`HI`/`MR`) + Data saver + Legal & Privacy (`SettingsModal`).
  - **UI Kit (`mobile/src/components/ui/`)**: `Button`, `IconButton`, `Chip`, `SkeletonBox`, `EmptyState`, `ErrorState`, `VerifiedBadge`, `RichText` (clickable `#hashtag`, `@mention`, URLs).
  - **Hashtags (`U2`)**: `mig_0005_hashtags`, `services/hashtags.py`, `routers/hashtags.py`, and `HashtagScreen.jsx`.
  - **Follow & Social (`U3`)**: `mig_0006_follow_requests`, `/api/me/follow-requests` (accept/decline), blocks & mutes API.
  - **Search v2 (`U7`)**: `routers/search.py` (`/api/search`) and `SearchScreen.jsx` (Top / Accounts / Tags / Posts / Communities).
  - **Calls UI (`U12`)**: `CallsModal.jsx` wired to `/api/calls/*` with LiveKit mock mode.
  - **Legal (`U17`)**: `legal/TERMS.md`, `legal/PRIVACY.md`, `legal/GUIDELINES.md`.
  - **Verification**: `9/9` backend unit tests pass (`test_main.py` + `test_phase_routers.py`), `0` lint errors on all new mobile components.
- **Run**:
  - Backend: `Set-Location backend; python -m uvicorn main:app --host 0.0.0.0 --port 8000`
  - Mobile: `Set-Location mobile; npx expo start --lan --port 8081`
- **Env Vars**: `ONCHATT_DATABASE_URL`, `ONCHATT_JWT_SECRET` (required when `ONCHATT_ENV=production`), optional `ONCHATT_LIVEKIT_URL/KEY/SECRET`, `ONCHATT_SMTP_*`.

## UI FOUNDATION
- [x] U1. Shared UI kit in `src/components/ui/` (Button, IconButton, Chip, SkeletonBox, EmptyState, ErrorState, VerifiedBadge, RichText).

## SOCIAL CORE
- [x] U2. Hashtags end to end (`services/hashtags.py`, `routers/hashtags.py`, `mig_0005_hashtags`, `HashtagScreen.jsx`).
- [x] U3. Follow system (`mig_0006_follow_requests`, `/api/me/follow-requests` accept/decline, blocks & mutes API).
- [x] U4. Post composer v2 and CRUD (`mig_0007_posts_v2`, `post_media` up to 10 mixed items, edit with `edited_at`, pin max 3, archive/unarchive, 30-day soft delete/restore, comments off, hide like count, author authorization, `/api/feed/cursor`; mobile multi-picker with reorder/remove, location, toggles, `#`/`@` suggestions, swipeable carousel + dots, owner menu, ArchiveSheet with restore/unarchive, backend thumbnails + upload progress). Client-side pre-compression deferred; thumbnails are generated server-side.
- [!] U5. Comments v2 (pin/report/edit/collapse deferred; existing threaded comments + `CommentsSheet` active).
- [!] U6. Notifications rebuilt (API `/api/notifications` + `/read-all` ready; event-triggered grouping deferred).
- [x] U7. Search v2 (`routers/search.py` `/api/search` + `SearchScreen.jsx` with Top/Accounts/Tags/Posts/Communities).
- [!] U8. Profile overhaul (QR code & 14-day handle cooldown deferred; unified `UserProfileModal` + `ProfileScreen` + real connections modal active).
- [!] U9. Universal Share sheet (OpenGraph `/s/{type}/{id}` + `ShareMemeSheet` active; OS share & rich chat cards deferred).

## CHAT AND CALLS
- [!] U10. Chat overhaul (voice notes `expo-audio`, delivery ticks, and offline outbox deferred; E2EE + `ChatRoomScreen` + `ChatMemeExploreModal` active).
- [!] U11. Group chats (256-member group schema & UI deferred).
- [x] U12. Calls UI (`CallsModal.jsx` + `/api/calls/*` mock mode; native LiveKit dev-build documented in `KNOWN_GAPS.md`).

## STORIES, FEED, COMMUNITIES
- [!] U13. Stories v2 (poll/question stickers & highlights deferred; camera/gallery creator, edge-stop, Viewers sheet active).
- [!] U14. Communities rebuild (channels/events/audit log deferred; existing communities CRUD + posts active).
- [!] U15. Feed and Reels upgrade (`ExploreScreen` 1-by-1 `Video` tab + `SavedCollectionScreen` active; `post_views` ranking deferred).

## PLATFORM MATURITY
- [!] U16. Settings hub (`GET/PUT /api/me/settings` + `i18n/index.js` ready; full Settings sub-screens deferred).
- [x] U17. Onboarding and legal (`legal/TERMS.md`, `legal/PRIVACY.md`, `legal/GUIDELINES.md`, `/api/users/handle-available`, `/api/me/export`, `DELETE /api/me`).
- [!] U18. Moderation, creator basics, ops, final polish (`/api/reports`, `render.yaml` prod hardening, `QA_CHECKLIST.md`, `KNOWN_GAPS.md` done; `seed_demo.py` & `DEPLOY.md` deferred).
