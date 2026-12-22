# TaskFlow — Complete Cross-Role End-to-End QA Plan

**Date:** 2026-12-21  
**Scope:** End-to-end verification across `Admin ↔ Employee` workflows, backend REST APIs, PostgreSQL/Prisma persistence, Socket.IO real-time updates, Notification Outbox (Email/FCM capture providers), background workers, RBAC/privacy isolation, mobile UI/navigation/deep links, and regression suites.

---

## 1. Test Environment & Safety Controls

| Component | Configuration | Safety Boundary |
|---|---|---|
| **Database** | Isolated PostgreSQL test database (`taskflow_test` on `localhost:5433`, 22 migrations verified) | Never connects to development or production databases; reset strictly via `resetTestDatabase()` inside `taskflow_test` only. |
| **Backend Server** | In-process Express (`createApp`) + Node HTTP + `createSocketServer` on ephemeral port (`0`) | Isolated JWT test secrets; rate limiters evaluated explicitly. |
| **Email & Push Delivery** | In-memory mock `EmailProvider` & `PushProvider` passed to `outboxWorker` / `meetingReminderWorker` / `meetingSubmissionWindowWorker` | Zero real emails (`Resend`/`SMTP`) or real FCM pushes sent to real addresses/devices. |
| **Mobile App** | React Native `0.88.1` (`mobile/`) Jest suite + `tsc --noEmit` + Android Debug Build on `Pixel_7` AVD (`emulator-5554`) | Tested against mocked service layers in Jest and live local Metro/backend on emulator without mutating real user records. |

### Controlled Synthetic Test Actors (No Real Records)
- `ORG_ADMIN`: Organization Administrator (`role: ADMIN`, active session, JWT access + refresh tokens).
- `EMP_INVITED_1`: Primary invited Employee (`role: EMPLOYEE`, member of Engineering team).
- `EMP_INVITED_2`: Secondary invited Employee (`role: EMPLOYEE`, member of Operations team).
- `EMP_OUTSIDER`: Uninvited Employee (`role: EMPLOYEE`, outside targeted meetings/teams/tasks).

---

## 2. End-to-End Test Matrix

### Phase 2 — Authentication & Cross-Role RBAC
- Admin & Employee login, dashboard access, token refresh & token rotation reuse handling, expired/tampered JWT rejection (`401`), logout revocation (`RefreshToken`), `mustChangePassword` enforcement (`403` / auth routing guard).
- Cross-role authorization: Employee blocked (`403`) from Admin meeting/task/employee/team/availability/analytics endpoints; Admin blocked from another user's private `PersonalTask` endpoints/records; Employee A blocked from Employee B's private tasks, voice notes, submissions, and uninvited meetings.

### Phase 3 — Meeting Management (`Admin ↔ Employee ↔ Admin`)
- **Scenario 1**: Admin creates `DRAFT` meeting with objective, schedule, department/participants, `submissionOpensAt`/`submissionClosesAt`, verifies draft invisible to employees (`GET /meetings/my` / `GET /meetings/my/:id`), then publishes (`POST /meetings/:id/publish` — idempotent on retry) and verifies outbox notifications (`Notification`, `NotificationOutbox`, rendered email template & push payload).
- **Scenario 2**: Invited Employee reads Notification Center, validates deep link resolution (`resolveNotificationNavigation`), opens meeting via `GET /meetings/my` & `GET /meetings/my/:meetingId`, while uninvited `EMP_OUTSIDER` receives `403`/`404` and cannot see or submit.
- **Scenario 3**: Employee creates multiple submissions across `AGENDA`, `SUGGESTION`, and `DISCUSSION_POINT`, verifying timestamps, ownership, attachments URL validation, and Admin visibility (`GET /meetings/:id/submissions`).
- **Scenario 4**: Employee edits and deletes own submission while `OPEN`; blocked from editing/deleting `EMP_INVITED_2`'s submission (`403`); blocked from editing/deleting/submitting after deadline (`400`/`409`), preserving audit history (`MeetingAuditEvent`).
- **Scenario 5**: Admin views participation metrics & grouped submissions, reviews submissions (`UNDER_REVIEW -> SHORTLISTED`, `NOT_SELECTED`) with remarks, confirms `MeetingSubmissionReviewHistory` immutability and preservation of original employee submission text/title.
- **Scenario 6**: Submission window lifecycle — `NOT_OPEN` rejection, `OPEN` acceptance, approaching deadline reminder (`meetingReminderWorker` idempotency, no duplicates), overdue rejection even before worker runs, automatic closure worker execution (`processMeetingSubmissionClosureCycle`, concurrent worker safety, report email + closure notifications), manual early closure (`POST /meetings/:id/close-submissions`), reopen (`POST /meetings/:id/reopen-submissions` requiring reason & valid deadline).
- **Scenario 7**: Consolidated report (`GET /meetings/:id/report` JSON & CSV export) — exact counts (`invited`, distinct `submittersCount`, `notSubmittedCount`, counts by `AGENDA`/`SUGGESTION`/`DISCUSSION_POINT`, review statuses & remarks, pagination/filters) verified directly against PostgreSQL rows and CSV export output.
- **Scenario 8**: Lifecycle state transitions (`DRAFT`, `SCHEDULED`, `COMPLETED`, `CANCELLED`, invalid transition rejection, cancelled meeting notification/record preservation).

### Phase 4 — Organization Task Management (`Admin ↔ Employee ↔ Admin`)
- Single-employee assignment, progress updates (`IN_PROGRESS`), submission (`SUBMITTED` with links/notes), Admin rejection (`REJECTED` with remarks), resubmission, Admin approval (`APPROVED`), and real-time/outbox notifications.
- Multi-employee / Team Lead task assignment (`MULTIPLE_EMPLOYEES`, `ENTIRE_TEAM`), isolated per-employee assignment progress vs batch rollup, team lead coordination, cross-employee mutation rejection, deadline/overdue calculations, and dashboard metric consistency.

### Phase 5 — My Day & Personal Productivity Privacy
- Employee creates personal task with category, priority, due date, and recurrence/reminders; verifies `GET /personal-tasks` and `MyDayScreen` sorting (`Overdue -> Today -> Upcoming -> Completed`), checkbox complete (`POST /personal-tasks/:id/complete`), reopen (`POST /personal-tasks/:id/reopen`), date stepper, filters, progress percentage, and optimistic rollback.
- Strict privacy boundary: Admin cannot list/view/modify Employee's personal tasks; personal tasks do not appear in `/admin/tasks`, `/analytics/org/*`, `/admin/dashboard`, or `MyTasksScreen`.

### Phase 6 — Notifications, Outbox Retries & Socket.IO Real-Time
- Verify `NotificationOutbox` claiming (`FOR UPDATE SKIP LOCKED`), email rendering, FCM push delivery stub, exponential backoff retries & `DEAD_LETTER` handling, mark-read/mark-all-read persistence, and mobile deep-link routing (`notificationRouting.ts`) across Meeting, Task, Personal, Buzzer, Team, and Chat events including logged-out / `mustChangePassword` guards.
- Verify live Socket.IO authenticated connection, room isolation (`user:<id>`, `org:<id>:admins`), real-time event emission on meeting/task/availability/chat state changes, unauthorized room join rejection, and reconnect recovery without duplicate listeners.

### Phase 7 & 8 — Remaining Modules & Cross-Module Integrations
- Verify Employees, Teams, Team Availability/Breaks, Office Buzzer, Voice Notes, Chat, Analytics/Monthly Reports, and Profile/Notifications across end-to-end backend + mobile suites and cross-module scenarios (Meeting+Notification, Task+Dashboard, MyDay+Persistence, Multi-Employee Isolation, Auth-guarded Deep Link, Failure/Rollback).

### Phase 9–12 — Automated Regression, Visual UI QA, Bug Fixes & Final Report
- Run full backend Jest test suite (`backend/tests/*.test.ts`), full mobile Jest test suite (`mobile/__tests__/*.test.*`), `tsc --noEmit` (backend & mobile), ESLint (backend & mobile), and Android debug build + live emulator verification.
- Diagnose and apply minimal scoped fixes + regression tests for any confirmed defects discovered during QA, without modifying unrelated modules or weakening tests.
- Deliver evidence-based `docs/TASKFLOW_E2E_QA_REPORT.md`.
