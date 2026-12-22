# TaskFlow — Daily Task List (My Day): Existing Implementation Audit & Gap Analysis

**Audit Date:** 2026-12-21  
**Scope:** Existing TaskFlow backend (`backend/src/modules/tasks/`, `backend/src/modules/personalTasks/`, `backend/src/utils/taskLifecycle.ts`) and mobile frontend (`mobile/src/features/tasks/`, `mobile/src/features/personal/`, `mobile/src/services/`, `mobile/src/app/navigation/`).

---

## 1. Existing Relevant Features & File Paths

### 1.1 Organization-Assigned Tasks (Admin-Directed Workflow)
- **Backend**:
  - `backend/src/modules/tasks/tasks.routes.ts` — `/admin/tasks/*` and `/employee/tasks/*` (`GET /employee/tasks`, `GET /employee/tasks/:id`, `POST /employee/tasks/:id/start`, `POST /employee/tasks/:id/progress`, `POST /employee/tasks/:id/submit`).
  - `backend/src/modules/tasks/tasks.service.ts` & `backend/src/modules/tasks/tasks.schema.ts` — strict workflow where employees submit completion descriptions/links (`SUBMITTED`) and only an `ADMIN` can approve (`APPROVED`) or reject (`REJECTED`).
  - `backend/src/utils/taskLifecycle.ts` — `ALLOWED_TRANSITIONS`: `NOT_STARTED -> IN_PROGRESS | CANCELLED`, `IN_PROGRESS -> SUBMITTED | CANCELLED`, `SUBMITTED -> APPROVED | REJECTED | CANCELLED`, `REJECTED -> SUBMITTED | CANCELLED`, `APPROVED -> []`.
- **Mobile**:
  - `mobile/src/features/tasks/screens/MyTasksScreen.tsx` — employee task list using `TaskCard` with filters `TODAY | UPCOMING | PREVIOUS | OVERDUE | ALL` and navigation to `EmployeeTaskDetailsScreen.tsx`.
  - `mobile/src/utils/taskLifecycle.ts` — client guards `canEmployeeStart`, `canEmployeeUpdateProgress`, `canEmployeeSubmit`.

### 1.2 Personal Productivity Module (Owner-Private Daily/Personal Tasks)
- **Backend**:
  - `backend/src/modules/personalTasks/personalTasks.routes.ts` — `/personal-tasks/*` (`GET /personal-tasks`, `GET /personal-tasks/summary`, `POST /personal-tasks/:id/complete`, `POST /personal-tasks/:id/reopen`, `POST /personal-tasks/:id/start`, `POST /personal-tasks/:id/cancel`, `PATCH /personal-tasks/:id`).
  - `backend/src/modules/personalTasks/personalTasks.service.ts` — owner-scoped (`ownerId === req.auth.userId`), maintains `PersonalTaskStatus` (`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`), `completedAt` timestamp, `PersonalTaskActivity` audit ledger (`TASK_COMPLETED`, `TASK_REOPENED`), `dueDate=YYYY-MM-DD` & `timezoneOffsetMinutes` filtering, and automatic standalone reminder cancellation on completion.
- **Mobile**:
  - `mobile/src/features/personal/screens/PersonalProductivityScreen.tsx` — overview dashboard showing summary counters and previews (`Today's Personal Tasks`, `Upcoming Personal Tasks`, occurrences).
  - `mobile/src/features/personal/screens/PersonalTaskListScreen.tsx` — full card list (`AppCard`) with view/priority/category/dueDate filters; tapping opens `PersonalTaskDetailsScreen.tsx`.
  - `mobile/src/features/personal/components/PersonalProductivityCard.tsx` — dashboard entry card on `EmployeeDashboardScreen.tsx`.
  - `mobile/src/services/personalTasksService.ts`, `mobile/src/services/hooks.ts`, `mobile/src/services/queryKeys.ts`.

---

## 2. Existing Task Status Behavior & Permission Boundaries

1. **Organization Tasks (`Task` / `TaskAssignment`)**:
   - Employees **cannot** mark an organization task as completed (`APPROVED`) or reopen an approved/submitted task via a checkbox. Completion requires submitting work (`POST /employee/tasks/:id/submit` with mandatory `completionDescription`), and approval is `ADMIN`-only (`POST /admin/tasks/:id/approve`).
   - Putting a one-tap completion/reopen checkbox on organization tasks would violate existing workflow integrity and backend authorization rules.
2. **Personal Productivity Tasks (`PersonalTask`)**:
   - Employees (and any authenticated user for their own private workspace) **can** mark tasks completed (`POST /personal-tasks/:id/complete`) and reopen completed tasks (`POST /personal-tasks/:id/reopen`) with full `completedAt` persistence and `PersonalTaskActivity` audit records.
   - Strictly isolated by `ownerId === req.auth.userId`; administrators cannot view or query any employee's personal tasks.

---

## 3. Existing API Endpoints & Response Contracts (Verified)

| Endpoint | Method | Purpose | Response Contract |
|---|---|---|---|
| `/api/v1/personal-tasks` | `GET` | List owner's personal tasks (`view`, `dueDate`, `timezoneOffsetMinutes`, `sortBy`, `sortOrder`, `page`, `limit`) | `{ success: true, data: { tasks: PersonalTaskRecord[] }, meta }` |
| `/api/v1/personal-tasks/summary` | `GET` | Owner's summary counts (`today`, `notStarted`, `inProgress`, `completed`, `overdue`, etc.) | `{ success: true, data: { summary: PersonalTasksSummary } }` |
| `/api/v1/personal-tasks/:id/complete` | `POST` | Mark `NOT_STARTED`/`IN_PROGRESS` personal task `COMPLETED` with `completedAt` and `TASK_COMPLETED` audit | `{ success: true, data: { task: PersonalTaskRecord } }` |
| `/api/v1/personal-tasks/:id/reopen` | `POST` | Reopen `COMPLETED`/`CANCELLED` personal task back to `NOT_STARTED`, clearing `completedAt` + `TASK_REOPENED` audit | `{ success: true, data: { task: PersonalTaskRecord } }` |

No backend schema changes or new API endpoints are required.

---

## 4. Existing Reusable Components & Hooks

- **UI Primitives**: `AppHeader`, `AppText`, `AppCard`, `FilterChips`, `EmptyState`, `ErrorState`, `LoadingState`, `ErrorPopupModal`, `colors`/`radius`/`spacing`/`touchTarget` tokens (`mobile/src/components/`, `mobile/src/theme/`).
- **Personal Task Helpers & Services**: `completePersonalTask`, `reopenPersonalTask`, `listPersonalTasks` (`personalTasksService.ts`), `usePersonalTasks` (`hooks.ts`), `queryKeys.personalTasks` (`queryKeys.ts`), `formatLocalDateYmd`, `formatPersonalDateTime`, `getPersonalPriorityStyle`, `getPersonalStatusStyle` (`personalTaskUi.ts`).
- **Navigation**: `EmployeeNavigator.tsx`, `AdminNavigator.tsx`, `types.ts`, `PersonalProductivityCard.tsx`, `PersonalProductivityScreen.tsx`.

---

## 5. Missing Functionality (Confirmed Gaps)

Neither the Tasks module nor the Personal Productivity module currently provides:
1. A dedicated **My Day** checkbox-based daily task list screen (`MyDayScreen`).
2. A lightweight checkbox row UI (touch-friendly `44x44` checkbox, muted + struck-through completed styling, distinct pending/completed sections).
3. Automatic 4-tier daily sorting:
   1. Overdue pending tasks
   2. Today's (selected date's) pending tasks
   3. Upcoming pending tasks
   4. Completed tasks
   with automatic movement to/from Completed on check/uncheck.
4. Daily date stepper (`Today`, `Previous Day`, `Next Day`) that excludes future tasks from Today's list and handles overdue tasks separately.
5. Daily filter bar (`All`, `Pending`, `Completed`, `Overdue`) and live daily progress bar (`total`, `completed`, `pending`, `completion %`).
6. Optimistic list-level toggle mutation with automatic rollback on API failure.

---

## 6. Duplicate Functionality Risks & Privacy Safeguards

- **Risk 1 — Mixing Organization Tasks & Personal Tasks**: Merging `/employee/tasks` and `/personal-tasks` in one list would violate the strict Personal Productivity privacy boundary and create conflicting completion semantics (`SUBMITTED`/`APPROVED` vs `COMPLETED`). **Decision:** Keep My Day strictly scoped to the user's private `PersonalTask` list, preserving complete separation from organization-assigned task workflows and admin reporting.
- **Risk 2 — Duplicating Personal Task Statuses or APIs**: Creating new backend columns or status enums would duplicate `PersonalTaskStatus` (`COMPLETED`, `NOT_STARTED`, `IN_PROGRESS`) and `completePersonalTask`/`reopenPersonalTask`. **Decision:** Reuse existing `/personal-tasks`, `/personal-tasks/:id/complete`, and `/personal-tasks/:id/reopen` endpoints verbatim.
- **Risk 3 — Overlapping `PersonalTaskListScreen` vs `MyDayScreen`**: `PersonalTaskListScreen` is a multi-filter search/category/recurrence browser using full cards; `MyDayScreen` is specifically a fast, date-stepped checkbox checklist. Keep `PersonalTaskListScreen` intact and add `MyDayScreen` as a complementary entry point inside Personal Productivity.

---

## 7. Recommended Minimal Implementation Plan

1. **Pure Domain Logic (`mobile/src/features/personal/utils/myDayUtils.ts`)**:
   - Date key helpers (`getLocalTodayKey`, `shiftDateKey`, `formatMyDayDateLabel`, `toLocalDateKey`).
   - Date-scoped visibility filter (`selectTasksForMyDayDate`) that keeps future-dated tasks out of Today's list and handles overdue tasks cleanly.
   - Automatic 4-tier comparator (`sortMyDayTasks`): `Overdue pending -> Selected-day pending -> Upcoming pending -> Completed`, ordered by due time within each tier.
   - Filter (`ALL | PENDING | COMPLETED | OVERDUE`) and progress calculation (`total`, `completed`, `pending`, `percentage`).
2. **Optimistic Toggle Hook (`mobile/src/services/hooks.ts`)**:
   - Add `useTogglePersonalTaskCompletionMutation()` calling existing `completePersonalTask(taskId)` / `reopenPersonalTask(taskId)` with optimistic `queryKeys` cache update, snapshot rollback on error, and `['personal']` invalidation on settle.
3. **My Day UI (`mobile/src/features/personal/screens/MyDayScreen.tsx`)**:
   - Clean, native-feeling checkbox list with `44x44` touch-target checkbox, `Today` / `Prev` / `Next` date stepper, `All | Pending | Completed | Overdue` filter chips, live daily progress card, distinct Pending/Completed sections (with muted/strikethrough completed items), inline error recovery, and `+` quick-add shortcut to `PersonalTaskForm`.
4. **Navigation Wiring (`types.ts`, `EmployeeNavigator.tsx`, `AdminNavigator.tsx`, `PersonalProductivityScreen.tsx`, `PersonalProductivityCard.tsx`)**:
   - Register `MyDay` stack route in `EmployeeNavigator` and `AdminNavigator` and link it from `PersonalProductivityScreen` and `PersonalProductivityCard`.
5. **Focused Tests (`mobile/__tests__/myDay.test.tsx`)**:
   - Unit + component tests for ordering, date navigation, filtering, completion/reopen, progress calculations, error rollback, and regression run on Personal Productivity & Tasks.
