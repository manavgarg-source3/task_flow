# 02 — Product Requirements Document (PRD)

## 1. Scope & Role Matrix

TaskFlow is a single mobile application (Android & iOS) with two distinct roles: **Admin** and **Employee**. Access control is enforced both in the UI (role-based navigation stacks) and at the API layer (RBAC).

| Capability | Admin | Employee |
| :--- | :---: | :---: |
| Login / Forgot Password / Reset Password / Change Password | Yes | Yes |
| Public Self-Registration | No | No |
| View Admin Overview Dashboard (team KPIs & activity) | Yes | No |
| Create / Activate / Deactivate / Search / View Employees | Yes | No |
| Generate Initial Employee Credentials | Yes | No |
| View Employee Performance & Individual Task History | Yes | No |
| Create / Edit / Reassign / Cancel Tasks | Yes | No |
| Change Task Deadlines & Priority | Yes | No |
| Review Submissions (Approve / Reject + Feedback) | Yes | No |
| View Employee Home Dashboard (personal KPIs & deadlines) | No | Yes |
| Filter Personal Tasks (Today, Upcoming, Previous, Overdue, All) | No | Yes |
| Start Task (`NOT_STARTED` → `IN_PROGRESS`) | No | Yes |
| Update Progress & Add Remarks | No | Yes |
| Add Submission URLs & Submit Work (`IN_PROGRESS` → `SUBMITTED`) | No | Yes |
| Revise & Resubmit Rejected Work (`REJECTED` → `SUBMITTED`) | No | Yes |
| View Task Activity History | Yes (All) | Yes (Own tasks) |
| Receive Push, Email, and In-App Notifications | Yes | Yes |
| Initiate Office Buzzer Call ("Call Employee") & Cancel Pending Calls | Yes | No |
| Receive Office Buzzer Alert & Acknowledge ("I'm Coming") | No | Yes |
| Create, Manage, Categorize & Complete Own Personal Tasks ("My Productivity") | Yes (Own only) | Yes (Own only) |
| View Another User's Personal Tasks | No | No |

---

## 2. Functional Requirements — Authentication & Security

- **FR-AUTH-01**: Users log in using email (or username/employee ID) and password provisioned by an Admin (or seeded for Admin).
- **FR-AUTH-02**: Public registration is disabled. There is no "Sign Up" flow in the app.
- **FR-AUTH-03**: On first login with Admin-generated temporary credentials, the Employee is prompted to change their password before accessing the main workspace (recommended security safeguard).
- **FR-AUTH-04**: Users can initiate a "Forgot Password" flow via email verification/reset link or OTP, and complete "Reset Password" within the app.
- **FR-AUTH-05**: Authenticated users can change their password from Profile / Settings by verifying their current password.
- **FR-AUTH-06**: Sessions use short-lived JWT access tokens paired with refresh tokens. Deactivating an Employee immediately invalidates active refresh tokens and blocks API access.

---

## 3. Functional Requirements — Admin

### 3.1 Admin Dashboard (Overview)
- **FR-ADM-01**: Display real-time operational counts:
  - Total Employees (active / total)
  - Total Assigned Tasks
  - Completed Tasks (`APPROVED`)
  - In-Progress Tasks (`IN_PROGRESS`)
  - Not-Started Tasks (`NOT_STARTED`)
  - Submissions Awaiting Approval (`SUBMITTED`)
  - Overdue Tasks (calculated: non-approved, non-cancelled tasks past submission deadline)
- **FR-ADM-02**: Display a chronological feed of **Recent Activities** (e.g., task started, work submitted, resubmitted, deadline missed) with quick tap-through to the relevant task.
- **FR-ADM-03**: Provide direct quick-actions from the dashboard (e.g., tap "Awaiting Approval" to jump straight to the review queue; tap "+ New Task" to create a task).

### 3.2 Employee Management
- **FR-ADM-04**: Create Employee accounts with Full Name, Email, Phone (optional), Role/Department/Job Title, and auto-generated or Admin-specified initial credentials.
- **FR-ADM-05**: Display generated initial credentials once upon creation with a one-tap "Copy" / "Share Credentials" action, and optionally trigger an automated welcome email.
- **FR-ADM-06**: View searchable, filterable Employee List (filter by Active / Deactivated, or sort by name / active task load).
- **FR-ADM-07**: View Employee Details: profile info, active/deactivated status, summary metrics, and **individual task history**.
- **FR-ADM-08**: Activate or deactivate an Employee account (with confirmation dialog). Deactivated employees cannot log in and cannot be assigned new tasks.
- **FR-ADM-09**: View **Employee Performance** metrics (completion rate, on-time submission rate, average turnaround, rejection/revision count).

### 3.3 Task Management & Review
- **FR-ADM-10**: Create Tasks with:
  - Task Title (required)
  - Description (required)
  - Assigned Employee (required, active employees only)
  - Start Date (required)
  - Submission Deadline (required; must be >= Start Date)
  - Priority: `Low`, `Medium`, `High`, `Urgent` (required, default `Medium`)
  - Reference Links (optional; multiple validated HTTPS URLs such as Google Drive, GitHub, Google Docs, Figma, or website URLs)
  - Additional Instructions (optional)
- **FR-ADM-11**: Edit existing tasks (title, description, start date, deadline, priority, reference links, instructions) while preserving an audit trail of changes.
- **FR-ADM-12**: Change task deadlines directly (logs old and new deadline in activity history and notifies the assigned Employee).
- **FR-ADM-13**: Reassign a task to another active Employee (logs reassignment in activity history and notifies both Employees).
- **FR-ADM-14**: Cancel a task (requires confirmation and optional reason; cancelled tasks are locked from further Employee action and excluded from active overdue counts).
- **FR-ADM-15**: View Task List with search and filters (by status, priority, overdue flag, assigned employee, date range).
- **FR-ADM-16**: Review Employee Submissions (`SUBMITTED` tasks): inspect submitted URLs (open in browser/external app), completion description, progress remarks, submission version, and submission timestamp.
- **FR-ADM-17**: **Approve** a submission (transitions to `APPROVED`, optional congratulatory/closing note) or **Reject** a submission (transitions to `REJECTED`, **mandatory feedback** explaining required revisions).
- **FR-ADM-18**: Monitor complete Task Activity History across all events.

### 3.4 Office Buzzer / Employee Calling
- **FR-ADM-19**: Initiate an **Office Buzzer** call from the Admin Dashboard quick actions, Employee Directory, or Employee Details screen via the **Call an Employee** view.
- **FR-ADM-20**: Search active employees by name, view name/designation and account active/inactive status (without inferring physical location), attach an optional short note (e.g., `"Please come to my cabin"`), and confirm before dispatching.
- **FR-ADM-21**: Track honest call lifecycle status in real time via bounded polling with backoff: `Sending`, `Sent to push provider` (distinct from employee acknowledgement), `Acknowledged` (with timestamp), `Expired` (default 2-minute TTL), `Cancelled`, or `Failed`. Allow cancelling a `PENDING` call.

---

## 4. Functional Requirements — Employee

### 4.1 Employee Dashboard (Home)
- **FR-EMP-01**: Display personal task metrics:
  - Total Tasks
  - Completed (`APPROVED`)
  - In Progress (`IN_PROGRESS`)
  - Not Started (`NOT_STARTED`)
  - Awaiting Approval (`SUBMITTED`)
  - Overdue Tasks (calculated)
- **FR-EMP-02**: Surface **Today's Tasks** (tasks active or due today) and **Upcoming Deadlines** clearly at the top of the workspace.
- **FR-EMP-03**: Highlight any **Rejected Tasks** requiring immediate revision so they are never missed.

### 4.2 Task Discovery & Filtering
- **FR-EMP-04**: Provide dedicated task filters on **My Tasks**:
  - **Today**: Due today or scheduled active today.
  - **Upcoming**: Future start date or future deadline (beyond today).
  - **Previous**: Historical completed/approved or past-cycle tasks.
  - **Overdue**: Active tasks past their submission deadline.
  - **All Tasks**: Complete list of assigned tasks, with search and status/priority sub-filters.

### 4.3 Task Execution & Submission
- **FR-EMP-05**: View full Task Details: Title, Description, Assignment Date, Start Date, Deadline, Priority, Additional Instructions, Reference Links (open in in-app browser or external app), Current Status, Activity History, Progress Remarks, and Submission Area.
- **FR-EMP-06**: **Start Task**: Transition `NOT_STARTED` → `IN_PROGRESS` with a single clear primary action.
- **FR-EMP-07**: **Update Progress & Add Remarks**: While `IN_PROGRESS` (or `REJECTED`), post progress updates (e.g., percentage/milestone note or text remark) that append to Activity History and notify the Admin.
- **FR-EMP-08**: **Submit Work via Links**: Attach one or more validated HTTPS submission URLs, a completion description, and progress remarks, then transition `IN_PROGRESS` → `SUBMITTED` (preserving submission version history and timestamps).
- **FR-EMP-09**: **View Feedback & Approval Status**: Clearly display Admin approval confirmation or rejection feedback on the task detail and submission history views.
- **FR-EMP-10**: **Resubmit Rejected Work**: For `REJECTED` tasks, allow the Employee to review Admin feedback, provide updated submission URLs/description/remarks, and resubmit (`REJECTED` → `SUBMITTED`) as a new submission version.

### 4.4 Office Buzzer Alerts & Acknowledgement
- **FR-EMP-11**: Receive a dedicated `BUZZER_CALL` alert (`"Boss is calling you"`) via the `office_buzzer` notification channel when in foreground, background, lock screen, or terminated state (subject to OS notification permissions and silent/DND settings).
- **FR-EMP-12**: Open the **Office Buzzer** screen showing `"Your manager is calling you"`, sender name, optional message, time received, and expiration countdown, and respond with **"I'm Coming"** (records acknowledgement timestamp and stops any active in-app buzzer sound) or silence locally via **"Unable to respond"** (never treating ignoring as rejection).
- **FR-EMP-13**: Manage a dedicated **Office Buzzer Alerts** (`buzzerEnabled`) notification preference separately from task notifications.

---

## 4.5 Personal Productivity — Phase 1 (Admin & Employee)

- **FR-PP-01**: Every authenticated user (Admin or Employee) has an independent, strictly private **My Productivity** workspace isolated from organization tasks, Admin reports, and organization activity feeds.
- **FR-PP-02**: Create, edit, search, filter, sort, start, complete, reopen, cancel, and delete personal tasks with optional `startAt`/`dueAt` timestamps (`dueAt >= startAt`), optional `estimatedDurationMinutes`, independent `priority` (`URGENT`, `HIGH`, `NORMAL`, `LOW`), and optional `categoryId`.
- **FR-PP-03**: Support personal categories (`Routine`, `Learning`, `Innovation`, `Health`, `Personal`, `Planning`, `Administrative`, `Other` seeded idempotently per user) plus custom category creation, renaming/customization, and safe deletion that preserves tasks as `Uncategorized`.
- **FR-PP-04**: Personal tasks transition through `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, and `CANCELLED` without Admin approval (`OVERDUE` is derived dynamically from `dueAt < now` for active tasks). Historical transitions are preserved in `PersonalTaskActivity`.

## 4.6 Analytics, Trends, Visual Reports & Monthly Summaries — Phase 2 & 3

- **FR-PP-05**: Users configure Daily, Weekly, Monthly, and Custom recurring schedules with DST-safe local wall-clock occurrences, opt-in multi-reminders (`At time`, `5m`–`1d` before, `Custom`), Notifee local triggers, and snooze/dismiss actions.
- **FR-PP-06**: Every authenticated user accesses a strictly private **Personal Analytics & Monthly Report** dashboard (`PersonalAnalyticsScreen`, `PersonalMonthlyReportScreen`) featuring date-range presets (`This Week` through `This Year` + `Custom`), KPI cards, interactive Line/Bar trend charts, status donut chart, category & priority horizontal breakdown bars, recurring consistency metrics, interactive calendar activity heatmap, period comparisons, and owner-only CSV exports.
- **FR-PP-07**: **Two Separate Productivity Domains**: Organization analytics (`AdminOrgAnalyticsScreen`, `EmployeeOrgAnalyticsScreen`, `AdminOrgMonthlyReportScreen`) exclusively aggregate organization-assigned tasks (`Task`, `TaskAssignment`, `TaskSubmission`). Personal completion/streak/category data never enters organization reports or Admin dashboards.
- **FR-PP-08**: Automated **Monthly Productivity Emails** are dispatched idempotently after each completed calendar month via `MonthlyReportDelivery` + `NotificationOutbox`: Employee emails contain strictly separated Section A (Organization Performance) and Section B (Private Personal Productivity) with CC suppressed; Admin emails contain Organization Performance only.

---

## 5. Non-Functional Requirements

- **NFR-01 Performance**: Initial dashboard render < 1.5s on warm cache; smooth 60fps list scrolling and bottom-sheet animations on mid-tier Android and iOS devices.
- **NFR-02 Security**: TLS 1.2+ for all API traffic; bcrypt/argon2 password hashing; strict RBAC preventing horizontal or vertical privilege escalation; strict HTTPS URL validation (`http://`/`https://` scheme checks, rejecting `javascript:` or local schemes).
- **NFR-03 Reliability**: Idempotent submission/approval endpoints to prevent duplicate transitions on flaky mobile networks.
- **NFR-04 Accessibility**: Minimum 44x44pt touch targets, WCAG AA contrast ratios on Warm Minimal palette, dynamic font scaling support, and screen-reader labels on all icons/actions.
- **NFR-05 Platform Parity**: Respect iOS (swipe-back, safe areas, native share/browser sheets) and Android (hardware back button, material ripple/feedback, deep linking) conventions.
