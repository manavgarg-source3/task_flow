# TaskFlow — Task Assignment, Scheduling & Employee Workflow Improvements

## 1. Database Changes
- Added `AssignmentRole` (`LEAD`, `MEMBER`) and `TaskAssignment` model in [schema.prisma](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/schema.prisma) with `@@unique([taskId, employeeId])` and indexes on `[employeeId, status, isActive]` and `[taskId, assignmentRole]`.
- Added optional `assignmentId` on `TaskSubmission` and updated unique constraint to `@@unique([taskId, submittedById, version])` so every assigned employee maintains independent immutable submission versions.
- Applied safe migration [migration.sql](file:///c:/Users/Central%20library/Desktop/Task_manager/backend/prisma/migrations/20261127100600_task_assignments/migration.sql) with backfill for existing `Task` and `TaskSubmission` records on both `taskflow_dev` and `taskflow_test`.

## 2. API Changes
- `POST /api/v1/admin/tasks`: Accepts `assigneeIds: string[]` + optional `teamLeadId?: string | null` (backward compatible with `assigneeId`), validates active employees, prevents duplicates, and creates `TaskAssignment` rows.
- `POST /api/v1/admin/tasks/:id/assignments`: Allows Admin to add/remove members (when no submissions exist) and assign/change the optional Team Lead.
- `POST /api/v1/admin/tasks/:id/approve` & `POST /api/v1/admin/tasks/:id/reject`: Support optional `{ assignmentId, submissionId }` for individual employee submission review; parent task becomes `APPROVED` only when all active assignments are `APPROVED`.
- `POST /api/v1/employee/tasks/:id/start`, `/progress`, `/submit`: Operate on the authenticated employee's `TaskAssignment` with atomic conditional updates and return authoritative assignment state.

## 3. UI Changes
- Replaced manual date/time text inputs in [AdminTaskFormScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/tasks/screens/AdminTaskFormScreen.tsx) with native `@react-native-community/datetimepicker` selectors (`Start` date/time and `Deadline` date/time + Clear button) and added multi-employee selection chips with optional Team Lead star toggle.
- Updated [AdminTaskDetailsScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/tasks/screens/AdminTaskDetailsScreen.tsx) to display Team Overview and per-member status/progress.
- Updated [EmployeeTaskDetailsScreen.tsx](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/tasks/screens/EmployeeTaskDetailsScreen.tsx) and [taskLifecycle.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/utils/taskLifecycle.ts) so `Start Task` updates the assignment immediately to `Continue Task` (`IN_PROGRESS`).

## 4. Multi-Employee Assignment & Team Lead Permissions
- Each assigned employee has independent `status`, `progressPercent`, `startedAt`, `lastSubmittedAt`, and `approvedAt`.
- Team Leads (`LEAD`) coordinate and see team participation, but cannot approve submissions or modify another employee's progress; only Admins review submissions, and confidential submissions remain private per employee.

## 5. Notification Changes
- `createAdminTask` notifies every assigned employee individually (with leadership responsibility messaging for the Team Lead).
- `changeAdminTaskDeadline` notifies all active assigned employees.
- `submitEmployeeWork` notifies Admins only; `approveTaskSubmission` / `rejectTaskSubmission` notify only the submitting employee.
