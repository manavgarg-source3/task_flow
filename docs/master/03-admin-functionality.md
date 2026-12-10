# 03 — Admin Functionality

## 1. Admin Role Scope & Restrictions

Users with `User.role === 'ADMIN'` act as CAD — Computer Application Division operations managers.

- **Allowed**: Full organization task management, submission review, employee provisioning/deactivation, live team availability monitoring, Office Buzzer calls, organization analytics & monthly reports, 1:1 Direct Chats with employees, organization Task Discussions, notification preferences, and **their own** Personal Productivity workspace.
- **Strictly Restricted**:
  - Cannot view, query, edit, or receive reports/notifications about **any other user's** `PersonalTask`, `PersonalTaskCategory`, `PersonalTaskRecurrence`, `PersonalTaskOccurrence`, `PersonalTaskReminder`, or `PersonalTaskAnalytics` (`ownerId` isolation enforced on backend; `AdminOrgMonthlyReportScreen` and `ADMIN_ORG_MONTHLY` email explicitly exclude all personal data).
  - Cannot open a Direct Chat with another `ADMIN` (`POST /conversations/direct` rejects `ADMIN <-> ADMIN` with `403 FORBIDDEN`).
  - Cannot edit or cancel tasks already `APPROVED` or `CANCELLED` (`409 INVALID_STATE_TRANSITION`), nor reassign `SUBMITTED` / `APPROVED` / `CANCELLED` tasks (`reassignAdminTask`).
  - Cannot edit or delete **another user's** chat message or any `SYSTEM_EVENT` message (`403 FORBIDDEN`).
  - Cannot call `/availability/*` (`EMPLOYEE` only) or `/employee/*` task submission endpoints (`EMPLOYEE` only).

---

## 2. Capabilities by Feature Area

### Dashboard & Navigation (`AdminTabs`)
- **Overview (`AdminDashboardScreen`)**:
  - Top header displays CAD branding, Admin full name, **`ChatInbox` icon with live unread badge** (`useChatUnreadSummary`), `NotificationCenter` bell with unread dot, and quick `+` button (`CreateTask`).
  - **Attention Strip**: `Needs Review` (`SUBMITTED` count -> `Tasks` filtered to `SUBMITTED`) and `Attention` (`OVERDUE` count -> `Tasks` filtered to `OVERDUE`).
  - **Call Employee Card**: Shortcut to `CallEmployeeScreen` (Office Buzzer).
  - **Team Availability Card (`AdminAvailabilitySummaryCard`)**: Live Socket.IO summary (`Total`, `Available`, `On Break`, `Offline`, `Live` / `Reconnecting` status, active break preview) -> `AdminAvailabilityScreen`.
  - **Organization Team Ledger**: Assigned work metrics snapshot (`Employees`, `Assigned`, `Completed`, `In Progress`, `Not Started`).
  - **My Productivity Card (`PersonalProductivityCard`)**: Private to Admin -> `PersonalProductivityScreen` / `PersonalTaskFormScreen`.
  - **Organization Analytics Card**: Entry to `AdminOrgAnalyticsScreen`.
  - **Recent Activity Preview**: Latest 5 `TaskActivity` entries -> `Activity` tab or `AdminTaskDetailsScreen`.

### Employees (`EmployeeListScreen` & Detail Flows)
- Search/filter (`ALL`, `ACTIVE`, `DEACTIVATED`), see active task count, access `AdminAvailabilityScreen` and `CallEmployeeScreen` from header.
- **Add Employee (`AddEmployeeScreen`)**: Enter name, email, job title, generate/enter temporary password -> `POST /admin/employees` -> credentials modal (`mustChangePassword = true`, invitation email queued). *(Note: UI collects `phone`, but `CreateEmployeeInput` omits `phone`.)*
- **Employee Details (`EmployeeDetailsScreen`)**: Assign Task (`CreateTask` preselected), Performance (`EmployeePerformanceScreen`), Availability & Break History (`AdminEmployeeAvailabilityScreen`), **`Message Employee`** (`DirectChatScreen`), `Call Employee` (`CallEmployeeScreen`), Activate/Deactivate toggle (`ConfirmModal` -> revokes sessions + disconnects sockets), and Employee's task history.

### Tasks & Submissions (`AdminTaskListScreen`, `AdminTaskFormScreen`, `AdminTaskDetailsScreen`, `SubmissionReviewScreen`)
- **Create / Edit Task (`AdminTaskFormScreen`)**: Title, description, instructions, priority (`LOW|MEDIUM|HIGH|URGENT`), start & deadline dates (`DateTimePicker`), reference links (`LinkBuilder`), and multi-employee assignment picker with optional `Team Lead` designation (`LEAD` vs `MEMBER`).
- **Task Details (`AdminTaskDetailsScreen`)**: Status/priority pills, overdue indicator, `Review Submission` banner when `SUBMITTED`, assignee profile link, **header & inline `"Open Task Discussion"`** (`TaskDiscussionScreen`), team assignment roster (`teamOverview`), reference links, submission version cards, activity history, and sticky footer:
  - `Edit` (`EditTask`) when `canAdminEdit`.
  - `Reassign` bottom-sheet modal (updates `Task.assigneeId` & creates `TASK_REASSIGNED` chat system event + syncs chat participants).
  - `Cancel` `ConfirmModal` with optional reason.
- **Review Submission (`SubmissionReviewScreen`)**: Inspect deliverable links & completion notes across all versions, **Approve** (`ConfirmModal` + optional closing note -> sets assignment `APPROVED`; sets overall task `APPROVED` when all active assignments are approved) or **Request Revision / Reject** (`ConfirmModal` + mandatory `>= 5` char feedback).

### Live Team Availability (`AdminAvailabilityScreen`, `AdminEmployeeAvailabilityScreen`)
- Read-only monitor across organization employees: `AVAILABLE`, `ON_BREAK` (with live elapsed timer + `expectedReturnAt`), `UNCONFIRMED`, plus separate Socket.IO `ONLINE` / `OFFLINE` presence & `lastSeenAt`.

### Chat & Task Discussions (`ChatInboxScreen`, `DirectChatScreen`, `TaskDiscussionScreen`, `ChatSearchScreen`)
- Open Inbox from `AdminDashboardScreen`, view all `DIRECT` and `TASK` threads, filter (`All`, `Unread`, `Direct`, `Tasks`), search (`ChatSearchScreen`), pick any active employee via `+ Start direct message` (`GET /conversations/contacts`) or `EmployeeDetailsScreen`, and reply/edit (15m)/soft-delete/react (`MessageActionMenu`).
- Monitor organization task discussions (`TaskDiscussionScreen`) displaying sticky task context card + timeline `TaskSystemMessage`s + `View Task` navigation.

### Organization Analytics & Monthly Reports (`AdminOrgAnalyticsScreen`, `AdminOrgMonthlyReportScreen`)
- Filter org metrics (`7D`, `30D`, `90D`, `YTD`, `Custom`, plus employee/status/priority filters), export CSV (`Share`), trigger/view completed monthly org reports (`AdminOrgMonthlyReportScreen`), without seeing employee personal tasks.

### Office Buzzer (`CallEmployeeScreen`)
- Search active employees, pick urgent preset/custom message and pace (`SLOW`/`NORMAL`/`FAST`), send Buzzer Call (120s TTL), view live countdown/status, or cancel active `PENDING` call.

### Personal Productivity, Settings & Notifications
- Full access to private Personal Productivity (`PersonalProductivityScreen` + all sub-screens), `NotificationCenterScreen`, `ProfileScreen`, and `SettingsScreen` (including independent `Chat Notifications` switches).


## Team Management & Employee Integration (Prompt 1)

- **Access Entry Points**: Available from `EmployeeListScreen` ("Team Management" banner -> `TeamList`) and `ProfileScreen` ("Teams" row -> `TeamList`), without adding any new bottom tab.
- **Team Lifecycle (`TeamListScreen`, `TeamFormScreen`, `TeamDetailsScreen`)**:
  - Create teams with normalized case/whitespace uniqueness checks, optional description, initial active employee members, and an optional active Team Lead from those members.
  - Search and filter (`All` / `Active` / `Inactive`), edit name/description, deactivate (preserving all historical records), and reactivate.
- **Membership & Primary Team Controls (`TeamDetailsScreen`, `EmployeeDetailsScreen`, `AddEmployeeScreen`)**:
  - Multi-team assignment per employee during provisioning (`AddEmployeeScreen`) or post-hire (`EmployeeDetailsScreen` / `TeamDetailsScreen`).
  - Toggle/change or clear one optional active primary team (`PUT/PATCH /admin/employees/:id/primary-team`) without disturbing other active memberships.
  - View chronological membership stints and leadership/primary changes via `TeamHistoryScreen`.
  - **Team Lead Governance**:
    - Admin appoints, replaces, or explicitly clears a team's single active `leadEmployeeId`.
    - Backend refuses to remove or deactivate an employee who currently holds an active Team Lead slot until Admin appoints a replacement or clears Team Lead.

## Team-Based Tasks, Snapshots, Group Chat & Team Analytics (Prompt 2)

- **Three Assignment Targets (`AdminTaskFormScreen` -> `POST /admin/tasks`)**:
  - `INDIVIDUAL_EMPLOYEE`: Legacy single-assignee workflow (`executionMode = 'SINGLE'`).
  - `MULTIPLE_EMPLOYEES`: Manual multi-employee selection choosing `COLLABORATIVE` or `INDIVIDUAL` execution.
  - `ENTIRE_TEAM`: Selects any `ACTIVE` CAD team (`INACTIVE` or `0`-member teams rejected). Displays Team Lead vs active eligible members and snapshot confirmation before submission.
- **Collaborative vs Individual Execution**:
  - **`COLLABORATIVE`**: Creates 1 shared `Task` + active `TaskAssignment` rows + immutable `TeamMembershipSnapshot` rows inside one transaction. Admin picks 1 `Task Lead` (`taskLeadId`, independent of `Team.leadEmployeeId`); only the `Task Lead` can submit the shared work (`403 FORBIDDEN` for `MEMBER`). Approving or rejecting updates the shared task and all active participants uniformly.
  - **`INDIVIDUAL`**: Creates 1 `TaskAssignmentGroup` + immutable `TeamMembershipSnapshot` + independent `Task` instance per eligible employee (`executionMode = 'INDIVIDUAL'`). Employees start/submit/approve/reject/overdue independently while sharing 1 batch-linked discussion (`Conversation.assignmentGroupId`).
- **Batch Management (`AssignmentGroupDetailsScreen`, `TeamDetailsScreen`)**:
  - Inspect frozen snapshot metadata (`sourceTeamName`, `statusSnapshotAt`, `wasTeamLeadAtAssignment`, removed markers), individual task rollups, open group discussion, explicitly remove a participant (`DELETE /admin/assignment-groups/:groupId/participants/:employeeId`), or cancel an entire batch (`POST /admin/assignment-groups/:groupId/cancel`).
- **Team Analytics (`AdminOrgAnalyticsScreen` -> `GET /admin/analytics/teams`)**:
  - Tracks active teams, collaborative tasks (counted once per shared task, never multiplied by member count), individual batch instances (counted per employee), approval/overdue metrics, on-time completion %, avg completion & review hours, per-team cards, and snapshot-based employee workload.
