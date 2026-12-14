# 14. Deployment and Infrastructure

This document inventories the current runtime, build, configuration, credential, and deployment setup across backend, worker, PostgreSQL, Android, and iOS — highlighting exactly what is ready and what must be completed for production deployment on a Linux VM and mobile app stores.

---

## 1. Runtime & Process Topology

TaskFlow splits server responsibilities into **two Node.js processes** plus a PostgreSQL database:

| Component | Entry Point (`dist/`) | Purpose |
| :--- | :--- | :--- |
| **API & Socket.IO Server** | `backend/dist/server.js` | Express HTTP REST (`/api/v1`) + authenticated Socket.IO server (`presenceTracker`, `chatPresenceTracker`, availability/chat/buzzer namespaces/rooms). |
| **Background Worker** | `backend/dist/worker.js` | Polls `NotificationOutbox` (FCM + Email) and runs 4 schedulers (task deadlines, personal recurrences, personal reminders, monthly reports). |
| **PostgreSQL** | Managed external/VM PostgreSQL | Primary persistent data store + `pg_trgm` extension. Also acts as transactional outbox queue (`FOR UPDATE SKIP LOCKED`). |

**Current Process Config (`backend/ecosystem.config.cjs`)**:
- Configured as a Windows development PM2 file:
  - `taskflow-backend`: `dist/server.js` on `PORT=4001`
  - `taskflow-worker`: `dist/worker.js`
  - `taskflow-ngrok`: `cmd.exe /c ngrok http --url=bacterium-tattling-pulverize.ngrok-free.dev 4001`
- **No Linux VM production files exist yet**: There are no `Dockerfile`, `docker-compose.yml`, `systemd` unit files, or Nginx reverse-proxy templates in the repository.

---

## 2. Environment Variables (`backend/src/config/env.ts`)

### 2.1 Core & Auth Variables
| Variable | Required / Default | Notes |
| :--- | :--- | :--- |
| `NODE_ENV` | Default `development` (`development \| staging \| production \| test`) | Set to `production` on VM. |
| `PORT` | Default `4000` (`4001` in PM2 config) | HTTP/Socket listen port behind Nginx. |
| `DATABASE_URL` | **Required** (`postgresql://...`) | PostgreSQL connection URI. |
| `API_PREFIX` | Default `/api/v1` | Must start with `/`. |
| `LOG_LEVEL` | Default `info` | Pino logger level. |
| `CORS_ORIGINS` | Default `""` (comma-separated list) | Allowed origins for Express CORS and Socket.IO. |
| `ALLOW_LOCALHOST_HTTP_LINKS` | Default `false` | Must be `false` in production (`urlValidator.ts`). |
| `JWT_ACCESS_SECRET` | **Required** (min 32 chars) | HS256 secret for access JWTs. |
| `JWT_ISSUER` / `JWT_AUDIENCE` | Defaults `taskflow-api` / `taskflow-mobile` | Verified on REST & Socket.IO auth. |
| `ACCESS_TOKEN_TTL` | Default `15m` | Short-lived access token TTL. |
| `REFRESH_TOKEN_TTL_DAYS` | Default `30` | Database session lifetime. |

### 2.2 Worker, Presence, Buzzer & Scheduling Variables
- `ORG_TIMEZONE` (default `UTC`)
- `OUTBOX_POLL_INTERVAL_MS` (`5000`), `DEADLINE_CRON_INTERVAL_MS` (`900000`), `DEADLINE_REMINDER_HOURS` (`24`)
- `PERSONAL_RECURRENCE_CRON_INTERVAL_MS` (`60000`), `PERSONAL_REMINDER_POLL_INTERVAL_MS` (`15000`), `PERSONAL_RECURRENCE_HORIZON_DAYS` (`30`), `PERSONAL_REMINDER_MAX_ATTEMPTS` (`5`)
- `MONTHLY_REPORT_CRON_INTERVAL_MS` (`3600000`), `MONTHLY_REPORT_SEND_DAY` (`1`), `MONTHLY_REPORT_SEND_HOUR_UTC` (`8`)
- `BUZZER_EXPIRY_SECONDS` (`120`), `BUZZER_RATE_LIMIT_MAX` (`3` — *parsed but un-enforced*), `BUZZER_RATE_LIMIT_WINDOW_SECONDS` (`300` — *parsed but un-enforced*)
- `PRESENCE_HEARTBEAT_INTERVAL_MS` (`25000`), `PRESENCE_HEARTBEAT_TIMEOUT_MS` (`60000`)
- `VOICE_STORAGE_PROVIDER` (`local`), `VOICE_STORAGE_LOCAL_DIR` (`storage/voice-notes`), `VOICE_MAX_FILE_BYTES` (`52428800`), `VOICE_USER_QUOTA_BYTES` (`524288000`), `VOICE_SIGNED_URL_TTL_SECONDS` (`900`), `VOICE_TOKEN_SECRET` (optional dedicated HMAC secret; falls back to `JWT_ACCESS_SECRET` domain key)
- Initial Admin seed CLI (`npm run seed:admin`): `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME`

### 2.3 External Notification Credentials
- **FCM (optional in schema, required for push)**: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`
- **Email**: `EMAIL_PROVIDER` (`resend` | `smtp`), `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `SMTP_HOST`, `SMTP_PORT` (`465`), `SMTP_SECURE` (`true`), `SMTP_USER`, `SMTP_PASS`, `SMTP_FALLBACK_HOST`, `SMTP_FALLBACK_PORT` (`465`), `SMTP_FALLBACK_SECURE` (`true`), `SMTP_FALLBACK_USER`, `SMTP_FALLBACK_PASS`, `SMTP_FALLBACK_FROM`
- *Config Drift Note*: `backend/.env.example` omits `PERSONAL_*`, `MONTHLY_REPORT_*`, `PRESENCE_*`, and `SMTP_FALLBACK_*` variables.

---

## 3. Mobile Build Configuration (Android & iOS)

### 3.1 Android (`mobile/android/`)
- **Application ID & Version**: `com.taskflow`, `versionCode 1`, `versionName "1.0"` (`mobile/android/app/build.gradle:91-95`).
- **ABI Splits**: `arm64-v8a`, `armeabi-v7a`, `x86_64` (`universalApk false`).
- **Firebase Config**: `mobile/android/app/google-services.json` present (Firebase project `task-manager-8d09d`).
- **Custom Audio Asset**: `mobile/android/app/src/main/res/raw/office_buzzer.wav` + `BuzzerSoundModule.kt`.
- **Custom Fonts**: `PlusJakartaSans-{Regular,Medium,SemiBold,Bold}.ttf` in `mobile/android/app/src/main/assets/fonts/`.
- **Production Release Blockers in `mobile/android/app/build.gradle`**:
  - `release` buildType currently signs with **`signingConfig signingConfigs.debug`** (Play Store rejects debug-signed APKs/AABs!).
  - `enableProguardInReleaseBuilds` is `false` (no R8/ProGuard shrinking/obfuscation configured).
  - Needs Android App Bundle (`.aab`) build via `./gradlew bundleRelease` after configuring release keystore (`upload-keystore.jks`).
- **API URL Hardcoding (`mobile/src/config/env.ts`)**:
  - Release (`!__DEV__`) points to `https://bacterium-tattling-pulverize.ngrok-free.dev/api/v1`.
  - Dev (`__DEV__`) points to `http://10.0.2.2:4001/api/v1` (Android emulator host loopback — fails on physical devices and iOS Simulator unless overridden via `setApiBaseUrl()` or ADB reverse / env injection).

### 3.2 iOS (`mobile/ios/`)
- **Present**: Xcode project shell, `Info.plist` (registers `PlusJakartaSans-*.ttf` fonts), Podfile, `AppDelegate.swift`.
- **Missing / Unready for TestFlight or App Store**:
  1. No `GoogleService-Info.plist` for Firebase Messaging.
  2. No Firebase SDK initialization (`FirebaseApp.configure()`) or APNs registration forwarding in `AppDelegate.swift`.
  3. Missing `UIBackgroundModes` (`remote-notification`) in `Info.plist`.
  4. Missing Push Notifications entitlement (`.entitlements` file) and Apple Developer APNs Auth Key (`.p8`) uploaded to Firebase Console.
  5. Missing `Podfile.lock` / unverified macOS CocoaPods installation & release archive (`xcodebuild`).
  6. Missing native iOS implementation for `BuzzerSoundModule` (`AVAudioPlayer`), causing office buzzer audio playback to fail silently on iOS.

---

## 4. Production Readiness on a Single Linux VM

### 4.1 Hosting & Reverse Proxy Requirements
1. **Node.js 20+ & PostgreSQL 15+** (with `pg_trgm` extension enabled — automatically applied by Prisma migration `20261209010000_chat_phase3_trgm`).
2. **Process Supervision (PM2 Linux or `systemd`)**:
   - Run **1 instance** of `node dist/server.js` (IMPORTANT: do NOT use PM2 cluster mode `-i max` while Socket.IO lacks a Redis adapter, because WebSocket handshakes and in-memory presence/room state would desynchronize!).
   - Run **1 instance** of `node dist/worker.js` (safe for outbox DB locking, though note the cross-process `isUserActivelyViewingChatConversation` limitation unless unified or backed by Redis/DB).
3. **Reverse Proxy (Nginx / Caddy with TLS / Let's Encrypt)**:
   - Terminate HTTPS (`443`) for a real domain (replacing ngrok).
   - Forward HTTP `/api/v1/*` and WebSocket upgrades `/socket.io/*` (`proxy_http_version 1.1`, `Upgrade` and `Connection "upgrade"` headers, high read timeout >= `60s` for long-lived sockets).
   - Trust proxy headers if `X-Forwarded-For` is needed by `express-rate-limit` (`app.set('trust proxy', 1)` — verify before enabling if relying on per-IP rate limiting behind Nginx!).

### 4.2 Backups & Monitoring
- **Backups**: Automated daily `pg_dump` backups with WAL archiving / off-host replication (PostgreSQL holds users, org tasks, submissions, personal tasks, meetings, voice note metadata, and chat history), PLUS disk backup/snapshot of `VOICE_STORAGE_LOCAL_DIR` (outside web root, defaulting to `backend/storage/voice-notes`) so audio binaries stay consistent with `VoiceNote` metadata rows.
- **Health Checks**: `GET /api/v1/health` (`backend/src/app.ts`) for liveness/DB readiness monitoring.
- **Monitoring Gap**: Structured `pino` logs should be shipped/rotated on the VM; no APM/error alerting (Sentry) or Dead-Letter Outbox alert monitor is currently built.
