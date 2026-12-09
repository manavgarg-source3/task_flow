# 04 — REST API Endpoint Specification

**Base URL**: `https://api.taskflow.app/api/v1`  
**Content-Type**: `application/json; charset=utf-8`  
**Authentication**: `Authorization: Bearer <accessToken>` (all endpoints except `/auth/login`, `/auth/refresh`, `/auth/forgot-password`, `/auth/reset-password`).

---

## 1. Standard Response & Error Conventions

### Success Envelope
```json
{
  "success": true,
  "data": { },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 45,
    "hasMore": true
  }
}
```
*(Note: `meta` is included on paginated list responses.)*

### Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "INVALID_STATE_TRANSITION",
    "message": "Task must be IN_PROGRESS before work can be submitted.",
    "details": [
      { "field": "status", "issue": "Current status is NOT_STARTED" }
    ]
  }
}
```

### Standard HTTP Status & Error Codes
| HTTP | Code | Meaning |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Schema, date, or URL security policy validation failed (e.g., non-HTTPS URL in production). |
| `401` | `UNAUTHORIZED` / `TOKEN_EXPIRED` | Missing, invalid, or expired access token. |
| `403` | `FORBIDDEN` / `ACCOUNT_DEACTIVATED` / `PASSWORD_CHANGE_REQUIRED` | Role mismatch, non-owner access, deactivated user, or must-change-password gate. |
| `404` | `NOT_FOUND` | Resource does not exist (or hidden for RBAC). |
| `409` | `CONFLICT` / `INVALID_STATE_TRANSITION` / `DUPLICATE_EMAIL` | Illegal lifecycle transition or duplicate resource. |
| `429` | `RATE_LIMITED` | Too many requests (e.g., login/OTP). |
| `500` | `INTERNAL_ERROR` | Unexpected server error. |

---

## 2. Authentication Endpoints

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | Public | Authenticate with email + password; returns tokens + user profile. |
| `POST` | `/auth/refresh` | Public | Rotate refresh token and issue new access/refresh pair. |
| `POST` | `/auth/logout` | Auth | Revoke current refresh token (and optionally unregister device token). |
| `POST` | `/auth/forgot-password` | Public | Send 6-digit reset OTP to registered email via Resend (transactional outbox / immediate security mail). |
| `POST` | `/auth/reset-password` | Public | Verify OTP and set new password; revokes all active sessions. |
| `POST` | `/auth/change-password` | Auth | Verify current password and update password (clears `mustChangePassword`). |

### Example: `POST /auth/login`
**Request**:
```json
{
  "email": "marcus@company.com",
  "password": "TempPassword#2026",
  "deviceId": "ios-9f21a"
}
```
**Response (`200 OK`)**:
```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "rt_8f4d9a2c...",
    "user": {
      "id": "b6d9f4d2-8a11-4d8a-9c52-1a2b3c4d5e6f",
      "email": "marcus@company.com",
      "fullName": "Marcus Vance",
      "role": "EMPLOYEE",
      "jobTitle": "Operations Specialist",
      "mustChangePassword": true
    }
  }
}
```

---

## 3. Admin Endpoints (`role === ADMIN`)

### Dashboard & Activity
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/admin/dashboard` | Returns KPIs (totalEmployees, totalTasks, completed, inProgress, notStarted, awaitingApproval, overdue) + recentActivities (top 10). |
| `GET` | `/admin/activity` | Paginated organization-wide `TaskActivity` feed (`?type=...&page=1`). |

### Employee Management
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/admin/employees` | Search & filter employees (`?search=&status=active|deactivated|all`). |
| `POST` | `/admin/employees` | Create employee, generate/hash initial password, optionally send welcome email. |
| `GET` | `/admin/employees/:id` | Employee details + KPIs + individual task history. |
| `PATCH` | `/admin/employees/:id/status` | Activate or deactivate employee (`{ "isActive": false }`). |
| `GET` | `/admin/employees/:id/performance` | Completion rate, on-time rate, avg revisions, status breakdown (`?range=30d|90d|all`). |

### Task Management & Submission Review
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/admin/tasks` | List all tasks (`?status=&priority=&overdue=true&assigneeId=&search=`). |
| `POST` | `/admin/tasks` | Create & assign task with optional `referenceLinks[]` and `clientRequestId`. |
| `GET` | `/admin/tasks/:id` | Full task details, reference links, all submission versions, and activity history. |
| `PATCH` | `/admin/tasks/:id` | Edit title, description, instructions, dates, priority, or `referenceLinks[]`. |
| `PATCH` | `/admin/tasks/:id/deadline` | Change deadline (`{ "submissionDeadline": "..." }`). |
| `PATCH` | `/admin/tasks/:id/reassign` | Reassign task to another active employee (`{ "assigneeId": "..." }`). |
| `POST` | `/admin/tasks/:id/cancel` | Cancel task (`{ "reason": "..." }`). |
| `POST` | `/admin/tasks/:id/approve` | Approve latest `SUBMITTED` version (`{ "closingNote": "..." }`). |
| `POST` | `/admin/tasks/:id/reject` | Reject latest `SUBMITTED` version (`{ "feedback": "..." }` — mandatory). |

### Example: `POST /admin/tasks`
**Request**:
```json
{
  "title": "Q4 Vendor Audit Sheet",
  "description": "Verify all regional supplier invoices for Q4 and flag discrepancies.",
  "assigneeId": "b6d9f4d2-8a11-4d8a-9c52-1a2b3c4d5e6f",
  "startDate": "2026-11-26T04:00:00.000Z",
  "submissionDeadline": "2026-11-30T18:00:00.000Z",
  "priority": "HIGH",
  "instructions": "Use the Q4 template tab and highlight any variance > 5%.",
  "referenceLinks": [
    {
      "url": "https://docs.google.com/spreadsheets/d/1AbCDefG",
      "label": "Q4 Vendor Master Sheet"
    }
  ],
  "clientRequestId": "req-7c21b9a0-12ab"
}
```
**Response (`201 Created`)**:
```json
{
  "success": true,
  "data": {
    "id": "e1a2b3c4-1111-2222-3333-444455556666",
    "title": "Q4 Vendor Audit Sheet",
    "status": "NOT_STARTED",
    "priority": "HIGH",
    "isOverdue": false,
    "startDate": "2026-11-26T04:00:00.000Z",
    "submissionDeadline": "2026-11-30T18:00:00.000Z",
    "referenceLinks": [
      {
        "id": "99aa11bb-...",
        "url": "https://docs.google.com/spreadsheets/d/1AbCDefG",
        "label": "Q4 Vendor Master Sheet",
        "domain": "docs.google.com"
      }
    ]
  }
}
```

### Example: `POST /admin/tasks/:id/reject`
**Request**:
```json
{
  "feedback": "Warehouse B totals are missing from the summary tab. Please update the sheet and resubmit."
}
```
**Response (`200 OK`)**:
```json
{
  "success": true,
  "data": {
    "taskId": "e1a2b3c4-1111-2222-3333-444455556666",
    "status": "REJECTED",
    "revisionCount": 1,
    "latestSubmission": {
      "version": 1,
      "decision": "REJECTED",
      "adminFeedback": "Warehouse B totals are missing from the summary tab. Please update the sheet and resubmit.",
      "reviewedAt": "2026-11-29T10:15:00.000Z"
    }
  }
}
```

---

## 4. Employee Endpoints (`role === EMPLOYEE`)

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/employee/dashboard` | Personal KPIs + `todayTasks` + `upcomingDeadlines` + `rejectedCount`. |
| `GET` | `/employee/tasks` | Filtered task list (`?filter=today|upcoming|previous|overdue|all&search=&priority=`). |
| `GET` | `/employee/tasks/:id` | Full task details (assignee-verified), reference links, submission versions, activity history. |
| `POST` | `/employee/tasks/:id/start` | Transition `NOT_STARTED` → `IN_PROGRESS`. |
| `POST` | `/employee/tasks/:id/progress` | Log progress remark and optional `progressPercent` (0–100). |
| `POST` | `/employee/tasks/:id/submit` | Submit or resubmit work with `links[]`, `completionDescription`, `progressRemarks`, and `clientRequestId`. |
| `GET` | `/employee/submissions` | Paginated submission history across all tasks (`?decision=PENDING|APPROVED|REJECTED`). |

### Example: `POST /employee/tasks/:id/submit`
**Request**:
```json
{
  "completionDescription": "Completed Q4 vendor reconciliation across all 3 warehouses.",
  "progressRemarks": "Verified invoices against bank statements; 2 minor variances noted.",
  "links": [
    {
      "url": "https://docs.google.com/spreadsheets/d/1XyZ999",
      "label": "Completed Audit Sheet"
    },
    {
      "url": "https://drive.google.com/drive/folders/998877",
      "label": "Supporting Receipts Folder"
    }
  ],
  "clientRequestId": "sub-88f1c2d3"
}
```
**Response (`201 Created`)**:
```json
{
  "success": true,
  "data": {
    "taskId": "e1a2b3c4-1111-2222-3333-444455556666",
    "status": "SUBMITTED",
    "submission": {
      "id": "55aa66bb-...",
      "version": 1,
      "decision": "PENDING",
      "isLateSubmission": false,
      "submittedAt": "2026-11-29T09:00:00.000Z",
      "links": [
        { "url": "https://docs.google.com/spreadsheets/d/1XyZ999", "label": "Completed Audit Sheet", "domain": "docs.google.com" },
        { "url": "https://drive.google.com/drive/folders/998877", "label": "Supporting Receipts Folder", "domain": "drive.google.com" }
      ]
    }
  }
}
```

- `POST /admin/tasks`, `PATCH /admin/tasks/:id`, `PATCH /admin/tasks/:id/deadline`, `PATCH /admin/tasks/:id/reassign`, `POST /admin/tasks/:id/cancel`, `POST /admin/tasks/:id/approve`, `POST /admin/tasks/:id/reject`, `POST /employee/tasks/:id/start`, `POST /employee/tasks/:id/progress`, and `POST /employee/tasks/:id/submit` all persist `TaskActivity`, In-App `Notification`, and `NotificationOutbox` rows atomically inside `prisma.$transaction`.

---

## 5. Shared Authenticated Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/me` | Current user profile + `mustChangePassword` + `notificationPreferences`. |
| `GET` | `/notifications` | Paginated in-app notifications + `unreadCount`. |
| `PATCH` | `/notifications/:id/read` | Mark single notification read. |
| `POST` | `/notifications/read-all` | Mark all notifications read for current user. |
| `GET` | `/settings/notifications` | Fetch current user's notification preferences (including `chatDirectPushEnabled`, `chatTaskPushEnabled`, `chatMuteActiveConversation`). |
| `PATCH` | `/settings/notifications` | Update `pushEnabled`, `emailEnabled`, `deadlineReminders`, `buzzerEnabled`, `chatDirectPushEnabled`, `chatTaskPushEnabled`, `chatMuteActiveConversation`. |
| `POST` | `/devices/token` | Register/update FCM device token (`{ "fcmToken": "...", "platform": "ios|android" }`). |

---

## 6. Office Buzzer Endpoints

| Method | Path | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/buzzer-calls` | Admin | Create a `PENDING` buzzer call (2m default TTL), rate-limited (default 3 calls / 5 min per recipient), and enqueue FCM `BUZZER_CALL` outbox inside a single DB transaction. |
| `GET` | `/buzzer-calls/sent` | Admin | Paginated list of buzzer calls sent by the current Admin (`?page=&limit=&status=`), auto-expiring overdue `PENDING` records. |
| `GET` | `/buzzer-calls/received` | Auth | Paginated list of buzzer calls addressed to `req.auth.userId`. |
| `GET` | `/buzzer-calls/:id` | Sender / Recipient / Admin | Fetch buzzer call details (`403 FORBIDDEN` for non-participants). |
| `POST` | `/buzzer-calls/:id/acknowledge` | Recipient Only | Acknowledge a `PENDING`, unexpired buzzer call (`"I'm Coming"`), transitioning to `ACKNOWLEDGED` and setting `acknowledgedAt`. Duplicate or non-pending acknowledgements return `409 INVALID_STATE_TRANSITION`. |
| `POST` | `/buzzer-calls/:id/cancel` | Sender / Admin | Cancel a `PENDING` buzzer call (`CANCELLED` + `cancelledAt`). |

---

## 7. Personal Productivity Endpoints (Strictly Owner-Private)

All endpoints derive `ownerId = req.auth.userId`, reject client-supplied `ownerId`, and verify ownership on every record (`403 FORBIDDEN` on cross-user access, including Admin → Employee).

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `POST` | `/personal-tasks` | Create personal task (`title`, optional `description`, `categoryId`, `priority`, `startAt`, `dueAt`, `estimatedDurationMinutes`, `clientRequestId`). |
| `GET` | `/personal-tasks` | List owner's tasks (`?view=all\|today\|upcoming\|in_progress\|completed\|overdue\|cancelled&search=&categoryId=&priority=&dueDate=YYYY-MM-DD&sortBy=dueAt\|priority\|createdAt&sortOrder=asc\|desc&page=&limit=`). |
| `GET` | `/personal-tasks/summary` | Owner's counts (`total`, `today`, `notStarted`, `inProgress`, `completed`, `overdue`, `cancelled`, `upcoming`). |
| `GET` | `/personal-tasks/:id` | Owned task details + private `activities[]`. |
| `PATCH` | `/personal-tasks/:id` | Update active (`NOT_STARTED`/`IN_PROGRESS`) task; validates merged `dueAt >= startAt` and logs `TASK_UPDATED`/`TASK_RESCHEDULED`. |
| `POST` | `/personal-tasks/:id/start` | `NOT_STARTED` → `IN_PROGRESS` (idempotent if already `IN_PROGRESS`). |
| `POST` | `/personal-tasks/:id/complete` | `NOT_STARTED \| IN_PROGRESS` → `COMPLETED` + `completedAt` (idempotent if already `COMPLETED`). |
| `POST` | `/personal-tasks/:id/reopen` | `COMPLETED \| CANCELLED` → `NOT_STARTED` while preserving activity history. |
| `POST` | `/personal-tasks/:id/cancel` | `NOT_STARTED \| IN_PROGRESS` → `CANCELLED` + `cancelledAt`. |
| `DELETE` | `/personal-tasks/:id` | Delete owned personal task. |
| `GET` | `/personal-tasks/categories` | Ensure 8 default categories idempotently and list owner's categories. |
| `POST` | `/personal-tasks/categories` | Create custom category (case-insensitive unique per user). |
| `PATCH` | `/personal-tasks/categories/:id` | Customize owned category name, color, or icon. |
| `DELETE` | `/personal-tasks/categories/:id` | Reject defaults (`409`); unlink custom category from tasks and delete. |
| `POST` | `/personal-tasks/:taskId/recurrence` | Attach recurrence rule (`DAILY`, `WEEKLY`, `MONTHLY`, `CUSTOM`), timezone & defaults; generates horizon occurrences. |
| `GET` | `/personal-tasks/:taskId/recurrence` | Get task recurrence rule and scheduled occurrences (`ownerId`-checked). |
| `PATCH` | `/personal-tasks/:taskId/recurrence` | Update recurrence (`scope`: `ENTIRE_SERIES` or `THIS_AND_FUTURE`), preserving historical completed/skipped occurrences. |
| `POST` | `/personal-tasks/:taskId/recurrence/pause` | Pause active recurrence (`isActive=false`) and cancel future pending reminders while retaining history. |
| `POST` | `/personal-tasks/:taskId/recurrence/resume` | Resume recurrence (`isActive=true`), reactivate future reminders, and catch up missed/horizon occurrences. |
| `DELETE` | `/personal-tasks/:taskId/recurrence` | Stop recurrence and delete future `PENDING` occurrences while preserving historical occurrences. |
| `GET` | `/personal-tasks/occurrences` | Filter occurrences (`view=today|upcoming|missed|completed|history|due_soon|all`, `taskId`, `from`, `to`). |
| `GET` | `/personal-tasks/occurrences/:occurrenceId` | Get occurrence details, attached reminders, previous & upcoming instances. |
| `POST` | `/personal-tasks/occurrences/:occurrenceId/complete` | Mark occurrence `COMPLETED` without altering sibling occurrences; cancels pending reminders. |
| `POST` | `/personal-tasks/occurrences/:occurrenceId/skip` | Mark occurrence `SKIPPED` while preserving history; cancels pending reminders. |
| `PATCH` | `/personal-tasks/occurrences/:occurrenceId/reschedule` | Move occurrence (`scope`: `THIS_ONLY` or `THIS_AND_FUTURE`) and shift relative reminders. |
| `POST` | `/personal-tasks/occurrences/:occurrenceId/reminders` | Attach reminder preset or custom timestamp (max 5 active per occurrence). |
| `GET` | `/personal-tasks/reminders/upcoming` | Fetch up to 48 nearest future reminders for on-device Notifee trigger reconciliation. |
| `PATCH` | `/personal-tasks/reminders/:reminderId` | Edit reminder preset/custom timestamp (`ownerId`-scoped). |
| `DELETE` | `/personal-tasks/reminders/:reminderId` | Delete reminder (`ownerId`-scoped). |
| `POST` | `/personal-tasks/reminders/:reminderId/snooze` | Snooze reminder (`minutes` 1..10080 or explicit future `snoozeUntil`). |
| `POST` | `/personal-tasks/reminders/:reminderId/dismiss` | Dismiss reminder (`status=DISMISSED`). |
| `POST` | `/personal-tasks/reminders/:reminderId/ack-delivery` | Mark local device delivery acknowledged (`status=SENT`) to suppress duplicate remote fallback. |
| `GET` | `/personal-productivity/summary` | Owner-scoped KPI summary (completed, overdue, streak, completion/on-time rates, planned est. duration, comparison). |
| `GET` | `/personal-productivity/trends` | Daily/weekly/monthly completion & schedule trend series (`daily`, `weekly`, `monthly`). |
| `GET` | `/personal-productivity/status-distribution` | Primary task status slices (without double-counting derived `overdueCount`). |
| `GET` | `/personal-productivity/category-breakdown` | Per-category totals, completion percentages, and planned estimated minutes. |
| `GET` | `/personal-productivity/priority-breakdown` | Per-priority totals and completion percentages (`URGENT`, `HIGH`, `NORMAL`, `LOW`). |
| `GET` | `/personal-productivity/recurrence-consistency` | Recurring occurrence breakdown (`completed`, `skipped`, `missed`, `futurePending`, consistency %). |
| `GET` | `/personal-productivity/calendar-heatmap` | Day-by-day activity intensity matrix (`level` 0–4) for a calendar month. |
| `GET` | `/personal-productivity/monthly-report` | Unified personal monthly analytics report (`isCompleteMonth`, comparisons, charts, heatmap). |
| `GET` | `/personal-productivity/export` | Owner-only formula-safe CSV export of caller's personal tasks/occurrences in selected period. |
| `GET` | `/employee/org-analytics` | Authenticated employee's own organization-assigned task KPIs, approval/submission trend & comparisons. |
| `GET` | `/admin/analytics/summary` | Admin-only organization task KPIs and period comparison (zero personal task data). |
| `GET` | `/admin/analytics/task-trends` | Admin-only organization completion/submission trends (`daily`, `weekly`, `monthly`). |
| `GET` | `/admin/analytics/status-distribution` | Admin-only organization task status breakdown + separate overdue count. |
| `GET` | `/admin/analytics/employee-performance` | Admin-only per-employee org performance filterable by range, `employeeId`, `status`, `priority`. |
| `GET` | `/admin/analytics/workload-distribution` | Admin-only organization task share distribution across active employees. |
| `GET` | `/admin/analytics/monthly-report` | Admin-only organization monthly report (`isCompleteMonth`, employee org stats, workload). |
| `POST` | `/admin/analytics/monthly-reports/trigger` | Admin-only idempotent trigger/regeneration of completed month `MonthlyReportDelivery` batch (never exposes employee personal data). |
| `GET` | `/admin/analytics/export` | Admin-only CSV export of employee organization performance metrics. |
| `GET` | `/availability/me` | Employee-only current work availability (`UNCONFIRMED \| AVAILABLE \| ON_BREAK`), active break, and presence snapshot. |
| `POST` | `/availability/me/available` | Employee-only explicit confirmation marking status `AVAILABLE` (rejects `409` if `ON_BREAK`). |
| `POST` | `/availability/me/breaks` | Employee-only transactional start of a break session (`LUNCH \| TEA_BREAK \| PERSONAL \| OTHER`, optional `expectedReturnAt >= startedAt`). |
| `POST` | `/availability/me/back-to-work` | Employee-only closure of active break session, computing server duration and resetting status to `AVAILABLE`. |
| `GET` | `/availability/me/history` | Employee-only paginated break session history with optional `breakType` and date filters. |
| `GET` | `/admin/availability` | Admin-only read-only list of organization employees' availability, active breaks, presence (`ONLINE \| OFFLINE`), and `lastSeenAt`. |
| `GET` | `/admin/availability/:employeeId` | Admin-only read-only availability snapshot, break history, and lifecycle events scoped to Admin's organization. |
| `POST` | `/conversations/direct` | Create or retrieve canonical 1-to-1 `ADMIN ↔ EMPLOYEE` conversation in the caller's organization (`employeeId`, `adminId`, or `recipientId`). |
| `GET` | `/conversations` | Cursor-paginated inbox (`type`, `unreadOnly`, `search`, `cursor`, `limit`) returning active conversations, last message preview, and authoritative unread count. |
| `GET` | `/conversations/contacts` | Role-isolated direct chat contact list (`ADMIN` receives active same-org employees; `EMPLOYEE` receives active same-org admins). |
| `GET` | `/conversations/:conversationId` | Fetch conversation metadata and active participant profiles (requires active `ConversationParticipant`). |
| `GET` | `/conversations/search` | Search authorized active conversations (`q` `2..100` chars, optional `conversationId`, `type`, `cursor`, `limit <= 50`), excluding soft-deleted messages (`60 req/min/user`). |
| `GET` | `/conversations/:conversationId/messages` | Cursor-paginated chronological message history (`cursor`, `after`, `aroundMessageId`, `limit <= 100`, oldest-to-newest per page). |
| `POST` | `/conversations/:conversationId/messages` | Send sanitized text message (`1..4000` chars) with optional `clientMessageId`, same-conversation `replyToMessageId`, per-user rate limit (`60/min`), and transactional FCM `NotificationOutbox` enqueueing. |
| `PATCH` | `/conversations/:conversationId/messages/:messageId` | Edit sender's own non-deleted `USER` message within the 15-minute window, preserving prior text in `MessageEditHistory` and emitting `chat:message:edited`. |
| `DELETE` | `/conversations/:conversationId/messages/:messageId` | Soft-delete sender's own `USER` message (`deletedAt`, `deletedById`), archive prior text in `MessageEditHistory`, replace visible content with deleted placeholder, and emit `chat:message:deleted`. |
| `POST` | `/conversations/:conversationId/messages/:messageId/reactions` | Add an allowlisted Unicode emoji reaction to a non-deleted `USER` message (`emoji`) and emit `chat:message:reaction_updated`. |
| `DELETE` | `/conversations/:conversationId/messages/:messageId/reactions` | Remove the caller's emoji reaction (`?emoji=` or JSON body) and emit `chat:message:reaction_updated`. |
| `POST` | `/conversations/:conversationId/read` | Update caller's `lastReadAt` read watermark for authoritative unread count calculation. |
| `GET` | `/tasks/:taskId/conversation` | Fetch (or idempotently sync) canonical `TASK` discussion for an organization `Task` (excludes `PersonalTask`; restricted to creator/current assignees). |
| `GET` | `/conversations/unread-summary` | Authoritative per-conversation and total unread count summary for the authenticated caller. |
| `POST` | `/conversations/:conversationId/delivered` | Batch delivery acknowledgment (`messageIds`) setting `MessageReceipt.deliveredAt` strictly for caller's recipient rows and emitting `chat:message:delivery_updated`. |
| `GET` | `/conversations/:conversationId/messages?after=...` | Forward chronological cursor sync returning missed messages strictly after caller's last confirmed cursor (`after` is mutually exclusive with `cursor`). |
| `POST` | `/conversations/:conversationId/read` | Advances caller's `lastReadAt` (with optional `upToMessageId`), transitions `MessageReceipt.deliveredAt`/`readAt`, and broadcasts read & unread updates. |
