# 06 — Task Lifecycle Implementation

## 1. Server-Side State Machine Enforcement

All status transitions are executed inside a **Task Lifecycle Service** using an explicit transition table and **optimistic concurrency control** inside `prisma.$transaction`.

### Allowed Transition Map
```ts
const ALLOWED_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  NOT_STARTED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED:   ['APPROVED', 'REJECTED', 'CANCELLED'],
  REJECTED:    ['SUBMITTED', 'CANCELLED'],
  APPROVED:    [], // Terminal
  CANCELLED:   [], // Terminal
};
```

### Concurrency-Safe Transition Pattern
To prevent race conditions (e.g., Employee submitting at the exact millisecond Admin cancels the task):
1. Inside `prisma.$transaction`:
   - Fetch the current `Task` row (`SELECT ... FOR UPDATE` or conditional `updateMany` with `where: { id, status: expectedStatus }`).
   - Verify actor role (`ADMIN` vs `EMPLOYEE`) and ownership (`task.assigneeId === userId` for Employee).
   - Verify `(currentStatus -> targetStatus)` exists in `ALLOWED_TRANSITIONS`.
   - Execute `updateMany` checking `count === 1`; if `count === 0`, throw `409 INVALID_STATE_TRANSITION` and roll back.
   - Insert `TaskActivity` and `Notification` rows in the **same transaction**.

---

## 2. Calculated `isOverdue` & Employee Filter Semantics

`Overdue` is computed dynamically at query/serialization time:
```ts
const isOverdue =
  task.submissionDeadline.getTime() < Date.now() &&
  ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'].includes(task.status);
```

### Employee `My Tasks` Filter Queries
| Filter | Query Logic (relative to User's local day boundaries converted to UTC) |
| :--- | :--- |
| `today` | Active tasks (`NOT_STARTED`, `IN_PROGRESS`, `REJECTED`) where `submissionDeadline` falls today OR (`startDate <= endOfToday AND submissionDeadline >= startOfToday`). |
| `upcoming` | Active tasks (`NOT_STARTED`, `IN_PROGRESS`, `REJECTED`) where `submissionDeadline > endOfToday`. |
| `previous` | Historical tasks where `status IN ('APPROVED', 'CANCELLED')` OR `status = 'SUBMITTED'`. |
| `overdue` | `status IN ('NOT_STARTED', 'IN_PROGRESS', 'REJECTED') AND submissionDeadline < now()`. |
| `all` | All tasks where `assigneeId = userId`. |

---

## 3. Reassignment, Deadline Changes & Cancellation

1. **Reassignment (`PATCH /admin/tasks/:id/reassign`)**:
   - Allowed only when `status IN ('NOT_STARTED', 'IN_PROGRESS', 'REJECTED')`.
   - Target `assigneeId` must exist, have `role = 'EMPLOYEE'`, and `isActive = true`.
   - If `status` was `IN_PROGRESS` or `REJECTED`, `status` resets to `NOT_STARTED` and `startedAt` is cleared so the new assignee explicitly starts work.
   - Prior `TaskSubmission` and `TaskActivity` records remain intact for auditability.
   - Logs `TASK_REASSIGNED` and notifies both previous and new assignees.
2. **Deadline Change (`PATCH /admin/tasks/:id/deadline`)**:
   - Validates `newDeadline >= task.startDate`.
   - Resets `reminderSentAt = null` and `overdueAlertSentAt = null` so scheduled reminder/overdue jobs evaluate against the new deadline.

---

## 4. Personal Task Recurrence & Occurrence Lifecycle (Phase 2)

Personal tasks stay strictly separate from organization tasks and use **independent occurrences** for recurring schedules:
- **No Parent Reset**: Completing an occurrence transitions `PersonalTaskOccurrence.status` (`PENDING | IN_PROGRESS -> COMPLETED`, recording `completedAt`) and never resets the parent `PersonalTask` or alters future/past occurrences.
- **Skipping & Missing**: Skipping transitions `PENDING | IN_PROGRESS -> SKIPPED`. `isMissed` is derived dynamically when `(dueAt ?? scheduledFor) < now` and `status IN ('PENDING', 'IN_PROGRESS')`.
- **Edit Scopes**: Rescheduling/updating supports `THIS_ONLY` (sets `isCustomized = true` on that occurrence and updates relative reminders), `THIS_AND_FUTURE` (regenerates un-customized future pending occurrences from target forward), and `ENTIRE_SERIES` (updates rule & future pending occurrences while leaving `COMPLETED`, `SKIPPED`, and past history intact).
- **Pause / Stop**: Pausing preserves past history and cancels pending future reminders; stopping recurrence deletes future uncompleted `PENDING` occurrences while retaining historical records (`recurrenceId = NULL`).
   - Logs `DEADLINE_CHANGED` with `{ oldDeadline, newDeadline }`.
3. **Cancellation (`POST /admin/tasks/:id/cancel`)**:
   - Allowed from any non-terminal state. Sets `status = 'CANCELLED'`, `cancelledAt = now()`, `cancellationReason`.
   - Locked from all future Employee actions and excluded from Overdue counts.
