# 04 — Admin User Flows

This document details all core operational flows for the **Admin** role. Every flow adheres to the Warm Minimal interaction patterns (bottom sheets for selections/actions, confirmation dialogs for destructive or irreversible steps, and immediate feedback).

---

## 1. Employee Onboarding & Account Management

### Flow 1A: Create Employee & Generate Initial Credentials
1. Admin navigates to **Employees** tab → taps **+ Add Employee** (primary header action).
2. Admin enters:
   - Full Name (required)
   - Email Address (required, unique)
   - Phone Number (optional)
   - Job Title / Department (optional)
3. System generates a secure temporary password (or Admin toggles "Set custom temporary password").
4. Admin taps **Create Employee**.
5. System displays a **Credentials Ready** bottom sheet / modal showing Email + Temporary Password with **Copy Credentials**, **Share**, and optional **Send Welcome Email** toggle.
6. New Employee appears in the Employee List with `Active` status.

```mermaid
flowchart LR
    A[Employees Tab] --> B[Tap '+ Add Employee']
    B --> C[Fill Profile Details]
    C --> D[Auto-generate / Set Temp Password]
    D --> E[Tap 'Create Employee']
    E --> F{Validation OK?}
    F -- No --> C
    F -- Yes --> G[Credentials Ready Sheet]
    G --> H[Copy / Share / Email Credentials]
    H --> I[Return to Employee List]
```

### Flow 1B: Activate / Deactivate Employee
1. Admin opens **Employee Details** from the Employee List.
2. Admin taps the overflow menu (`...`) or status toggle → selects **Deactivate Employee** (or **Activate Employee**).
3. Confirmation dialog appears explaining consequences:
   - Deactivating blocks login, revokes active sessions, and prevents new task assignments.
   - Existing assigned tasks remain visible to Admin for reassignment or cancellation.
4. Admin confirms → Employee status updates immediately and is logged.

---

## 2. Task Creation, Editing & Lifecycle Management

### Flow 2A: Create & Assign Task
1. Admin taps **+ New Task** (available from Overview quick action, Tasks tab, or Employee Details where the Employee is pre-selected).
2. Admin fills:
   - Title & Description
   - Assignee (searchable bottom sheet of **Active** employees only)
   - Start Date & Submission Deadline (native/custom warm date-time picker)
   - Priority (`Low`, `Medium`, `High`, `Urgent`)
   - Reference Links (optional; multiple HTTPS URLs with optional labels, e.g., Google Drive, GitHub, Figma, Docs)
   - Additional Instructions
3. Admin taps **Assign Task**.
4. Task is created with status `NOT_STARTED`, Activity History logs `TASK_CREATED` / `TASK_ASSIGNED`, and Push + Email + In-App notifications are dispatched to the Employee.

### Flow 2B: Edit Task, Change Deadline, Reassign, or Cancel
From **Task Details** (Admin view):
- **Edit Task**: Opens Edit Task screen pre-populated with current values. Saving logs field-level changes in Activity History and notifies the Employee. (Reference links can also be added/removed.)
- **Change Deadline**: Quick bottom sheet from Task Details or full Edit Task. Requires new deadline >= Start Date; logs old → new deadline and notifies Employee.
- **Reassign Task**: Opens active-employee picker bottom sheet. Confirming transfers ownership, logs `TASK_REASSIGNED` (from Employee A to Employee B), and notifies both Employees. *(Blocked if task is `APPROVED` or `CANCELLED`.)*
- **Cancel Task**: Overflow menu → **Cancel Task** → confirmation dialog with optional cancellation reason. Transitions task to cancelled state (locked, excluded from overdue counts) and notifies Employee.

```mermaid
flowchart TD
    A[Task Details - Admin] --> B{Select Action}
    B -- Edit --> C[Edit Task Screen]
    C --> D[Save Changes -> Log Diff & Notify Employee]
    B -- Change Deadline --> E[Deadline Picker Sheet]
    E --> D
    B -- Reassign --> F[Active Employee Sheet]
    F --> G[Confirm -> Transfer & Notify Both Employees]
    B -- Cancel --> H[Cancel Confirmation Dialog + Reason]
    H --> I[Lock Task & Notify Employee]
```

---

## 3. Submission Review Flow (Approve / Reject)

1. Admin receives notification ("Work submitted") or taps **Awaiting Approval** on Overview / Tasks filter.
2. Admin opens **Task Details** → taps **Review Submission** (opens **Submission Review** screen).
3. Admin inspects:
   - Task summary & original deadline (with "Submitted on time" or "Submitted late by X" indicator)
   - Submission version number & timestamp
   - Employee's completion description & progress remarks
   - Submitted URLs (tap to open in in-app browser or external app like Drive/GitHub/Figma)
4. Admin chooses:
   - **Approve**: Optional closing note → confirmation → status becomes `APPROVED`. Task is marked complete; Employee receives approval notification.
   - **Reject**: **Mandatory feedback** text field explaining what must be revised → status becomes `REJECTED`. Employee receives rejection notification with feedback preview.

```mermaid
flowchart TD
    A[Overview: Awaiting Approval / Notification] --> B[Task Details]
    B --> C[Submission Review Screen]
    C --> D[Inspect Deliverables & Employee Remarks]
    D --> E{Decision}
    E -- Approve --> F[Optional Note -> Confirm Approve]
    F --> G[Status: APPROVED -> Notify Employee]
    E -- Reject --> H[Enter Mandatory Feedback]
    H --> I[Confirm Reject]
    I --> J[Status: REJECTED -> Notify Employee]
```
