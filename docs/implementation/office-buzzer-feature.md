# Office Buzzer / Employee Calling System — Implementation Report

## 1. Architecture Overview

The **Office Buzzer** feature enables an Admin / Manager to send an immediate audible call alert (`BUZZER_CALL`) to an active Employee working outside their cabin, receive honest lifecycle feedback (push provider acceptance vs. explicit `"I'm Coming"` acknowledgement), and keep buzzer state strictly isolated from ordinary Task assignment/deadline notifications.

### End-to-End Flow

```mermaid
flowchart LR
    AdminUI["Admin UI: Call an Employee"] -->|"POST /api/v1/buzzer-calls"| API["Express Buzzer API (RBAC + Rate Limit)"]
    API -->|"Single Prisma Transaction"| DB[("BuzzerCall + TaskActivity + NotificationOutbox")]
    Worker["Outbox Worker (5s Poll)"] -->|"Validates PENDING & unexpired"| FCM["FCM (channel: office_buzzer, short TTL)"]
    FCM -->|"Push"| Device["Employee Phone (Foreground / Background / Lock Screen / Terminated)"]
    Device -->|"Tap 'I'm Coming' (POST /:id/acknowledge)"| API
    AdminUI -->|"Bounded Backoff Polling (3s->5s->10s)"| API
```

### Real-Time Strategy
Repository inspection confirmed that Socket.IO is not installed in either `backend` or `mobile`. Per architecture guidelines, no unnecessary WebSocket dependency or permanent background socket was introduced:
- **Admin Sender Status**: React Query bounded backoff polling (`3s` for the first 30s, `5s` up to 90s, `10s` until expiry/resolution) automatically stops once the call leaves `PENDING` (`ACKNOWLEDGED`, `EXPIRED`, `CANCELLED`, or `FAILED`).
- **Employee Alert Delivery**: Uses OS push delivery (`FCM` + `@notifee/react-native`) for background, locked, and terminated states without running a continuous JavaScript background loop, combined with foreground `onMessage` and foreground resume sync (`AppState === 'active'`).

---

## 2. Database Changes

Updated [schema.prisma](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/schema.prisma) and added migration [migration.sql](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/migrations/20261207130000_office_buzzer/migration.sql):

- **New Enum `BuzzerStatus`**: `PENDING`, `ACKNOWLEDGED`, `EXPIRED`, `CANCELLED`, `FAILED`.
- **Extended Enums**:
  - `NotificationType`: added `BUZZER_CALL`.
  - `ActivityType`: added `BUZZER_SENT`, `BUZZER_ACKNOWLEDGED`, `BUZZER_CANCELLED`.
- **Dedicated `BuzzerCall` Model**:
  - Fields: `id`, `senderId`, `recipientId`, `message` (`VarChar(240)`), `status`, `clientRequestId` (`UNIQUE`), `pushSentAt`, `failureReason`, `createdAt`, `expiresAt`, `acknowledgedAt`, `cancelledAt`.
  - Indexes: `(senderId, createdAt DESC)`, `(recipientId, status, createdAt DESC)`, `(senderId, recipientId, createdAt DESC)`, `(status, expiresAt)`.
- **Separate Preference & Outbox Link**:
  - Added `NotificationPreference.buzzerEnabled` (`Boolean @default(true)`).
  - Added nullable `NotificationOutbox.buzzerCallId` foreign key (`onDelete: Cascade`).

---

## 3. Backend API & Worker Changes

### Configurable Limits ([env.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/config/env.ts))
- `BUZZER_EXPIRY_SECONDS` (default `120`, 2 minutes)
- `BUZZER_RATE_LIMIT_MAX` (default `3`)
- `BUZZER_RATE_LIMIT_WINDOW_SECONDS` (default `300`, 5 minutes)

### Endpoints ([buzzer.routes.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/buzzer/buzzer.routes.ts), [buzzer.service.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/buzzer/buzzer.service.ts))
- `POST /api/v1/buzzer-calls` — `ADMIN` only; verifies active `EMPLOYEE` recipient, enforces per-`(senderId, recipientId)` sliding-window rate limit (`429 RATE_LIMITED`), supports `clientRequestId` idempotency, and atomically creates `BuzzerCall`, `TaskActivity`, and `NotificationOutbox` (`BUZZER_CALL` FCM) when `pushEnabled && buzzerEnabled`.
- `GET /api/v1/buzzer-calls/sent` — `ADMIN` only; auto-expires stale `PENDING` rows and returns sender call history.
- `GET /api/v1/buzzer-calls/received` — Authenticated user; returns only calls where `recipientId = req.auth.userId`.
- `GET /api/v1/buzzer-calls/:id` — Sender, recipient, or `ADMIN` only (`403 FORBIDDEN` otherwise).
- `POST /api/v1/buzzer-calls/:id/acknowledge` — Strictly `recipientId === req.auth.userId`; atomic conditional `updateMany` checks `status = 'PENDING'` and `expiresAt > now`, preventing duplicate/expired/cancelled acknowledgements (`409 INVALID_STATE_TRANSITION`).
- `POST /api/v1/buzzer-calls/:id/cancel` — Sender or `ADMIN` only; transitions `PENDING` → `CANCELLED`.
- `GET` / `PATCH /api/v1/settings/notifications` — Supports `buzzerEnabled`.

### Push Delivery & Privacy ([fcm.provider.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/notifications/fcm.provider.ts), [outboxWorker.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/worker/outboxWorker.ts))
- Outbox worker verifies the referenced `BuzzerCall` is still `PENDING` and `expiresAt > now` before calling FCM (expired/cancelled/acknowledged pushes are suppressed).
- Passes remaining expiry TTL (`android.ttl` and `apns-expiration`), Android channel `office_buzzer`, custom sound `office_buzzer`, `visibility: 'private'`, and iOS `sound: 'office_buzzer.wav'`, `category: 'BUZZER_CALL'`.
- Lock-screen notification body uses non-sensitive text (`"Your manager is calling you. Open TaskFlow to respond."`); no custom notes, access tokens, or PII are exposed on lock screens.
- Sets `BuzzerCall.pushSentAt` on FCM acceptance (`Sent to push provider` ≠ `Acknowledged`) and transitions `BuzzerCall.status` safely to `FAILED` on exhausted push delivery (`DEAD_LETTER`) or invalid tokens without corrupting the record.

---

## 4. Mobile & Native Implementation

### Sound & Notification Channels
- Programmatically generated an original 1.35s dual-chime office bell audio file (`office_buzzer.wav`, 44.1kHz 16-bit PCM mono, moderate volume) and bundled it at:
  - Android: `mobile/android/app/src/main/res/raw/office_buzzer.wav`
  - iOS: `mobile/ios/TaskFlow/office_buzzer.wav` (registered in `TaskFlow.xcodeproj/project.pbxproj`)
- Added Android `BuzzerSoundModule.kt` / `BuzzerSoundPackage.kt` (registered in `MainApplication.kt`) using `MediaPlayer` with `AudioAttributes.USAGE_NOTIFICATION`, checking `AudioManager.RINGER_MODE_NORMAL` so silent mode and DND are never bypassed.
- Configured Notifee channel `office_buzzer` in [nativeNotifications.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/services/nativeNotifications.ts) (`AndroidImportance.HIGH`, `AndroidVisibility.PRIVATE`, `sound: 'office_buzzer'`, `bypassDnd: false`).
- Deduplicates push alerts with notification ID `buzzer_${buzzerId}`, drops expired `BUZZER_CALL` payloads, and checks `checkNotificationPermissionStatus()` to surface an in-app settings explanation when permissions are disabled.

### UI & Navigation (Warm Minimal System)
- **Admin Entry Points**: Added `"Call Employee"` triggers in [AdminDashboardScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/dashboard/screens/AdminDashboardScreen.tsx), [EmployeeListScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/employees/screens/EmployeeListScreen.tsx), and [EmployeeDetailsScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/employees/screens/EmployeeDetailsScreen.tsx).
- **Call an Employee Screen** ([CallEmployeeScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/buzzer/screens/CallEmployeeScreen.tsx)): Name search, designation & factual account `Active`/`Inactive` status (no fabricated location/presence), single-employee selection, optional short note, `ConfirmModal` confirmation, live lifecycle card (`Sending`, `Sent to push provider`, `Acknowledged` + timestamp, `Expired`, `Cancelled`, `Failed`), and `Cancel Call`.
- **Employee Buzzer Screen & Foreground Host** ([BuzzerCallScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/buzzer/screens/BuzzerCallScreen.tsx), [ForegroundBuzzerHost.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/buzzer/components/ForegroundBuzzerHost.tsx)): Displays `"Your manager is calling you"`, sender name, optional note, timestamp, expiry countdown, `"I'm Coming"` primary acknowledgement (stops sound + cancels notification + updates backend), and non-rejecting `"Unable to respond"` local silence option.
- **Cold-Start / Terminated Auth Guard** ([RootNavigator.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/app/navigation/RootNavigator.tsx), [notificationRouting.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/app/navigation/notificationRouting.ts)): Preserves notification tap target until session restoration completes and `mustChangePassword` is cleared before navigating to `BuzzerCall`.
- **Preferences** ([SettingsScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/profile/screens/SettingsScreen.tsx)): Added dedicated **Office Buzzer Alerts** toggle and OS permission warning card.

---

## 5. Verification Results & Limitations

### Executed Checks & Results

1. **Prisma Schema & Client Generation**:
   - `npx prisma validate` (`backend/prisma/schema.prisma`): **PASSED**
   - `npx prisma generate` (`v6.19.3`): **PASSED**
2. **Backend Build, Lint, Typecheck & Full Test Suite**:
   - `npm run lint` (`eslint src tests --ext .ts`): **PASSED** (`0` errors, `0` warnings)
   - `npm run typecheck` (`tsc --noEmit`): **PASSED** (`0` errors)
   - `npm run build` (`tsc`): **PASSED**
   - `npm test` (`jest --runInBand` against live PostgreSQL `taskflow_test` after applying `20261207130000_office_buzzer`): **PASSED** (`12` suites, `52` tests passed — including [officeBuzzer.test.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/tests/officeBuzzer.test.ts) DB integration suite and [officeBuzzer.unit.test.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/tests/officeBuzzer.unit.test.ts)).
3. **Mobile Typecheck, Lint & Jest Suite**:
   - `npx tsc --noEmit`: **PASSED** (`0` errors)
   - `npm run lint`: **PASSED** (`0` errors; `6` pre-existing inline-style warnings in untouched task screens)
   - `npx jest`: **PASSED** (`5` suites, `18` tests passed — covers `office_buzzer` Android channel & iOS config, `BUZZER_CALL` deduplication & expiry filtering, cold-start session-restoration gating before navigation, acknowledgement & immediate sound stop, honest `Sent to push provider` status, and permission-denied detection).
4. **Native Android Build & Live Ngrok Verification**:
   - `gradlew.bat compileDebugKotlin` and `gradlew.bat assembleRelease` (`mobile/android`): **PASSED** (`BUILD SUCCESSFUL` — release APKs generated in `mobile/android/app/build/outputs/apk/release/`).
   - Database migrations applied to both `taskflow_dev` and `taskflow_test` on `localhost:5433` (`taskflow-postgres`), and `https://bacterium-tattling-pulverize.ngrok-free.dev/api/v1/health` returned `200 OK` (`{"status": "ok", "service": "taskflow-api"}`).

### Remaining Limitations

- **Physical Device & APNs/FCM Runtime**: Physical Android/iOS push delivery, background/lock-screen playback, silent-mode/DND interaction, and OEM background battery restrictions (Doze/manufacturer killers) were **not** tested on physical hardware in this environment.
- **iOS Build & Sound Behaviour**: `office_buzzer.wav` is bundled in `mobile/ios/TaskFlow/office_buzzer.wav` and referenced in `TaskFlow.xcodeproj/project.pbxproj`, and APNs payload sets `sound: 'office_buzzer.wav'` + `category: 'BUZZER_CALL'`. Because development ran on Windows, Xcode compilation (`xcodebuild`), APNs certificate delivery, and iOS foreground audio playback (`BuzzerSoundModule` currently implements native Android `MediaPlayer`, while iOS relies on Notifee/APNs banner & sound) were not compiled or executed on macOS/iOS hardware.
