# 08 — Notification Architecture (Transactional Outbox, FCM & Resend)

## 1. Transactional Outbox Pattern

To guarantee **zero lost notifications** across server restarts, external provider outages, or transient network failures, TaskFlow uses the **Transactional Outbox Pattern** backed by PostgreSQL (`NotificationOutbox`).

### Atomic Write Flow
Every task lifecycle mutation (`TASK_CREATED`, `TASK_UPDATED`, `DEADLINE_CHANGED`, `TASK_REASSIGNED`, `TASK_CANCELLED`, `TASK_STARTED`, `PROGRESS_UPDATED`, `WORK_SUBMITTED`, `SUBMISSION_APPROVED`, `SUBMISSION_REJECTED`, `WORK_RESUBMITTED`) executes inside a single `prisma.$transaction`:
1. Updates `Task` (and inserts `TaskSubmission` / `TaskLink` if applicable).
2. Inserts `TaskActivity` audit row.
3. Inserts In-App `Notification` row(s) for the target user(s).
4. Checks `NotificationPreference` & `User.isActive`, and inserts `NotificationOutbox` rows for enabled channels (`FCM` and/or `RESEND`) with a deterministic `idempotencyKey` (e.g., `${eventType}:${taskId}:${versionOrTimestamp}:${userId}:${channel}`).

```mermaid
flowchart LR
    subgraph Tx["PostgreSQL Transaction (ACID)"]
        T1["1. Update Task / Submission"]
        T2["2. Insert TaskActivity"]
        T3["3. Insert In-App Notification"]
        T4["4. Insert NotificationOutbox (PENDING)"]
        T1 --> T2 --> T3 --> T4
    end

    Worker["Outbox Worker (Polls every 5s)"] -->|"Claim via FOR UPDATE SKIP LOCKED"| Tx
    Worker -->|"channel = FCM"| FCM["Firebase Cloud Messaging"]
    Worker -->|"channel = RESEND"| Resend["Resend Email API"]
    FCM & Resend -->|"Success"| Sent["Mark SENT (sentAt = now)"]
    FCM & EmailFail["Failure"] --> Retry["Increment attempts, set nextRetryAt (Exponential Backoff)"]
    Retry -->|"attempts >= maxAttempts (5)"| DLQ["Mark DEAD_LETTER + Alert Logs"]
```

### Background Worker & Retry Mechanics
- **Polling & Concurrency Safety**: A dedicated Render Background Worker (or single-leader worker loop) polls every `5s` using:
  ```sql
  SELECT id FROM notification_outbox
  WHERE status IN ('PENDING', 'FAILED') AND next_retry_at <= NOW()
  ORDER BY created_at ASC
  LIMIT 25
  FOR UPDATE SKIP LOCKED;
  ```
  Claimed rows are marked `PROCESSING` before external API calls.
- **Stale Lock Recovery**: Any `PROCESSING` row older than `2 minutes` (e.g., worker crash mid-flight) is automatically reset to `FAILED` for retry.
- **Exponential Backoff**: `attempts` increments on failure (`maxAttempts = 5`): `30s`, `2m`, `10m`, `30m`, `2h`.
- **Delivery Failure Recording**: Every failure records `lastAttemptAt = now()` and `lastError` (sanitized error message/HTTP code). After 5 failed attempts, status becomes `DEAD_LETTER` and emits a structured error log for ops inspection.
- **Idempotency**: `NotificationOutbox.idempotencyKey` (`UNIQUE`) prevents duplicate outbox rows; Resend requests also pass `Idempotency-Key: <outbox.idempotencyKey>` in the HTTP header so Resend deduplicates retries.

---

## 2. Firebase Cloud Messaging (Push)

- Dispatched via `firebase-admin` to all `DeviceToken` rows for the target `userId`.
- Payload includes `data: { type, taskId, targetScreen }` for direct deep linking to `TaskDetails` or `SubmissionReview`.
- **Token Hygiene**: If FCM returns `messaging/registration-token-not-registered` or `invalid-registration-token`, the worker deletes that stale `DeviceToken` automatically. If all tokens for a user are stale, the outbox item is marked `SENT` (no-op) rather than retrying indefinitely.

---

## 3. Resend Transactional Email Architecture

**Selected Provider**: **Resend** (`https://api.resend.com`).

### Domain & Verification Requirements
- **Custom Sending Domain**: Configure a dedicated subdomain (e.g., `mail.taskflow.app`) in Resend.
- **DNS Records**: Configure **SPF**, **DKIM** (Resend-provided CNAME/TXT keys), and **DMARC** (`p=quarantine` or `p=none` during warm-up, moving to `p=reject`) before production launch.
- **Sender Identity**: `TaskFlow <noreply@mail.taskflow.app>`.
- **Email Verification**: Employee emails are validated for syntax on Admin creation; bounce/complaint webhooks from Resend (optional post-MVP or lightweight webhook endpoint) log undeliverable addresses.

### API Key Security
- Stored exclusively in Render environment secrets (`RESEND_API_KEY`) with **Sending-only** scoped permissions.
- Never committed to Git or exposed to the mobile client.

### Email Templates (Warm Minimal HTML + Plain-Text Fallback)
| Template Key | Trigger | Key Variables |
| :--- | :--- | :--- |
| `welcome-credentials` | Employee created (`POST /admin/employees`) | `fullName`, `email`, `temporaryPassword` (only if Admin enables welcome email) |
| `password-reset-otp` | `POST /auth/forgot-password` | `fullName`, `otpCode`, `expiresInMinutes` |
| `task-assigned` | `TASK_ASSIGNED` | `employeeName`, `taskTitle`, `priority`, `deadline` |
| `deadline-changed` | `DEADLINE_CHANGED` | `employeeName`, `taskTitle`, `oldDeadline`, `newDeadline` |
| `task-cancelled` | `TASK_CANCELLED` | `employeeName`, `taskTitle`, `reason` |
| `submission-approved` | `SUBMISSION_APPROVED` | `employeeName`, `taskTitle`, `version`, `closingNote` |
| `submission-rejected` | `SUBMISSION_REJECTED` | `employeeName`, `taskTitle`, `version`, `feedback` |
| `work-submitted` | `WORK_SUBMITTED` / `WORK_RESUBMITTED` | `adminName`, `employeeName`, `taskTitle`, `version`, `isLate` |
| `deadline-missed` | `DEADLINE_MISSED` | `adminName`, `employeeName`, `taskTitle`, `deadline` |

---

## 4. Scheduled Deadline Jobs

A cron job runs every **15 minutes** inside the worker service:
1. **Deadline Approaching (`DEADLINE_APPROACHING`)**: Finds active tasks (`NOT_STARTED`, `IN_PROGRESS`, `REJECTED`) due within `24h` where `reminderSentAt IS NULL` and `assignee.isActive = true`. Atomically sets `reminderSentAt = now()` and inserts In-App `Notification` + `NotificationOutbox` (`FCM` if enabled).
2. **Deadline Missed (`DEADLINE_MISSED`)**: Finds active tasks past `submissionDeadline` where `overdueAlertSentAt IS NULL`. Atomically sets `overdueAlertSentAt = now()` and enqueues In-App + `NotificationOutbox` (`FCM` & `RESEND`) for Admins.

---

## 5. Office Buzzer Alerts (`BUZZER_CALL`)

- **Separate Domain & Preference**: Office Buzzer calls are stored in the dedicated `BuzzerCall` model rather than the `Notification` task feed and respect a dedicated `NotificationPreference.buzzerEnabled` flag alongside `pushEnabled`.
- **Android Channel & Sound**: Uses dedicated channel `office_buzzer` (`AndroidImportance.HIGH`, `AndroidVisibility.PRIVATE`, custom bundled sound `res/raw/office_buzzer.wav`, `bypassDnd: false` so DND/silent mode are respected).
- **iOS Sound & Category**: Bundles `office_buzzer.wav` in the app bundle with APNs payload `sound: 'office_buzzer.wav'` and `category: 'BUZZER_CALL'`.
- **Short TTL & Late-Ring Prevention**: Worker computes remaining seconds until `BuzzerCall.expiresAt` (initial default 120s) for FCM `android.ttl` and `apns-expiration`. Already expired, cancelled, or acknowledged outbox rows are suppressed before FCM dispatch.
- **Delivery Honesty & Failure Isolation**: `BuzzerCall.pushSentAt` records provider handoff (`Sent to push provider`), never falsely asserting `Delivered`. Exhausted push failures transition `BuzzerCall.status` safely to `FAILED` without corrupting the record.

---

## 6. Personal Task Reminders (`PERSONAL_TASK_REMINDER`, Phase 2)

- **Strict Isolation**: Personal reminders live in `PersonalTaskReminder` (never mixed with org `Notification` feed or org task channels) and expose only task title and scheduled time — never full descriptions or private notes — in notification metadata (`AndroidVisibility.PRIVATE`).
- **Separate Channel**: Mobile creates Android channel `personal_task_reminders` (`AndroidImportance.DEFAULT`, default sound, `bypassDnd: false`) cleanly separated from organization channels and `office_buzzer_v2`.
- **Dual-Layer Offline + Fallback Delivery Without Duplicates**:
  - **Primary (On-Device Notifee)**: `personalReminderScheduler.ts` reconciles up to 48 nearest future reminders (`GET /personal-tasks/reminders/upcoming`) into OS `TimestampTrigger` alarms using deterministic notification ID `personal_rem_<reminderId>` on login, session restore, app foreground, and personal mutations, and clears all `personal_rem_*` triggers on logout.
  - **Secondary (Worker Fallback + Retries)**: `personalReminderWorker.ts` runs occurrence-aware cleanup, recovers stale `PROCESSING` locks (> 2m), claims due reminders with `FOR UPDATE SKIP LOCKED`, dispatches data-only Android FCM / APNs fallback if not already locally acknowledged/dismissed/completed, retries transient errors with exponential backoff `[30s, 2m, 10m, 30m, 2h]`, and routes exhausted failures to `DEAD_LETTER`. Both local triggers and FCM handlers share the deterministic ID `personal_rem_<reminderId>` to prevent duplicate alerts.
  - **OS Reality**: Background scheduling respects OS permissions, battery optimization, and iOS pending trigger quotas without claiming guaranteed delivery on killed/powered-off devices.

---

## 7. Monthly Productivity & Organization Report Emails (Phase 3)

- **Idempotent Scheduling (`monthlyReportWorker.ts` + `MonthlyReportDelivery`)**: Cron job executes on configurable schedule (`MONTHLY_REPORT_CRON_INTERVAL_MS`, `MONTHLY_REPORT_SEND_DAY`, `MONTHLY_REPORT_SEND_HOUR_UTC`) strictly for **completed previous calendar months** (`reportingPeriodEnd < now`). Unique constraint `@@unique([reportType, recipientUserId, reportingPeriodStart])` prevents duplicate monthly emails while allowing `force=true` recovery on `FAILED`/`DEAD_LETTER` rows.
- **Privacy & Email CC Suppression (`email.provider.ts`, `email.templates.ts`)**:
  - **Employee Email (`EMPLOYEE_MONTHLY`)**: Contains Section A (**My Organization Task Performance**) + Section B (**My Personal Productivity** — private to recipient). Dispatched with `suppressCc: true` so no third party or Admin is ever CC'd on private personal analytics.
  - **Admin Email (`ADMIN_ORG_MONTHLY`)**: Contains **Organization Performance Only** (organization KPIs & employee organization task metrics). Zero Admin or Employee personal tasks/categories/analytics appear in Admin reports or emails.
  - Both templates use Warm Minimal responsive HTML tables/bars plus full plain-text fallback and respect `NotificationPreference.emailEnabled`.

---

## 8. Chat Messaging Push Notifications, Preferences & Deep Links (Phases 3–4)

- **Shared Pipeline (`NotificationOutbox` + `outboxWorker.ts` + `FcmPushProvider`)**: Sending a `USER` chat message enqueues `FCM` outbox rows inside the message-creation DB transaction using deterministic idempotency keys `chat_msg:<messageId>:user:<recipientId>` and types `CHAT_DIRECT_MESSAGE`, `CHAT_TASK_MESSAGE`, or `CHAT_MESSAGE_REPLY`, linked via `NotificationOutbox.conversationId` and `NotificationOutbox.messageId`. Push delivery failures never roll back a persisted message.
- **Granular Preferences & Mobile Settings UI (`NotificationPreference`, `SettingsScreen.tsx`)**: Independently configurable flags `chatDirectPushEnabled`, `chatTaskPushEnabled`, and `chatMuteActiveConversation` (via `GET`/`PATCH /settings/notifications` and dedicated **"Chat Notifications"** toggles in Settings) alongside existing `pushEnabled`, without disabling task deadlines, emails, or buzzer alerts.
- **Multi-Layer Suppression**:
  1. Never notify the sender or `SYSTEM_EVENT` task activity updates (already covered by task notification events).
  2. Skip or suppress inside the worker if the recipient is inactive, no longer an active `ConversationParticipant`, lost current `TASK` access, if the message was already soft-deleted, or if `pushEnabled` / category preference is `false`.
  3. **Active Conversation Suppression**: Verified strictly against server-side authenticated Socket.IO state (`isUserActivelyViewingChatConversation(userId, conversationId)` — client-supplied flags are never trusted). Enqueue-time suppression skips queueing if all or enabled viewing policy applies and `chatMuteActiveConversation` is enabled; the worker re-checks active viewing before FCM dispatch. Multi-device rule (documented default): if any authenticated socket of the recipient is actively subscribed to `conversation:{conversationId}` while `chatMuteActiveConversation = true`, chat push alerts for that conversation are suppressed to avoid interrupting an active viewer.
- **Channel, Payload & Deep Linking**: Android channel `chat_messages` (`AndroidImportance.HIGH`, `AndroidVisibility.PRIVATE`). FCM `data` carries `{ type, conversationId, conversationType, taskId, messageId, targetScreen: 'ChatThread' }` without exposing private secrets in logs. `notificationRouting.ts` routes taps directly to `DirectChat` (for direct messages) or `TaskDiscussion` (for task messages), deferred through `pendingNotificationNavigation` on cold start until session/password-change gates clear, while the screens validate authorization against backend REST APIs (`403`/`404` renders a safe revoked-access state without leaking content).
