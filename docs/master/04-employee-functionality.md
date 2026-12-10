# 04 — Employee Functionality

## 1. Employee Role Scope & Restrictions

Users with `User.role === 'EMPLOYEE'` are CAD team members receiving organization tasks while maintaining private personal productivity tracking.

- **Allowed**: View assigned organization tasks, start tasks, log progress updates, submit/resubmit work links, declare Work Availability and breaks, acknowledge Office Buzzers, participate in assigned Task Discussions and Direct Chats with organization Admins, view own organization performance analytics, view notifications, manage chat/notification settings, and manage private Personal Productivity.
- **Strictly Restricted**:
  - Cannot access any `/admin/*` route (`403 FORBIDDEN`), create/edit/reassign/cancel organization tasks, approve/reject submissions, provision/deactivate users, or send Office Buzzers.
  - Cannot initiate Direct Chat with another `EMPLOYEE` (`POST /conversations/direct` allows only `ADMIN` recipients, and `GET /conversations/contacts` returns only same-org `ADMIN` accounts).
  - Cannot view or participate in `TASK` discussions for tasks they are not currently assigned to (or after removal/reassignment revokes `ConversationParticipant.isActive = false` -> `403 FORBIDDEN` + `Access Unavailable`).
  - On multi-employee tasks (`EmployeeTaskDetailsScreen` / `tasks.service.ts`), sees only **their own** `TaskSubmission` versions (`submittedBy.id === employeeId`).
  - Personal Productivity (`PersonalTask`s, categories, recurrences, occurrences, reminders, personal analytics) is strictly private to the Employee (`ownerId === employeeId`).

---

## 2. Capabilities by Feature Area

### First-Login & Home Dashboard (`EmployeeDashboardScreen`)
- **Password Gate**: Initial login with Admin-created temporary password requires updating password in `ChangePasswordScreen` before `EmployeeTabs` renders.
- **Home (`EmployeeDashboardScreen`)**:
  - Top header with CAD branding, greeting, and **`Messages` icon with live unread badge** -> `ChatInboxScreen`.
  - Conditional **Active Buzzer Banner** ("Your manager is calling you") when a `PENDING` unexpired `BuzzerCall` exists -> `BuzzerCallScreen`.
  - Conditional **Notification Permission Banner** linking to OS notification settings if permission denied.
  - Conditional **Revision Requested / Overdue Banner** -> `RejectedTasksScreen` or `MyTasksScreen`.
  - **KPI Strip**: `Total`, `Active`, `Submitted`, `Done`.
  - **Work Availability Card (`EmployeeAvailabilityCard`)**: Declare `Mark Available`, start break (`TakeBreakModal` -> `LUNCH`, `TEA_BREAK`, `PERSONAL`, `OTHER` + optional expected return), view live elapsed break timer, `Back to Work`, or open `EmployeeBreakHistoryScreen`.
  - **My Productivity Card (`PersonalProductivityCard`)**: Private counts (`Today`, `In Progress`, `Completed`, `Overdue`) -> `PersonalProductivityScreen` / `PersonalTaskFormScreen`.
  - **My Organization Performance Card**: Shortcut to `EmployeeOrgAnalyticsScreen`.
  - **Today's Organization Tasks & Upcoming Deadlines**: Tappable task list -> `EmployeeTaskDetailsScreen`.

### Assigned Tasks & Submissions (`MyTasksScreen`, `EmployeeTaskDetailsScreen`, `ProgressUpdateScreen`, `WorkSubmissionScreen`, `SubmissionHistoryScreen`, `RejectedTasksScreen`)
- **My Tasks (`MyTasksScreen`)**: Search and filter assigned tasks (`TODAY`, `UPCOMING`, `PREVIOUS`, `OVERDUE`, `ALL`).
- **Task Details (`EmployeeTaskDetailsScreen`)**:
  - View title, status/priority pills, overdue warning, rejection feedback banner (if `REJECTED`), approved banner (if `APPROVED`), description, instructions, reference links (`LinkCard`), **header & inline `"Open Task Discussion"`** -> `TaskDiscussionScreen`, submission history (`SubmissionVersionCard`), and task activity timeline.
  - Strict status-driven sticky footer:
    - `NOT_STARTED` -> **`Start Task`** (`POST /employee/tasks/:id/start` -> transitions assignment & task to `IN_PROGRESS`).
    - `IN_PROGRESS` / `REJECTED` -> **`Continue Task`** (`ProgressUpdateScreen`: 25/50/75/90% preset chips + remarks) and **`Submit Work` / `Resubmit Work`** (`WorkSubmissionScreen`: summary, progress remark, external deliverable links via `LinkBuilder`, late submission warning, confirmation modal).
    - `SUBMITTED` -> Locked review notice ("Awaiting Admin Review").
    - `CANCELLED` -> Locked cancelled notice.
- **History Shortcuts**: Accessible via `ProfileScreen` (`SubmissionHistoryScreen`, `RejectedTasksScreen`).

### Direct Chat & Task Discussions (`ChatInboxScreen`, `DirectChatScreen`, `TaskDiscussionScreen`, `ChatSearchScreen`)
- Open `ChatInboxScreen` from Home header, filter (`All`, `Unread`, `Direct`, `Tasks`), or tap `+ Start direct message` (`GET /conversations/contacts` lists authorized org Admins).
- Exchange real-time messages, reply (and jump to quoted messages), edit own messages within 15 minutes, soft-delete own messages, toggle reactions, search authorized messages (`ChatSearchScreen`), and open `TaskDiscussionScreen` directly from any assigned `EmployeeTaskDetailsScreen`.

### Office Buzzer Alerts (`ForegroundBuzzerHost` & `BuzzerCallScreen`)
- When Admin triggers a Buzzer Call, `ForegroundBuzzerHost` (polling every 15s + FCM foreground listener) plays looping `office_buzzer.wav` via Android `BuzzerSoundModule` and presents modal controls: `"I'm Coming"` (`acknowledgeBuzzerCall` -> stops audio & cancels notification), `"Open Buzzer Screen"` (`BuzzerCallScreen`), or `"Unable to respond"` (silences sound locally without rejecting server status).

### Notifications, Settings & Personal Productivity
- **Notifications Tab (`NotificationCenterScreen`)**: View task alerts, mark single/all read, sync app badge count, tap task-linked notifications to open `EmployeeTaskDetailsScreen`.
- **Profile & Settings (`ProfileScreen`, `SettingsScreen`)**: Manage password (`ChangePasswordScreen`), notification & chat push toggles (`SettingsScreen`), Sign Out / Sign Out All Devices, and access `PersonalProductivityScreen` + `PersonalAnalyticsScreen` + `PersonalMonthlyReportScreen` (Section A shows Employee's own Org Task stats; Section B shows private Personal Productivity).


## Team Memberships Read-Only View (Prompt 1)

- **My Teams (`EmployeeTeamsScreen`)**: Accessible from `ProfileScreen` ("My Teams") and `TEAM_*` push notification deep links without adding a new bottom tab.
- **Capabilities & Boundaries**:
  - View active CAD teams the employee belongs to, which team is marked **Primary Team**, whether the employee is appointed **Team Lead**, team description, Team Lead contact name, active member count, and join date.
  - **No Admin Privileges**: Being appointed Team Lead does **not** grant permission to create/deactivate teams, add/remove members, alter primary teams, manage employee accounts, approve org tasks, or access other employees' data.
  - **Chat Boundary Preserved**: Team membership alone does not create general team chat rooms or enable employee-to-employee direct messaging.

## Team-Based Tasks & Task-Scoped Group Chat (Prompt 2)

- **Collaborative Team Tasks (`EmployeeTaskDetailsScreen`)**:
  - Displays source team badge, `Collaborative` indicator, and participant roster (`Task Lead` vs `Member`).
  - All active snapshot participants can view the shared task, start/update progress, and collaborate in `"Open Team Task Discussion"` (`TaskDiscussionScreen`).
  - Only the designated **Task Lead** (`assignmentRole === 'LEAD'`) sees and can submit/resubmit work (`canEmployeeSubmit` + backend `403 FORBIDDEN` guard for `MEMBER`s). Team Lead on the organizational team does not override Task Lead unless also appointed Task Lead on that task.
- **Individual Team Batches (`EmployeeTaskDetailsScreen`, `TaskDiscussionScreen`)**:
  - Displays `Individual Batch` pill and source team name; each employee starts, progresses, and submits their own independent task instance.
  - Includes `"Open Team Batch Discussion"` (`TaskDiscussionScreen({ assignmentGroupId })`) enabling snapshot participants to communicate in the shared assignment batch thread without merging individual submissions or statuses.
- **Snapshot & Access Boundaries**:
  - Employees added to a team *after* assignment creation cannot see the older task or join its group discussion (`403`/`404`).
  - Employees removed from the organizational team keep historical snapshot task/discussion access unless an Admin explicitly removes them from the task or assignment group.
