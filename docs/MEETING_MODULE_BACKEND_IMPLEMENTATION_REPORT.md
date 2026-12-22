# TaskFlow — Meeting Management & Agenda Collection Module: Backend Implementation Report (Prompt 1)

**Date:** 2026-12-21  
**Scope:** Prompt 1 — Backend Architecture, Meeting Lifecycle, Agenda Submission, Notifications, Automated Closure & Consolidated Admin Report.  
**Audit Companion:** [MEETING_MODULE_BACKEND_AUDIT.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/MEETING_MODULE_BACKEND_AUDIT.md)

---

## 1. Existing Implementation Discovered

TaskFlow already contained a Meetings Management foundation (Phases 1 & 2) plus mature shared infrastructure:
- **Existing Meetings Module**: `Meeting`, `MeetingParticipant`, and `MeetingReminder` models in [schema.prisma](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/schema.prisma), REST routes in [meetings.routes.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/meetings/meetings.routes.ts), Zod schemas in [meetings.schema.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/meetings/meetings.schema.ts), service logic in [meetings.service.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/meetings/meetings.service.ts), notification helpers in [meetingNotifications.service.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/meetings/meetingNotifications.service.ts), reminder worker in [meetingReminderWorker.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/worker/meetingReminderWorker.ts), and Socket.IO transport in [meetingEvents.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/realtime/meetingEvents.ts).
- **Auth & RBAC**: [auth.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/middleware/auth.ts) (`createAuthenticateJwt`, `requirePasswordChanged`, `requireRole`).
- **Notifications & Email**: [outbox.service.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/notifications/outbox.service.ts), [outboxWorker.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/worker/outboxWorker.ts), [email.provider.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/notifications/email.provider.ts), [email.templates.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/notifications/email.templates.ts), and [fcm.provider.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/notifications/fcm.provider.ts).
- **Teams & Employees**: `User` and `Team`/`TeamMembership` (`resolveParticipantIdsInTx` in `meetings.service.ts`).
- **URL Validation & Rate Limiting**: [urlValidator.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/utils/urlValidator.ts) and [rateLimit.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/middleware/rateLimit.ts).

---

## 2. Existing Services & Components Reused

- `createAuthenticateJwt`, `requirePasswordChanged`, `requireRole` from [auth.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/middleware/auth.ts).
- `resolveParticipantIdsInTx`, `findParticipantConflictsInDb`, `getMeetingCalendar`, and timezone/date helpers (`recurrenceEngine.ts`) in [meetings.service.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/meetings/meetings.service.ts).
- `enqueueNotification`, `Notification`, `NotificationOutbox`, `ResendEmailProvider`/`SmtpEmailProvider`, `FcmPushProvider`, and `runOutboxCycle`.
- `validateExternalUrl` in [urlValidator.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/utils/urlValidator.ts) for both `externalUrl`/`meetingLink` and submission `attachments`.
- `publishMeetingRealtimeEvent` in [meetingEvents.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/realtime/meetingEvents.ts).
- `src/worker.ts` background worker loop and `express-rate-limit` patterns.

---

## 3. Confirmed Gaps Addressed

1. No `DRAFT` status or draft-to-published workflow (`publish` endpoint) on `Meeting`.
2. No `objective`, `departmentId` (`Team` link), `submissionOpensAt`, `submissionClosesAt`, `submissionStatus` (`NOT_OPEN`/`OPEN`/`CLOSED`), `publishedAt`, `closedAt`, or `reportGeneratedAt` fields on `Meeting`, nor `notifiedAt` on `MeetingParticipant`.
3. No `MeetingSubmission` model, `MeetingSubmissionReviewHistory` immutable review ledger, or `MeetingAuditEvent` audit log.
4. No employee submission APIs (`GET /meetings/my`, `GET /meetings/my/:meetingId`, `POST/PATCH/DELETE /meetings/:meetingId/submissions`, `GET /meetings/:meetingId/my-submissions`).
5. No admin submission review, early closure, reopen window, or consolidated meeting report APIs.
6. No automated background worker to open/close submission windows, send one-time submission reminders, notify participants on closure, or generate & email the consolidated admin report.
7. Pre-existing timezone/DST formatting mismatch in `formatMeetingDateLabel`/`formatMeetingTimeRangeLabel` and `renderMeetingEmail` (ignored passed `timeZone`) fixed while preserving backward compatibility.

---

## 4. Database Models & Migration

Updated [schema.prisma](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/schema.prisma) and created non-destructive migration [20261221120000_meeting_agenda_submissions_and_closure/migration.sql](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/migrations/20261221120000_meeting_agenda_submissions_and_closure/migration.sql):

- **Enums Added/Extended**:
  - `MeetingStatus`: added `DRAFT` (`DRAFT | SCHEDULED | CANCELLED | COMPLETED`).
  - `MeetingSubmissionStatus`: `NOT_OPEN | OPEN | CLOSED`.
  - `MeetingSubmissionType`: `AGENDA | SUGGESTION | DISCUSSION_POINT`.
  - `MeetingSubmissionReviewStatus`: `SUBMITTED | UNDER_REVIEW | SHORTLISTED | NOT_SELECTED`.
  - `MeetingAuditAction`: `MEETING_CREATED | MEETING_UPDATED | MEETING_PUBLISHED | MEETING_CANCELLED | MEETING_COMPLETED | SUBMISSIONS_OPENED | SUBMISSIONS_CLOSED_AUTO | SUBMISSIONS_CLOSED_EARLY | SUBMISSIONS_REOPENED | SUBMISSION_CREATED | SUBMISSION_UPDATED | SUBMISSION_DELETED | SUBMISSION_REVIEWED | REPORT_GENERATED`.
  - `NotificationType`: added `MEETING_SUBMISSION_OPENED`, `MEETING_SUBMISSION_REMINDER`, `MEETING_SUBMISSION_CLOSED`, `MEETING_SUBMISSION_REOPENED`, `MEETING_REPORT_READY`.
- **Extended Models**:
  - `Meeting`: `objective`, `departmentId` (FK -> `Team`), `submissionOpensAt`, `submissionClosesAt`, `submissionStatus` (default `NOT_OPEN`), `publishedAt`, `publishedById`, `closedAt`, `closedById`, `closureReason`, `submissionReminderSentAt`, `reportGeneratedAt`, `closureNotificationSentAt`, SQL `CHECK` constraint `Meeting_submission_window_check`, and composite worker indexes.
  - `MeetingParticipant`: `notifiedAt`.
- **New Models**:
  - `MeetingSubmission`: `id`, `organizationId`, `meetingId`, `employeeId`, `submissionType`, `title`, `description`, `category`, `attachments` (`JsonB`), `reviewStatus`, `reviewRemarks`, `reviewedById`, `reviewedAt`, `submittedAt`, `deletedAt`, `deletedById`, `clientRequestId`.
  - `MeetingSubmissionReviewHistory`: immutable transition ledger (`submissionId`, `meetingId`, `reviewedById`, `previousStatus`, `newStatus`, `remarks`, `createdAt`).
  - `MeetingAuditEvent`: immutable meeting & submission audit events (`meetingId`, `submissionId`, `actorId`, `action`, `summary`, `metadata`, `createdAt`).
- **Database Transfer Manifest**: Classified `MeetingSubmission`, `MeetingSubmissionReviewHistory`, and `MeetingAuditEvent` as `INCLUDED` in [transfer-manifest.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/scripts/database-transfer/transfer-manifest.ts).

---

## 5. API Endpoints (`/api/v1`)

All existing `/api/v1/admin/meetings/*`, `/api/v1/employee/meetings`, `/api/v1/meetings/calendar`, and `/api/v1/meetings/:id` endpoints remain backward compatible.

### Admin Endpoints (`ADMIN` role required)
- `POST /api/v1/meetings` — Create `DRAFT` meeting (validates details, dates, submission window, department, participants).
- `POST /api/v1/admin/meetings` — Existing endpoint preserved (`SCHEDULED` default, or `DRAFT` when `status: 'DRAFT'` / `isDraft: true`).
- `GET /api/v1/meetings` & `GET /api/v1/admin/meetings` — Filter by `status`, `submissionStatus`, `departmentId`, `view`, `from`/`to`/`date`, `search`, `participantId`, `page`, `limit`.
- `PATCH /api/v1/meetings/:meetingId` & `PATCH /api/v1/admin/meetings/:id` — Edit `DRAFT` (silently) or `SCHEDULED` meeting.
- `POST /api/v1/meetings/:meetingId/publish` & `POST /api/v1/admin/meetings/:id/publish` — Publish `DRAFT` -> `SCHEDULED` (idempotent on retry).
- `POST /api/v1/meetings/:meetingId/cancel` & `POST /api/v1/admin/meetings/:id/cancel` — Cancel meeting with optional reason, stop submissions, cancel reminders, preserve records.
- `POST /api/v1/meetings/:meetingId/complete` & `POST /api/v1/admin/meetings/:id/complete` — Mark `SCHEDULED` meeting `COMPLETED` and close submissions.
- `POST /api/v1/meetings/:meetingId/close-submissions` — Early closure requiring `{ confirm: true, reason? }`, triggering closure notifications & report generation.
- `POST /api/v1/meetings/:meetingId/reopen-submissions` — Reopen submission window with `{ reason, submissionClosesAt }` (blocked for `DRAFT`/`CANCELLED`/`COMPLETED` or started meetings).
- `GET /api/v1/meetings/:meetingId/submissions` — Paginated listing filtered by `employeeId`, `submissionType`, `reviewStatus`, `search`.
- `PATCH /api/v1/meetings/:meetingId/submissions/:submissionId/review` — Update `reviewStatus` and `remarks` without mutating submission content; appends immutable `MeetingSubmissionReviewHistory`.
- `GET /api/v1/meetings/:meetingId/report` — Consolidated JSON report (with `page`/`limit` & filters) or CSV download (`format=csv`).

### Employee Endpoints (`EMPLOYEE` role required, invited-only, non-draft)
- `GET /api/v1/meetings/my` — List invited non-draft meetings with `filter` (`upcoming | open | open_for_discussion | closed | closed_submissions | past | all`), `search`, `page`, `limit`, and `mySubmissionCount`.
- `GET /api/v1/meetings/my/:meetingId` — Meeting details, submission window state, redacted participant list, and strictly the employee's own `mySubmissions`.
- `POST /api/v1/meetings/:meetingId/submissions` — Submit `AGENDA`, `SUGGESTION`, or `DISCUSSION_POINT` with optional `category`, validated HTTPS `attachments`, and `clientRequestId`.
- `PATCH /api/v1/meetings/:meetingId/submissions/:submissionId` — Edit own active submission while window is `OPEN` and `now < submissionClosesAt`.
- `DELETE /api/v1/meetings/:meetingId/submissions/:submissionId` — Soft-delete own submission while window is `OPEN` and `now < submissionClosesAt`.
- `GET /api/v1/meetings/:meetingId/my-submissions` — List authenticated employee's own active submissions.

---

## 6. Meeting Lifecycle

1. **Draft (`DRAFT`)**: Hidden from employees across all endpoints (`404` / excluded from lists & calendar), sends 0 notifications/reminders, editable by admins.
2. **Scheduled / Published (`SCHEDULED`)**: Publication validates dates, active participants (>= 1), department, and submission deadline; sets `publishedAt`; transitions `submissionStatus` to `OPEN` or `NOT_OPEN`; queues invitation notifications/emails and `MeetingReminder` jobs idempotently.
3. **Open for Discussion (`submissionStatus = OPEN`)**: Allows invited employees to submit, edit, and soft-delete their own agenda items, suggestions, and discussion points.
4. **Submission Closed (`submissionStatus = CLOSED`)**: Rejects new submissions, edits, and deletions; preserves records; notifies participants; generates report & notifies organizer.
5. **Completed / Cancelled (`COMPLETED` / `CANCELLED`)**: Closes submission window, cancels pending reminders, notifies participants (for published cancelled meetings), and preserves all submissions and audit/review history.

---

## 7. Notification Workflows

Implemented in [meetingNotifications.service.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/meetings/meetingNotifications.service.ts), [email.templates.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/notifications/email.templates.ts), and [outboxWorker.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/worker/outboxWorker.ts):
- **Meeting Published (`MEETING_SCHEDULED`)**: Subject `New Meeting Scheduled — {{meetingTitle}}` (when submission window is set) with date, time, location, submission deadline, and `MeetingDetails` deep link.
- **Submission Reminder (`MEETING_SUBMISSION_REMINDER`)**: Sent once within `MEETING_SUBMISSION_REMINDER_MINUTES` (default `120`) before `submissionClosesAt`, guarded atomically by `submissionReminderSentAt` + `dedupKey`.
- **Submission Window Closed (`MEETING_SUBMISSION_CLOSED`)**: Sent to all invited participants upon automatic or early closure.
- **Submission Window Reopened (`MEETING_SUBMISSION_REOPENED`)**: Sent to invited participants with reason and updated deadline.
- **Admin Report Ready (`MEETING_REPORT_READY`)**: Subject `Meeting Agenda Report Ready — {{meetingTitle}}` sent to organizer with summary counts and `MeetingReport` deep link.
- All notifications flow through `Notification` + `NotificationOutbox` (`FCM` & `RESEND`), supporting retries, exponential backoff, `DEAD_LETTER`, and SHA-256 `idempotencyKey` deduplication without blocking meeting API transactions if an email provider is temporarily unavailable.

---

## 8. Automatic Closure Implementation

Implemented in [meetingSubmissionWindowWorker.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/worker/meetingSubmissionWindowWorker.ts) and wired into [worker.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/worker.ts) (`MEETING_SUBMISSION_POLL_INTERVAL_MS`, default `15000` ms):
- **Opening due windows (`openDueSubmissionWindows`)**: Atomically transitions `NOT_OPEN -> OPEN` when `submissionOpensAt <= now < submissionClosesAt`.
- **One-time deadline reminders (`sendDueSubmissionReminders`)**: Atomically claims `submissionReminderSentAt: null` before queuing reminder notifications.
- **Atomic expiration closure (`closeExpiredSubmissionWindows` -> `closeMeetingSubmissionsInTx`)**: Uses conditional `tx.meeting.updateMany({ where: { id, status: 'SCHEDULED', submissionStatus: { in: ['NOT_OPEN', 'OPEN'] } } })` inside a Prisma transaction so concurrent workers serialize on the PostgreSQL row lock and only one worker can close a meeting, generate the report, and enqueue notifications.
- **Restart & Downtime Recovery**: Queries all `submissionClosesAt <= now` regardless of how long the worker was offline.
- **API Deadline Guard**: `ensureMeetingSubmissionWindowOpenInTx` enforces `now < submissionClosesAt` on every create/update/delete submission request even before the worker runs.

---

## 9. Report Generation

Implemented in [meetingReport.service.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/src/modules/meetings/meetingReport.service.ts):
- Calculates `totalInvitedParticipants` from `MeetingParticipant`, `employeesSubmittedCount` via distinct `employeeId` among active authorized-participant submissions, `employeesNotSubmittedCount`, and separate totals for `AGENDA`, `SUGGESTION`, and `DISCUSSION_POINT` and review statuses.
- Excludes soft-deleted (`deletedAt != null`) or non-participant records.
- Returns paginated employee-wise submissions with employee name, safe `employeeCode`, department/team memberships, submission content, attachments, current review decision, reviewer, remarks, and full `reviewHistory`.
- Supports CSV export (`format=csv`) with `escapeCsvCell` formula-injection protection.

---

## 10. Security & RBAC

- Admin-only creation, update, publish, cancel, complete, early close, reopen, submission listing, submission review, and report endpoints (`requireRole('ADMIN')`).
- Employee-only `my` and submission endpoints (`requireRole('EMPLOYEE')`).
- Organization isolation (`organizationId` enforced on all meeting, department, participant, submission, and report queries).
- Strict draft hiding (`DRAFT` meetings return `404` and are excluded from employee lists/calendar).
- Strict participant & ownership isolation (`403` for uninvited employees, `403` on editing/deleting another employee's submission, private submissions never exposed in employee endpoints).
- Server-side deadline validation (`400 EDIT_WINDOW_EXPIRED`), external URL validation (`validateExternalUrl`), and `meetingMutationRateLimiter` (`60 req/min`).

---

## 11. Tests Executed

1. **TypeScript Typecheck**: `npm run typecheck` (`tsc --noEmit`)
2. **Prisma Schema Validation**: `npx prisma validate`
3. **Isolated Migration Verification**: `npx prisma migrate deploy` & `npx prisma migrate status` against `taskflow_test` (`localhost:5433`)
4. **Full Backend Regression & New Meeting Suite**: `npm test` (`jest --runInBand`) — 30 suites including:
   - [meetingAgendaAndClosure.test.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/tests/meetingAgendaAndClosure.test.ts) (new comprehensive lifecycle, submissions, deadline enforcement, concurrent auto-closure, reminders, outbox retry, and report tests)
   - [meetings.test.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/tests/meetings.test.ts)
   - [meetingNotificationsAndReminders.test.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/tests/meetingNotificationsAndReminders.test.ts)
   - Auth & RBAC (`auth.test.ts`, `rbac.test.ts`)
   - Employees & Teams (`employees.test.ts`, `teams.test.ts`)
   - Tasks & Submissions (`tasksAndSubmissions.test.ts`, `multiEmployeeAndStartTask.test.ts`, `teamTasksAndSnapshots.test.ts`)
   - Personal Productivity (`personalProductivity.test.ts`, `personalRecurrenceAndReminders.test.ts`, `personalAndOrgAnalytics.test.ts`)
   - Notifications, Outbox, Buzzer, Chat, Presence, Voice Notes, Database Transfer (`notificationsAndOutbox.test.ts`, `officeBuzzer*.test.ts`, `chatPhase*.test.ts`, `employee*.test.ts`, `voiceNotes*.test.ts`, `databaseTransfer*.test.ts`)
5. **ESLint on Changed Files**: `npx eslint` on all modified/created meeting, notification, worker, config, and test files (note: `tests/databaseTransferIntegration.test.ts` had 1 pre-existing unused import `PRODUCTION_IMPORT_CONFIRMATION_PHRASE`).

---

## 12. Exact Test Results & Exit Codes

| Command | Scope | Result | Exit Code |
|---|---|---|---|
| `npx prisma migrate deploy` (on `taskflow_test`) | Migration `20261221120000_meeting_agenda_submissions_and_closure` | Applied cleanly; `Database schema is up to date!` (22/22 migrations) | `0` |
| `npx prisma validate` | `prisma/schema.prisma` | `The schema at prisma\schema.prisma is valid` | `0` |
| `npm run typecheck` | All TypeScript sources & tests | 0 errors | `0` |
| `npm test` (`jest --runInBand`) | Full backend test suite | **30 passed, 30 total suites; 123 passed, 123 total tests** (`105.446 s`) | `0` |

---

## 13. Known Limitations

- **External Email / Push Providers**: Tests executed against `MockEmailProvider` and `MockPushProvider`; live SMTP/Resend and physical device FCM delivery were not exercised against production credentials.
- **Attachments**: Submissions store validated HTTPS external attachment references (`attachments` JSON array). Direct multipart binary file uploads to local/S3 storage are not yet added (keeping `express.json({ limit: '100kb' })` intact).
- **WhatsApp Integration**: Explicitly out of scope for Prompt 1; notification dispatch remains cleanly abstracted behind `meetingNotifications.service.ts` + `NotificationOutbox` for future channel expansion.
- **Live Dev DB Migration**: Per strict safety constraints, the new migration was verified on `taskflow_test` only and was **not** applied to `taskflow_dev` or any production database.
- **Windows Prisma Client Binary Lock**: `prisma generate` updated TypeScript client definitions (`node_modules/.prisma/client/index.d.ts`) cleanly, while replacing `query_engine-windows.dll.node` hit `EPERM` because an existing backend Node process was running on Windows; restarting that process allows a full binary refresh.

---

## 14. Pending Frontend Integration Requirements (Prompt 2)

1. **Admin Mobile / Web UI**:
   - Draft meeting creation (`POST /api/v1/meetings`) with `objective`, `departmentId`, `submissionOpensAt`, `submissionClosesAt`, and `Publish` action (`POST /api/v1/meetings/:meetingId/publish`).
   - Early close (`POST /api/v1/meetings/:meetingId/close-submissions` with confirmation modal) and Reopen (`POST /api/v1/meetings/:meetingId/reopen-submissions` with reason & new deadline).
   - Submissions review queue (`GET /api/v1/meetings/:meetingId/submissions`, `PATCH .../review`) and Consolidated Report view + CSV export (`GET /api/v1/meetings/:meetingId/report`).
2. **Employee Mobile UI**:
   - Meeting Hub tabs backed by `GET /api/v1/meetings/my?filter=open|closed|upcoming|past` and `GET /api/v1/meetings/my/:meetingId`.
   - Agenda/Suggestion/Discussion Point submission form (`POST /api/v1/meetings/:meetingId/submissions`), edit/delete before deadline (`PATCH`/`DELETE .../submissions/:submissionId`), and "My Submissions" view (`GET /api/v1/meetings/:meetingId/my-submissions`).
3. **Notification Deep Linking & Realtime**:
   - Map `MEETING_SUBMISSION_REMINDER`, `MEETING_SUBMISSION_CLOSED`, `MEETING_SUBMISSION_REOPENED`, and `MEETING_REPORT_READY` in `mobile/src/app/navigation/notificationRouting.ts` (`MeetingDetails` / `MeetingReport`).
   - Subscribe to `meeting:published`, `meeting:submissions_closed`, and `meeting:submissions_reopened` Socket.IO events for query invalidation.
