# 12. External Integrations

This document audits every external service, SDK, protocol, and host dependency referenced in TaskFlow's backend and mobile repositories, distinguishing verified working integrations from unconfigured, partially wired, or unverified dependencies.

---

## 1. Integration Summary Matrix

| Integration | Side | Package / SDK | Required Credentials / Config | Current Implementation & Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL + `pg_trgm`** | Backend | `@prisma/client` `^6.19.0`, `prisma` `^6.19.0` | `DATABASE_URL` | **Implemented & Active.** 31 models, 14 SQL migrations including `pg_trgm` GIN index for chat search (`20261209010000_chat_phase3_trgm`). |
| **Firebase Admin SDK (FCM)** | Backend | `firebase-admin` `^14.5.1` | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | **Implemented in code.** Conditionally initialized at worker startup (`backend/src/worker.ts`); if any of the 3 env vars are blank, `pushProvider` stays `null` and FCM outbox jobs fail cleanly to retry. **Physical-device push delivery unverified in current docs/runs.** |
| **Resend Email API** | Backend | `resend` `^6.40.0` | `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_PROVIDER=resend` | **Implemented in code.** Active when `EMAIL_PROVIDER=resend` and `RESEND_API_KEY` is provided. Hardcoded CC bug (`drmohitgarg9@gmail.com` when `!suppressCc`) must be resolved before production. |
| **SMTP Email Transport** | Backend | `nodemailer` `^10.6.1` | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` (+ optional `SMTP_FALLBACK_*`) | **Implemented in code.** Activated when `EMAIL_PROVIDER=smtp`; supports optional fallback SMTP server (`SMTP_FALLBACK_HOST`). Same hardcoded CC bug applies. |
| **React Native Firebase (Android)** | Mobile (Android) | `@react-native-firebase/app`, `@react-native-firebase/messaging` `^27.2.0` | `mobile/android/app/google-services.json` (`task-manager-8d09d`) | **Wired on Android.** `google-services.json` present (`applicationId "com.taskflow"`); FCM token retrieval & message listeners wired in `fcmService.ts`. Physical device end-to-end delivery unverified. |
| **React Native Firebase / APNs (iOS)** | Mobile (iOS) | `@react-native-firebase/app`, `@react-native-firebase/messaging` `^27.2.0` | `GoogleService-Info.plist`, APNs Key/Cert, `AppDelegate.swift` Firebase init, `UIBackgroundModes: remote-notification` | **Missing / Incomplete.** `GoogleService-Info.plist`, `AppDelegate.swift` `FirebaseApp.configure()`, APNs token forwarding, background notification mode, entitlements, and `Podfile.lock` are absent. |
| **Notifee Local Notifications** | Mobile | `@notifee/react-native` `^9.1.8` | Android manifest permissions & `res/raw/office_buzzer.wav` | **Implemented.** Creates 8 Android channels (`nativeNotifications.ts`), handles foreground/background display & actions, schedules local personal reminders (`personalReminderScheduler.ts`). |
| **Socket.IO Real-Time Transport** | Full-stack | `socket.io` `^4.8.4` / `socket.io-client` `^4.8.4` | JWT access secret parity; CORS origins (`CORS_ORIGINS`) | **Implemented.** Single-instance in-memory server (`backend/src/realtime/socketServer.ts`). No Redis adapter installed or configured (`multi-instance` unsupported). |
| **ngrok Tunnel (Dev Exposure)** | Dev Ops | External `ngrok` CLI | Local tunnel domain | **Dev Workaround Only.** Hardcoded production API constant in `mobile/src/config/env.ts` (`https://bacterium-tattling-pulverize.ngrok-free.dev/api/v1`) and Windows PM2 helper `backend/ecosystem.config.cjs` (`taskflow-ngrok`). Must be replaced with a real HTTPS domain before store/production deployment. |
| **Private Audio Storage (Voice Notes)** | Backend (`voiceStorage.ts`) | `LocalPrivateVoiceStorageAdapter` (`fs` atomic writes + HMAC tokens) | `VOICE_STORAGE_PROVIDER=local`, `VOICE_STORAGE_LOCAL_DIR`, `VOICE_MAX_FILE_BYTES`, `VOICE_USER_QUOTA_BYTES`, `VOICE_SIGNED_URL_TTL_SECONDS`, `VOICE_TOKEN_SECRET` | **Implemented (Local Private Storage).** Stores audio outside web-served directories, verifies magic bytes + quota, streams via HTTP `206` Range with HMAC signed tokens or owner Bearer JWT. Cloud S3 adapter interface ready for Prompt 2/ops drop-in. |
| **Cloud Storage / S3 (General Assets)** | N/A | None | N/A | **Absent for Tasks/Chat.** Work submissions store external HTTPS links (`submissionUrl` / `TaskLink`), Chat supports text-only messages (`MAX 4,000` chars). |
| **Google OAuth / SSO / Sign-In** | N/A | None | N/A | **Absent.** Authentication is strictly closed email/password provisioned by Admin. |
| **Redis** | N/A | None | N/A | **Absent.** Socket.IO, presence trackers, typing timeouts, and `express-rate-limit` all run in Node.js process memory. |

---

## 2. Detailed Integration Analysis

### 2.1 Firebase Cloud Messaging (FCM)
- **Server (`backend/src/modules/notifications/fcm.provider.ts`)**:
  - Reads `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (converting escaped `\\n` to newlines).
  - Requires Firebase Service Account IAM permissions (`Firebase Cloud Messaging API`).
  - Returns per-token invalidation feedback (`messaging/registration-token-not-registered`, `messaging/invalid-registration-token`) so stale tokens are deactivated in PostgreSQL (`DeviceToken.isActive = false`).
- **Mobile Android (`mobile/android/app/google-services.json`, `mobile/android/build.gradle`)**:
  - Google Services Gradle plugin (`com.google.gms.google-services`) is configured and `google-services.json` is checked in for package `com.taskflow`.
- **Limitations**:
  - End-to-end push receipt on a real physical Android device (with Google Play Services + real Firebase credentials in backend `.env`) has not been signed off in repository test logs.
  - Emulators without Play Services or backend environments missing the three `FIREBASE_*` env vars will fail FCM push attempts with `FCM push provider is not configured`.

### 2.2 Email Providers (Resend & SMTP)
- **Resend (`backend/src/modules/notifications/email.provider.ts`)**:
  - Uses `Resend` official SDK with `idempotencyKey` passed in request options.
  - Requires verified sender domain in Resend matching `EMAIL_FROM_ADDRESS` (default: `TaskFlow <noreply@mail.taskflow.app>`).
- **SMTP (`SmtpEmailProvider`)**:
  - Uses Nodemailer with `10000ms` connection and greeting timeouts, optional auth (`SMTP_USER`, `SMTP_PASS`), and optional failover to `SMTP_FALLBACK_*`.
- **Production Readiness Blocker**:
  - Hardcoded CC (`drmohitgarg9@gmail.com`) on all emails where `suppressCc` is falsy leaks employee onboarding passwords (`EMPLOYEE_INVITATION`) and all organization task activity emails to an external hardcoded inbox.

### 2.3 Missing External Integrations
- **Error Tracking / APM**: No Sentry, Crashlytics, Datadog, or OpenTelemetry SDK is installed in either `backend/package.json` or `mobile/package.json`. Backend logs rely solely on `pino` structured stdout logs.
- **File / Media Storage**: No AWS S3, GCS, Cloudinary, or `multer` multipart upload handler exists.
- **Calendar / Workspace Sync**: No Google Calendar, Outlook, Slack, or Teams integration exists.
- **Distributed Cache / PubSub**: No Redis (`ioredis` / `@socket.io/redis-adapter`) exists in `backend/package.json`.
