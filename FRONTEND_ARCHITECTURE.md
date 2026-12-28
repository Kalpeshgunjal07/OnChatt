# OnChatt — Complete Frontend Architecture, Features & UX Flow

> **Tech Stack**: React Native `0.88.2` · Expo SDK `58` · `react-native-svg` · `expo-video` · `expo-camera` · `expo-image-picker` · `tweetnacl` (E2EE) · `@react-native-async-storage/async-storage`
> **Root**: `mobile/` · **Main Entry**: [App.js](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/App.js)

---

## 1. App Shell, Navigation & Core UX Mechanics

### A. Horizontal Pager Architecture (`PAGER_ORDER`)
The root shell in [App.js](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/App.js) gates unauthenticated sessions behind [AuthScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/AuthScreen.jsx) (`!authToken`), then mounts a full-width horizontal `ScrollView` (`pagingEnabled`, `bounces={false}`, `overScrollMode="never"`) holding 6 screens side by side:

| Index | Page ID | Screen Component | Floating Navbar Tab | UX Notes |
|---|---|---|---|---|
| `0` | `AddStory` | [InstagramStoryCreator.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/InstagramStoryCreator.jsx) | *(Swipe left from Chats)* | Bottom navbar hides automatically when entering Camera/Story Creator; hardware back returns smoothly to Chats (`index = 1`) |
| `1` | `Chats` | [ChatsListScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/ChatsListScreen.jsx) | Tab 1 (`chatbubbles`) | Default landing screen (`activeTab = 'Chats'`) |
| `2` | `Explore` | [ExploreScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/ExploreScreen.jsx) | Tab 2 (`compass`) | Feed (`All`, `Following`, `Video`), `+ Drop`, Search |
| `3` | `Notifications` | [DiscoverGridScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/DiscoverGridScreen.jsx) | Tab 3 (`grid`) | 3-column media discovery grid + Search + Saved shortcut |
| `4` | `Community` | [FriendsScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/FriendsScreen.jsx) | Tab 4 (`people`) | 3 sub-tabs: `Feed`, `Communities`, `People` |
| `5` | `Profile` | [ProfileScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/ProfileScreen.jsx) | Tab 5 (`person-circle`) | User Profile / Owned Community + Settings |

- **Floating Capsule Bottom Bar**: Positioned absolutely (`bottom: 0`), `height: 62`, `borderRadius: 31`, dark charcoal or light capsule (`theme.navCapsule`), highlighting the active tab inside a `46×38` rounded pill (`borderRadius: 19`). Automatically hidden inside `AddStory`, `ChatRoomScreen`, or `PostDetailModal`.
- **Pager Scroll Lock**: Child horizontal lists/grids (`CommunityScreen` sub-tabs) can temporarily disable outer pager scrolling via `onPagerScrollLock={setPagerScrollLocked}` so inner gestures never accidentally switch main tabs.

### B. Edge-to-Edge Safe Area & Gesture UX
- **Android 15 Safe Area ([safeArea.js](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/utils/safeArea.js))**: `getModalTopInset(insets)` computes `Math.max(StatusBar.currentHeight || 0, insets?.top || 0)` on Android so full-screen modals (`Activity`, `Edit Profile`, `Settings`, `Saved`, `Search`, `Hashtags`, `Create Community`, `Discover Reels`) never collide with the status bar.
- **Bidirectional Swipe-Back ([useSwipeBack.js](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/hooks/useSwipeBack.js))**:
  - Attaches a native-driven `Animated.Value` (`translateX`) `PanResponder`.
  - Triggers immediately on deliberate horizontal drag (`|dx| > 6` and `|dx| > |dy| * 1.15`).
  - Dismisses smoothly in **`85ms`** (`Easing.out(Easing.quad)`) if the user swipes more than **16% of screen width** (`screenWidth * 0.16`) or flicks (`|dx| > 20 && |vx| > 0.25`); otherwise springs back (`speed: 26`, `bounciness: 0`).
  - Supports **both left-to-right and right-to-left swipes** (`targetX = gesture.dx < 0 ? -screenWidth : screenWidth`).
- **Android Hardware Back Stack**: Handled deterministically in `App.js` in strict overlay order:
  1. `LightboxModal` → `ShareMemeSheet` → `StoryViewerModal` → `UserProfileModal` → `PostDetailModal` (`openedPost`)
  2. `ContactDetailsModal` → `EditProfileModal` → `SettingsModal` → `AuthModal` → `NewChatModal`
  3. `ChatRoomScreen` (`inChatRoom`)
  4. Any non-Chats main page → smoothly scrolls pager back to `Chats` (`index 1`).

---

## 2. Screen-by-Screen Feature Guide & User Experience

### Tab 0: Camera & Story Creator ([InstagramStoryCreator.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/InstagramStoryCreator.jsx))
- **Two Modes**: `STORY` (24-hour story) and `POST` (permanent Explore or Community drop via `cameraTargetCommunityId`).
- **Camera UX**:
  - Mounts Expo `CameraView` only when the screen is active (`isActive && !editorOpen && cameraPerm?.granted`) after a `220ms` settle timer (prevents Android CameraX glitches during horizontal pager swipes).
  - Calls `resumePreview()` after `80ms` and monitors a `3.5s` watchdog (`previewStuck`), offering a seamless fallback to the native system camera (`ImagePicker.launchCameraAsync`) if CameraX stalls.
  - Supports front/back camera toggle, flash toggle, gallery picker, and `"Text Story"` mode.
- **Full-Screen Editor**:
  - **10 Color Filters**: `Normal`, `Clarendon`, `Juno`, `Lark`, `Warm`, `Golden`, `Cool`, `Fade`, `Moody`, `Mono`.
  - **Draggable Text Overlay**: `PanResponder`-draggable text with 6 text colors, 3 font sizes (`18/24/32`), 3 alignments (`center/left/right`), and 3 pill backgrounds (`none/dark/solid`).
  - **Media Upload**: Immediately opens the editor with local preview while uploading multipart `FormData` to `POST /api/media/upload` in the background (with offline base64 fallback for images).

### Tab 1: Chats List & Activity ([ChatsListScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/ChatsListScreen.jsx) & [NotificationsScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/NotificationsScreen.jsx))
- **Header**: Personalized `GreetingHeader`, **Activity Bell** (`notifications-outline` with an `8×8` `#EF4444` red dot when `unreadNotifications > 0`), and **New Chat** button (`create-outline` → opens `NewChatModal`).
- **Stories Bar ([StoriesBar.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/StoriesBar.jsx))**:
  - Displays `"Your Story"` first (`+` badge to add, ring highlight if active) followed by grouped friend stories (`groupStoriesByAuthor`).
  - Unseen story rings show accent border; seen stories show muted subtle border. Hidden automatically while typing in chat search.
- **Chat Thread Filtering, Sorting & Unread UX**:
  - **Filter Chips**: `All` and `Unread` (shows numeric count chip on the `Unread` filter tab).
  - **Smart Visibility**: Contacts with `0` messages are hidden from the default inbox to keep it clean, and appear immediately when searching by name, handle, or message text.
  - **Priority Sort Order**:
    1. Any contact with `unread > 0` always floats to the **top** of the list.
    2. Ties break by newest message timestamp (`Date.parse(created_at)` → `local-*` timestamp → numeric `id`).
    3. Remaining ties sort alphabetically.
  - **Unread Indicator**: Displays a clean **`9×9` accent dot** (`theme.accent`) on unread chat rows (no noisy per-row badge number).
  - **Live Status**: `Avatar` displays a green online dot whenever `contact.status === 'Online' || contact.status === 'Typing...'` (powered by the backend's 2-minute dynamic WebSocket window).
- **Activity Modal (`NotificationsScreen`)**:
  - Opens in a swipe-back-enabled slide modal from the bell button.
  - Lists likes, comments, follows, follow accepts, story views, reactions, and private community join requests. **Personal DMs (`type === 'message'`) are strictly excluded** so chat activity stays inside Chats.
  - Private community hosts see inline **Approve** / **Reject** buttons directly inside the notification row, updating state to `Approved` / `Rejected` badges immediately upon response.

### Chat Room ([ChatRoomScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/ChatRoomScreen.jsx) & [CallsModal.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/CallsModal.jsx))
- **End-to-End Encryption ([e2ee.js](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/data/e2ee.js))**:
  - On startup, `getOrCreateKeyPair()` generates or loads a Curve25519 keypair (`nacl.box.keyPair()`) stored in `expo-secure-store` (or `AsyncStorage` fallback) and uploads `public_key` via `PUT /api/users/{id}/public-key`.
  - When both sender and peer have public keys, `encryptMessageText` seals plaintext as `e2ee:v1:<nonceB64>:<boxB64>` before `POST /api/messages`; previews gracefully display `"Message"` if ciphertext hasn't been decrypted yet.
- **Messaging & Media UX**:
  - **Icebreaker Chips**: Quick-send chips (`👋 Hey!`, `😂 Meme?`, `🔥 What’s up?`, `☕ Free now?`) for empty threads.
  - **Quote Replies**: Long-press or swipe-action sets `replyToMsg` preview banner above the composer; tapping `Reply` focuses the input.
  - **Reactions**: Double-tapping any message bubble (`300ms` window) toggles `❤️`; long-pressing opens the quick-reaction bar (`❤️ 😂 🔥 😮 👍`).
  - **Inline Keyboard-Height Emoji Picker (`FullEmojiPicker`)**: Tapping the emoji button seamlessly swaps the system keyboard for the emoji panel locked to the exact measured `keyboardHeight` (default `292px`) without screen jumping; tapping the keypad icon returns focus to the keyboard. Android hardware back closes the picker cleanly.
  - **Media Staging & Meme Explorer**: Pick photos/videos (`POST /api/media/upload`) into a staged preview before sending, or tap the meme picker button to launch [ChatMemeExploreModal.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/ChatMemeExploreModal.jsx).
  - **Tapping a Shared Media Bubble**: Opens it directly inside `ChatMemeExploreModal` in viewer mode (`More to explore` below the shared post).
  - **Calls (`CallsModal`)**: Audio & video call modal triggered from the header (`POST /api/calls` + `POST /api/calls/{id}/end`) with elapsed timer, mute, camera toggle, speaker toggle, and Mock Mode banner when LiveKit env vars aren't set.
  - **Contact Details Modal**: Mute toggle, in-chat search trigger, shared media gallery, and mutual connections.

### Tab 2: Explore Feed ([ExploreScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/ExploreScreen.jsx))
- **Filter Tabs**: `All`, `Following` (fetches server-scoped `GET /api/feed?mode=following&limit=30` + checks `followingIds`), and `Video` (switches into a full-height paging Reels mode).
- **Random Session Shuffling**: Uses `shuffleSeed` (randomized on mount, incremented on pull-to-refresh) so posts and videos appear in a fresh random order every session while keeping pagination/scroll stable within the session.
- **Unified `<PostCard />` + Inline `<CommentsSheet />` + `<PostOptionsSheet />`**:
  - Images and videos render inside `<PostCard />`.
  - **Video Audio & Looping**: `isVideoPlaying` is `true` only when `isScreenFocused && !commentsPostId && !postMenuId && item.id === firstVisibleVideoId && !pausedVideos.has(item.id)` so **only one visible video plays audio at a time** (zero overlapping audio), and every video plays in continuous loop (`loop={true}`).
  - **Double-Tap Like**: Double-tapping media triggers `<HeartBurstOverlay />` (`scale` spring `0.6 -> 1.16`, fades after `340ms`) and likes the post; single-tapping video toggles pause/play, single-tapping image opens detail view.
- **`+ Drop` Composer**:
  - Supports multi-media posts (up to **10** photos/videos via `expo-image-picker`), location tag, caption with live **`@mention` and `#hashtag` autocomplete dropdown**, and toggles for **Hide like count** and **Turn off comments**.
- **Search & Hashtags**:
  - Header search icon opens [SearchScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/SearchScreen.jsx) (`Top`, `Accounts`, `Tags`, `Posts`, `Communities` with `220ms` debounce).
  - Tapping any hashtag opens [HashtagScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/HashtagScreen.jsx) with `Top` / `Recent` sort and Follow Tag toggle.

### Tab 3: Discover Grid ([DiscoverGridScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/DiscoverGridScreen.jsx))
- **3-Column Masonry-Free Uniform Grid**:
  - Tile dimensions: `tileWidth = Math.floor((screenWidth - 4) / 3)`, `tileHeight = Math.round(tileWidth * 1.22)`, `2px` gap.
  - **Thumbnails**: Video items automatically resolve `thumb_url` or `/media/uploads/dummy_vid_thumb_XXX.jpg` instead of black boxes, overlaid with a play badge (`play`) and compact view estimate (`1.2K`, `42`).
  - **Search & Saved Shortcut**: Top pill searches captions, creator names, and handles live; right-side bookmark icon opens the Saved Collection / Settings flow (`onOpenSaved`).
  - **Pull-to-Refresh Shuffle**: Pull-to-refresh increments `shuffleSeed` to randomize grid tiles.
- **Two Specialized Full-Screen Viewers on Tile Tap**:
  1. **Video Tile → Vertical Doom-Scrolling Video Reels**:
     - Paging `FlatList` (`snapToInterval={screenHeight}`, `decelerationRate="fast"`, `disableIntervalMomentum`) — strictly one full-screen video per swipe (`VideoMemePlayer` with `paused={index !== activeDoomIndex}`, `muted={index !== activeDoomIndex}`, `loop`).
     - Supports double-tap anywhere on the video (`pointerEvents="none"` on player wrapper) to trigger `HeartBurstOverlay` + like.
     - Bottom-left creator row (Avatar + Name + Handle + **Follow** pill + caption) and right-side vertical rail (**Like**, **Comment**, **Share**, **⋯** options sheet).
  2. **Image Tile → Explore-Style Vertical `<PostCard />` Feed**:
     - Launches `"Posts"` modal scrolled directly to the tapped image (`initialScrollIndex`) using the **exact same shared `<PostCard />`, inline `<CommentsSheet />`, and `<PostOptionsSheet />`**.

### Tab 4: Community Hub ([FriendsScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/FriendsScreen.jsx))
Contains 3 sub-tabs synchronized with a clean top tab bar (`Feed`, `Communities`, `People`):
1. **Feed**:
   - Loads `GET /api/community-feed` (filtering out posts reported by the current user).
   - Renders every community post (text, image, or video) through the unified **`<PostCard />`** (`isVideoPlaying` tracks `firstVisibleVideoId` so audio never mixes), with **`entityType="community_post"`** in `<PostOptionsSheet />`, inline **`<CommentsSheet />`** backed by `/api/community-posts/{id}/comments`, Follow toggle, Like toggle, and Share (`ShareMemeSheet` handles even text-only posts by formatting `"Author: Text"`).
2. **Communities Directory & Hub Room**:
   - Category pills + `+ Create` button → `CreateCommunityModal` (full-width editable `170px` banner at top, category chips, `open` vs `private` privacy toggle, `allow_member_posts`, and `allow_comments` switches).
   - Opening a club launches **`CommunityHubRoom`**:
     - If `privacy === 'private'` and user is neither owner nor member: shows **Request to Join** (`POST /api/communities/{id}/request-join`), notifies owner, and tracks `pending` state.
     - Owners get an inline settings modal (`CreateCommunityModal` in edit mode → `PATCH /api/communities/{id}/settings`) and can edit/delete any post inside the club (`PATCH/DELETE /api/community-posts/{id}`).
     - **Full-Screen Post Composer** with post kind pills (`Update`, `Drop`, `Question`, `Meme`), Camera button (launches `InstagramStoryCreator` targeting that club), and Gallery upload with `160px` thumbnail preview (`remove` button included).
3. **People**:
   - 2-column grid of Suggested People cards featuring Avatar, Verified badge, mutuals/follower context, and Follow / Message buttons + live search bar.

### Tab 5: Profile, Modals & Settings ([ProfileScreen.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/screens/ProfileScreen.jsx), [UserProfileModal.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/UserProfileModal.jsx), [Modals.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/Modals.jsx))
- **Profile / Community Switcher**: Users who host a community see a two-tab header (`Profile` | `Community`) letting them manage their club directly from their profile.
- **Hero Layout**: Edge-to-edge `130px` cover banner (falls back to clean `#000000` black), overlapping Avatar, Edit Profile / Share buttons, compact clickable stats (`Posts`, `Following`, `Followers` — opens Connections Modal with `followers`, `following`, and `mutuals` tabs backed by `/api/users/{id}/connections`), and 3-column grid (`Posts`, `Liked`, `Tagged`).
- **Pinned Posts**: Pinned posts always sort first in the profile grid and display a clean borderless pin icon in the corner.
- **Post Detail Modal ([PostDetailModal.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/PostDetailModal.jsx))**:
  - Multi-media carousel (`<= 10` items), double-tap like burst, `@mention`/`#hashtag` rich text, owner controls (Edit Caption, Pin/Unpin, Archive, Delete to Recently Deleted), and non-owner `<PostOptionsSheet />` (View Profile + Report).
- **Edit Profile Modal**: Picks circular avatar photo or wide `[16, 7]` banner photo, uploads via `POST /api/media/upload-base64` (Android content-URI safe) with multipart fallback, updates Name/Handle/Bio/Link, persists via `PUT /api/profile/{id}` + `AsyncStorage`.
- **Settings Modal**:
  - **Account / Logout**: Clears token & returns to `AuthScreen`.
  - **Appearance**: Light / Dark mode toggle (`themes.js`), persisted in `AsyncStorage`.
  - **Spacing**: `Comfortable` vs `Compact` density.
  - **Sync Status**: Displays Live / Offline indicator from WebSocket + API health.
  - **Saved (`SavedCollectionScreen`)**: 3×3 grid of bookmarked images/videos (`onchatt_saved_posts_v1`); tapping opens full interactive card with video play/pause/mute, comments, and Share.
  - **Archive & Recently Deleted ([ArchiveSheet.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/ArchiveSheet.jsx))**: Lists `archived` and `deleted_at` (30-day recoverable) posts with `Unarchive`, `Restore`, and `Delete` actions.
  - **Language (`i18n`), Data Saver, Legal & Privacy** (Terms, Privacy, India IT Rules 2021 Grievance Officer `grievance@onchatt.app`), and **Server URL** override.

---

## 3. Common / Shared Components & Design System

| File | Role | Key Props / UX Details |
|---|---|---|
| **[PostCard.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/PostCard.jsx)** | Single unified card across Explore, Discover, Community Feed & Explore Memes | Double-tap within `280ms` triggers `<HeartBurstOverlay />` + `onToggleLike`; `<View pointerEvents="none">` wraps `<VideoMemePlayer />` so double-taps always register on Android/iOS; displays Author Avatar/Verified/Handle/Time, Follow pill, `⋯` options button, Caption, Like (`22px`), Comment (`21px`), Share (`21px`), and Save (`22px`) buttons |
| **[CommentsSheet.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/CommentsSheet.jsx)** | Unified inline sliding bottom sheet for all comments & replies | `85%` screen height, drag-down pan responder (`dy > 85` or `vy > 0.65` closes), virtualized `FlatList`, sorted threaded comments (`buildCommentThreads`), `Reply` link sets `replyTo` pill banner and focuses input, comment heart counter. **Single-Tap Posting UX**: Footer is wrapped in `<ScrollView scrollEnabled={false} keyboardShouldPersistTaps="always">` + `TextInput blurOnSubmit={false}` so tapping **Post** posts immediately on the **1st tap** without hiding the keyboard or losing focus |
| **[ShareMemeSheet.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/ShareMemeSheet.jsx)** | Unified fast forwarding sheet | Opens immediately at `80%` height (`slideY` `175ms` cubic ease), pre-slices initial contact list to `24` for zero lag when scrolling, supports multi-select recipients, custom optional note, and works cleanly for image, video, and **text-only** community posts |
| **[PostOptionsSheet.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/PostOptionsSheet.jsx)** | Unified `⋯` post action sheet | Supports `entityType` (`post` vs `community_post`). Non-owner view shows exactly two clean options: **View Profile** (`person-circle-outline`) and red **Report this post** (`flag-outline`, `#EF4444`); owner screens inject `extraOwnerActions` |
| **[Avatar.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/Avatar.jsx)** | Universal user avatar | Transparent background (no blue circle), tries `avatar_url`/`photoUrl` `<Image>`; on missing or failed URL falls back deterministically (`id`/`name` hash) to bundled `avatar-1..6.svg` (`SvgXml` via `react-native-svg`); renders green online dot (`#16a34a`) at bottom-right when `online={true}` |
| **[VideoMemePlayer.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/VideoMemePlayer.jsx)** | Universal video player (`expo-video`) | `surfaceType="textureView"` (prevents Android z-order bleed over overlays/modals), loops endlessly (`loop`), toggles `player.play()`/`player.pause()` cleanly on `paused` prop with `try/catch` safety during fast scroll, syncs `muted` dynamically |
| **[HeartBurstOverlay.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/HeartBurstOverlay.jsx)** | Double-tap heart animation | Centered `88px` `#F4212E` heart (`pointerEvents="none"`), springs `0.6 -> 1.16` (`friction: 5, tension: 160`), holds `340ms`, fades `240ms` |
| **[BentoCards.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/BentoCards.jsx)** | Shared chrome (`CircleOutlineButton`, `GreetingHeader`) | Standardized `38×38` circular border buttons for back (`arrow-back`) and close (`close`) headers |
| **[ToastBanner.jsx](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/ToastBanner.jsx)** | Floating status feedback | Auto-dismissing `3000ms` pill positioned cleanly above the bottom navbar (`bottomOffset = 86`) |
| **[ui/](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/components/ui/index.js)** | Design primitives | `Button`, `Chip`, `IconButton`, `RichText` (clickable `@mentions` & `#hashtags`), `SkeletonBox`, `EmptyState`, `VerifiedBadge` |

### Theme & Fonts
- **[themes.js](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/theme/themes.js)**: `lightTheme` & `darkTheme` tokens (`canvas`, `surface`, `surface2`, `ink`, `inkSecondary`, `muted`, `accent`, `accentSoft`, `line`, `lineStrong`, `overlay`, `navCapsule`, `green`, `like`).
- **[fonts.js](file:///c:/Users/Kalpesh/OneDrive/Desktop/Offchatt/mobile/src/theme/fonts.js)**: Loaded via `expo-font`: `Inter` (`Regular`, `Medium`, `SemiBold`, `Bold`) for UI/body and `PlusJakartaSans` (`SemiBold`, `Bold`, `ExtraBold`) for headers/titles.

---

## 4. End-to-End Frontend Action Flows

1. **App Startup & Foreground Resume (`App.js`)**:
   - Reads `authToken`, `currentUserId`, `apiUrl`, saved posts, dark mode, density, muted IDs, following IDs from `AsyncStorage`.
   - Hydrates 9 endpoints in parallel (`Promise.all`): `/api/users`, `/api/feed?limit=700`, `/api/profile/{id}`, `/api/profile/{id}/posts?limit=100`, `/api/follows/{id}`, `/api/communities`, `/api/stories`, `/api/notifications`, `/api/conversations/previews`, plus `fetchLiveMemeCatalog()`.
   - Opens WebSocket (`wss://.../ws/{userId}?token=...`) with `25s` `ping` heartbeat and exponential reconnect backoff (`1s..15s`).
   - Whenever `AppState` returns to `'active'`, silently refreshes `/api/notifications`, `/api/users` (unread counts & online state), `/api/stories`, and `/api/conversations/previews`.

2. **Comment & Reply Submission (Single-Tap Flow)**:
   - User taps Comment icon on `<PostCard />` (Explore, Discover, Community Feed, or Explore Memes) → `<CommentsSheet />` slides up inline on the same screen.
   - Optional: user taps **Reply** on any comment → `replyTo` state sets the reply target banner and keeps `TextInput` focused.
   - User taps **Post** → `ScrollView keyboardShouldPersistTaps="always"` keeps the keyboard up and delivers the press immediately on tap 1 → `onAddComment(item, text, replyTo)` appends an optimistic `local-c-*` comment immediately → for backend posts, `POST /api/feed/{id}/comments` (or `POST /api/community-posts/{id}/comments`) persists and reconciles the real DB `id`.

3. **Reporting a Post (Immediate Hide + Global Auto-Moderation)**:
   - User taps `⋯` on any `<PostCard />` or Video Reel → `<PostOptionsSheet />` opens → User taps **Report this post**.
   - Client immediately removes the post ID from local screen state (`feed`, `personalFeed`, `openedPost`, or `communityFeed`), closes the sheet, and fires `POST /api/reports` (`entity_type: 'post'` or `'community_post'`).
   - If another post crosses `> 10` reports globally on the server, the client receives WS event `feed_post_deleted` and removes it live from all open feeds.

4. **Story Viewing & Viewer List**:
   - Tapping a story ring opens `StoryViewerModal` (with tap-left/tap-right and swipe transitions, `5.5s` image / `10s` video progress bar, and drag-down to dismiss).
   - Viewing someone else's story triggers `POST /api/stories/{id}/view` (`viewed_by_me = true`).
   - Story authors see an eye counter (`views_count`) at bottom-left; tapping it opens the **Viewers** modal listing every viewer (`Avatar`, `name`, `@handle`, and `viewed_at` timestamp).
