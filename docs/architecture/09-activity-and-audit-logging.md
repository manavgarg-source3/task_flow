# 09 — Activity Logging & Audit Architecture

## 1. Append-Only Audit Model

Every meaningful action on a task is recorded in `TaskActivity` as an **immutable, append-only event**. There are no `UPDATE` or `DELETE` endpoints for `TaskActivity`.

### Integrity Rules
- `actorId` is **always** derived from `req.auth.userId` (never from request body).
- Every `TaskActivity` row is created inside the **same `prisma.$transaction`** as the state mutation it describes.
- `summary` provides a human-readable Warm Minimal timeline string (e.g., *"Marcus Vance submitted v1 for review"*), while `metadata` (`JSONB`) stores structured diff/context for programmatic rendering.

---

## 2. Structured `metadata` Schemas by `ActivityType`

| `ActivityType` | Structured `metadata` Payload |
| :--- | :--- |
| `TASK_CREATED` | `{ assigneeId, assigneeName, priority, submissionDeadline }` |
| `TASK_UPDATED` | `{ changedFields: ["title", "instructions", "referenceLinks"] }` |
| `DEADLINE_CHANGED` | `{ oldDeadline, newDeadline }` |
| `TASK_REASSIGNED` | `{ fromAssigneeId, fromName, toAssigneeId, toName, statusResetToNotStarted: boolean }` |
| `TASK_CANCELLED` | `{ previousStatus, reason }` |
| `TASK_STARTED` | `{ startedAt }` |
| `PROGRESS_UPDATED` | `{ remark, progressPercent }` |
| `WORK_SUBMITTED` | `{ submissionId, version: 1, linkCount, isLateSubmission }` |
| `SUBMISSION_APPROVED` | `{ submissionId, version, closingNote }` |
| `SUBMISSION_REJECTED` | `{ submissionId, version, feedback }` |
| `WORK_RESUBMITTED` | `{ submissionId, version, linkCount, isLateSubmission }` |

---

## 3. Query & Feed Architecture

1. **Task-Level Timeline (`GET /admin/tasks/:id` & `/employee/tasks/:id`)**:
   - Uses index `TaskActivity(taskId, createdAt DESC)` to render the chronological history on `TaskDetails`.
2. **Organization-Wide Activity Feed (`GET /admin/activity` & `/admin/dashboard`)**:
   - Uses index `TaskActivity(createdAt DESC)` with cursor/page pagination and optional `type` filter (`SUBMISSIONS`, `PROGRESS`, `ASSIGNMENTS`).
   - Joins `actor` (`fullName`, `role`) and `task` (`title`, `status`) so Admin can tap any row to open `TaskDetails`.
