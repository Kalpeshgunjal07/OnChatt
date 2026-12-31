# OnChatt Mobile (Android / Expo)

OnChatt is a real-time social messaging, meme-sharing, and community app built with **React Native (Expo SDK 58)** and a **FastAPI + WebSocket** backend.

## Features & Workflow

### 1. Smooth Native Pager Navigation
`App.js` uses a single native horizontal paging `ScrollView` (`pagingEnabled`, `bounces={false}`, `overScrollMode="never"`):

| Index | Screen | Description |
| :--- | :--- | :--- |
| `0` | **Create Story (`InstagramStoryCreator`)** | Full-screen live camera (`expo-camera`), flash/flip controls, **Aa Text** mode, swipe-up real device gallery sheet (`expo-media-library` + `expo-image-picker`), and full-screen story editor |
| `1` | **Chats (`ChatsListScreen`)** | Default home screen. Shows stories bar, search, `All` / `Unread` filter, online avatar dot, last message preview & timestamp, and unread badges |
| `2` | **Explore (`ExploreScreen`)** | Feed of image & auto-playing video posts with double-tap like, inline comments preview, and bottom-sheet sharing |
| `3` | **Notifications (`NotificationsScreen`)** | Activity feed with unread highlights and deep-link navigation |
| `4` | **Community (`CommunityScreen`)** | Discover/create communities, follow/unfollow creators, and browse community posts |
| `5` | **Profile (`ProfileScreen`)** | Personal banner, avatar, stats, `Posts` & `Tagged` 3×3 grid, edit profile, and settings (light/dark theme) |

- Bottom navigation capsule hides automatically inside **ChatRoomScreen** and on the full-screen **Create Story** camera page.
- Pressing Android **Back** closes open modals first, then chat rooms, then smoothly scrolls back to **Chats**.

### 2. Stories Flow (Instagram-style)
- **Create a story:** Swipe left from **Chats**, tap the `+` badge on **Your story**, or tap `+` inside the story viewer. All three routes open the same unified `InstagramStoryCreator`.
- **Camera:** Uses `expo-camera` (`CameraView`) and mounts only while the camera page is active (`isActive={currentPagerPage === 'AddStory'}`) so Android never locks out the preview off-screen.
- **Gallery:** Swipe up on the camera (or tap the gallery thumbnail / hint pill) to open the real device gallery sheet. Swipe down on the header or tap the backdrop to close.
- **Full-Screen Story Editor:** Edge-to-edge photo/video preview on a clean `#000000` canvas with filters (`Normal`, `Vivid`, `Warm`, `Cool`, `Mono`), draggable text overlay, color swatches (text stories only), `Retake`, and `Share`.
- **View stories (`StoryViewerModal`):**
  - Animated top progress bar (`5.5s` for photos/text, `10s` for videos; pauses while typing a reply).
  - Tap left (`35%`) / right (`65%`) or swipe left / right for previous/next story with smooth slide + fade transitions.
  - Swipe down anywhere on the viewer to dismiss with drag + fade animation.
  - Native video surface uses `pointerEvents="none"` so swipes and taps work identically on video stories.

### 3. Consistent Profile & Post Viewing
- Tapping any user's avatar or name opens **`UserProfileModal`** (full-screen slide modal).
- Tapping any post inside a user's profile (`Posts` or `Tagged` tab) opens **`PostDetailModal`** in its own full-screen `<Modal>`, preventing z-index or swipe-back conflicts. Pressing Back returns directly to that user's profile.

### 4. End-to-End Encrypted Messaging
- Direct messages use client-side keypairs stored locally via `src/data/e2ee.js` (`getOrCreateKeyPair`, `encryptMessageText`).

## Running Locally

### 1. Start the Backend (FastAPI)
```powershell
cd backend
python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

### 2. Start the Mobile App (Expo Go)
```powershell
cd mobile
npx expo start --lan --port 8081
```
Scan the QR code in **Expo Go** on an Android phone connected to the same Wi-Fi network.

### 3. Lint Check
```powershell
cd mobile
npx expo lint App.js src
```

## Project Structure
```text
mobile/
├── App.js                              # Root state, auth, WebSocket, horizontal pager, modals
├── app.json                            # Expo config (package: com.onchatt.mobile, apiUrl)
└── src/
    ├── components/
    │   ├── AuthScreen.jsx              # Sign-in / Sign-up + offline UI preview mode
    │   ├── Avatar.jsx                  # Avatar with online status dot
    │   ├── InstagramStoryCreator.jsx   # Live camera, swipe-up device gallery & story editor
    │   ├── PostDetailModal.jsx         # Full-screen post view & threaded comments
    │   ├── ShareMemeSheet.jsx          # Bottom-sheet sharing
    │   ├── StoriesBar.jsx              # Horizontal story rings strip on Chats
    │   ├── StoryModals.jsx             # Story viewer (progress bar, swipe nav, swipe down)
    │   ├── UserProfileModal.jsx        # Consistent profile view for any user
    │   └── VideoMemePlayer.jsx         # Expo Video wrapper
    ├── data/
    │   ├── e2ee.js                     # Client-side encryption helpers
    │   ├── followUtils.js              # Follow/story grouping helpers
    │   └── seedData.js                 # Constants, types & URL resolvers
    ├── screens/
    │   ├── ChatRoomScreen.jsx          # 1-to-1 chat room with media & replies
    │   ├── ChatsListScreen.jsx         # Home chats list (clean timestamps & unread count)
    │   ├── CommunityScreen.jsx         # Communities & friends
    │   ├── ExploreScreen.jsx           # Social feed
    │   ├── NotificationsScreen.jsx     # Activity notifications
    │   └── ProfileScreen.jsx           # Current user profile
    └── theme/
        ├── fonts.js                    # Inter & Plus Jakarta Sans typography
        └── themes.js                   # Light & dark mode palettes
```

## Notes & Limitations
- **`expo-camera` / `expo-media-library` in Expo Go:** Some Android devices restrict full gallery enumeration in Expo Go; use **Open System Gallery** / **Choose from Device** (`expo-image-picker`) whenever permission is limited.
- **Remote access:** Update `expo.extra.apiUrl` in `app.json` to your deployed backend URL if running outside the local LAN.
