# Personal Productivity Module — Phase 1 Implementation Plan

## 1. Existing Architecture Audit Findings

- **Backend**: Express + TypeScript (`backend/src/routes/index.ts`), Zod request validation (`validateBody`), Pino logging, Prisma ORM against PostgreSQL 15 (`localhost:5433`), JWT auth middleware (`createAuthenticateJwt`, `requirePasswordChanged`, `requireRole`).
  - Existing organization models (`Task`, `TaskAssignment`, `TaskSubmission`, `TaskActivity`) use organization `TaskStatus` (`NOT_STARTED`, `IN_PROGRESS`, `SUBMITTED`, `APPROVED`, `REJECTED`, `CANCELLED`) and `TaskPriority` (`LOW`, `MEDIUM`, `HIGH`, `URGENT`) and feed Admin dashboards and organization activity feeds.
  - Because `Admin` users can query `/admin/tasks`, `/admin/employees/:id/performance`, and `/admin/activity`, personal productivity records **must** live in isolated tables (`PersonalTask`, `PersonalTaskCategory`, `PersonalTaskActivity`) rather than reusing `Task` or `TaskActivity`.
- **Mobile**: React Native 0.88 CLI (`mobile/src/`), React Navigation (native stack + bottom tabs), Redux Toolkit (`auth`, `workspace`), TanStack React Query (`queryClient`, `queryKeys.ts`, `hooks.ts`), Axios (`apiClient.ts` with Keychain-backed refresh rotation), Warm Minimal palette (`#F5F1E9`, `#EEE9DF`, `#FFFCF7`, `#292A26`, `#77766E`, `#A66B52`, `#75816B`, `#E5DED2`), Plus Jakarta Sans typography, `@react-native-community/datetimepicker`, and `lucide-react-native` icons.
  - **Admin Tabs**: `Overview`, `Tasks`, `Employees`, `Activity`, `Profile` (`AdminNavigator.tsx`).
  - **Employee Tabs**: `Home`, `MyTasks`, `Notifications`, `Profile` (`EmployeeNavigator.tsx`).
  - Both Admin and Employee dashboards are completely independent of personal productivity today, and both need access to **My Productivity** without reordering or disrupting existing bottom tabs.
- **Reusable Components & Utilities**: `AppHeader`, `AppCard`, `AppButton`, `AppInput`, `AppText`, `ConfirmModal`, `EmptyState`, `ErrorState`, `FilterChips`, `LoadingState`, `SearchInput`, `@react-native-community/datetimepicker` pattern from `AdminTaskFormScreen.tsx`, `queryKeys.ts`, and `apiClient.ts`.

---

## 2. Proposed Database Design

Add completely separate models & enums to `backend/prisma/schema.prisma` (zero destructive edits to `Task`, `TaskAssignment`, `TaskSubmission`, or `TaskActivity`):

- **`PersonalTaskStatus` enum**: `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED` (no `APPROVED` or `REJECTED`; derived `isOverdue` computed dynamically when `status IN ('NOT_STARTED', 'IN_PROGRESS') && dueAt < now`).
- **`PersonalTaskPriority` enum**: `URGENT`, `HIGH`, `NORMAL`, `LOW`.
- **`PersonalTaskActivityType` enum**: `TASK_CREATED`, `TASK_UPDATED`, `TASK_STARTED`, `TASK_COMPLETED`, `TASK_REOPENED`, `TASK_CANCELLED`, `TASK_RESCHEDULED`.
- **`PersonalTaskCategory` model**: `id` (UUID), `ownerId` (FK `User`, Cascade), `name` (`VarChar(60)`), `nameNormalized` (`VarChar(60)` for case-insensitive per-user uniqueness via `@@unique([ownerId, nameNormalized])`), `color` (`VarChar(20)`), `icon` (`VarChar(40)`), `isDefault` (`Boolean`), `createdAt`, `updatedAt`.
  - Default categories seeded idempotently per user (`createMany` + `skipDuplicates`): `Routine`, `Learning`, `Innovation`, `Health`, `Personal`, `Planning`, `Administrative`, `Other`.
  - System defaults (`isDefault = true`) are protected against deletion (`409`); renaming/customizing color & icon is permitted (`nameNormalized` collision guarded).
  - Deleting a custom category executes inside a transaction that clears `categoryId` (`null`, uncategorized) on existing tasks first so tasks never become inaccessible.
- **`PersonalTask` model**: `id` (UUID), `ownerId` (FK `User`, Cascade), `title` (`VarChar(180)`), `description` (`Text`, nullable), `categoryId` (FK `PersonalTaskCategory?`, `onDelete: SetNull`), `priority` (`PersonalTaskPriority`, default `NORMAL`), `status` (`PersonalTaskStatus`, default `NOT_STARTED`), `startAt` (`Timestamptz`, nullable), `dueAt` (`Timestamptz`, nullable), `estimatedDurationMinutes` (`Int?`), `completedAt` (`Timestamptz?`), `cancelledAt` (`Timestamptz?`), `clientRequestId` (`VarChar(64)?`, unique per creation idempotency), `createdAt`, `updatedAt`.
  - Indexes: `(ownerId, status, dueAt)`, `(ownerId, categoryId)`, `(ownerId, priority)`, `(ownerId, createdAt DESC)`.
  - Future Phase 2/3 readiness: clean `id`, `startAt`, `dueAt`, `status`, `completedAt`, and `ownerId` indexes allow adding recurrence schedules, reminders, and analytics later without rewriting this model.
- **`PersonalTaskActivity` model**: `id` (UUID), `personalTaskId` (FK `PersonalTask`, Cascade), `userId` (FK `User`, Cascade), `activityType` (`PersonalTaskActivityType`), `previousValues` (`JsonB?`), `newValues` (`JsonB?`), `createdAt` (`Timestamptz`), indexed by `(personalTaskId, createdAt DESC)` and `(userId, createdAt DESC)`.

---

## 3. API Design (`/api/v1/personal-tasks`)

All routes require `authenticateJwt` + `requirePasswordChanged`. Ownership (`ownerId === req.auth.userId`) is derived exclusively from JWT context and verified on every query/mutation (returning `403 FORBIDDEN` or `404 NOT_FOUND` on mismatch, never granting Admins access to Employee records):

- **Tasks**:
  - `POST /personal-tasks` — Create personal task (`title`, optional `description`, `categoryId`, `priority`, `startAt`, `dueAt`, `estimatedDurationMinutes`, optional `clientRequestId`). Validates `dueAt >= startAt` when both present.
  - `GET /personal-tasks` — List owner's tasks with `search`, `status`, `view` (`all|today|upcoming|in_progress|completed|overdue|cancelled`), `categoryId`, `priority`, `dueDate` (`YYYY-MM-DD` timezone-aware bounds), `sortBy` (`dueAt|priority|createdAt`), `sortOrder` (`asc|desc`), `page`, `limit`.
  - `GET /personal-tasks/summary` — Returns owner's counts (`total`, `today`, `notStarted`, `inProgress`, `completed`, `overdue`, `cancelled`, `upcoming`).
  - `GET /personal-tasks/:id` — Returns task details + private `activities[]`.
  - `PATCH /personal-tasks/:id` — Updates editable fields; enforces date rule against merged `startAt`/`dueAt`; logs `TASK_UPDATED` or `TASK_RESCHEDULED`.
  - `POST /personal-tasks/:id/start` — `NOT_STARTED` → `IN_PROGRESS` (idempotent if already `IN_PROGRESS`; rejects `COMPLETED`/`CANCELLED`).
  - `POST /personal-tasks/:id/complete` — `NOT_STARTED | IN_PROGRESS` → `COMPLETED` + sets `completedAt` (idempotent if already `COMPLETED`; rejects `CANCELLED`).
  - `POST /personal-tasks/:id/reopen` — `COMPLETED | CANCELLED` → `NOT_STARTED` + clears `completedAt`/`cancelledAt` while preserving all historical `PersonalTaskActivity`.
  - `POST /personal-tasks/:id/cancel` — `NOT_STARTED | IN_PROGRESS` → `CANCELLED` + sets `cancelledAt` (idempotent if already `CANCELLED`; rejects `COMPLETED`).
  - `DELETE /personal-tasks/:id` — Deletes owned task (cascade deletes its private `PersonalTaskActivity` rows).
- **Categories**:
  - `GET /personal-tasks/categories` — Ensures default 8 categories exist idempotently, lists owner's categories.
  - `POST /personal-tasks/categories` — Create custom category (enforces per-user case-insensitive uniqueness).
  - `PATCH /personal-tasks/categories/:id` — Rename or update color/icon for owned category.
  - `DELETE /personal-tasks/categories/:id` — Blocks default category deletion (`409`), unlinks tasks (`categoryId = null`), deletes custom category.

---

## 4. Mobile Navigation & Screen Inventory

- **Dashboard Integration (Admin & Employee)**:
  - Keep existing bottom tabs untouched (`AdminTabs`: 5 tabs; `EmployeeTabs`: 4 tabs).
  - Add a clearly separated **"My Productivity"** section card on both `AdminDashboardScreen` and `EmployeeDashboardScreen` showing personal metrics (`Today`, `In Progress`, `Completed`, `Overdue`) strictly separate from organization metrics, with quick access to **Overview** and **Quick Add**.
  - Also add **"My Productivity"** link on `ProfileScreen` (available for both Admin and Employee).
- **6 Shared Authenticated Screens** (registered in both `AdminNavigator` and `EmployeeNavigator`):
  1. `PersonalProductivityScreen` — My Productivity Overview (greeting, status counts, today & upcoming preview, Quick Add, Manage Categories).
  2. `PersonalTaskListScreen` — My Personal Tasks (search, views: `All`, `Today`, `Upcoming`, `In Progress`, `Completed`, `Overdue`, `Cancelled`, category & priority filters, sorting, pagination).
  3. `PersonalTaskFormScreen` — Create / Edit Personal Task (title, multiline description, category selector + inline Quick Create Category, independent priority selector, native `DateTimePicker` start/due date & time with clear actions, custom estimated duration in minutes, validation).
  4. `PersonalTaskDetailsScreen` — Full task detail, computed overdue indicator, activity timeline, and lifecycle actions (`Start`, `Mark Complete`, `Edit`, `Cancel`, `Reopen`, `Delete`).
  5. `PersonalCategoriesScreen` — List, create, rename, customize color/icon, and safely delete custom categories.

---

## 5. Authorization, Migration & Testing Strategy

- **Authorization**: `ownerId === req.auth.userId` checked at service + Prisma `WHERE` layer; `requireRole('ADMIN')` is **never** used to bypass ownership; Admin organization APIs never query `PersonalTask*` tables.
- **Migration**: Additive Prisma migration `20261207174000_personal_productivity_phase1` applied to `taskflow_dev` and `taskflow_test` cleanly without altering organization tables; rollback drops only the 3 new tables & 3 new enums.
- **Testing**:
  - Backend: `backend/tests/personalProductivity.test.ts` (creation validation, cross-user & Admin-to-Employee isolation, lifecycle state machine & activity history, category CRUD & safe deletion) + full existing backend suite (`npm test`).
  - Mobile: `mobile/__tests__/personalProductivity.test.ts` (creation, editing, filtering, sorting, start/complete, empty/loading/error handling, cache invalidation) + full existing mobile suite (`npx jest`), `tsc --noEmit`, ESLint, and Android `gradlew.bat assembleDebug`.
