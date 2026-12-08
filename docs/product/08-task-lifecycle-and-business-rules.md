# 08 — Task Lifecycle & Business Rules

## 1. Core Task Statuses

TaskFlow enforces **five primary lifecycle statuses** (plus a terminal administrative `CANCELLED` state for Admin task cancellation):

| Status | Meaning | Who Can Trigger |
| :--- | :--- | :--- |
| `NOT_STARTED` | Task is assigned to an Employee; work has not begun. | System (on Admin task creation) |
| `IN_PROGRESS` | Employee has acknowledged and started working on the task. | Employee |
| `SUBMITTED` | Employee has submitted deliverables for Admin review. | Employee |
| `APPROVED` | Admin has reviewed and accepted the submission. Terminal success state. | Admin |
| `REJECTED` | Admin has reviewed and rejected the submission with mandatory feedback; awaits Employee revision. | Admin |
| `CANCELLED` *(Admin-only administrative state)* | Admin cancelled the task; locked from further execution and excluded from overdue metrics. | Admin |

### Overdue Condition (Calculated, Not a Status)
**Rule**: `Overdue` is **never** stored as a task status. It is a **calculated boolean condition**:
```
isOverdue = (now > submissionDeadline) AND (status IN [NOT_STARTED, IN_PROGRESS, REJECTED])
```
- **Why**: A task that is `SUBMITTED` before or after the deadline is awaiting Admin review, not awaiting Employee action (though we record `isLateSubmission` if submitted after `submissionDeadline`). `APPROVED` and `CANCELLED` tasks are never overdue.
- **Visual Treatment**: Displayed as a restrained Warning/Error metadata badge (`Overdue by 2d`) alongside the task's actual lifecycle status (`In Progress`, `Not Started`, or `Rejected`).

---

## 2. State Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> NOT_STARTED : Admin assigns task

    NOT_STARTED --> IN_PROGRESS : Employee taps "Start Task"
    NOT_STARTED --> CANCELLED : Admin cancels task

    IN_PROGRESS --> SUBMITTED : Employee submits work
    IN_PROGRESS --> CANCELLED : Admin cancels task

    SUBMITTED --> APPROVED : Admin approves submission
    SUBMITTED --> REJECTED : Admin rejects (mandatory feedback)
    SUBMITTED --> CANCELLED : Admin cancels task

    REJECTED --> SUBMITTED : Employee revises & resubmits
    REJECTED --> CANCELLED : Admin cancels task

    APPROVED --> [*]
    CANCELLED --> [*]
```

---

## 3. Complete Transition & Permission Matrix

| From | To | Allowed Role | Preconditions / Business Rules | Side Effects |
| :--- | :--- | :--- | :--- | :--- |
| *(New)* | `NOT_STARTED` | **Admin** | Assignee must be `Active`; `deadline >= startDate`. | Logs `TASK_CREATED` & `TASK_ASSIGNED`; notifies Employee. |
| `NOT_STARTED` | `IN_PROGRESS` | **Employee** (Assignee only) | Employee must be `Active`; task not cancelled. | Logs `TASK_STARTED`; notifies Admin. |
| `IN_PROGRESS` | `SUBMITTED` | **Employee** (Assignee only) | At least 1 valid submission URL OR non-empty completion description. | Creates immutable submission version (`v1`); sets `submittedAt`; calculates `isLateSubmission`; logs `WORK_SUBMITTED`; notifies Admin. |
| `SUBMITTED` | `APPROVED` | **Admin** | Task is `SUBMITTED`. Optional closing note. | Sets `approvedAt`; locks task; logs `SUBMISSION_APPROVED`; notifies Employee. |
| `SUBMITTED` | `REJECTED` | **Admin** | Task is `SUBMITTED`. **Feedback text is mandatory** (min length enforced, e.g., 5 chars). | Records feedback on submission version; increments `revisionCount`; logs `SUBMISSION_REJECTED`; notifies Employee with feedback. |
| `REJECTED` | `SUBMITTED` | **Employee** (Assignee only) | At least 1 valid submission URL OR updated completion description/remark. | Creates new submission version (`v2`, `v3`...); preserves prior versions & feedback; logs `WORK_RESUBMITTED`; notifies Admin. |
| `NOT_STARTED` / `IN_PROGRESS` / `SUBMITTED` / `REJECTED` | `CANCELLED` | **Admin** | Confirmation required; optional cancellation reason. | Locks task; clears from active overdue counts; logs `TASK_CANCELLED`; notifies Employee. |

### Disallowed Transitions (Enforced by API)
- Employee **cannot** jump directly from `NOT_STARTED` → `SUBMITTED` (must start work first, ensuring `IN_PROGRESS` tracking).
- Employee **cannot** edit or withdraw a submission once `SUBMITTED` (must await Admin review).
- Admin **cannot** approve or reject a task that is `NOT_STARTED` or `IN_PROGRESS`.
- No user can reopen an `APPROVED` or `CANCELLED` task in MVP (Admin must create a new task if follow-up work is needed).

---

## 4. Non-Transition Actions & Rules

1. **Progress Updates (`IN_PROGRESS` or `REJECTED`)**:
   - Employee may post progress remarks (and optional % completion) without changing status.
   - Logs `PROGRESS_UPDATED` in Activity History and notifies Admin.
2. **Edit Task / Change Deadline (Admin)**:
   - Allowed while status is `NOT_STARTED`, `IN_PROGRESS`, or `REJECTED` (and `SUBMITTED` for deadline/instructions if needed, though title/description edits on `SUBMITTED` show an audit warning).
   - Blocked on `APPROVED` and `CANCELLED`.
   - Logs exact changed fields (`DEADLINE_CHANGED`, `TASK_UPDATED`) and notifies Employee.
3. **Reassign Task (Admin)**:
   - Allowed on `NOT_STARTED`, `IN_PROGRESS`, `REJECTED`.
   - New assignee must be `Active`.
   - **Rule**: If an `IN_PROGRESS` or `REJECTED` task is reassigned to a new Employee, status resets to `NOT_STARTED` (so the new assignee explicitly starts work) while preserving full prior Activity History.
   - Logs `TASK_REASSIGNED` and notifies both previous and new Employees.

---

## 5. Activity History Event Catalog

Every task maintains an immutable, chronological Activity History recording:
- `TASK_CREATED` (Admin, assignee, deadline, priority)
- `TASK_UPDATED` (Admin, fields modified)
- `DEADLINE_CHANGED` (Admin, old deadline → new deadline)
- `TASK_REASSIGNED` (Admin, old assignee → new assignee)
- `TASK_CANCELLED` (Admin, optional reason)
- `TASK_STARTED` (Employee, timestamp)
- `PROGRESS_UPDATED` (Employee, remark + optional progress %)
- `WORK_SUBMITTED` (Employee, version #, link count, completion description, on-time/late flag)
- `SUBMISSION_APPROVED` (Admin, version #, optional closing note)
- `SUBMISSION_REJECTED` (Admin, version #, mandatory feedback)
- `WORK_RESUBMITTED` (Employee, new version #, link count, revision remark)
