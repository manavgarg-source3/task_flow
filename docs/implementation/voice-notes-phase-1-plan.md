# TaskFlow — Voice Notes Prompt 1: Architecture & Implementation Plan

## 1. Repository Inspection Findings

### Existing Stack & Infrastructure
- **Backend**: Express 4 + TypeScript + PostgreSQL + Prisma (`backend/prisma/schema.prisma`, `API_PREFIX=/api/v1`, JWT auth + `requirePasswordChanged`).
- **Existing Storage / Media**: None. Neither `backend/package.json` nor `mobile/package.json` includes S3, Cloudinary, GCS, `multer`, or audio recording libraries. `backend/src/app.ts` sets `express.json({ limit: '100kb' })` only for JSON routes.
- **Native Mobile Setup**: React Native `0.88.1` (New Architecture enabled), React `19.3.0`. Android uses Kotlin native modules (`BuzzerSoundModule.kt` registered in `MainApplication.kt`). `AndroidManifest.xml` currently declares only `INTERNET`, `POST_NOTIFICATIONS`, and `VIBRATE`. `ios/TaskFlow/Info.plist` currently lacks `NSMicrophoneUsageDescription`.
- **Deployment Target**: Single Linux VM / Node API + Worker + PostgreSQL (`14-deployment-and-infrastructure.md`), with no S3 credentials currently configured in `backend/.env`.

### Storage Selection
- Implement a storage adapter interface (`VoiceAudioStorage`) supporting:
  1. **`local` private filesystem driver (default)**: Stores audio files inside `VOICE_STORAGE_LOCAL_DIR` (`./storage/voice-notes`, gitignored, outside any static/public route). Enforces per-user byte quota (`VOICE_USER_QUOTA_BYTES`, default 500 MB) and strict file validation (`MIME`, extension, magic header/non-empty bytes, max 50 MB).
  2. **Future S3-compatible swap**: Isolated behind `VoiceAudioStorage` so switching to private S3/MinIO later requires no DB or controller rewrite.
- **No Binary Data in PostgreSQL**: Only metadata (`storageKey`, `mimeType`, `fileSizeBytes`, `checksumSha256`, timestamps, duration) is persisted in PostgreSQL.

## 2. Database Design (`backend/prisma/schema.prisma`)

- **Enums**:
  - `VoiceNoteUploadStatus`: `PENDING_UPLOAD | UPLOADING | UPLOADED | FAILED | DELETED`
- **Model `VoiceNote`**:
  - `id` (UUID PK), `ownerId` (UUID FK -> `User` Cascade), `title` (`VarChar(160)`), `storageKey` (`VarChar(255)` unique, server-generated), `originalFilename` (`VarChar(255)?`), `mimeType` (`VarChar(80)`), `fileSizeBytes` (`Int?`), `checksumSha256` (`VarChar(64)?`), `durationMs` (`Int`), `recordingStartedAt` (`Timestamptz(6)`), `recordingEndedAt` (`Timestamptz(6)?`), `uploadStatus` (`VoiceNoteUploadStatus`), `uploadError` (`Text?`), `clientRequestId` (`VarChar(64)? @unique`), `deletedAt` (`Timestamptz(6)?`), `createdAt`, `updatedAt`.
  - Indexes: `[ownerId, deletedAt, createdAt(sort: Desc)]`, `[ownerId, uploadStatus]`.
  - SQL CHECKs: `durationMs >= 0`, `fileSizeBytes IS NULL OR fileSizeBytes > 0`, `recordingEndedAt IS NULL OR recordingEndedAt >= recordingStartedAt`.
- **Model `VoiceNoteMarker`**:
  - `id` (UUID PK), `voiceNoteId` (UUID FK -> `VoiceNote` Cascade), `ownerId` (UUID FK -> `User` Cascade), `positionMs` (`Int`), `label` (`VarChar(160)`), `createdAt`, `updatedAt`.
  - Indexes: `[voiceNoteId, positionMs(sort: Asc)]`, `[ownerId]`.
  - SQL CHECK: `positionMs >= 0`.

## 3. REST API Contracts (`/api/v1/voice-notes`)
All routes require `authenticateJwt` and `requirePasswordChanged`, and enforce `voiceNote.ownerId === req.auth.userId` (strictly private; Admins have zero access to other users' voice notes).
1. `POST /voice-notes` — Create metadata + optional initial markers + idempotency (`clientRequestId`) + return short-lived signed `uploadToken`.
2. `POST /voice-notes/:id/upload/initiate` — Re-issue fresh signed `uploadToken` for retryable `PENDING_UPLOAD` / `FAILED` recordings.
3. `PUT /voice-notes/:id/upload` — Authenticated binary upload (`express.raw`, max `VOICE_MAX_FILE_BYTES`) validating signed token/ownership, MIME, size, and magic header -> transitions to `UPLOADING` then persists audio atomically.
4. `POST /voice-notes/:id/complete` — Verifies stored audio file exists, updates final `durationMs` / `recordingEndedAt` / markers if supplied, validates marker positions `<= durationMs`, marks `UPLOADED`.
5. `GET /voice-notes` — List owner's non-deleted Voice Notes (`search`, `fromDate`, `toDate`, `uploadStatus`, `page`, `limit`).
6. `GET /voice-notes/:id` — Retrieve single Voice Note details + position-ordered markers.
7. `PATCH /voice-notes/:id` — Rename title.
8. `GET /voice-notes/:id/playback-url` — Issue short-lived HMAC-signed playback URL (`/api/v1/voice-notes/:id/stream?token=...`, TTL 300s).
9. `GET /voice-notes/:id/stream` — Authenticated OR valid short-lived signed-token audio stream supporting HTTP `206 Partial Content` range requests for seeking (`Cache-Control: private, no-store`).
10. `DELETE /voice-notes/:id` — Soft-deletes metadata (`deletedAt = now()`, `uploadStatus = DELETED`) and deletes private storage object safely.
11. `POST /voice-notes/:id/markers`, `PATCH /voice-notes/:id/markers/:markerId`, `DELETE /voice-notes/:id/markers/:markerId` — Create/rename/delete timestamp markers enforcing `0 <= positionMs <= durationMs`.

## 4. Native Mobile Recording & Playback Engine
- **Custom Native Modules (no RN `0.88.1` third-party ABI breakage)**:
  - Android: `VoiceAudioModule.kt` (`MediaRecorder` with API 24+ `pause()`/`resume()`, `MediaPlayer` with millisecond `seekTo`, amplitude sampling, `AudioManager` focus/interruption listener, persistent app-private `filesDir/voice_notes/` storage & `voice_notes_index.json` recovery store) + `VoiceRecordingService.kt` visible foreground recording notification (`FOREGROUND_SERVICE_MICROPHONE`).
  - iOS: `VoiceAudioModule.swift` + Obj-C bridge (`AVAudioRecorder`, `AVAudioPlayer`, `AVAudioSession` interruption listener) + `NSMicrophoneUsageDescription` in `Info.plist`. *(Note: iOS compilation & real-device background verification require macOS/Xcode.)*
- **UI Screens & CAD Navigation**:
  - Added prominent Voice Notes entry card / Record Voice shortcut on **Admin Overview** (`AdminDashboardScreen`) and **Employee Home** (`EmployeeDashboardScreen`), preserving bottom tabs.
  - Screens: `VoiceNotesLibraryScreen` (My Voice Notes: browse, search, date filter, upload status, retry, `Not Linked` badge), `VoiceRecorderScreen` (explicit consent disclosure modal/banner before start, live state machine `IDLE | RECORDING | PAUSED | FINALIZING | SAVED | UPLOADING | UPLOAD_FAILED`, timer, lightweight amplitude bar, Pause/Resume, Add Marker, Stop), and `VoiceNoteDetailsScreen` (play/pause, interactive seek bar, ordered clickable timestamp markers, add/rename/delete markers, rename note, delete with confirmation, retry failed upload).

## 5. Prompt 2 Compatibility (Non-Duplicating Task Linking)
- Prompt 2 will link an existing `VoiceNote` to a `Task` via a lightweight relational join (`VoiceNoteTaskLink` or nullable FK on task sharing table) referencing `voiceNoteId` without duplicating audio binaries or moving storage keys.
