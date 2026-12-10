# TaskFlow — Prompt 2: Meeting Notifications, Email Invitations, Automatic Reminders & Final Integration Plan

## 1. Inspection Findings (Prompt 1 + Notification Infrastructure)
- **Meetings Prompt 1 (`backend/src/modules/meetings/`)**: `Meeting` (`SCHEDULED | CANCELLED | COMPLETED`) and `MeetingParticipant` (`INVITED`) exist with UTC timestamps (`startAt`, `endAt`), IANA `timeZone`, optional `location` / `externalUrl`, overlap check endpoint, and Socket.IO room fan-out (`meeting:created`, `meeting:updated`, `meeting:cancelled`, `meeting:completed`).
- **Gap vs Prompt 2**:
  - `NotificationType` lacks `MEETING_*` enums; `Notification` and `NotificationOutbox` have no `meetingId` FK.
  - No `MeetingReminder` persistent job table or worker cycle exists yet.
  - `Meeting` lacks `scheduleVersion` (for reschedule invalidation) and `clientRequestId` (for idempotent retry protection).
  - `outbox.service.ts` and `email.templates.ts` do not yet render meeting invitation/reschedule/cancellation/reminder emails with privacy-safe per-recipient delivery.
  - Mobile `NotificationCenterScreen`, `fcmService.ts`, `nativeNotifications.ts`, and `notificationRouting.ts` do not yet handle `meetingId` or `MEETING_*` notification types.

## 2. Database Extensions (`backend/prisma/schema.prisma`)
- Extend `NotificationType` with: `MEETING_SCHEDULED`, `MEETING_RESCHEDULED`, `MEETING_CANCELLED`, `MEETING_REMINDER`, `MEETING_INVITATION_UPDATED`, `MEETING_PARTICIPANT_REMOVED`.
- Add enums `MeetingReminderStatus` (`PENDING`, `PROCESSING`, `SENT`, `CANCELLED`, `FAILED`, `DEAD_LETTER`) and `MeetingReminderType` (`REMINDER_24H`, `REMINDER_30M`, `REMINDER_IMMEDIATE`, `CUSTOM`).
- Extend `Meeting` with `scheduleVersion Int @default(1)` and `clientRequestId String? @unique @db.VarChar(64)`.
- Extend `Notification` & `NotificationOutbox` with `meetingId String? @db.Uuid` (`onDelete: SetNull` FK + index).
- Add `MeetingReminder` model with `idempotencyKey @unique`, `scheduleVersion`, `reminderType`, `offsetMinutes`, `reminderAt`, `status`, `attempts`, `maxAttempts`, `nextRetryAt`, `lastAttemptAt`, `deliveredAt`, `cancelledAt`, `lastError`.

## 3. Configuration & Reminder Schedule Rules
- **Env Config (`backend/src/config/env.ts`)**:
  - `MEETING_REMINDER_OFFSETS_MINUTES`: Comma-separated positive integer offsets before `startAt` (default `"1440,30"` = 24 hours & 30 minutes).
  - `MEETING_REMINDER_POLL_INTERVAL_MS`: Worker poll interval (default `15000`).
  - `MEETING_REMINDER_MAX_ATTEMPTS`: Max retry attempts before `DEAD_LETTER` (default `5`).
- **Reminder Generation Policy**:
  - Recipients: deduplicated union of `[createdById, ...participantIds]` so an Admin organizer who is also invited receives only one reminder per reminder type.
  - Only active when `meeting.status === 'SCHEDULED'` and `startAt > now`.
  - Future offsets (`reminderAt = startAt - offsetMinutes > now`) are scheduled as `REMINDER_24H` / `REMINDER_30M` / `CUSTOM`.
  - Near-start (< smallest configured offset, e.g., `< 30m` before `startAt`): creates a single `REMINDER_IMMEDIATE` record with `reminderAt = now` instead of scheduling invalid past-due 24h/30m jobs.
  - Meetings already in progress (`startAt <= now`) or completed/cancelled generate zero upcoming reminders.

## 4. Worker Reliability, Emails & Deep Links
- **Outbox Email Strategy**: One `NotificationOutbox` row per recipient (`to: user.email`, `suppressCc: true`) so private participant emails are never exposed in To/CC headers, retrying cleanly via `outboxWorker.ts` exponential backoff on transient failures.
- **Worker Concurrency Safety**: `meetingReminderWorker.ts` uses `FOR UPDATE SKIP LOCKED`, stale lock recovery (`> 2m`), obsolete reminder cancellation (`status !== SCHEDULED`, ended meetings, inactive/removed users), and atomic enqueueing into `Notification` + `NotificationOutbox`.
- **Reschedule / Cancellation / Participant Sync**:
  - Reschedule increments `scheduleVersion`, cancels old pending/failed/processing reminders, schedules fresh reminders, and notifies Admin + participants with old vs new schedule times.
  - Cancellation preserves `Meeting` + `MeetingParticipant`, cancels pending reminders, and sends mandatory cancellation notice + email.
  - Participant add notifies & schedules reminders for added users only; participant remove deletes `MeetingParticipant`, cancels pending reminders, blocks detail access (`403`), and sends removal notice.
- **Mobile**: Add `meeting_updates` Notifee channel, `meetingId` tap extraction, `MeetingDetails` deep-linking from FCM & `NotificationCenterScreen`, category badges, and idempotent `clientRequestId` submission in `ScheduleMeetingScreen`.
