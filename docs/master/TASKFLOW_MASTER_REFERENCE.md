# TaskFlow (CAD — Computer Application Division) — Master Reference

> **Discovery & Documentation Scope**: Generated from direct inspection of source code, Prisma schemas/migrations, Socket.IO handlers, workers, mobile navigation/screens, native Android/iOS folders, and live test runs. No application source code was altered.

---

## 1. Product Summary

**TaskFlow** (internally branded for **CAD — Computer Application Division**) is a private, Admin-provisioned workforce task management, availability tracking, office alerting, personal productivity, and real-time messaging mobile platform built with **React Native CLI (TypeScript)** and a **Node.js + Express + Socket.IO + PostgreSQL (Prisma)** backend.

- **Access Model**: Closed internal organization system. There is **no public registration** or SSO. The initial Admin is provisioned via CLI (`npm run seed:admin`), and Employees are provisioned solely by Admins with an emailed onboarding flow and optional forced first-login password change (`mustChangePassword`).
- **Two User Roles**:
  - **`ADMIN`**: Manages employees, creates/assigns/reassigns/cancels multi-assignee organization tasks, reviews submitted external work links (`APPROVE`/`REJECT`), triggers high-priority Office Buzzers, monitors real-time employee availability/breaks, views organization analytics, and participates in direct & task-linked chat. Also retains a completely private Personal Productivity workspace.
  - **`EMPLOYEE`**: Manages live work availability (`AVAILABLE` / `ON_BREAK` with optional return timer), views/starts/submits assigned organization tasks (`HTTPS` link submissions + notes), acknowledges Office Buzzer calls, views in-app notifications, chats directly with Admins or inside assigned task discussions, and maintains a private Personal Productivity workspace isolated from Admins.

---

## 2. Master Documentation Index

| # | Document | Focus |
| :- | :--- | :--- |
| 01 | [01-product-overview.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/01-product-overview.md) | Product concept, roles, CAD branding, closed provisioning model |
| 02 | [02-complete-feature-inventory.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/02-complete-feature-inventory.md) | Module-by-module inventory with APIs, models, status & limitations |
| 03 | [03-admin-functionality.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/03-admin-functionality.md) | Complete Admin capabilities, screens, workflows & restrictions |
| 04 | [04-employee-functionality.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/04-employee-functionality.md) | Complete Employee capabilities, screens, privacy & workflows |
| 05 | [05-screen-and-navigation-inventory.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/05-screen-and-navigation-inventory.md) | Every RN screen, stack, tab, modal, auth guard & deep-link map |
| 06 | [06-end-to-end-workflows.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/06-end-to-end-workflows.md) | Exact code-traced sequences (Provisioning, Tasks, Personal, Availability, Chat, Buzzer) |
| 07 | [07-business-rules-and-permissions.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/07-business-rules-and-permissions.md) | Role matrix, org isolation audit, task/chat/availability rules |
| 08 | [08-database-and-relationships.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/08-database-and-relationships.md) | All 33 Prisma models, 33 enums, SQL constraints, `pg_trgm`, ER diagram |
| 09 | [09-complete-api-reference.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/09-complete-api-reference.md) | Every `/api/v1` endpoint, auth guard, validation schema & errors |
| 10 | [10-realtime-architecture.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/10-realtime-architecture.md) | Socket.IO JWT auth, rooms, presence trackers, chat & availability events |
| 11 | [11-notification-architecture.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/11-notification-architecture.md) | Outbox worker, FCM, Resend/SMTP email, preferences, Notifee channels & deep links |
| 12 | [12-external-integrations.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/12-external-integrations.md) | Postgres, Firebase Admin, Resend/SMTP, Android/iOS Firebase, ngrok & missing SDKs |
| 13 | [13-mobile-architecture-and-design-system.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/13-mobile-architecture-and-design-system.md) | RN architecture, Axios/Query/Redux/Keychain, CAD palette & typography tokens |
| 14 | [14-deployment-and-infrastructure.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/14-deployment-and-infrastructure.md) | Server/worker runtime, env vars, Android/iOS build status, Linux VM checklist |
| 15 | [15-testing-and-quality-status.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/15-testing-and-quality-status.md) | Latest verified backend (22/22, 96 tests), mobile (16/16, 80 tests), & Android debug build |
| 16 | [16-gaps-and-technical-debt.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/16-gaps-and-technical-debt.md) | Prioritized Critical/High/Medium/Low audit of bugs, dead code & blockers |
| 17 | [17-system-architecture-diagrams.md](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/master/17-system-architecture-diagrams.md) | 14 Mermaid diagrams covering architecture, workflows, Prompt 2 flows & deployment |

---

## 3. Discovered Modules Snapshot

1. **Auth & Sessions (`backend/src/modules/auth/`, `mobile/src/features/auth/`)**: Email/Argon2 password login, 15m JWT access tokens + 30d rotating `RefreshToken` sessions with reuse theft revocation, active session management, and forced first-login password change. (*Forgot/Reset password UI exists on mobile but calls missing `404` backend endpoints.*)
2. **Employees (`backend/src/modules/employees/`, `mobile/src/features/admin/`)**: Closed onboarding, profile inspection, activation/deactivation (revoking sessions & device tokens), and metrics.
3. **Organization Tasks & Submissions (`backend/src/modules/tasks/`, `mobile/src/features/{admin,employee}/`)**: Multi-employee assignment (`LEAD`/`MEMBER`), status lifecycle (`NOT_STARTED` -> `IN_PROGRESS` -> `SUBMITTED` -> `APPROVED`/`REJECTED`/`OVERDUE`/`CANCELLED`), external HTTPS link submissions (`TaskSubmission`/`TaskLink`), and immutable `TaskActivity` audit log.
4. **Personal Productivity (`backend/src/modules/personalTasks/`, `mobile/src/features/personal/`)**: User-private `PersonalTask` categories, priorities, recurring series materialization, local + remote reminders, analytics, and automated monthly email summaries — strictly invisible to Admins.
5. **Analytics (`backend/src/modules/analytics/`)**: Personal productivity score/breakdown and organization task/workload reporting.
6. **Employee Availability & Break Management (`backend/src/modules/availability/`, `mobile/src/features/employee/`)**: Real-time `AVAILABLE`/`ON_BREAK` toggles with expected return time, break session logs, Socket.IO broadcasts, and Admin In-App + FCM notifications on break start/return.
7. **Office Buzzer (`backend/src/modules/buzzer/`, `mobile/src/services/buzzerSoundService.ts`)**: Urgent Admin-to-Employee office summons via data-only high-priority FCM pushes, Android `office_buzzer_v2` custom sound (`office_buzzer.wav` via `BuzzerSoundModule.kt`), acknowledgement tracking, and TTL expiration.
8. **Communication & Chat (`backend/src/modules/chat/`, `mobile/src/features/chat/`)**: Unified `DIRECT` (Admin <-> Employee only) and `TASK` (auto-synced to assigned org task participants) messaging with cursor pagination, delivery/read receipts, typing indicators, chat online/offline presence, system task-activity timeline events, replies, 15-minute edit history, soft deletion, emoji reactions, `pg_trgm` message search, and chat push preferences/deep links.
9. **Notifications & Workers (`backend/src/modules/notifications/`, `backend/src/worker/`)**: Transactional outbox (`NotificationOutbox`), Firebase Admin FCM, Resend/SMTP email delivery, and 5 background loops (outbox poller, deadline alerts, personal recurrence, personal reminders, monthly reports).
10. **Team Management & Membership Foundation (`backend/src/modules/teams/`, `mobile/src/features/teams/`)**: Organization teams (`ACTIVE`/`INACTIVE`), normalized duplicate prevention, multi-team & single-primary employee memberships with immutable audit/stint history, Team Lead governance (`TEAM_LEAD_REQUIRES_REASSIGNMENT`), employee provisioning & profile integration, and read-only Employee view (`EmployeeTeamsScreen`).
11. **Team-Based Tasks, Immutable Snapshots, Group Chat & Team Analytics (Prompt 2)**: Supports `INDIVIDUAL_EMPLOYEE`, `MULTIPLE_EMPLOYEES`, and `ENTIRE_TEAM` task targets; `COLLABORATIVE` (1 shared task, Lead-only submit) vs `INDIVIDUAL` (independent batch tasks linked to `TaskAssignmentGroup`); atomic immutable `TeamMembershipSnapshot` capture at assignment creation; batch/task-linked team group chat via `Conversation.assignmentGroupId` & `Conversation.taskId`; participant removal (`DELETE /admin/assignment-groups/:groupId/participants/:employeeId`) and batch cancellation; and non-double-counting Team Analytics (`GET /admin/analytics/teams`).

---

## 4. Top Blockers Before Production Launch

1. **Remove hardcoded email CC** (`drmohitgarg9@gmail.com`) from `backend/src/modules/notifications/email.provider.ts` (currently CCs plaintext employee initial passwords and org task notifications).
2. **Implement `/auth/forgot-password` & `/auth/reset-password`** backend routes or remove/hide the broken mobile UI screens (`ForgotPasswordScreen` / `ResetPasswordScreen`).
3. **Configure Production Android Release Signing & HTTPS Domain**: Replace `signingConfigs.debug` in `mobile/android/app/build.gradle` and replace `NGROK_API_URL` in `mobile/src/config/env.ts` with a real HTTPS server URL; unify or share chat active-view state between `server.ts` and `worker.ts`. *(Note: `orgAnalytics.service.ts` `where.OR` date-window overwrite bug was fixed in Prompt 2.)*
4. **Complete iOS Build Configuration**: Add `GoogleService-Info.plist`, Firebase/APNs initialization in `AppDelegate.swift`, push entitlements & background mode, iOS `BuzzerSoundModule`, and validate on macOS/Xcode + physical iOS/Android hardware.
