# Employee Availability & Break Management — Phase 1 Implementation Plan

**Status:** Approved Architecture Plan (Pre-Implementation)  
**Phase:** 1 of 2 — Backend, Database, APIs & Real-Time Foundation  
**Date:** 2026-12-08  

---

## 1. Existing Architecture Findings

An inspection of the TaskFlow repository revealed the following current architecture:

1. **Database (`backend/prisma/schema.prisma`)**:
   - PostgreSQL 18 via Prisma (`@prisma/client` `^6.19.0`).
   - Core models include `User`, `Task`, `TaskAssignment`, `TaskSubmission`, `TaskActivity`, `Notification`, `NotificationOutbox`, `RefreshToken`, `DeviceToken`, `BuzzerCall`, and the `PersonalTask*` models.
   - `User` uses `UserRole` (`ADMIN`, `EMPLOYEE`), `isActive`, `mustChangePassword`, and `createdById`. There is currently no `Organization` table or explicit `organizationId` column on `User`; existing services scope employees by `role: 'EMPLOYEE'`.
   - Existing `TaskActivity` tracks organization task and employee-lifecycle events, while `PersonalTaskActivity` is strictly isolated for private personal tasks.

2. **Backend API & Auth (`backend/src`)**:
   - Express REST API mounted at `API_PREFIX` (`/api/v1`) in `backend/src/routes/index.ts`.
   - JWT authentication (`createAuthenticateJwt` in `backend/src/middleware/auth.ts`) verifies HS256 JWTs (`sub`, `role`) and performs server-authoritative database lookups for `id`, `role`, `isActive`, and `mustChangePassword`.
   - `requirePasswordChanged` blocks initial-login sessions until password setup completes; `requireRole('ADMIN' | 'EMPLOYEE')` enforces RBAC.
   - `setEmployeeActiveStatus` (`backend/src/modules/employees/employees.service.ts`) revokes active `RefreshToken` rows on deactivation inside a Prisma transaction.

3. **Real-Time Infrastructure**:
   - **No Socket.IO server or client currently exists** in `backend/package.json`, `backend/src`, or `mobile/package.json`. Notifications rely on FCM push and HTTP polling/refetch via TanStack Query.
   - `backend/src/server.ts` calls `app.listen(env.PORT)` directly. Wrapping the Express `app` in `http.createServer(app)` enables attaching a single Socket.IO server to the existing HTTP server and port without creating a duplicate server.

4. **Mobile Application (`mobile/src`)**:
   - Navigation keeps a strict 5-tab structure in `AdminNavigator.tsx` (`Overview`, `Tasks`, `Employees`, `Activity`, `Profile`) and 4-tab structure in `EmployeeNavigator.tsx` (`Home`, `MyTasks`, `Notifications`, `Profile`), plus native stack detail routes.
   - State management uses Redux Toolkit (`auth` slice for tokens/profile) + TanStack Query (`queryKeys.ts`, `hooks.ts`) with Axios (`apiClient.ts`) and centralized `normalizeApiError`.
   - Warm Minimal design system (`AppCard`, `AppText`, `AppButton`, `StatusPill`, `FilterChips`, `colors`, `spacing`, `radius`).

---

## 2. Database Design & Migrations

### 2.1 Organization Scoping on `User`
Add `organizationId String @default("00000000-0000-0000-0000-000000000001") @db.Uuid` to `User` with `@@index([organizationId, role, isActive])`.
- Backward-compatible: all existing users inherit the default organization UUID cleanly.
- When an Admin creates an employee in `employees.service.ts`, the new employee receives the creating Admin's `organizationId`.
- All Admin availability queries and Socket.IO rooms scope strictly by the authenticated user's DB `organizationId`.

### 2.2 New Enums
- `AvailabilityStatus`: `UNCONFIRMED`, `AVAILABLE`, `ON_BREAK`
- `ConnectionPresenceStatus`: `ONLINE`, `OFFLINE`
- `BreakType`: `LUNCH`, `TEA_BREAK`, `PERSONAL`, `OTHER`
- `BreakSessionStatus`: `ACTIVE`, `COMPLETED`
- `AvailabilityEventType`: `AVAILABILITY_INITIALIZED`, `MARKED_AVAILABLE`, `BREAK_STARTED`, `BREAK_ENDED`

### 2.3 New Models

1. **`EmployeeAvailability`** (one record per employee):
   - `id` (`Uuid`, PK)
   - `userId` (`Uuid`, unique, FK -> `User.id` `ON DELETE CASCADE`)
   - `status` (`AvailabilityStatus`, default `UNCONFIRMED`)
   - `activeBreakId` (`Uuid?`, unique, FK -> `EmployeeBreakSession.id` `ON DELETE SET NULL`)
   - `connectionStatus` (`ConnectionPresenceStatus`, default `OFFLINE`)
   - `lastSeenAt` (`Timestamptz(6)?`)
   - `statusUpdatedAt` (`Timestamptz(6)`, default `now()`)
   - `createdAt`, `updatedAt`
   - Indexes: `[status]`, `[connectionStatus]`

2. **`EmployeeBreakSession`** (immutable per break occurrence, historical log preserved):
   - `id` (`Uuid`, PK)
   - `userId` (`Uuid`, FK -> `User.id` `ON DELETE CASCADE`)
   - `breakType` (`BreakType`)
   - `startedAt` (`Timestamptz(6)`)
   - `expectedReturnAt` (`Timestamptz(6)?`)
   - `returnedAt` (`Timestamptz(6)?`)
   - `durationSeconds` (`Int?`)
   - `status` (`BreakSessionStatus`, default `ACTIVE`)
   - `createdAt`, `updatedAt`
   - Indexes: `[userId, startedAt]`, `[userId, status]`

3. **`EmployeeAvailabilityEvent`** (availability audit trail, isolated from `TaskActivity` and `PersonalTaskActivity`):
   - `id` (`Uuid`, PK)
   - `userId` (`Uuid`, FK -> `User.id` `ON DELETE CASCADE`)
   - `eventType` (`AvailabilityEventType`)
   - `previousStatus` (`AvailabilityStatus?`)
   - `newStatus` (`AvailabilityStatus`)
   - `breakSessionId` (`Uuid?`, FK -> `EmployeeBreakSession.id` `ON DELETE SET NULL`)
   - `breakType` (`BreakType?`)
   - `metadata` (`Json?`)
   - `createdAt` (`Timestamptz(6)`)
   - Index: `[userId, createdAt]`

### 2.4 Database-Level Integrity Constraints (in SQL Migration)
In addition to Prisma constraints and transactional `UPDATE`/`INSERT` guards:
- Partial unique index: `CREATE UNIQUE INDEX "EmployeeBreakSession_one_active_per_user" ON "EmployeeBreakSession"("userId") WHERE "status" = 'ACTIVE';` — prevents duplicate concurrent active breaks even under race conditions.
- Check constraints on `EmployeeBreakSession`:
  - `expectedReturnAt IS NULL OR expectedReturnAt >= startedAt`
  - `returnedAt IS NULL OR returnedAt >= startedAt`
  - `(status = 'ACTIVE' AND returnedAt IS NULL) OR (status = 'COMPLETED' AND returnedAt IS NOT NULL)`

---

## 3. Initial Status & Lifecycle Rules

1. **Newly Created Employee**: `EmployeeAvailability` is created with `status = UNCONFIRMED`, `connectionStatus = OFFLINE`, `lastSeenAt = null`, and an `AVAILABILITY_INITIALIZED` audit event.
2. **First Login**: Remains `UNCONFIRMED`. Logging in never automatically assumes the employee is `AVAILABLE`.
3. **Explicit Confirmation**: Employee taps **Mark Available** (`POST /availability/me/available`) to transition `UNCONFIRMED -> AVAILABLE`.
4. **Starting a Break**: From `AVAILABLE` (or `UNCONFIRMED` if initiating break directly, though UI prompts confirming availability cleanly), employee selects `breakType` (`LUNCH`, `TEA_BREAK`, `PERSONAL`, `OTHER`) and optional `expectedReturnAt`. Server transactionally inserts `EmployeeBreakSession(ACTIVE)`, updates `EmployeeAvailability` to `ON_BREAK` with `activeBreakId`, and logs `BREAK_STARTED`. Concurrent requests or double taps hit transaction checks / partial unique index and return `409 ALREADY_ON_BREAK`.
5. **On Break & Passing Expected Return Time**: Expected return time is strictly informational. Passing `expectedReturnAt`, app closure, network disconnect, or server restart **never** automatically ends a break or resets `ON_BREAK` to `AVAILABLE`.
6. **Back to Work**: Employee calls `POST /availability/me/back-to-work`. Server closes `ACTIVE` break (`status = COMPLETED`, `returnedAt = now`, `durationSeconds` computed from server timestamps), clears `activeBreakId`, transitions `EmployeeAvailability.status = AVAILABLE`, and logs `BREAK_ENDED`. Repeated calls return `409 NO_ACTIVE_BREAK`.
7. **Session Restore & Reconnect**: Preserves persisted DB status (`UNCONFIRMED`, `AVAILABLE`, or `ON_BREAK`). Only connection presence transitions to `ONLINE`.
8. **Deactivation & Deletion**:
   - Deactivating an employee revokes refresh tokens, blocks availability endpoints (`403 ACCOUNT_DEACTIVATED`), disconnects active sockets (setting `connectionStatus = OFFLINE`), and preserves historical break sessions and last availability record intact without silently deleting audit records.
   - Account deletion cascades cleanly via `ON DELETE CASCADE`.

---

## 4. Backend APIs (`/api/v1`)

### Employee Endpoints (`EMPLOYEE`, authenticated, password changed)
- `GET /availability/me`: Returns `{ availability, activeBreak }` (lazily initializes `UNCONFIRMED` row if missing).
- `POST /availability/me/available`: Marks employee `AVAILABLE` (fails `409 ALREADY_ON_BREAK` if on active break).
- `POST /availability/me/breaks`: Starts a break (`{ breakType, expectedReturnAt? }`). Validates `breakType` and ensures `expectedReturnAt >= startedAt` (within sane limits). Returns `201 { availability, activeBreak }`.
- `POST /availability/me/back-to-work`: Ends active break and sets `AVAILABLE`. Returns `200 { availability, completedBreak }`.
- `GET /availability/me/history`: Returns paginated `EmployeeBreakSession` history (`page`, `limit`, `from`, `to`, `breakType`).

### Admin Endpoints (`ADMIN`, authenticated, password changed, read-only)
- `GET /admin/availability`: Lists employees in Admin's `organizationId` (`status` / `workStatus` / `presence` / `includeInactive` filters) with work status (`UNCONFIRMED | AVAILABLE | ON_BREAK`), active break metadata (`breakType`, `breakTypeLabel`, `startedAt`, `expectedReturnAt`, `elapsedSeconds`), `connectionStatus` (`ONLINE | OFFLINE`), `lastSeenAt`, and `statusUpdatedAt`. Excludes sensitive fields (`passwordHash`, personal tasks).
- `GET /admin/availability/:employeeId`: Returns one employee's availability snapshot and paginated break history + availability events, scoped to `req.auth.organizationId` and `role === 'EMPLOYEE'`. Admin has **no mutation endpoints**.

---

## 5. Real-Time & Presence Architecture

1. **Single Socket.IO Server (`backend/src/realtime/socketServer.ts`)**:
   - Attached to Node `http.Server` in `server.ts` (and testable in-process with ephemeral ports).
   - Handshake middleware verifies Bearer JWT (`socket.handshake.auth.token` or `Authorization` header) and queries DB (`User.id`, `role`, `isActive`, `mustChangePassword`, `organizationId`). Rejects invalid/expired/deactivated/unverified-password clients.
   - Server assigns rooms based strictly on verified DB record:
     - `user:${user.id}` (all authenticated connections)
     - `org:${user.organizationId}:admins` (strictly `ADMIN` sockets only; client join requests ignored)

2. **Authoritative Event Types**:
   - `employee:availability:updated`
   - `employee:break:started`
   - `employee:break:ended`
   - `employee:presence:updated`
   - Payload includes `eventId`, `timestamp`, `employeeId`, `organizationId`, `workStatus`, `connectionStatus`, `lastSeenAt`, `statusUpdatedAt`, `activeBreak`, and `completedBreak` (where applicable), enabling deduplication and consistent multi-session updates.

3. **Multi-Device Connection Presence (`backend/src/realtime/presenceTracker.ts`)**:
   - Tracks `Map<userId, Map<socketId, { connectedAt, lastHeartbeatAt }>>`.
   - Marks `connectionStatus = ONLINE` only when the first live socket connects; emits `employee:presence:updated`.
   - Handles `presence:heartbeat` events (updating in-memory timestamp and periodically/throttled updating `lastSeenAt` in DB without creating audit noise).
   - Marks `connectionStatus = OFFLINE` and updates `lastSeenAt` only when **all** sockets for that user disconnect or heartbeat expires. Single-device disconnect never marks a user `OFFLINE` while another session remains open.
   - On backend startup, resets stale `connectionStatus = ONLINE` rows to `OFFLINE` before opening connections without modifying any `workStatus` (`ON_BREAK` remains intact).
   - **Limitations documented**: Mobile OS background process suspension may terminate WebSocket connections without an immediate TCP FIN; heartbeat timeout (`PRESENCE_HEARTBEAT_TIMEOUT_MS`, default 60s) bounds stale `ONLINE` state recovery, and presence does not use OS background location services.

---

## 6. Mobile Integration (Phase 1 Foundation)

1. **Dependencies & Client (`mobile/src/services/socketClient.ts`, `availabilityService.ts`, `hooks.ts`)**:
   - Install `socket.io-client` in `mobile`.
   - Connect authenticated Socket.IO client when `isAuthenticated && !user.mustChangePassword`; disconnect on sign-out or session expiration.
   - Handle `connect` / `reconnect` by sending `presence:heartbeat` and invalidating availability queries (`myAvailability`, `adminAvailability`) for immediate DB reconciliation.
   - Subscribe cleanly to real-time events (`employee:availability:updated`, `employee:break:started`, `employee:break:ended`, `employee:presence:updated`) with event-ID / payload deduplication and clean cache updates.

2. **Employee Side (Minimal Working Integration)**:
   - Integrate an `AvailabilityStatusCard` into `EmployeeDashboardScreen` (`Home` tab) showing current status (`Not Confirmed Yet` / `Available` green / `On Break` orange), **Mark Available** action when `UNCONFIRMED`, **Start Break** modal/sheet (`breakType` selector for Lunch, Tea / Coffee Break, Personal Break, Other + optional expected return time), live break info + **Back to Work** action when `ON_BREAK`, and navigation link to `EmployeeBreakHistoryScreen`.

3. **Admin Side (Minimal Working Integration)**:
   - Integrate live organization employee availability summary & employee status indicators (`EmployeeAvailabilityCard` / screen entry from `AdminDashboardScreen` & `EmployeeListScreen` -> `AdminAvailabilityScreen` + `EmployeeDetailsScreen` availability/history section) consuming `/admin/availability` and live Socket.IO events without altering the 5-tab bar.

---

## 7. Security, Verification & Documentation Plan

- **Backend Tests**: Jest integration tests covering availability initialization, Mark Available, Start Break (with/without expected return time), Back to Work, invalid break type, invalid expected return time (`< startedAt`), duplicate break prevention, duplicate return prevention, concurrent transactions, duration calculation, cross-employee denial, multi-organization Admin isolation, read-only Admin enforcement, deactivation during break, and break history filtering/pagination.
- **Real-Time Socket.IO Tests**: Real HTTP + Socket.IO server tests using `socket.io-client` verifying: unauthorized handshake rejection, `mustChangePassword` rejection, employee cannot subscribe to Admin room events, cross-org Admin isolation, employee start/end break delivers live events to multiple Admin sessions, multi-device employee presence (first device disconnect keeps `ONLINE`, last disconnect flips `OFFLINE`), and reconnect reconciliation.
- **Mobile Tests**: Jest tests covering `availabilityService`, socket reconciliation/deduplication, Employee availability card flows (Mark Available, Start Break, Back to Work), Admin live availability view, loading/empty/error states, and reconnect invalidation.
- **Docs**: Update architecture/product docs (`02-database-design.md`, `03-entity-relationships.md`, `04-api-specification.md`, `05-authentication-and-authorization.md`, `10-mobile-application-architecture.md`, `11-security.md`, `01-system-architecture.md`) and produce `docs/implementation/employee-availability-phase-1-report.md`.
