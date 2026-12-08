# Personal Productivity Module — Phase 2 Implementation Plan
## Recurring Personal Tasks, Reminders & Smart Notifications

---

## 1. Phase 1 & System Inspection Findings

Before designing Phase 2, the actual repository implementation was inspected across schema, services, routes, background worker, notification pipeline, and mobile UI:

1. **Personal Tasks Foundation (Phase 1 Verified)**:
   - Schema (`backend/prisma/schema.prisma`): Contains `PersonalTaskCategory`, `PersonalTask`, and `PersonalTaskActivity`, with `PersonalTaskStatus` (`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`), `PersonalTaskPriority`, and `PersonalTaskActivityType`.
   - Service & Routes (`backend/src/modules/personalTasks/`): Mounted at `/api/v1/personal-tasks`. Every endpoint derives `ownerId` from `req.auth.userId`, validates `.strict()` Zod payloads, checks ownership (`403 FORBIDDEN`), and maintains private activity logs.
   - Organization Isolation: Org endpoints (`/admin/tasks`, `/admin/activity`, `/admin/employees/:id/performance`) read only org models (`Task`, `TaskAssignment`, `TaskSubmission`, `TaskActivity`).

2. **Background Worker & Outbox (`backend/src/worker.ts`, `src/worker/`)**:
   - Currently runs two polling timers: `outboxTimer` (`OUTBOX_POLL_INTERVAL_MS`, default 5s, using `FOR UPDATE SKIP LOCKED` + stale lock recovery + 5-attempt exponential backoff `[30s, 120s, 600s, 1800s, 7200s]` + `DEAD_LETTER`) and `deadlineTimer` (`DEADLINE_CRON_INTERVAL_MS`, default 15m).
   - Both gracefully clear intervals and disconnect Prisma on `SIGINT`/`SIGTERM`.
   - Extending `worker.ts` with dedicated personal recurrence & reminder jobs (plus stale lock recovery) fits this architecture cleanly without altering `deadlineScheduler.ts` or `outboxWorker.ts` org logic.

3. **Notification Preferences & Delivery (`fcm.provider.ts`, `nativeNotifications.ts`, `fcmService.ts`)**:
   - `NotificationPreference` has `pushEnabled`, `emailEnabled`, `deadlineReminders`, `buzzerEnabled`. Existing flags must remain compatible; `pushEnabled` gates remote push while local OS permissions & device sound/DND are governed by Android/iOS OS settings.
   - Mobile uses `@notifee/react-native` (`9.1.8`) + `@react-native-firebase/messaging` (`27.2.0`), with `ensureAndroidNotificationChannels()` in `mobile/src/services/nativeNotifications.ts` defining separate Android channels (`office_buzzer_v2`, `task_assignments`, `deadline_reminders`, `overdue_tasks`, `submission_updates`, `general_updates`).
   - Background handling is wired in `mobile/index.js` (`setBackgroundMessageHandler`, `notifee.onBackgroundEvent`) and foreground/tap routing in `RootNavigator.tsx` + `notificationRouting.ts`.
   - `@react-native-community/datetimepicker` (`9.3.0`) is already integrated in `PersonalTaskFormScreen.tsx`. No additional external dependencies are required on mobile or backend.

---

## 2. Database Schema Design

Purely additive changes in `backend/prisma/schema.prisma` and a new migration:

### New Enums
- `RecurrenceFrequency`: `DAILY`, `WEEKLY`, `MONTHLY`, `CUSTOM`
- `CustomRecurrenceUnit`: `DAYS`, `WEEKS`, `MONTHS`
- `MonthlyRecurrenceRule`: `CLAMP_TO_MONTH_END`, `SKIP_MISSING_DAY`
- `PersonalOccurrenceStatus`: `PENDING`, `IN_PROGRESS`, `COMPLETED`, `SKIPPED`, `CANCELLED`
- `PersonalReminderOffsetType`: `AT_TIME`, `MINUTES_5`, `MINUTES_10`, `MINUTES_15`, `MINUTES_30`, `HOURS_1`, `DAYS_1`, `CUSTOM`
- `PersonalReminderStatus`: `PENDING`, `PROCESSING`, `SENT`, `SNOOZED`, `DISMISSED`, `CANCELLED`, `FAILED`, `DEAD_LETTER`

Extend `PersonalTaskActivityType` with:
- `RECURRENCE_CREATED`, `RECURRENCE_UPDATED`, `RECURRENCE_PAUSED`, `RECURRENCE_RESUMED`, `RECURRENCE_STOPPED`
- `OCCURRENCE_COMPLETED`, `OCCURRENCE_SKIPPED`, `OCCURRENCE_RESCHEDULED`
- `REMINDER_SNOOZED`, `REMINDER_DISMISSED`

### New Models
1. **`PersonalTaskRecurrence`**:
   - `id`, `personalTaskId` (`@unique`, FK → `PersonalTask` `onDelete: Cascade`), `ownerId` (FK → `User` `onDelete: Cascade`)
   - Schedule fields: `frequency`, `interval` (`Int @default(1)`), `weekdays` (`Int[]` — `0..6` Sun..Sat), `dayOfMonth` (`Int?` — `1..31`), `monthlyRule` (`MonthlyRecurrenceRule @default(CLAMP_TO_MONTH_END)`), `customUnit` (`CustomRecurrenceUnit?`), `timeOfDayMinutes` (`Int` — `0..1439` local wall clock), `durationMinutes` (`Int?`), `startDate` (`DateTime`), `endDate` (`DateTime?`), `timezone` (`String` IANA identifier, default `'UTC'`), `defaultReminderOffsets` (`Json?`), `horizonDays` (`Int @default(30)`), `isActive` (`Boolean @default(true)`), `pausedAt` (`DateTime?`), `lastGeneratedAt` (`DateTime?`), `nextOccurrenceAt` (`DateTime?`), `createdAt`, `updatedAt`.
   - Indexes: `[isActive, nextOccurrenceAt]`, `[ownerId, isActive]`.
2. **`PersonalTaskOccurrence`**:
   - `id`, `personalTaskId` (FK → `PersonalTask` `onDelete: Cascade`), `ownerId` (FK → `User` `onDelete: Cascade`), `recurrenceId` (`String?`, FK → `PersonalTaskRecurrence` `onDelete: SetNull`)
   - Fields: `scheduledFor` (`DateTime`), `dueAt` (`DateTime?`), `status` (`PersonalOccurrenceStatus @default(PENDING)`), `titleOverride` (`String?`), `descriptionOverride` (`String?`), `priorityOverride` (`PersonalTaskPriority?`), `isCustomized` (`Boolean @default(false)`), `completedAt`, `skippedAt`, `cancelledAt`, `notes`, `createdAt`, `updatedAt`.
   - Constraints & Indexes: `@@unique([recurrenceId, scheduledFor])`, `@@index([ownerId, scheduledFor])`, `@@index([ownerId, status, scheduledFor])`, `@@index([personalTaskId, scheduledFor])`.
   - Retaining history: `onDelete: SetNull` on `recurrenceId` means stopping/deleting a recurrence preserves completed/skipped historical occurrences unless the parent task itself is hard-deleted (`onDelete: Cascade`).
3. **`PersonalTaskReminder`**:
   - `id`, `occurrenceId` (FK → `PersonalTaskOccurrence` `onDelete: Cascade`), `ownerId` (FK → `User` `onDelete: Cascade`)
   - Fields: `offsetType`, `offsetMinutes` (`Int?`), `reminderAt` (`DateTime`), `status` (`PersonalReminderStatus @default(PENDING)`), `snoozedUntil` (`DateTime?`), `localScheduledAt` (`DateTime?`), `attempts` (`Int @default(0)`), `maxAttempts` (`Int @default(5)`), `nextRetryAt` (`DateTime?`), `lastAttemptAt`, `lastError`, `deliveredAt`, `dismissedAt`, `createdAt`, `updatedAt`.
   - Constraints & Indexes: `@@unique([occurrenceId, offsetType, reminderAt])`, `@@index([status, reminderAt])`, `@@index([status, nextRetryAt])`, `@@index([ownerId, status, reminderAt])`.

---

## 3. Recurrence & Occurrence Generation Engine

Implemented in a dedicated pure + transactional module (`backend/src/modules/personalTasks/recurrenceEngine.ts` + `recurrence.service.ts`):
- **DST & Timezone Correctness**: Uses Node built-in `Intl.DateTimeFormat` (`timeZone` IANA resolution) to convert local `(year, month, day, hour, minute)` wall-clock slots into exact UTC timestamps across spring-forward / fall-back transitions and leap years (Feb 29).
- **Month-End Consistency**: For day-of-month rules (e.g., 31st), `CLAMP_TO_MONTH_END` maps onto the last valid day of shorter months (28/29/30), while `SKIP_MISSING_DAY` skips months that lack that date (e.g., Feb for day 30/31). Documented clearly in UI and API docs.
- **Horizon & Catch-Up Generation**: Generates occurrences from `startDate` up to `min(endDate, now + horizonDays)` (hard capped at 120 occurrences per cycle to guard against abuse). Missed past dates while offline are still generated with their scheduled timestamps so "Missed occurrences" reflect reality accurately while preserving any previously completed/skipped records.
- **Concurrency Safety**: Worker generation claims due active recurrences with `FOR UPDATE SKIP LOCKED` and inserts occurrences via `createMany({ skipDuplicates: true })` backed by `@@unique([recurrenceId, scheduledFor])`.
- **Three Recurrence Edit Scopes** (`scope: 'THIS_ONLY' | 'THIS_AND_FUTURE' | 'ENTIRE_SERIES'`):
  - `THIS_ONLY`: Modifies only the selected `PersonalTaskOccurrence` (`isCustomized = true`) and recalculates its non-dismissed reminders; leaves all other occurrences and rule untouched.
  - `THIS_AND_FUTURE`: Updates schedule/template from the target occurrence's timestamp forward; cancels/replaces only non-completed, non-skipped future un-customized pending occurrences `>= effectiveFrom` while keeping past occurrences and completed/skipped history untouched.
  - `ENTIRE_SERIES`: Updates the `PersonalTaskRecurrence` definition and refreshes future `PENDING` occurrences while **never overwriting historical `COMPLETED`/`SKIPPED`/`CANCELLED` occurrences**.
- **Pause / Resume / Stop**:
  - `pause`: Sets `isActive = false`, `pausedAt = now`, preserves historical occurrences, and cancels future un-triggered reminders for pending occurrences beyond now.
  - `resume`: Sets `isActive = true`, `pausedAt = null`, recalculates `nextOccurrenceAt`, and catches up occurrences from `now` forward within horizon.
  - `delete` recurrence: Deletes `PersonalTaskRecurrence` row, cancels future `PENDING`/`SNOOZED` future reminders & removes future uncompleted `PENDING` occurrences (`scheduledFor > now`), while preserving completed/skipped/historical occurrences (`recurrenceId` set to `NULL`).

---

## 4. Reminder & Notification Delivery Architecture

### 4.1 Source of Truth & Duplicate Prevention
1. **Primary Offline Scheduling (Notifee `TimestampTrigger`)**:
   - Mobile schedules pending/snoozed reminders locally via Notifee on Android & iOS under channel `personal_task_reminders` (`AndroidImportance.DEFAULT`, default sound, `AndroidVisibility.PRIVATE`).
   - Every notification uses deterministic ID `personal_rem_<reminderId>`.
   - Mobile reconciles triggers whenever logging in, restoring session, returning app to foreground, or mutating personal tasks/recurrences/occurrences/reminders (keeping within an OS-safe cap of **48 nearest future triggers** so iOS's 64-notification cap is never exceeded).
   - Notification payload exposes only `{ type: 'PERSONAL_TASK_REMINDER', eventType: 'PERSONAL_TASK_REMINDER', reminderId, occurrenceId, taskId, targetScreen: 'PersonalOccurrenceDetails' }` plus task title and time label — never full description or private notes on lock screen.
2. **Backend Worker Fallback (`personalReminderWorker.ts`)**:
   - Claims due reminders (`status IN ('PENDING', 'FAILED') AND reminderAt <= NOW()` or `status = 'SNOOZED' AND snoozedUntil <= NOW()` and not overdue beyond stale window) using `FOR UPDATE SKIP LOCKED`.
   - Suppresses delivery cleanly (marks `CANCELLED`) if associated occurrence is `COMPLETED`/`SKIPPED`/`CANCELLED`, or recurrence is paused/inactive, or user is deactivated.
   - If the client already recorded local acknowledgement (`POST /personal-tasks/reminders/:reminderId/ack-delivery`) or dismissed/snoozed it, remote push is suppressed (`SENT`) to avoid duplicate alerts.
   - Otherwise, respects `NotificationPreference.pushEnabled`: dispatches FCM **data-only on Android** (`dataOnlyAndroid: true`) with APNs collapse/category `'PERSONAL_TASK_REMINDER'`, so if delivered to the same device, `displayForegroundNotification` / `onBackgroundEvent` uses the exact same Notifee ID `personal_rem_<reminderId>` — preventing duplicate tray entries.
   - Failures retry with exponential backoff (`[30s, 120s, 600s, 1800s, 7200s]`) up to `maxAttempts = 5`, moving persistent failures to `DEAD_LETTER` and recovering stale `PROCESSING` locks after 2 minutes.

---

## 5. Backend API Design (`/api/v1/personal-tasks`)

All endpoints enforce `createAuthenticateJwt` + `requirePasswordChanged` + strict `ownerId === req.auth.userId` ownership checks and Zod `.strict()` rejection of client-supplied `ownerId`/`userId`:

- **Recurrence**:
  - `POST /personal-tasks/:taskId/recurrence`
  - `GET /personal-tasks/:taskId/recurrence`
  - `PATCH /personal-tasks/:taskId/recurrence` (supports `scope: 'ENTIRE_SERIES' | 'THIS_AND_FUTURE'`, `effectiveFromOccurrenceId?`)
  - `DELETE /personal-tasks/:taskId/recurrence`
  - `POST /personal-tasks/:taskId/recurrence/pause`
  - `POST /personal-tasks/:taskId/recurrence/resume`
- **Occurrences**:
  - `GET /personal-tasks/occurrences` (filters: `view=today|upcoming|missed|completed|history|all`, `taskId`, `from`, `to`, pagination)
  - `GET /personal-tasks/occurrences/:occurrenceId` (includes task metadata, recurrence summary, reminders, and nearby past/future history)
  - `POST /personal-tasks/occurrences/:occurrenceId/complete`
  - `POST /personal-tasks/occurrences/:occurrenceId/skip`
  - `PATCH /personal-tasks/occurrences/:occurrenceId/reschedule` (supports `scope: 'THIS_ONLY' | 'THIS_AND_FUTURE'`)
- **Reminders**:
  - `POST /personal-tasks/occurrences/:occurrenceId/reminders`
  - `PATCH /personal-tasks/reminders/:reminderId`
  - `DELETE /personal-tasks/reminders/:reminderId`
  - `POST /personal-tasks/reminders/:reminderId/snooze` (`minutes` e.g. 5/10/15/30/60 or custom `snoozeUntil`)
  - `POST /personal-tasks/reminders/:reminderId/dismiss`
  - `POST /personal-tasks/reminders/:reminderId/ack-delivery` (client confirms local trigger display/reconcile)
  - `GET /personal-tasks/reminders/upcoming` (compact horizon payload for mobile Notifee reconciliation)

---

## 6. Mobile Navigation, UI & Verification Strategy

- **Navigation**: Keep Admin 5-tab and Employee 4-tab structures unchanged. Register `PersonalOccurrenceDetails: { occurrenceId: string }` in `AdminStackParamList` and `EmployeeStackParamList` and wire `PERSONAL_TASK_REMINDER` deep link resolution in `notificationRouting.ts`.
- **UI Additions**:
  - `PersonalTaskFormScreen.tsx`: Recurrence section (Repeat switch, Daily/Weekly/Monthly/Custom selectors, interval stepper, weekday pills, monthly day + short-month rule selector, start/end date pickers, local timezone display) + Reminder section (Enable toggle, multi-reminder chips `At time`, `5m`, `10m`, `15m`, `30m`, `1h`, `1d`, custom picker) + explicit edit impact modal (`This occurrence only` / `This and future` / `Entire series`) when editing a recurring task/occurrence.
  - `PersonalTaskDetailsScreen.tsx`: Shows recurrence badge/summary, next occurrence, active default reminders, pause/resume/stop recurrence actions, and occurrence history link.
  - `PersonalOccurrenceDetailsScreen.tsx`: Complete, Skip, Reschedule (with impact explanation), view past & future occurrences, add/edit/snooze (10m, 15m, 30m, 1h)/dismiss/delete reminders.
  - `PersonalProductivityScreen.tsx`: Compact sections for Today's recurring/due occurrences, Upcoming occurrences, Missed occurrences, and Due Soon tasks, while avoiding charts/analytics reserved for Phase 3.
- **Verification**: Full backend Jest integration tests (all recurrence rules, leap years, DST, catch-up, concurrent worker generation, edit scopes, reminder retries/dead-letter, cross-user/Admin isolation), full mobile Jest tests, `tsc`, `eslint`, and Android debug APK build (`gradlew.bat assembleDebug`).
