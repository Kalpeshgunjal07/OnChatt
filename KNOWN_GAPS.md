# Known Gaps & Deferred Items

- **LiveKit / WebRTC Native Calls**: Backend signaling and mock token endpoint (`/api/calls/*`) are implemented; native LiveKit UI requires `expo-dev-client` + `npx expo prebuild` (not supported in Expo Go).
- **S3 Media & FFmpeg Thumbnails**: `StorageBackend` abstraction is in place (`services/storage.py`); local disk is active by default until `ONCHATT_S3_BUCKET` is configured.
- **Full `App.js` Modularization**: `AuthContext`, `SocketContext`, and `src/api/client.js` are ready; remaining state in `App.js` can be migrated incrementally.
