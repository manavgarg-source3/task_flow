# TaskFlow — Meeting Management & Agenda Collection Module: Backend Audit

**Audit Date:** 2026-12-21  
**Scope:** Existing TaskFlow backend (`backend/src`, `backend/prisma`, `backend/tests`) prior to adding the Meeting Lifecycle, Agenda/Suggestion Submission, Automated Closure, and Consolidated Report capabilities.

---

## 1. Executive Summary

TaskFlow already has a substantial **Meetings Management (Phases 1 & 2)** implementation (`Meeting`, `MeetingParticipant`, `MeetingReminder`, `meetings.routes.ts`, `meetings.service.ts`, `meetingNotifications.service.ts`, `meetingReminderWorker.ts`, `meetingEvents.ts`) alongside mature shared infrastructure for **JWT/RBAC auth**, **transactional Notification Outbox + Resend/SMTP + FCM**, **PostgreSQL `FOR UPDATE SKIP LOCKED` background workers**, **Teams/Employee selection**, **URL/Attachment validation**, and **Analytics/CSV reporting**.

The new **Meeting Management & Agenda Collection** requirements build directly on top of these existing models and services rather than creating parallel infrastructure.

---

## 2. Backend Architecture Inventory

| Area | Existing Files & Components | Notes |
|---|---|---|
| **Folder Structure** | `backend/src/{config,database,middleware,modules,realtime,routes,utils,worker}` | Modular domain layout (`routes.ts`, `schema.ts`, `service.ts`) per feature module. |
| **Express App Init** | `src/app.ts` (`createApp`), `src/server.ts`, `src/routes/index.ts` (`createV1Router`) | Helmet, CORS, `requestIdMiddleware`, `express.json({ limit: '100kb' })`, `pino-http`, `/api/v1` prefix, `notFoundHandler`, `errorHandler`. |
| **Route / Validation / Response** | `src/middleware/validate.ts`, `src/utils/response.ts` (`sendSuccess`, `sendError`), `src/utils/errors.ts` (`AppError`) | Zod schemas validate request bodies/queries; uniform `{ success, data, meta }` / `{ success, error }` envelopes. |
| **Database & ORM** | `backend/prisma/schema.prisma`, `src/database/prisma.ts`, 21 migrations in `backend/prisma/migrations/` | PostgreSQL with UUID PKs (`@db.Uuid`), `Timestamptz(6)` UTC timestamps, SQL `CHECK` constraints in migrations. |
| **Auth & RBAC Middleware** | `src/middleware/auth.ts` (`createAuthenticateJwt`, `verifyAuthenticatedToken`, `requirePasswordChanged`, `requireRole`, `requireSelfOrAdmin`) | Server-authoritative DB lookup on every request (`isActive`, `role`, `mustChangePassword`, `organizationId`). |
| **Rate Limiting** | `src/middleware/rateLimit.ts` (`express-rate-limit`) | Per-user/IP rate limiters (`loginRateLimiter`, `refreshRateLimiter`, `chatMessageRateLimiter`, `chatSearchRateLimiter`). |
| **Employees & Teams (Departments)** | `src/modules/employees/`, `src/modules/teams/`, `User`, `Team`, `TeamMembership`, `TeamMembershipSnapshot` | TaskFlow models organizational units via `Team` + `TeamMembership` (no separate `Department` model); `User.organizationId` isolates tenants. |
| **Existing Meetings Module** | `src/modules/meetings/{meetings.routes.ts,meetings.schema.ts,meetings.service.ts,meetingNotifications.service.ts}`, `src/realtime/meetingEvents.ts`, `src/worker/meetingReminderWorker.ts` | Supports `SCHEDULED`, `CANCELLED`, `COMPLETED` meetings, static team-at-save-time resolution, overlap conflict detection, 24h/30m reminders, Socket.IO events, and outbox notifications/emails. |
| **Notifications & Outbox** | `src/modules/notifications/{notifications.service.ts,outbox.service.ts,email.provider.ts,email.templates.ts,fcm.provider.ts}` | `Notification` (in-app) + `NotificationOutbox` (`PENDING`/`PROCESSING`/`SENT`/`FAILED`/`DEAD_LETTER`), SHA-256 `idempotencyKey`, `NotificationPreference`, `ResendEmailProvider`, `SmtpEmailProvider` (with fallback transporter), `FcmPushProvider`. |
| **Background Workers & Scheduler** | `src/worker.ts`, `src/worker/{outboxWorker.ts,deadlineScheduler.ts,meetingReminderWorker.ts,personalRecurrenceWorker.ts,personalReminderWorker.ts,monthlyReportWorker.ts,presenceExpiryWorker.ts}` | Postgres-backed polling loops (`setInterval`) using `FOR UPDATE SKIP LOCKED` and atomic `updateMany` claims, stale lock recovery (>2m), exponential backoff `[30s, 120s, 600s, 1800s, 7200s]`. |
| **Audit Logging** | `TaskActivity`, `TeamMembershipEvent`, `PersonalTaskActivity`, `VoiceNoteAuditEvent`, meeting columns (`createdById`, `cancelledById`, `completedById`) | Domain-specific immutable event tables (`TeamMembershipEvent`, `VoiceNoteAuditEvent`) alongside `TaskActivity` for tasks/employees/teams. |
| **Attachments & URLs** | `src/utils/urlValidator.ts` (`validateExternalUrl`), `TaskLink`, `src/modules/voiceNotes/voiceStorage.ts` (`LocalPrivateVoiceStorageAdapter`) | External links validated strictly (HTTPS in prod, blocks private IPs/unsafe schemes). Private local storage adapter with HMAC signed tokens and binary signature validation exists for voice notes; JSON routes enforce `100kb` body limit. |
| **Reports & Exports** | `src/modules/analytics/{monthlyReport.service.ts,orgAnalytics.service.ts}`, `MonthlyReportDelivery`, `csv-stringify` | Monthly report generation + `MonthlyReportDelivery` idempotency + `escapeCsvCell` CSV injection protection + `renderAdminOrgMonthlyReportEmail`. |

---

## 3. Existing Task Management & Related Modules Audit

- **Employee Management (`src/modules/employees/`)**: Admin-managed `User` accounts (`role: ADMIN | EMPLOYEE`, `organizationId`, `isActive`, `jobTitle`, `phone`, `mustChangePassword`). Includes audit events in `TaskActivity` (`EMPLOYEE_CREATED`, etc.).
- **Task Assignment (`src/modules/tasks/`, `tasks.service.ts`, `assignmentGroups.service.ts`)**: Supports `SINGLE`, `COLLABORATIVE`, and `INDIVIDUAL` batch assignments via `Task`, `TaskAssignment`, `TaskAssignmentGroup`, and `TeamMembershipSnapshot` (captures team members at assignment time so later team edits do not retroactively alter tasks).
- **Personal Productivity (`src/modules/personalTasks/`, `personalAnalytics.service.ts`)**: Strictly owner-scoped (`ownerId = req.auth.userId`). Admin analytics and reports explicitly exclude personal task data.
- **Notification Preferences (`NotificationPreference`)**: Per-user flags (`pushEnabled`, `emailEnabled`, `deadlineReminders`, `buzzerEnabled`, `chatDirectPushEnabled`, `chatTaskPushEnabled`, `chatMuteActiveConversation`) respected by `enqueueNotification`.
- **Admin Dashboard & Reports (`tasks.service.ts`, `analytics.routes.ts`)**: `getAdminDashboard`, `listAdminActivity` (reads `TaskActivity`), `getAdminOrgMonthlyReport`, `exportAdminOrgAnalyticsCsv`.

---

## 4. Answers to Key Architectural Questions

1. **How are employees selected and assigned to tasks?**  
   Tasks accept individual `assigneeId`, `assigneeIds`, or `teamId`/`teamIds` (`assignmentGroups.service.ts` / `tasks.service.ts`). Teams are resolved to active `EMPLOYEE` members (`isActive: true`, matching `organizationId`) inside a database transaction, and `Meeting` already follows the same pattern (`resolveParticipantIdsInTx` in `meetings.service.ts`).
2. **How are multiple employees associated with one task?**  
   Via `TaskAssignment` (`@@unique([taskId, employeeId])`) for collaborative tasks and `TaskAssignmentGroup` + `TeamMembershipSnapshot` for multi-employee / team batches. For meetings, `MeetingParticipant` (`@@unique([meetingId, employeeId])`) already associates multiple employees with one meeting.
3. **How are notifications queued and delivered?**  
   Inside the same Prisma transaction as the domain mutation, `enqueueNotification(tx, ...)` (`src/modules/notifications/outbox.service.ts`) creates a `Notification` row (in-app) and up to two `NotificationOutbox` rows (`FCM` and `RESEND`, subject to `NotificationPreference` and SHA-256 `idempotencyKey` deduplication). `src/worker.ts` runs `runOutboxCycle` every `OUTBOX_POLL_INTERVAL_MS` (default 5s) using `FOR UPDATE SKIP LOCKED`.
4. **How does the email service handle failures and retries?**  
   `SmtpEmailProvider` supports a primary SMTP transporter and optional fallback SMTP transporter (`email.provider.ts`). If `sendEmail` throws, `processOutboxRecord` (`outboxWorker.ts`) marks the row `FAILED`, increments `attempts`, computes `nextRetryAt` with exponential backoff (`30s, 2m, 10m, 30m, 2h`), and transitions to `DEAD_LETTER` after `maxAttempts` (default 5). Stale `PROCESSING` locks older than 2 minutes are automatically recovered.
5. **Does the application already have a reliable scheduled job mechanism?**  
   Yes. `src/worker.ts` runs persistent PostgreSQL-backed worker cycles (`deadlineScheduler.ts`, `meetingReminderWorker.ts`, `personalReminderWorker.ts`, `monthlyReportWorker.ts`) with atomic `updateMany` / `FOR UPDATE SKIP LOCKED` claims, stale lock recovery, and idempotency keys—ensuring safe restart recovery and multi-worker safety without relying on in-memory timers.
6. **How are file attachments uploaded and secured?**  
   Two mechanisms exist: (a) `TaskLink` + `validateExternalUrl` (`urlValidator.ts`) for validated HTTPS external attachment links (`url`, `label`, `domain`), and (b) `LocalPrivateVoiceStorageAdapter` + HMAC signed tokens + binary header verification (`voiceStorage.ts`) for private uploaded binaries. There is no `multer` multipart dependency in `package.json`; `app.ts` enforces `express.json({ limit: '100kb' })`.
7. **How are audit events recorded?**  
   Tasks/employees/teams write to `TaskActivity`; team memberships write to `TeamMembershipEvent`; voice notes write to `VoiceNoteAuditEvent`. `Meeting` currently stores inline lifecycle fields (`createdById`, `cancelledById`, `cancelledAt`, `cancellationReason`, `completedById`, `completedAt`, `scheduleVersion`), but lacks an event log table and submission review history table.
8. **How are organization/admin permissions enforced?**  
   Middleware (`createAuthenticateJwt`, `requirePasswordChanged`, `requireRole('ADMIN' | 'EMPLOYEE')`) verifies the user from PostgreSQL on every call and attaches `req.auth = { userId, role, mustChangePassword, organizationId }`. Services scope queries by `organizationId` and verify participant/ownership constraints (`403` for unauthorized employees in org, `404` for cross-org resources).

---

## 5. Requirement Gap Analysis & Architectural Decisions

| Requirement | Existing Implementation | Gap | Decision |
|---|---|---|---|
| **Authentication & RBAC** | `src/middleware/auth.ts` (`createAuthenticateJwt`, `requirePasswordChanged`, `requireRole`) + `organizationId` scoping in `meetings.service.ts` | Ensure `DRAFT` meetings are strictly inaccessible to `EMPLOYEE` role across list, calendar, details, and submission endpoints; enforce participant-only and owner-only checks on submissions | **Reuse** `auth.ts` middleware; **Modify** `meetings.service.ts` visibility/authorization checks for `DRAFT` and submissions |
| **Meeting & Participant Models** | `Meeting` (`SCHEDULED`, `CANCELLED`, `COMPLETED`), `MeetingParticipant` (`@@unique([meetingId, employeeId])`) | Missing `DRAFT` status in `MeetingStatus`; missing `objective`, `departmentId`/`teamId`, `submissionOpensAt`, `submissionClosesAt`, `submissionStatus` (`NOT_OPEN`/`OPEN`/`CLOSED`), `publishedAt`, `closedAt`, `reportGeneratedAt`, `MeetingParticipant.notifiedAt` | **Modify** `Meeting` and `MeetingParticipant` non-destructively (preserve existing columns and defaults so existing rows remain valid) |
| **Agenda Submissions & Review History** | None for meetings (`TaskSubmission` is task-specific) | Missing `MeetingSubmission` (`AGENDA`, `SUGGESTION`, `DISCUSSION_POINT`, review statuses, attachment references) and immutable `MeetingSubmissionReviewHistory` | **Create** `MeetingSubmission` and `MeetingSubmissionReviewHistory` models + Prisma migration |
| **Meeting Lifecycle & APIs** | `meetings.routes.ts` & `meetings.service.ts` (`/admin/meetings/*`, `/employee/meetings`, `/meetings/calendar`, `/meetings/:id`) | Missing `DRAFT` creation/editing, `/publish`, submission window validation/open/close/reopen, employee `/meetings/my` & `/meetings/:id/submissions` CRUD, admin submission list/review/report | **Modify** `meetings.routes.ts`, `meetings.schema.ts`, `meetings.service.ts` (and add modular submission/report services) while keeping all existing `/admin/meetings/*` & `/employee/meetings` contracts intact |
| **Notifications** | `outbox.service.ts` (`enqueueNotification`), `Notification`, `NotificationOutbox`, `NotificationType` (`MEETING_SCHEDULED`, `MEETING_CANCELLED`, `MEETING_REMINDER`, etc.) | Missing notification types for submission reminders, submission window closed/reopened, and admin consolidated report ready | **Reuse** `enqueueNotification` + `NotificationOutbox`; **Modify** `NotificationType` enum and `meetingNotifications.service.ts` |
| **Email** | `email.provider.ts` (`ResendEmailProvider`, `SmtpEmailProvider`), `email.templates.ts` (`renderMeetingEmail`), `outboxWorker.ts` | Missing email variants/templates for Agenda Submission Invitation (with submission deadline), Submission Window Closed, Submission Deadline Reminder, Submission Window Reopened, and Consolidated Admin Report Ready | **Reuse** `email.provider.ts` & `outboxWorker.ts`; **Modify** `email.templates.ts` & `outboxWorker.ts` |
| **Scheduler & Auto-Closure** | `src/worker.ts`, `meetingReminderWorker.ts` (`FOR UPDATE SKIP LOCKED`, stale lock recovery, idempotency) | No automated job to open scheduled submission windows or close expired `submissionClosesAt` windows, generate consolidated report, and notify participants/organizer | **Reuse** `src/worker.ts` & worker pattern; **Create** `meetingSubmissionWindowWorker.ts` (DB-backed atomic transitions + recovery) and enforce server-side deadline checks in APIs |
| **Employee Selection** | `resolveParticipantIdsInTx` in `meetings.service.ts` (individual `participantIds` + static `teamIds` resolution) + `GET /admin/employees` & `GET /admin/teams` | Support optional `departmentId` (`teamId`) reference on `Meeting` if selected, and ensure draft meetings resolve/validate participants cleanly at draft save and publish | **Reuse** `resolveParticipantIdsInTx` |
| **Attachments** | `urlValidator.ts` (`validateExternalUrl`), `TaskLink` pattern, `voiceStorage.ts` | Submissions need optional validated attachment references (HTTPS links / storage keys metadata) without breaking 100kb JSON limit | **Reuse** `validateExternalUrl` for attachment reference URLs stored as validated JSON array on `MeetingSubmission` (extensible for future file uploads) |
| **Audit Logging** | `TaskActivity`, `TeamMembershipEvent`, `VoiceNoteAuditEvent` | `TaskActivity` is tied to task/employee/team dashboards; meetings need dedicated immutable audit trail for publish, early close, reopen, cancel, report generation, plus submission review history | **Create** `MeetingAuditEvent` + `MeetingSubmissionReviewHistory` without polluting `TaskActivity` |
| **Consolidated Report** | `analytics/orgAnalytics.service.ts` (`escapeCsvCell`, summary aggregations) | Missing meeting submission aggregation (invited count, distinct submitters, non-submitters, counts by type, employee-wise submissions with review history) | **Create** `meetingReport.service.ts` reusing `escapeCsvCell` / org timezone helpers |
