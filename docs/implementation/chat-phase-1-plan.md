# Communication & Chat System — Phase 1 Implementation Plan

**Phase:** 1 of 4 — Messaging Foundation, Database Architecture, APIs & Security  
**Status:** Pre-Implementation Plan  
**Date:** 2026-12-08  

---

## 1. Current Architecture Findings

An inspection of the TaskFlow codebase established the following facts:

1. **No Existing Messaging Models**: Neither `backend/prisma/schema.prisma`, `backend/src`, nor `mobile/src` contains any `Conversation`, `ConversationParticipant`, `Message`, or `MessageEditHistory` models, routes, or screens.
2. **Users & Organization Scoping**:
   - `User` has `id`, `organizationId` (UUID default `00000000-0000-0000-0000-000000000001`), `role` (`ADMIN | EMPLOYEE`), `isActive`, `mustChangePassword`, and `fullName`.
   - `createAuthenticateJwt` (`backend/src/middleware/auth.ts`) validates JWT signatures and loads authoritative DB user fields into `req.auth = { userId, role, mustChangePassword, organizationId }`.
3. **Organization Task Lifecycle (`backend/src/modules/tasks/tasks.service.ts`)**:
   - `createAdminTask` creates `Task` + `TaskAssignment` rows (`LEAD`/`MEMBER`) inside `prisma.$transaction`.
   - `reassignAdminTask` changes `Task.assigneeId` inside `prisma.$transaction` and resets `IN_PROGRESS`/`REJECTED` tasks to `NOT_STARTED`.
   - `manageTaskAssignments` adds/removes `TaskAssignment` employees and changes `LEAD` inside `prisma.$transaction`.
   - Existing `TaskActivity`, `TaskSubmission`, `TaskLink`, and `PersonalTask*` models remain completely separate.
4. **Rate Limiting & Logging**:
   - `createAuthRateLimiter` (`backend/src/middleware/rateLimit.ts`) uses `express-rate-limit` returning `{ error: { code: 'RATE_LIMITED', ... } }`.
   - `logger.ts` uses `pino` with `redact` rules; we will extend redaction to mask `*.content` and `*.previousContent` so private message text never leaks into application logs.
5. **Mobile Architecture**:
   - Uses Redux Toolkit (`auth` slice), `apiClient` (Axios with single-flight refresh & normalized errors), TanStack Query (`queryKeys.ts`, `hooks.ts`), Admin 5-tab navigation (`AdminNavigator.tsx`), and Employee 4-tab navigation (`EmployeeNavigator.tsx`).

---

## 2. Proposed Messaging Architecture

A single shared conversation & message infrastructure supports two distinct contexts:
1. **`DIRECT` Conversations**: Private 1-to-1 messaging between one `ADMIN` and one `EMPLOYEE` in the same `organizationId`. Group chats and `EMPLOYEE ↔ EMPLOYEE` direct chats are disallowed. Duplicate direct pairs are prevented at the DB layer via a deterministic sorted UUID pair key (`directPairKey`).
2. **`TASK` Discussions**: Canonical 1-to-1 discussion thread linked via `Conversation.taskId` (`@unique`) to an organization `Task`. Created transactionally during `createAdminTask` and idempotently ensured via `GET /tasks/:taskId/conversation`. `PersonalTask` records cannot have task conversations.

PostgreSQL serves as the permanent source of truth; Socket.IO real-time delivery, typing indicators, FCM chat notifications, attachments, and full inbox/thread UI remain explicitly scoped for Phases 2–4.

---

## 3. Database Model Design & Migration Strategy

### 3.1 New Enums
- `ConversationType`: `DIRECT`, `TASK`
- `MessageType`: `TEXT`
- `MessageSenderType`: `USER`, `SYSTEM`

### 3.2 Models (`backend/prisma/schema.prisma`)
1. **`Conversation`**:
   - `id` (`Uuid`, PK)
   - `organizationId` (`Uuid`, indexed)
   - `type` (`ConversationType`)
   - `taskId` (`Uuid?`, `@unique`, FK -> `Task.id` `ON DELETE CASCADE`)
   - `directPairKey` (`VarChar(80)?`, `@unique` — sorted `${minUuid}:${maxUuid}` for `DIRECT` pairs, `NULL` for `TASK`)
   - `createdById` (`Uuid`, FK -> `User.id` `ON DELETE RESTRICT`)
   - `lastMessageAt` (`Timestamptz(6)?`)
   - `archivedAt` (`Timestamptz(6)?`)
   - `createdAt`, `updatedAt`
   - Indexes: `[organizationId, type, lastMessageAt(sort: Desc)]`, `[lastMessageAt(sort: Desc)]`
   - SQL Check Constraint (`migration.sql`): `(type = 'DIRECT' AND "taskId" IS NULL AND "directPairKey" IS NOT NULL) OR (type = 'TASK' AND "taskId" IS NOT NULL AND "directPairKey" IS NULL)`

2. **`ConversationParticipant`**:
   - `id` (`Uuid`, PK)
   - `conversationId` (`Uuid`, FK -> `Conversation.id` `ON DELETE CASCADE`)
   - `userId` (`Uuid`, FK -> `User.id` `ON DELETE CASCADE`)
   - `joinedAt` (`Timestamptz(6)`, default `now()`)
   - `lastReadAt` (`Timestamptz(6)?`)
   - `isActive` (`Boolean`, default `true`)
   - `createdAt`, `updatedAt`
   - Constraints: `@@unique([conversationId, userId])`, index `[userId, isActive, lastReadAt]`

3. **`Message`**:
   - `id` (`Uuid`, PK)
   - `conversationId` (`Uuid`, FK -> `Conversation.id` `ON DELETE CASCADE`)
   - `senderId` (`Uuid?`, FK -> `User.id` `ON DELETE SET NULL` — nullable only for future trusted backend `SYSTEM` messages)
   - `senderType` (`MessageSenderType`, default `USER`)
   - `messageType` (`MessageType`, default `TEXT`)
   - `clientMessageId` (`VarChar(64)?`, unique per conversation `[conversationId, clientMessageId]` for safe future idempotency)
   - `content` (`Text`)
   - `metadata` (`Json?`, `@db.JsonB` — reserved for structured Phase 2+ system event payloads)
   - `replyToMessageId` (`Uuid?`, self-FK `ON DELETE SET NULL` — reserved for Phase 3)
   - `editedAt` (`Timestamptz(6)?`)
   - `deletedAt` (`Timestamptz(6)?`)
   - `createdAt`, `updatedAt`
   - Indexes: `[conversationId, createdAt, id]`, `[senderId, createdAt(sort: Desc)]`
   - SQL Check Constraint: `length(btrim("content")) BETWEEN 1 AND 4000` and `(("senderType" = 'USER' AND "senderId" IS NOT NULL) OR ("senderType" = 'SYSTEM'))`

4. **`MessageEditHistory`**:
   - `id` (`Uuid`, PK)
   - `messageId` (`Uuid`, FK -> `Message.id` `ON DELETE CASCADE`)
   - `previousContent` (`Text`)
   - `editedById` (`Uuid`, FK -> `User.id` `ON DELETE RESTRICT`)
   - `editedAt` (`Timestamptz(6)`, default `now()`)
   - Index: `[messageId, editedAt(sort: Desc)]`

### 3.3 Migration Strategy
Create additive migration `20261208181500_chat_phase1_foundation`, apply to both `taskflow_dev` and `taskflow_test` via `prisma migrate deploy`, add `Conversation`, `ConversationParticipant`, `Message`, `MessageEditHistory` to `backend/tests/helpers/testDb.ts` truncate list, and generate Prisma Client without modifying any organization task columns or `PersonalTask` tables.

---

## 4. API Contracts (`/api/v1`)

All endpoints require `authenticateJwt` + `requirePasswordChanged`:

- **`POST /conversations/direct`**:
  - Body: `{ recipientId?: uuid, employeeId?: uuid, adminId?: uuid }` (supports `{ employeeId }` or `{ recipientId }` symmetrically while validating role & same-organization rules strictly on backend).
  - Admin must target an active `EMPLOYEE` in same `organizationId`; Employee must target an active `ADMIN` in same `organizationId`.
  - Uses `directPairKey` with `INSERT ... ON CONFLICT ("directPairKey") DO NOTHING` inside a transaction so concurrent creation returns the single canonical conversation (`200` if existing, `201` if newly created).
- **`GET /conversations`**:
  - Query: `type?` (`DIRECT | TASK`), `search?`, `cursor?` (encoded `lastMessageAt|updatedAt + id` or composite cursor), `limit` (1..50, default 20).
  - Returns only active memberships (`isActive = true`) in `req.auth.organizationId` along with counterparty basic profile (`id`, `fullName`, `jobTitle`, `role`, `isActive`) or `task` summary, `lastMessage` preview, `lastMessageAt`, and authoritative DB-calculated `unreadCount`.
- **`GET /conversations/:conversationId`**:
  - Enforces active participant membership & organization isolation; includes `task` summary (ID, title, status, priority, submissionDeadline, assignee, active participants) for `TASK` conversations.
- **`GET /conversations/:conversationId/messages`**:
  - Query: `cursor?` (`<isoCreatedAt>|<uuid>`), `limit` (1..100, default 30).
  - Uses keyset cursor pagination fetching older messages before cursor in descending order and returning them in stable chronological order (`createdAt ASC, id ASC`) with `nextCursor` and `hasMore`.
- **`POST /conversations/:conversationId/messages`**:
  - Rate-limited (`chatMessageRateLimiter`: 60 messages/min per authenticated user).
  - Body: `{ content: string (1..4000 trimmed), clientMessageId?: string }`.
  - Derives `senderId = req.auth.userId`, forces `senderType = 'USER'`, updates `Conversation.lastMessageAt` + sender's `lastReadAt = now` transactionally.
- **`POST /conversations/:conversationId/read`**:
  - Updates only the caller's `ConversationParticipant.lastReadAt = now` (never another participant's).
- **`GET /tasks/:taskId/conversation`**:
  - Verifies caller's authorization for the organization `Task` (`ADMIN` in same org or currently assigned active `EMPLOYEE`). Rejects `PersonalTask` IDs and unrelated/reassigned-away employees (`403`/`404`). Idempotently retrieves or initializes the canonical `TASK` conversation and returns conversation details + authoritative task context.

---

## 5. Authorization, Task Conversation Lifecycle & Retention

- **Direct Chat Privacy**: Only the two participants (`ConversationParticipant` with `isActive = true`) in the same `organizationId` can view or send messages. Employee ↔ Employee direct chat is rejected (`403 FORBIDDEN`).
- **Task Discussion Lifecycle & Reassignment Policy**:
  - Created transactionally when `createAdminTask` runs (and idempotently ensured by `GET /tasks/:taskId/conversation` for existing tasks).
  - **Reassignment Policy**: When `reassignAdminTask` or `manageTaskAssignments` changes assignees, `syncTaskConversationParticipants(tx, taskId, ...)` deactivates (`isActive = false`) removed/replaced employees and activates/adds newly assigned employees. Removed employees immediately lose access (`403 FORBIDDEN`) to future reads/sends while historical messages remain preserved for the task creator/Admins and current assignees.
  - **Completed / Cancelled / Rejected Tasks**: Conversations and messages remain permanently readable (never destroyed or deleted). Sending remains intact or permission-gated without erasing history.
  - **Deactivated / Deleted Employees**: Deactivated users are blocked by `createAuthenticateJwt` (`403 ACCOUNT_DEACTIVATED`), while existing message records remain intact (`Message.senderId` uses `ON DELETE SET NULL` only if hard-deleted in dev/test).
- **Unread Calculation Strategy**: Calculated authoritatively from DB (`COUNT(*)` where `conversationId = c.id AND createdAt > COALESCE(participant.lastReadAt, TIMESTAMP '1970-01-01') AND senderId <> userId AND deletedAt IS NULL`), avoiding dual-write drift.

---

## 6. Mobile Foundation (`mobile/src/features/chat/`)

Create clean typed services & hooks without building full Phase 4 UI or altering 5-tab/4-tab navigation:
- `mobile/src/features/chat/types/chatTypes.ts` (also re-exported / aligned with `domain.ts`)
- `mobile/src/services/chatService.ts` (reusing `apiClient` + `normalizeApiError`)
- `mobile/src/services/queryKeys.ts` & `mobile/src/features/chat/hooks/useChatQueries.ts` (`useConversations`, `useConversationDetail`, `useConversationMessages`, `useTaskConversation`, `useCreateDirectConversation`, `useSendMessage`, `useMarkConversationRead`)
- `mobile/src/features/chat/utils/chatHelpers.ts` (cursor formatting, unread badge/preview formatting)
- Minimal route types & placeholder screen shell (`ChatPlaceholderScreen.tsx`) in `mobile/src/features/chat/screens/` if navigated, preserving Admin 5-tab and Employee 4-tab bars cleanly.

---

## 7. Testing Strategy & Risks

- **Backend Integration Tests (`backend/tests/chatPhase1.test.ts`)**: Cover all Direct conversation rules, concurrent pair creation, Employee-to-Employee rejection, cross-org isolation, Task discussion creation & concurrent safety, reassignment access revocation & history retention, PersonalTask rejection, message length/blank validation, cursor pagination ordering, unread count accuracy & read-mark updates, rate limiting, and log privacy.
- **Mobile Tests (`mobile/__tests__/chatPhase1.test.ts`)**: Cover `chatService` API calls, TanStack Query hooks (`useConversations`, `useConversationMessages`, `useSendMessage`, `useTaskConversation`), query invalidation, loading/error states, and auth failure handling.
- **Integration Risks**: Adding `createTaskConversationInTx` inside `createAdminTask` must handle concurrent requests cleanly via `ON CONFLICT DO NOTHING` so existing task tests remain 100% deterministic.
