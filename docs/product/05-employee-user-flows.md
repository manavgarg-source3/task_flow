# 05 — Employee User Flows

This document details all core operational flows for the **Employee** role. All flows are designed for fast, single-handed mobile execution with clear feedback and zero ambiguity.

---

## 1. Authentication & First-Time Onboarding

### Flow 1A: Login & Mandatory First-Time Password Change
1. Employee opens TaskFlow → **Splash** checks session token.
2. Unauthenticated → **Login** screen.
3. Employee enters Admin-provided email/username and temporary password → taps **Sign In**.
4. If `mustChangePassword` flag is true (first login):
   - App routes to **Change / Set New Password** screen before entering Home.
   - Employee sets a personal password meeting complexity rules → proceeds to **Home Dashboard**.
5. Otherwise, Employee lands directly on **Home Dashboard**.

### Flow 1B: Forgot & Reset Password
1. On **Login**, Employee taps **Forgot Password?**.
2. Enters registered email → taps **Send Reset Code / Link**.
3. Enters verification code (OTP) or opens deep link → **Reset Password** screen.
4. Sets new password → redirected to **Login** with success banner.

---

## 2. Discovering & Filtering Tasks

1. From **Home Dashboard**, Employee sees:
   - Personal summary counts (Total, Completed, In Progress, Not Started, Awaiting Approval, Overdue)
   - **Action Required** banner if any tasks are `REJECTED` or `Overdue`
   - **Today's Tasks** list
   - **Upcoming Deadlines** list
2. Tapping **My Tasks** tab opens the full task workspace with segmented/chip filters:
   - **Today** | **Upcoming** | **Previous** | **Overdue** | **All Tasks**
3. Employee can also search by title or filter by status/priority via a clean bottom sheet.

---

## 3. Task Execution, Progress & Submission

### Flow 3A: Start Work & Update Progress
1. Employee opens a `NOT_STARTED` task → **Task Details**.
2. Reads Title, Description, Start Date, Deadline, Priority, Instructions, and opens Reference Links.
3. Taps primary button **Start Task**.
4. Status updates to `IN_PROGRESS` (logged in Activity History; Admin notified).
5. While working, Employee taps **Update Progress** (opens **Progress Update** bottom sheet or screen):
   - Optional progress percentage / milestone tag
   - Progress remark (e.g., "Completed initial draft, awaiting site photos")
   - Taps **Post Update** → appended to Activity History & Progress Remarks; Admin notified.

```mermaid
flowchart TD
    A[Task Details: NOT_STARTED] --> B[Read Instructions & Reference Files]
    B --> C[Tap 'Start Task']
    C --> D[Status: IN_PROGRESS]
    D --> E[Tap 'Update Progress']
    E --> F[Enter Remark / Progress Note]
    F --> G[Post Update -> Activity History + Notify Admin]
```

### Flow 3B: Submit Completed Work
1. From `IN_PROGRESS` **Task Details**, Employee taps **Submit Work** → opens **Work Submission** screen.
2. Employee:
   - Adds one or more **Submission URLs** (validated HTTPS links, with optional link labels)
   - Enters **Completion Description** & **Progress Remarks**
3. Employee taps **Submit for Review** → confirmation dialog (if deadline passed, shows subtle "Submitting after deadline" notice without blocking).
4. Status transitions to `SUBMITTED`. Submission version is recorded with timestamp and locked from edits while awaiting Admin review; Admin receives push + email + in-app notification.

---

## 4. Handling Rejection & Resubmission

1. Employee receives notification ("Submission rejected" + feedback preview) or sees the task in **Rejected Tasks** / **Home**.
2. Employee opens **Task Details**:
   - A prominent **Revision Required** callout (Warm Terracotta/Error-tinted surface) displays the Admin's exact feedback and rejection timestamp.
3. Employee can:
   - Post intermediate progress remarks while revising, OR
   - Tap **Revise & Resubmit** → opens **Work Submission** screen showing prior submission context.
4. Employee updates/adds submission URLs, completion description, and revision remarks explaining what changed.
5. Employee taps **Resubmit Work** → creates a new submission version, transitions `REJECTED` → `SUBMITTED`. Admin is notified ("Work resubmitted").

```mermaid
flowchart TD
    A[Notification / Rejected Tasks] --> B[Task Details: REJECTED]
    B --> C[Read Admin Feedback Callout]
    C --> D[Tap 'Revise & Resubmit']
    D --> E[Add Updated Submission URLs + Description & Remarks]
    E --> F[Tap 'Resubmit Work']
    F --> G[New Version Saved -> Status: SUBMITTED -> Notify Admin]
```
