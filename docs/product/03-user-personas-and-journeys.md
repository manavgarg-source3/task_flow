# 03 — User Personas & Core Journeys

## 1. User Personas

### Persona 1: The Operations Admin ("Elena", Operations Manager)
- **Context**: Manages a team of 12–30 field coordinators, designers, or operations specialists. Frequently away from her desk, checking progress between meetings or on-site visits.
- **Goals**:
  - Delegate tasks with crystal-clear instructions and reference files in under 60 seconds.
  - Spot bottlenecks early (tasks not started, approaching deadlines, overdue items).
  - Review submitted deliverables quickly and give actionable feedback when revisions are needed.
- **Pain Points**:
  - Chasing people on messaging apps for status updates.
  - Having to ask "Did you see the file I sent?" or "Where is the final version?"
  - Dashboards overloaded with meaningless vanity charts.
- **How TaskFlow Helps**: Gives Elena a calm, scannable Overview of what is awaiting approval, what is overdue, and what her team is actively doing—plus one-tap drill-down into submissions.

### Persona 2: The Execution Employee ("Marcus", Project Specialist)
- **Context**: Works across multiple concurrent deliverables with varying deadlines. Checks his phone at the start of the workday, during execution, and when wrapping up deliverables.
- **Goals**:
  - Know immediately what is due **today**, what is **overdue**, and what needs **revision**.
  - Read all instructions and reference files in one place without hunting through emails.
  - Signal progress cleanly and submit work with confidence that it was received.
- **Pain Points**:
  - Ambiguous priorities and shifting deadlines without notice.
  - Not knowing why work was rejected or whether a manager saw his submission.
- **How TaskFlow Helps**: Gives Marcus a focused Home screen with Today's Tasks, Upcoming Deadlines, and explicit feedback threads on every task.

---

## 2. End-to-End User Journeys

### 2.1 Admin End-to-End Journey
**Flow**: `Login → Dashboard → Employees → Select Employee → Create Task → Assign Task → Monitor Progress → Review Submission → Approve / Reject`

```mermaid
flowchart TD
    A[Splash Screen] --> B[Login with Admin Credentials]
    B --> C[Admin Dashboard / Overview]
    C --> D[Navigate to Employees Tab]
    D --> E[Search / Select Employee]
    E --> F[Employee Details]
    F --> G[Tap 'Assign Task']
    G --> H[Create Task Form: Title, Desc, Dates, Priority, Reference Links]
    H --> I[Submit & Assign Task - Status: NOT_STARTED]
    I --> J[Monitor Progress via Dashboard / Activity / Tasks]
    J --> K{Employee Submits Work?}
    K -- Progress Update --> J
    K -- Status: SUBMITTED --> L[Open Submission Review]
    L --> M{Review Decision}
    M -- Approve --> N[Status: APPROVED + Optional Note]
    M -- Reject --> O[Status: REJECTED + Mandatory Feedback]
    O --> P[Employee Revises & Resubmits]
    P --> L
    N --> Q[Task Completed & Archived in History]
```

### 2.2 Employee End-to-End Journey
**Flow**: `Login → Dashboard → View Tasks → Open Task → Read Instructions → Start Work → Update Progress → Submit Work → Await Approval → View Result`

```mermaid
flowchart TD
    A[Splash Screen] --> B[Login with Admin-Provided Credentials]
    B --> B1{First Login?}
    B1 -- Yes --> B2[Mandatory Password Change]
    B2 --> C[Employee Home Dashboard]
    B1 -- No --> C
    C --> D[View Today's / Upcoming / My Tasks]
    D --> E[Open Task Details]
    E --> F[Read Description, Instructions & Reference Links]
    F --> G[Tap 'Start Task' - Status: IN_PROGRESS]
    G --> H[Work on Deliverable]
    H --> I[Update Progress & Add Remarks]
    I --> J[Add Submission URLs & Completion Desc -> Submit Work]
    J --> K[Status: SUBMITTED - Await Admin Approval]
    K --> L{Admin Review Result}
    L -- Approved --> M[Notification + Status: APPROVED]
    L -- Rejected --> N[Notification + Status: REJECTED + View Feedback]
    N --> O[Revise Work, Update Links / Remarks & Resubmit]
    O --> K
```

---

## 3. Journey Moments of Truth

| Moment | Role | What Makes It Feel Premium |
| :--- | :--- | :--- |
| **First Login** | Employee | Seamless transition from Admin-shared credentials to setting a personal password, landing directly on a clear, uncrowded Home screen. |
| **Task Creation** | Admin | Smart defaults (Start Date = today, Priority = Medium), inline validation, and smooth bottom-sheet employee/priority pickers. |
| **Starting Work** | Employee | One decisive "Start Task" action with subtle haptic/visual confirmation and immediate status badge update. |
| **Submission Review** | Admin | Side-by-side visibility of original instructions, Employee's remarks, and attached deliverables—without leaving the review context. |
| **Rejection & Revision** | Both | Constructive, structured feedback card pinned at the top of Task Details so the Employee knows exactly what to fix before resubmitting. |
