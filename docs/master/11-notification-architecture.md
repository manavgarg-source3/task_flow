# 11. Notification Architecture

This document covers TaskFlow's end-to-end notification pipeline across in-app notifications, push notifications (Firebase Cloud Messaging + Notifee), transactional email (Resend + SMTP fallback), scheduled reminders, outbox processing, preferences, deep linking, and active-conversation suppression.

---

## 1. Notification Channels & Infrastructure Overview

TaskFlow uses an **Outbox Pattern** backed by PostgreSQL (`Notification`, `NotificationOutbox`, `DeviceToken`, `NotificationPreference`, and `PersonalReminder`), drained asynchronously by a dedicated background worker process (`backend/src/worker.ts` -> `backend/src/worker/outboxWorker.ts`).

| Layer | Implementation | Primary Source Files |
| :--- | :--- | :--- |
| In-App Center | Persistent `Notification` records queried via `/api/v1/notifications` | `backend/src/modules/notifications/notifications.service.ts` |
| Outbox Enqueue | Transactional writes to `NotificationOutbox` with SHA-256 `idempotencyKey` | `backend/src/modules/notifications/outbox.service.ts`, `backend/src/modules/chat/chatPush.service.ts`, `backend/src/modules/buzzer/buzzer.service.ts` |
| Push Provider (Server) | Firebase Admin SDK (`firebase-admin/messaging`, `sendEachForMulticast`) | `backend/src/modules/notifications/fcm.provider.ts` |
| Email Provider (Server) | Resend (`ResendEmailProvider`) or Nodemailer (`SmtpEmailProvider` + fallback transporter) | `backend/src/modules/notifications/email.provider.ts`, `backend/src/modules/notifications/email.templates.ts` |
| Worker Poller | `FOR UPDATE SKIP LOCKED` claim loop (`batchSize: 25`), exponential backoff, stale lock recovery | `backend/src/worker/outboxWorker.ts`, `backend/src/worker.ts` |
| Deadline & Report Jobs | Polling schedulers for task deadlines, personal recurrence/reminders, and monthly reports | `backend/src/worker/deadlineScheduler.ts`, `backend/src/worker/personalReminderWorker.ts`, `backend/src/worker/personalRecurrenceWorker.ts`, `backend/src/worker/monthlyReportWorker.ts` |
| Mobile Push & Local Display | `@react-native-firebase/messaging` + `@notifee/react-native` | `mobile/src/services/fcmService.ts`, `mobile/src/services/nativeNotifications.ts` |
| Deep-Link Router | Role-aware + auth-guarded notification tap target resolution | `mobile/src/app/navigation/notificationRouting.ts` |

---

## 2. Outbox Processing & Retry Behavior

### 2.1 Enqueueing & Idempotency
- **`enqueueNotification`** (`backend/src/modules/notifications/outbox.service.ts`):
  - Always creates a `Notification` row regardless of `pushEnabled`/`emailEnabled` preferences or `isActive`.
  - If `!user.isActive`, exits without queueing external deliveries.
  - If `input.isDeadlineEvent && !prefs.deadlineReminders`, skips external queueing.
  - Queues `OutboxChannel.FCM` when `prefs.pushEnabled === true`.
  - Queues `OutboxChannel.RESEND` (stored channel enum even when `EMAIL_PROVIDER=smtp`) when `prefs.emailEnabled === true` AND (`input.sendEmail !== false`) AND (`EMAIL_ELIGIBLE_TYPES.has(input.type)`).
  - **`EMAIL_ELIGIBLE_TYPES`**: `TASK_ASSIGNED`, `TASK_CANCELLED`, `SUBMISSION_APPROVED`, `SUBMISSION_REJECTED`, `WORK_SUBMITTED`, `WORK_RESUBMITTED`, `DEADLINE_APPROACHING`, `DEADLINE_MISSED`.
  - Computes `idempotencyKey` as SHA-256 of `${dedupKey}:${userId}:FCM` or `${dedupKey}:${userId}:RESEND` (`NotificationOutbox.idempotencyKey` is `@unique`, enforced via `skipDuplicates: true`).
- **Chat Push Enqueue** (`backend/src/modules/chat/chatPush.service.ts`):
  - Enqueues FCM only (not email) for `CHAT_DIRECT_MESSAGE`, `CHAT_TASK_MESSAGE`, `CHAT_MESSAGE_REPLY`.
  - Note: Does not enqueue when the recipient is the sender or inactive, and enforces `chatDirectPushEnabled` / `chatTaskPushEnabled` + `pushEnabled` both at enqueue time and re-evaluates at worker send time (`outboxWorker.ts:166-260`).
- **Buzzer Push Enqueue** (`backend/src/modules/buzzer/buzzer.service.ts`):
  - Enqueues high-priority `dataOnlyAndroid: true` FCM pushes targeting Android channel `office_buzzer_v2` with custom sound `office_buzzer`.

### 2.2 Worker Claiming, Retries & Dead Lettering
In `backend/src/worker/outboxWorker.ts`:
1. **Stale Lock Recovery** (`recoverStaleProcessingLocks`): On every cycle, resets `PROCESSING` rows whose `lastAttemptAt` is older than **2 minutes** back to `FAILED` with `nextRetryAt = NOW()`.
2. **Concurrent Claim** (`claimPendingOutboxBatch`): Claims up to **25** `PENDING` or `FAILED` rows with `nextRetryAt <= NOW()` inside a transaction using `SELECT ... FOR UPDATE SKIP LOCKED`, marking them `PROCESSING`.
3. **Exponential Backoff** (`computeNextRetryAt`):
   - `BACKOFF_SECONDS = [30, 120, 600, 1800, 7200]` (30s, 2m, 10m, 30m, 2h).
   - Retries until `attempts + 1 >= record.maxAttempts` (schema default `5`).
   - Once exhausted, transitions row status to `DEAD_LETTER`.
4. **Invalid Token Cleanup**:
   - `FcmPushProvider` treats `messaging/registration-token-not-registered` and `messaging/invalid-registration-token` as permanent invalid tokens.
   - Worker deactivates matching `DeviceToken` rows (`isActive = false`).
   - If a send has both invalid tokens and zero transient errors and all tokens failed/invalidated, no retry loop occurs unnecessarily; transient FCM errors fail the outbox item for retry.

---

## 3. FCM Push Payload Configuration (`FcmPushProvider`)

Implemented in `backend/src/modules/notifications/fcm.provider.ts`:
- Initializes a named Firebase Admin app (`taskflow-fcm`) using `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`.
- Uses `getMessaging(app).sendEachForMulticast(...)`.
- **Android Data-Only Mode (`dataOnlyAndroid: true`)**: Used by Office Buzzer pushes so the React Native background/foreground handler (`@react-native-firebase/messaging`) + Notifee renders the notification with custom `office_buzzer_v2` channel and triggers `BuzzerSoundModule` cleanly instead of relying on OS-handled `notification` blocks.
- **APNs Support (`apns`)**: Configures `apns.payload.aps.sound`, `category`, and `apns-expiration` header when `expirationUnixSeconds` is supplied (used by buzzer TTL), though iOS push delivery is currently unready on the mobile client (see `12-external-integrations.md` and `16-gaps-and-technical-debt.md`).

---

## 4. Email Delivery Architecture

Implemented in `backend/src/modules/notifications/email.provider.ts` and `email.templates.ts`:
- **Provider Selection** (`backend/src/worker.ts`): Uses `ResendEmailProvider` when `EMAIL_PROVIDER=resend` (default), or `SmtpEmailProvider` when `EMAIL_PROVIDER=smtp`.
- **SMTP Fallback**: `SmtpEmailProvider` optionally constructs a `fallbackTransporter` when `SMTP_FALLBACK_HOST` is set and retries via fallback if the primary SMTP send throws.
- **Templates** (`email.templates.ts`):
  - `renderEmployeeInvitationEmail`: Sends employee onboarding email with credentials/instructions (`EMPLOYEE_INVITATION` template).
  - `renderNotificationEmail`: Branded TaskFlow email layout with task title, team lead name, and team members list when present.
  - `MonthlyReport`: Built by `monthlyReportWorker.ts` using `MONTHLY_REPORT` template with `suppressCc: true`.
- **Hardcoded CC Security/Privacy Defect (`email.provider.ts:33-36, 97-100`)**:
  - Both `ResendEmailProvider.sendEmail` and `SmtpEmailProvider.sendEmail` inject `cc: 'drmohitgarg9@gmail.com'` on **every outgoing email** unless `input.suppressCc === true` or the recipient is `'drmohitgarg9@gmail.com'`.
  - `MONTHLY_REPORT` passes `suppressCc: true`, but `EMPLOYEE_INVITATION` (which includes `initialPassword` in plaintext) and all task notification emails do **not** pass `suppressCc: true` and are CC'd to that hardcoded personal Gmail address.

---

## 5. Notification Preferences & Suppression

### 5.1 Server-Side Preference Model (`NotificationPreference`)
- `pushEnabled` (Boolean, default `true`)
- `emailEnabled` (Boolean, default `true`)
- `deadlineReminders` (Boolean, default `true`)
- `chatDirectPushEnabled` (Boolean, default `true`)
- `chatTaskPushEnabled` (Boolean, default `true`)
- `chatMuteActiveConversation` (Boolean, default `true`)

**APIs**:
- `GET /api/v1/notifications/preferences` / `PATCH /api/v1/notifications/preferences`
- `GET /api/v1/chat/preferences` / `PATCH /api/v1/chat/preferences` (both mutate the same `NotificationPreference` row; `chat` routes strictly expose/update the chat booleans so turning off chat push never disables task `deadlineReminders` or `emailEnabled`).

### 5.2 Active Conversation Suppression & Process-Split Limitation
- In `outboxWorker.ts:236-252`, before delivering a chat FCM push, the worker evaluates:
  ```ts
  effectivePrefs.chatMuteActiveConversation &&
  isUserActivelyViewingChatConversation(record.userId, record.conversationId)
  ```
- **Critical Limitation**: `isUserActivelyViewingChatConversation` in `backend/src/realtime/chatEvents.ts` inspects the in-memory `activeChatTransport` (`ChatPresenceTracker`) maintained by the **Socket.IO server** in `server.ts`. Because `worker.ts` runs as a **separate OS process** (separate PM2 process `taskflow-worker`), `activeChatTransport` is `null` inside the worker process, so `isUserActivelyViewingChatConversation` always returns `false` during outbox execution unless the worker runs in-process with `server.ts`.
- Also note: enqueue-time helper `evaluateChatPushEligibility` exists in `chatPush.service.ts` (and its return value was bypassed/unused in favor of inline/worker checks — see `16-gaps-and-technical-debt.md`).

---

## 6. Background Schedulers (`backend/src/worker.ts`)

The standalone worker process boots 5 loops alongside the outbox poller:
1. **Outbox Worker** (`OUTBOX_POLL_INTERVAL_MS`, default `5000` ms): Recovers stale locks and sends up to 25 FCM/Email jobs per tick.
2. **Task Deadline Scheduler** (`DEADLINE_CRON_INTERVAL_MS`, default `900000` ms / 15 min): Scans organization tasks within `DEADLINE_REMINDER_HOURS` (default `24`h) for `DEADLINE_APPROACHING`, and overdue unapproved tasks for `DEADLINE_MISSED` / `TASK_OVERDUE`.
   - *Gap*: `DEADLINE_APPROACHING` notifications only query `Task.assigneeId`, omitting non-primary `TaskAssignment` `MEMBER` assignees (though overdue checks cover team lead/members depending on query — verified in `06-end-to-end-workflows.md` and `16-gaps-and-technical-debt.md`).
3. **Personal Recurrence Worker** (`PERSONAL_RECURRENCE_CRON_INTERVAL_MS`, default `60000` ms): Materializes upcoming `PersonalTaskOccurrence` rows within `PERSONAL_RECURRENCE_HORIZON_DAYS` (default `30` days).
4. **Personal Reminder Worker** (`PERSONAL_REMINDER_POLL_INTERVAL_MS`, default `15000` ms): Fires `PERSONAL_TASK_REMINDER` push notifications when `PersonalReminder.remindAt <= NOW()`, up to `PERSONAL_REMINDER_MAX_ATTEMPTS` (default `5`).
5. **Monthly Report Worker** (`MONTHLY_REPORT_CRON_INTERVAL_MS`, default `3600000` ms): On `MONTHLY_REPORT_SEND_DAY` (default `1`st) at or after `MONTHLY_REPORT_SEND_HOUR_UTC` (default `08:00` UTC), generates and queues previous-month personal productivity emails (with `suppressCc: true`) per active user, tracked via `MonthlyReportDispatch`.
6. **Meeting Reminder Worker** (`MEETING_REMINDER_POLL_INTERVAL_MS`, default `15000` ms): Recovers stale `PROCESSING` locks (`> 2` min), cancels obsolete reminders for cancelled/completed/ended meetings or removed/inactive recipients, claims due `MeetingReminder` rows via `FOR UPDATE SKIP LOCKED`, and atomically enqueues `MEETING_REMINDER` in-app, FCM (`meeting_updates`), and privacy-safe `MEETING_EMAIL` (`suppressCc: true`) items. Lead times default to `MEETING_REMINDER_OFFSETS_MINUTES="1440,30"` (24h & 30m before `startAt`, falling back to single `REMINDER_IMMEDIATE` if scheduled `< 30m` before start).

---

## 7. Mobile Notification Stack, Channels & Deep Linking

### 7.1 Android Notification Channels (`mobile/src/services/nativeNotifications.ts`)
`ensureAndroidNotificationChannels()` deletes legacy channel `office_buzzer` and creates **8 channels**:

| Constant Key | Channel ID | Importance | Sound | Used Events |
| :--- | :--- | :--- | :--- | :--- |
| `OFFICE_BUZZER` | `office_buzzer_v2` | `HIGH` | `office_buzzer` (`raw/office_buzzer.wav`) | `BUZZER_CALL` |
| `TASK_ASSIGNMENTS` | `task_assignments` | `HIGH` | `default` | `TASK_ASSIGNED`, `TASK_REASSIGNED` |
| `DEADLINE_REMINDERS` | `deadline_reminders` | `DEFAULT` | `default` | `DEADLINE_APPROACHING` |
| `OVERDUE_TASKS` | `overdue_tasks` | `HIGH` | `default` | `TASK_OVERDUE` |
| `SUBMISSION_UPDATES` | `submission_updates` | `DEFAULT` | `default` | `WORK_SUBMITTED`, `WORK_RESUBMITTED`, `SUBMISSION_APPROVED`, `SUBMISSION_REJECTED` |
| `GENERAL_UPDATES` | `general_updates` | `LOW` | None | Default fallback (e.g., break status updates) |
| `PERSONAL_REMINDERS` | `personal_task_reminders` | High/Default (configured in `nativeNotifications.ts`) | `default` | `PERSONAL_TASK_REMINDER` |
| `CHAT_MESSAGES` | `chat_messages` | High/Default (configured in `nativeNotifications.ts`) | `default` | `CHAT_DIRECT_MESSAGE`, `CHAT_TASK_MESSAGE`, `CHAT_MESSAGE_REPLY` |
| `MEETING_UPDATES` | `meeting_updates` | `HIGH` | `default` | `MEETING_SCHEDULED`, `MEETING_RESCHEDULED`, `MEETING_CANCELLED`, `MEETING_REMINDER`, `MEETING_INVITATION_UPDATED`, `MEETING_PARTICIPANT_REMOVED` |

### 7.2 Token Registration & Lifecycle (`mobile/src/services/fcmService.ts`)
- Requests runtime notification permission (`PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS` on Android 13+, Firebase messaging permission on iOS) via `useNotificationPermission.ts`.
- Registers device FCM token via `POST /api/v1/notifications/device-token` with platform (`ANDROID` / `IOS`) and handles `onTokenRefresh`.
- Unregisters the current token on logout (`DELETE /api/v1/notifications/device-token` via `authService.ts` flow).
- Listens to:
  - Foreground FCM messages (`messaging().onMessage`) -> displays local Notifee banner + triggers custom buzzer sound via `BuzzerSoundModule` (Android) for `BUZZER_CALL`.
  - Background FCM messages (`setBackgroundMessageHandler`).
  - Notifee foreground & background press events (`onForegroundEvent`, `onBackgroundEvent`), `messaging().onNotificationOpenedApp`, and cold-start `getInitialNotification()`.

### 7.3 Deep-Link Routing Matrix (`mobile/src/app/navigation/notificationRouting.ts`)
Before routing, `resolveNotificationNavigation()` strictly checks:
`auth.isHydrated && auth.isAuthenticated && Boolean(auth.user) && !auth.user.mustChangePassword`. Unauthenticated or `mustChangePassword` users are NOT navigated into protected screens; the pending tap waits until session restoration completes.

| Condition / `eventType` | Target Screen | Route Params |
| :--- | :--- | :--- |
| Chat (`CHAT_DIRECT_MESSAGE`, `CHAT_TASK_MESSAGE`, `CHAT_MESSAGE_REPLY`, `targetScreen === 'ChatThread'`, or `conversationId`) + (`conversationType === 'TASK'`, `CHAT_TASK_MESSAGE`, `taskId`, or `assignmentGroupId`) | `TaskDiscussion` | `{ conversationId, taskId?, assignmentGroupId?, highlightMessageId? }` |
| Chat (Direct) + `conversationId` | `DirectChat` | `{ conversationId, recipientName?, highlightMessageId? }` |
| `PERSONAL_TASK_REMINDER` / `PersonalOccurrenceDetails` / `occurrenceId` | `PersonalOccurrenceDetails` or `PersonalTaskDetails` | `{ occurrenceId }` or `{ taskId }` |
| `BUZZER_CALL` / `BuzzerCall` | `BuzzerCall` (Employee) / `CallEmployee` (Admin, depending on caller/target) | Relevant buzzer call params |
| Submission review (`WORK_SUBMITTED`, `WORK_RESUBMITTED`) | `SubmissionReview` | `{ taskId, submissionId? }` |
| Task notifications (`TASK_*`, `COLLABORATIVE_TASK_ASSIGNED`, `DEADLINE_*`, `SUBMISSION_*`) with `taskId` | `AdminTaskDetails` (`ADMIN`) or `EmployeeTaskDetails` (`EMPLOYEE`) | `{ taskId }` |
| Batch notifications (`INDIVIDUAL_TASK_ASSIGNED`, `TASK_BATCH_CANCELLED`) with `assignmentGroupId` (no `taskId`) | `AssignmentGroupDetails` (`ADMIN`) or `TaskDiscussion` (`EMPLOYEE`) | `{ groupId }` / `{ assignmentGroupId }` |
| Meeting notifications (`MEETING_*`, `targetScreen === 'MeetingDetails'`, or `meetingId`) | `MeetingDetails` (role-aware detail screen) | `{ meetingId }` |

- **In-App Notification Center (`NotificationCenterScreen.tsx`)**: Computes `Today`/`Yesterday`/`Earlier` grouping and short timestamps for live `/notifications` payloads, renders category badges, and routes taps through `resolveNotificationNavigation()`.

---

## 8. Event-to-Notification Matrix

| Event Trigger | Notification Type (`NotificationType`) | In-App DB | Push (FCM) | Email (`RESEND`/`SMTP`) |
| :--- | :--- | :--- | :--- | :--- |
| Employee Invited / Provisioned | N/A (Outbox template `EMPLOYEE_INVITATION`) | No | No | Yes (Note: CC leak applies) |
| Admin Assigns / Reassigns Task / Batch | `TASK_ASSIGNED` / `TASK_REASSIGNED` / `COLLABORATIVE_TASK_ASSIGNED` / `INDIVIDUAL_TASK_ASSIGNED` | Yes | Yes | Yes (`TASK_ASSIGNED` / team assignment) |
| Admin Cancels Task / Batch | `TASK_CANCELLED` / `TASK_BATCH_CANCELLED` | Yes | Yes | Yes |
| Employee Submits / Resubmits Work | `WORK_SUBMITTED` / `WORK_RESUBMITTED` | Yes | Yes | Yes |
| Admin Approves / Rejects Submission | `SUBMISSION_APPROVED` / `SUBMISSION_REJECTED` | Yes | Yes | Yes |
| Worker: Deadline Approaching | `DEADLINE_APPROACHING` | Yes | Yes | Yes |
| Worker: Deadline Missed / Overdue | `DEADLINE_MISSED` / `TASK_OVERDUE` | Yes | Yes | Yes (`DEADLINE_MISSED`) |
| Employee Starts/Ends Break (Backend) | `GENERAL` / Availability event (`GOING_ON_BREAK`, `BACK_FROM_BREAK` in title/type) | Yes | Yes | No |
| Admin Triggers Office Buzzer | `BUZZER_CALL` (via `BuzzerCall` + FCM outbox) | Per buzzer flow | Yes (`dataOnlyAndroid`, `office_buzzer_v2`) | No |
| Direct / Task Chat Message / Reply | `CHAT_DIRECT_MESSAGE`, `CHAT_TASK_MESSAGE`, `CHAT_MESSAGE_REPLY` | No (`Notification` table skipped; stored in `Message`) | Yes (if preferences enabled & worker check passes) | No |
| Personal Task Reminder Due | `PERSONAL_TASK_REMINDER` | Per personal reminder worker | Yes (+ local Notifee offline schedule when configured) | No |
| Monthly Productivity Summary | N/A (`MONTHLY_REPORT` template) | No | No | Yes (`suppressCc: true`) |
| Meeting Created / Invited / Updated | `MEETING_SCHEDULED`, `MEETING_INVITATION_UPDATED` | Yes | Yes (`meeting_updates`) | Yes (`MEETING_EMAIL`, `suppressCc: true`) |
| Meeting Rescheduled / Cancelled | `MEETING_RESCHEDULED`, `MEETING_CANCELLED` | Yes | Yes (`meeting_updates`) | Yes (`MEETING_EMAIL`, `suppressCc: true`) |
| Participant Removed from Meeting | `MEETING_PARTICIPANT_REMOVED` | Yes | Yes (`meeting_updates`) | Yes (`MEETING_EMAIL`, `suppressCc: true`) |
| Scheduled Meeting Reminder (24h / 30m / Immediate) | `MEETING_REMINDER` | Yes | Yes (`meeting_updates`) | Yes (`MEETING_EMAIL`, `suppressCc: true`) |
