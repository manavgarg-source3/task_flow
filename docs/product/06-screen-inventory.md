# 06 — Screen Inventory

Every screen in TaskFlow is documented below with its **Purpose, Layout, Main Components, Primary Action, Secondary Actions, Navigation, Loading State, Empty State, and Error State**, adhering strictly to the **Warm Minimal** design system.

---

## A. Common Screens

### 1. Splash
- **Purpose**: Initialize app state, validate stored JWT/refresh token, and route to Auth or Role-based Home.
- **Layout**: Centered minimal brand lockup on Warm Ivory (`#F5F1E9`) background.
- **Main Components**: TaskFlow wordmark/emblem in Deep Charcoal (`#292A26`) with subtle Terracotta (`#A66B52`) accent mark; subtle activity indicator after 600ms if network check is pending.
- **Primary Action**: Automatic routing (no user tap required).
- **Secondary Actions**: None.
- **Navigation**: → `Login` | `Change Password` (first login) | `Admin Overview` | `Employee Home`.
- **Loading State**: Subtle fade-in of brand mark; no jarring spinner.
- **Empty State**: N/A.
- **Error State**: If network is unreachable during token refresh, falls back gracefully to offline-cached session or prompts retry if session cannot be verified.

### 2. Login
- **Purpose**: Authenticate Admin or Employee using Admin-provisioned credentials.
- **Layout**: Editorial top greeting ("Welcome back" + concise subtitle), generous whitespace, clean stacked form on `#F5F1E9`.
- **Main Components**: Email/Username input, Password input with visibility toggle, Primary CTA button (`Sign In`), `Forgot Password?` text link, subtle footer note ("Accounts are managed by your organization administrator").
- **Primary Action**: `Sign In`.
- **Secondary Actions**: `Forgot Password?`, toggle password visibility.
- **Navigation**: → `Admin Overview` | `Employee Home` | `Change Password` (if `mustChangePassword`) | `Forgot Password`.
- **Loading State**: Button shows inline spinner and disables inputs to prevent double-submit.
- **Empty State**: N/A.
- **Error State**: Inline field errors (invalid email format) or warm error banner (`#B65F52`) for invalid credentials / deactivated account.

### 3. Forgot Password
- **Purpose**: Request a password reset code/link via registered email.
- **Layout**: Single-column form with back header and clear explanatory copy.
- **Main Components**: Email input, `Send Reset Instructions` button.
- **Primary Action**: `Send Reset Instructions`.
- **Secondary Actions**: Back to `Login`.
- **Navigation**: → `Reset Password` (with email prefilled) | back to `Login`.
- **Loading State**: Button loading state.
- **Empty State**: N/A.
- **Error State**: Validation error or generic confirmation message (avoiding account enumeration where security policy requires, or clear network error retry).

### 4. Reset Password
- **Purpose**: Verify reset code/token and set a new password.
- **Layout**: Clean vertical form with password requirements checklist.
- **Main Components**: Reset Code (OTP) input (if not deep-linked), New Password input, Confirm Password input, inline password strength/rules helper, `Update Password` CTA.
- **Primary Action**: `Update Password`.
- **Secondary Actions**: `Resend Code` with cooldown timer.
- **Navigation**: → `Login` with confirmation toast.
- **Loading State**: Button loading state.
- **Empty State**: N/A.
- **Error State**: Expired/invalid code banner; mismatched password inline error.

### 5. Notification Center
- **Purpose**: Unified in-app chronological inbox of alerts (used by Admin via header bell/Profile; Employee also has dedicated `Notifications` tab).
- **Layout**: Clean divided list on `#F5F1E9` with subtle unread dot (`#A66B52`) and grouped date headers (`Today`, `Yesterday`, `Earlier`).
- **Main Components**: Header with `Mark all read` action, notification rows (line icon, concise title, task/actor context, relative timestamp).
- **Primary Action**: Tap notification row → mark read & navigate to target task/submission.
- **Secondary Actions**: `Mark all read`, pull-to-refresh.
- **Navigation**: → `TaskDetails` | `SubmissionReview` | Back.
- **Loading State**: 6 skeleton list rows with subtle shimmer.
- **Empty State**: Calm editorial empty state ("All caught up — no notifications yet").
- **Error State**: Inline retry banner with pull-to-refresh.

### 6. Profile (Shared Structure, Role-Tailored Shortcuts)
- **Purpose**: View personal account details, access role-specific shortcuts, settings, and sign out.
- **Layout**: Editorial header with initials avatar (Soft Sand `#EEE9DF` / Terracotta tint), name, role badge, email, followed by clean grouped list sections separated by `#E5DED2` hairlines.
- **Main Components**: User summary header, quick links (Admin: `Notification Center`, `Settings`; Employee: `Submission History`, `Rejected Tasks`, `Settings`), `Sign Out` destructive-tinted row.
- **Primary Action**: Navigate to Settings / Role shortcuts.
- **Secondary Actions**: `Sign Out` (triggers confirmation dialog).
- **Navigation**: → `Settings` | `NotificationCenter` | `SubmissionHistory` | `RejectedTasks` | `Login` (on logout).
- **Loading State**: Skeleton profile header.
- **Empty State**: N/A.
- **Error State**: Cached profile fallback with retry toast if refresh fails.

### 7. Settings
- **Purpose**: Manage password, notification preferences (Push / Email toggles), and view app version.
- **Layout**: Grouped list rows with native switches and hairline dividers.
- **Main Components**: `Change Password` row (opens modal/screen), `Push Notifications` toggle, `Email Notifications` toggle, `Deadline Reminders` toggle, App Version metadata.
- **Primary Action**: Toggle preference or open `Change Password`.
- **Secondary Actions**: Back.
- **Navigation**: → `Change Password` sheet/screen | Back to `Profile`.
- **Loading State**: Optimistic toggle with subtle sync indicator.
- **Empty State**: N/A.
- **Error State**: Reverts toggle and displays warm error toast if API update fails.

---

## B. Admin Screens

### 8. Admin Dashboard (Overview)
- **Purpose**: Give the Admin an immediate operational pulse—what needs review, what is overdue, and what the team is working on.
- **Layout**: Editorial greeting + date; **Hero Action Strip** for `Awaiting Approval` & `Overdue` (distinctive asymmetric emphasis, NOT identical stat cards); compact **2x3 / horizontal metric ledger** for Total Employees, Total Tasks, Completed, In Progress, Not Started; **Recent Activities** timeline list at the bottom.
- **Main Components**: Header with `+ New Task` & Bell icon; Priority Attention banner/cards (`Submissions Awaiting Approval`, `Overdue Tasks`); Operational Ledger (clean typographic numbers); `Recent Activities` compact feed.
- **Primary Action**: Tap `Awaiting Approval` to review submissions, or tap `+ New Task`.
- **Secondary Actions**: Tap any metric to jump to filtered `TaskList` or `EmployeeList`; tap activity row → `TaskDetails`; pull-to-refresh.
- **Navigation**: → `Tasks` (filtered) | `SubmissionReview` | `TaskDetails` | `CreateTask` | `NotificationCenter`.
- **Loading State**: Editorial skeleton matching the asymmetric layout.
- **Empty State**: Onboarding prompt ("Add your first employee and assign a task to get started").
- **Error State**: Non-blocking top error banner with `Retry` button; preserves last cached counts if available.

### 9. Employee List
- **Purpose**: Browse, search, filter, and onboard employees.
- **Layout**: Search bar + horizontal filter chips (`All`, `Active`, `Deactivated`) above a clean divided list.
- **Main Components**: Header with `+ Add Employee` button, search input, filter chips, employee rows (initials avatar, Name, Role/Title, active task count badge, Active/Deactivated status pill).
- **Primary Action**: Tap employee row → `EmployeeDetails`.
- **Secondary Actions**: `+ Add Employee`, search, filter, pull-to-refresh.
- **Navigation**: → `AddEmployee` | `EmployeeDetails`.
- **Loading State**: Skeleton list rows.
- **Empty State**: "No employees match your filter" or "No employees yet — Add Employee".
- **Error State**: Full/inline retry state.

### 10. Add Employee
- **Purpose**: Create a new Employee account and generate initial credentials.
- **Layout**: Clean scrollable form on `#F5F1E9` with Warm White (`#FFFCF7`) input fields.
- **Main Components**: Full Name, Email, Phone (optional), Job Title/Dept, Password mode toggle (Auto-generate vs. Custom), `Send welcome email` switch, `Create Employee` primary button.
- **Primary Action**: `Create Employee`.
- **Secondary Actions**: Cancel/Back; post-creation **Credentials Ready** bottom sheet (`Copy`, `Share`, `Done`).
- **Navigation**: → `EmployeeList` or `EmployeeDetails` after creation.
- **Loading State**: Button spinner + disabled form.
- **Empty State**: N/A.
- **Error State**: Duplicate email inline error (`#B65F52`), validation messages.

### 11. Employee Details
- **Purpose**: Inspect an employee's profile, status, performance summary, and individual task history.
- **Layout**: Profile header + compact KPI strip (Assigned, Completed, Overdue) + quick actions (`Assign Task`, `Performance`) + segmented/scrolled **Task History** list.
- **Main Components**: Avatar, name, title, email/phone, status badge, `Assign Task` button, `View Performance` link, overflow menu (`Activate/Deactivate`), individual task list.
- **Primary Action**: `Assign Task` (pre-fills this employee in `CreateTask`).
- **Secondary Actions**: `View Performance`, `Activate/Deactivate` (confirmation dialog), tap any task → `TaskDetails`.
- **Navigation**: → `CreateTask` | `EmployeePerformance` | `TaskDetails` | Back to `EmployeeList`.
- **Loading State**: Header + task list skeletons.
- **Empty State**: "No tasks assigned to [Name] yet" with `Assign Task` CTA.
- **Error State**: Retry card.

### 12. Task List (Admin)
- **Purpose**: Full operational view of all tasks across the organization with rich filtering.
- **Layout**: Search bar + quick status/overdue filter chips (`All`, `Awaiting Review`, `Overdue`, `In Progress`, `Not Started`, `Completed`, `Rejected`, `Cancelled`) + `+ Filter` bottom sheet (by Employee, Priority, Date) + vertical list of Task Cards.
- **Main Components**: Header with `+ New Task`, search, filter chips, Task Cards (Title, short description, Assignee name, Deadline + overdue indicator, Priority tag, Status pill).
- **Primary Action**: Tap Task Card → `TaskDetails` (or `SubmissionReview` shortcut if `SUBMITTED`).
- **Secondary Actions**: `+ New Task`, filter/sort, pull-to-refresh.
- **Navigation**: → `CreateTask` | `TaskDetails`.
- **Loading State**: 5 Task Card skeletons.
- **Empty State**: "No tasks match these filters" with `Clear Filters` or `Create Task` CTA.
- **Error State**: Inline retry state.

### 13. Create Task
- **Purpose**: Create and assign a new task to an active employee.
- **Layout**: Structured scrollable form with clear section dividers (Basics, Schedule & Priority, Reference Links & Instructions) and sticky bottom `Assign Task` bar.
- **Main Components**: Title input, Description textarea, Assignee picker (bottom sheet), Start Date & Submission Deadline pickers, Priority selector pills (`Low`, `Medium`, `High`, `Urgent`), **Reference Links** builder (add/remove multiple HTTPS URLs with optional labels like *Figma*, *Drive*, *GitHub*), Additional Instructions textarea.
- **Primary Action**: `Assign Task`.
- **Secondary Actions**: Cancel (with discard-changes confirmation if dirty), add/remove reference links, test/open link.
- **Navigation**: → Back to `Tasks` / `Overview` / `EmployeeDetails` with success toast.
- **Loading State**: Button loading state on submit.
- **Empty State**: N/A.
- **Error State**: Inline validation (e.g., Deadline before Start Date, invalid URL scheme/format, missing required fields).

### 14. Edit Task
- **Purpose**: Modify an existing task's details, schedule, priority, instructions, or reference links.
- **Layout**: Identical structure to `Create Task`, pre-populated with current values and a subtle notice if the task is already `IN_PROGRESS` or `REJECTED`.
- **Main Components**: Editable task fields, existing + new reference links list, `Save Changes` sticky CTA.
- **Primary Action**: `Save Changes`.
- **Secondary Actions**: Discard changes confirmation, add/remove reference links.
- **Navigation**: → Back to `TaskDetails`.
- **Loading State**: Button loading state.
- **Empty State**: N/A.
- **Error State**: Validation errors (including invalid URL format) or conflict notice if task status changed concurrently.

### 15. Task Details (Admin)
- **Purpose**: Complete command center for a single task—inspect details, submitted links, progress remarks, activity history, and execute Admin actions.
- **Layout**: Editorial title & status/priority header, metadata grid (Assignee, Start Date, Deadline, Overdue badge if applicable), **Submission Banner** (if `SUBMITTED` → prominent `Review Submission` CTA), divided sections for Description, Instructions, Reference Links, Submission Versions, Progress Remarks, and Activity History.
- **Main Components**: Status & Priority pills, metadata block, `Review Submission` CTA (when `SUBMITTED`), overflow action sheet (`Edit Task`, `Change Deadline`, `Reassign Task`, `Cancel Task`), clickable Reference Link cards, chronological Activity History.
- **Primary Action**: `Review Submission` (when `SUBMITTED`) or `Edit / Manage Task`.
- **Secondary Actions**: Change Deadline sheet, Reassign Employee sheet, Cancel Task dialog, open reference/submission links in browser or external app.
- **Navigation**: → `SubmissionReview` | `EditTask` | `EmployeeDetails`.
- **Loading State**: Detail page skeleton.
- **Empty State**: Empty remarks/links states ("No reference links attached", "No progress remarks yet").
- **Error State**: Retry view if task fails to load.

### 16. Submission Review
- **Purpose**: Dedicated focus screen for Admin to evaluate an Employee's submitted work (links, description, remarks) and Approve or Reject it.
- **Layout**: Clean two-part review layout: Deliverable Inspection (submission version & timestamp, on-time/late badge, completion description, progress remarks, clickable **Submission Links**) + Sticky Decision Bar at bottom (`Reject` secondary/outlined, `Approve` primary).
- **Main Components**: Task title & deadline context, version selector/history expander, Employee completion description & remarks, **Submission Link cards** (domain/label, URL, tap to open in browser/external app), `Approve` button (opens optional note confirmation sheet), `Reject` button (opens mandatory feedback sheet).
- **Primary Action**: `Approve` or `Reject` submission.
- **Secondary Actions**: Open submitted links externally, view original task instructions in expandable accordion, compare prior submission versions.
- **Navigation**: → Back to `TaskDetails` / `Overview` with confirmation toast.
- **Loading State**: Review skeleton; decision submit spinner.
- **Empty State**: If submission has no URLs (description/remarks only), clearly displays "No external links attached — completion description only".
- **Error State**: Network error toast on submit; keeps feedback text intact so Admin doesn't lose typed feedback; graceful alert if a link fails to open.

### 17. Employee Performance
- **Purpose**: Provide analytical visibility into an individual employee's execution reliability without vanity charts.
- **Layout**: Clean typographic metric grid + breakdown list by status + recent completed/overdue highlights.
- **Main Components**: Completion Rate %, On-Time Submission Rate %, Avg. Revisions per Task, Total Approved, Total Overdue, simple horizontal proportion bars (Warm Minimal palette, no flashy gradients).
- **Primary Action**: Filter timeframe (`30 Days`, `90 Days`, `All Time`).
- **Secondary Actions**: Tap task highlight → `TaskDetails`.
- **Navigation**: → `TaskDetails` | Back to `EmployeeDetails`.
- **Loading State**: Metric skeleton blocks.
- **Empty State**: "Not enough task history yet to calculate performance trends."
- **Error State**: Retry banner.

### 18. Activity History (Admin)
- **Purpose**: Organization-wide chronological audit trail of all task and submission events.
- **Layout**: Grouped timeline (`Today`, `Yesterday`, `Earlier`) with subtle vertical timeline connector line (`#E5DED2`).
- **Main Components**: Filter chips (`All`, `Submissions`, `Starts & Updates`, `Assignments & Edits`), event rows (actor, action verb, task title, timestamp).
- **Primary Action**: Tap any event → `TaskDetails`.
- **Secondary Actions**: Filter by event type, pull-to-refresh.
- **Navigation**: → `TaskDetails`.
- **Loading State**: Timeline skeleton rows.
- **Empty State**: "No activity recorded yet."
- **Error State**: Retry banner.

---

## C. Employee Screens

### 19. Employee Dashboard (Home)
- **Purpose**: Give the Employee a calm, immediate daily briefing: what is due today, what is overdue or rejected, and upcoming deadlines.
- **Layout**: Warm editorial greeting ("Good morning, Marcus"), **Attention Strip** (only shown if `REJECTED` or `Overdue` tasks > 0), compact **Personal Summary Strip** (Total, Completed, In Progress, Not Started, Awaiting Approval, Overdue), **Today's Tasks** section, **Upcoming Deadlines** section.
- **Main Components**: Greeting header, Action Required alert (if any), compact KPI row/grid, Today's Task cards, Upcoming Deadline rows.
- **Primary Action**: Tap a task → `TaskDetails`.
- **Secondary Actions**: Tap `See all` → `MyTasks` with corresponding filter; pull-to-refresh.
- **Navigation**: → `TaskDetails` | `MyTasks` (filtered) | `RejectedTasks`.
- **Loading State**: Greeting + card skeletons.
- **Empty State**: "You have no tasks due today — enjoy the breathing room" + link to `All Tasks`.
- **Error State**: Retry banner preserving cached tasks if available.

### 20. My Tasks
- **Purpose**: Primary task workspace with time-based and status-based filtering.
- **Layout**: Search bar + horizontal filter tabs (`Today`, `Upcoming`, `Previous`, `Overdue`, `All Tasks`) + optional priority/status filter sheet + scrollable Task Card list.
- **Main Components**: Segmented filter bar, search input, Task Cards (Title, short description, Deadline, Priority tag, Status pill, Overdue indicator).
- **Primary Action**: Tap Task Card → `TaskDetails`.
- **Secondary Actions**: Switch filter tabs, search, pull-to-refresh.
- **Navigation**: → `TaskDetails`.
- **Loading State**: Task Card skeletons.
- **Empty State**: Context-aware empty state per tab (e.g., "No overdue tasks — you're on track!").
- **Error State**: Inline retry state.

### 21. Task Details (Employee)
- **Purpose**: Single source of truth for executing a task—instructions, reference links, progress remarks, submission versions, feedback, and actions.
- **Layout**: Editorial header with Status & Priority pills, metadata grid (Assigned date, Start date, Deadline), **Admin Feedback Banner** (if `REJECTED`), Description, Instructions, **Reference Links**, Progress Remarks, Submission Area (latest version + links), Activity History, and **Sticky Bottom Action Bar** tailored to current status.
- **Main Components**:
  - Status-driven Primary CTA:
    - `NOT_STARTED` → `Start Task`
    - `IN_PROGRESS` → `Submit Work` (primary) + `Update Progress` (secondary)
    - `SUBMITTED` → Locked state ("Awaiting Admin Review")
    - `REJECTED` → `Revise & Resubmit` (primary) + `Update Progress` (secondary)
    - `APPROVED` → Completed state ("Approved" + Admin closing note)
  - Reference Links list (tap to open in in-app browser or external app)
  - Activity History & Remarks feed
- **Primary Action**: Contextual status transition (`Start Task` / `Submit Work` / `Revise & Resubmit`).
- **Secondary Actions**: `Update Progress`, open reference links, view submission version history.
- **Navigation**: → `ProgressUpdate` | `WorkSubmission` | Back.
- **Loading State**: Detail skeleton.
- **Empty State**: "No progress remarks added yet."
- **Error State**: Retry screen.

### 22. Progress Update
- **Purpose**: Allow Employee to log a progress update / remark while working on an `IN_PROGRESS` or `REJECTED` task.
- **Layout**: Clean modal screen or tall bottom sheet (`#FFFCF7`) with task title context, optional progress percentage/milestone selector, and remark textarea.
- **Main Components**: Optional progress slider/chips (`25%`, `50%`, `75%`, `90%`), Remark textarea (required), `Post Update` CTA.
- **Primary Action**: `Post Update`.
- **Secondary Actions**: Cancel/Dismiss.
- **Navigation**: → Returns to `TaskDetails` with updated Activity History.
- **Loading State**: Button spinner.
- **Empty State**: N/A.
- **Error State**: Inline validation if remark is empty; network retry toast.

### 23. Work Submission
- **Purpose**: Provide submission URLs, completion description, and progress remarks to submit (or resubmit) completed work for Admin review.
- **Layout**: Structured form with Rejection Feedback reference card (if resubmitting), **Submission Links** builder (repeatable URL + optional label rows with `+ Add Another Link`), **Completion Description** textarea, **Progress Remarks** textarea, and sticky `Submit Work` button.
- **Main Components**: URL input rows with inline HTTPS validation & remove button, `+ Add Another Link` action, Completion Description input, Progress Remarks input, Late-submission notice (if past deadline), `Submit for Review` / `Resubmit Work` CTA.
- **Primary Action**: `Submit for Review` / `Resubmit Work`.
- **Secondary Actions**: Add/remove submission links, test/open link, cancel with unsaved-draft warning.
- **Navigation**: → Confirmation dialog → `TaskDetails` (status `SUBMITTED`).
- **Loading State**: Submit button spinner.
- **Empty State**: "Add one or more deliverable links (Drive, GitHub, Figma, Docs) and describe your completed work."
- **Error State**: Inline URL validation error (must be valid `https://` or `http://` URL); requires at least one submission link or completion description.

### 24. Submission History
- **Purpose**: Chronological record of all submissions made by the Employee and their outcomes (`SUBMITTED`, `APPROVED`, `REJECTED`).
- **Layout**: Clean divided list grouped by month or status, accessible from Employee `Profile`.
- **Main Components**: Filter chips (`All`, `Approved`, `Rejected`, `Pending`), submission rows (Task title, submission date, revision number, outcome pill, feedback snippet).
- **Primary Action**: Tap row → `TaskDetails`.
- **Secondary Actions**: Filter, pull-to-refresh.
- **Navigation**: → `TaskDetails` | Back to `Profile`.
- **Loading State**: List skeletons.
- **Empty State**: "No submissions yet — completed work you submit will appear here."
- **Error State**: Retry banner.

### 25. Rejected Tasks
- **Purpose**: Dedicated focus queue of tasks requiring revision (`REJECTED`) so nothing slips through the cracks.
- **Layout**: Focused list with each card highlighting the Admin's rejection feedback snippet and deadline.
- **Main Components**: Task cards with prominent `Rejected` status pill, Admin feedback preview, `Revise & Resubmit` quick tap.
- **Primary Action**: Tap card → `TaskDetails` (or directly into `WorkSubmission`).
- **Secondary Actions**: Pull-to-refresh.
- **Navigation**: → `TaskDetails` | Back to `Home` / `Profile`.
- **Loading State**: Card skeletons.
- **Empty State**: "No rejected tasks — all your submissions are in good standing."
- **Error State**: Retry banner.

### 26. Notifications (Employee Tab)
- **Purpose**: Dedicated bottom-tab inbox for all Employee alerts (task assigned, deadline approaching, updated, approved, rejected, feedback).
- **Layout**: Same clean Warm Minimal grouped list as `Notification Center`, hosted directly in the Employee bottom tab bar with unread badge.
- **Main Components**: `Mark all read` header action, unread dot indicators, notification rows.
- **Primary Action**: Tap notification → `TaskDetails`.
- **Secondary Actions**: `Mark all read`, pull-to-refresh.
- **Navigation**: → `TaskDetails`.
- **Loading State**: Skeleton rows.
- **Empty State**: "No notifications yet."
- **Error State**: Retry banner.
