# TaskFlow Communication & Chat System — Phase 2 Implementation Plan

**Phase:** Phase 2 of 4 — Real-Time Messaging, Delivery States, Presence & Task Activity Events  
**Prerequisites Verified:** Phase 1 schema (`Conversation`, `ConversationParticipant`, `Message`, `MessageEditHistory`), REST routes (`/conversations*`, `/tasks/:taskId/conversation`), and existing authenticated Socket.IO server (`backend/src/realtime/socketServer.ts`).

---

## 1. Repository Inspection Summary

### Existing Reusable Architecture
1. **Socket.IO Server (`backend/src/realtime/socketServer.ts`)**:
   - Attached to the shared Node HTTP server (`createSocketServer(httpServer, env)`).
   - Handshake middleware (`io.use`) enforces Bearer JWT validation (`verifyAuthenticatedToken`), DB `User.isActive`, and `!mustChangePassword`, attaching `socket.data.auth`.
   - Server-controlled rooms already exist for `user:{userId}` and `org:{organizationId}:admins`; client-supplied arbitrary room names are ignored.
   - Startup reconciliation (`reconcileStartupPresence`) and heartbeat timeout sweeping (`PRESENCE_HEARTBEAT_TIMEOUT_MS`) exist.
2. **Task Lifecycle Transactions (`backend/src/modules/tasks/tasks.service.ts`)**:
   - `createAdminTask`, `editAdminTask`, `changeAdminTaskDeadline`, `reassignAdminTask`, `manageTaskAssignments`, `submitEmployeeWork`, `approveTaskSubmission`, and `rejectTaskSubmission` all execute inside `prisma.$transaction`.
   - Phase 1 already invokes `syncTaskConversationParticipantsInTx` inside `createAdminTask`, `reassignAdminTask`, and `manageTaskAssignments`.
3. **Mobile Client (`mobile/src/services/socketClient.ts`, `RootNavigator.tsx`, `apiClient.ts`)**:
   - Manages one shared authenticated `socket.io-client` instance with dynamic `auth: cb => cb({ token: getAccessToken() })`, `auth:session_revoked` handling, `presence:heartbeat` every 25s, reconnect & `AppState` active reconciliation.

### Phase 2 Gaps Addressed
1. **Message Delivery & Read Persistence**: No per-recipient `MessageReceipt` table or delivery/read status projection exists yet (`DELIVERED` vs `SENT` vs `READ`).
2. **Socket.IO Chat Handlers & Authoritative Room Join**: No `conversation:{conversationId}` room join/leave authorization, delivery/read acknowledgment handlers, or typing/chat-presence channels exist yet.
3. **Dedicated Chat Presence**: Existing `PresenceTracker` updates `EmployeeAvailability` (work availability); chat online/offline presence & `lastSeenAt` for both Admins and Employees must live independently of work availability/breaks.
4. **System Task Activity Messages**: `MessageType` currently only supports `TEXT`. Need `SYSTEM_EVENT` + validated typed `metadata` + transactional system message insertion inside task lifecycle mutations + post-commit Socket.IO emit + idempotent deduplication keys.
5. **Notification Hook Preparation (Phase 3 Prep)**: Need post-commit event hook metadata (suppressing sender notifications and suppressing pushes when recipient is actively viewing the exact conversation), without implementing Phase 3 push/preference UI.
6. **Mobile Real-Time Store & Optimistic Sync**: Need conversation room join/leave helpers, incoming event deduplication, optimistic `SENDING`/`SENT`/`FAILED` retry handling, delivery/read acknowledgments, typing/presence stores, reconnect sync hooks, and refresh-token socket re-auth.

---

## 2. Database Changes

### 2.1 Schema Updates (`backend/prisma/schema.prisma`)
1. **Extend `MessageType` enum**:
   - Add `SYSTEM_EVENT` alongside `TEXT`.
   - Extend SQL constraint `Message_sender_type_consistency` so `senderType = 'SYSTEM'` uses `senderId IS NULL` and `messageType = 'SYSTEM_EVENT'`.
   - Add unique `(conversationId, clientMessageId)` already in place cleanly supports deterministic system event idempotency keys (e.g., `sys:{eventType}:{entityOrVersionKey}`).
2. **Add `MessageReceipt` model**:
   - `id`: UUID PK
   - `messageId`: UUID FK -> `Message.id` (`onDelete: Cascade`)
   - `recipientId`: UUID FK -> `User.id` (`onDelete: Cascade`)
   - `deliveredAt`: `DateTime? @db.Timestamptz(6)`
   - `readAt`: `DateTime? @db.Timestamptz(6)`
   - `createdAt`, `updatedAt`
   - Constraints & Indexes:
     - `@@unique([messageId, recipientId])`
     - `@@index([recipientId, readAt])`
     - `@@index([messageId])`
   - Rules: Created only for active conversation recipients (`recipientId !== senderId`). Never created for the sender. Multiple devices for the same recipient resolve against the same `(messageId, recipientId)` row cleanly without duplicate states (`COALESCE` preserves earliest non-null timestamp).
3. **Add `ChatPresence` model** (strictly separate from `EmployeeAvailability`):
   - `userId`: UUID PK FK -> `User.id` (`onDelete: Cascade`)
   - `organizationId`: UUID
   - `isOnline`: `Boolean @default(false)`
   - `lastSeenAt`: `DateTime? @db.Timestamptz(6)`
   - `updatedAt`: `DateTime @updatedAt @db.Timestamptz(6)`
   - Indexed on `(organizationId, isOnline)`.
   - Reconciled to `isOnline = false` on backend startup (`reconcileStartupPresence`), updated on socket connect/disconnect/heartbeat sweep independently of `EmployeeAvailability`.

---

## 3. Socket.IO Event Architecture & Security Rules

### 3.1 Room Naming & Authorization
- `user:{userId}`: Auto-joined on authenticated connection (both Admin & Employee).
- `conversation:{conversationId}`: Joined ONLY via `chat:conversation:join` after verifying `auth.organizationId`, active `ConversationParticipant`, and (for `TASK`) active task access (Admin in same org OR current `assigneeId` / active `TaskAssignment`). Denied join returns `{ ok: false, error: 'FORBIDDEN' }`.
- Reuses existing `socketServer.ts` JWT handshake (`verifyAuthenticatedToken`) and `auth:session_revoked`. Never accepts client-supplied `userId` or `organizationId` from payloads.
- Maintains in-memory map of active viewing conversations per socket (`activeConversationId` per `socketId`) so typing cleanup runs cleanly on `leave`/`disconnect`, and notification-prep hooks can know whether a recipient currently has the conversation open.

### 3.2 Client → Server Events (with callback ACKs & server validation)
- `chat:conversation:join` `{ conversationId }`
- `chat:conversation:leave` `{ conversationId }`
- `chat:message:delivered` `{ conversationId, messageIds: string[] }`
- `chat:message:read` `{ conversationId, upToMessageId?: string }`
- `chat:typing:start` `{ conversationId }`
- `chat:typing:stop` `{ conversationId }`

### 3.3 Server → Client Events
- `chat:message:new` `{ eventId, timestamp, conversationId, message }`
  - Emitted to `conversation:{conversationId}` AND to each active participant's `user:{userId}` room (deduplicated client-side by `message.id` so inbox badges update even when the recipient hasn't opened the conversation screen!).
- `chat:message:delivery_updated` `{ eventId, timestamp, conversationId, updates: Array<{ messageId, deliveryState, deliveredCount, readCount, totalRecipients, deliveredAt }> }`
- `chat:message:read_updated` `{ eventId, timestamp, conversationId, readerId, lastReadAt, updatedMessageIds: string[] }`
- `chat:conversation:unread_updated` `{ eventId, timestamp, conversationId, unreadCount, totalUnreadCount }` (sent only to `user:{userId}`)
- `chat:typing:updated` `{ eventId, timestamp, conversationId, userId, fullName, role, isTyping, expiresAt }` (sent to `conversation:{conversationId}`)
- `chat:presence:updated` `{ eventId, timestamp, userId, isOnline, lastSeenAt }` (sent ONLY to `user:{coParticipantId}` for users sharing an active conversation with `userId` — zero global leak to unrelated org members!)
- `chat:conversation:updated` `{ eventId, timestamp, conversationId, conversation }`
- `chat:sync:required` `{ eventId, timestamp, reason }`

---

## 4. Delivery State & Read Receipt Rules

- **Client-side temporary states**: `SENDING`, `FAILED` (preserved locally on error with `clientMessageId` retry).
- **Authoritative Server Delivery States (per message, relative to recipients)**:
  - **System messages (`senderType === 'SYSTEM'`)**: Never show sender delivery ticks (`deliveryState: null` / omitted or `'SYSTEM'`).
  - **User messages (`senderType === 'USER'`)**:
    - `SENT`: Persisted in PostgreSQL; zero recipients have non-null `deliveredAt` and zero have non-null `readAt`.
    - `DELIVERED`: `readCount === 0` AND (`totalRecipients > 0 && deliveredCount > 0` for group/task OR recipient `deliveredAt` set for `DIRECT`). Also expose `{ deliveredCount, readCount, totalRecipients }` so multi-assignee task threads can render accurate counts without misleading single-check assertions.
    - `READ`: At least one recipient has `readAt IS NOT NULL` (in 1-to-1 `DIRECT`, the sole recipient has read; in `TASK`, `readCount > 0` + `readByCount`/`totalRecipients` metadata).
- **Idempotent Transitions**:
  - `POST /conversations/:id/messages`: Creates `Message` + `MessageReceipt` rows for all other active participants (`isActive: true`, `userId !== senderId`) atomically inside `$transaction`.
  - `chat:message:delivered` / `POST /conversations/:id/delivered`: Sets `deliveredAt = COALESCE(deliveredAt, NOW())` only where `recipientId === auth.userId` AND caller is active participant. Never advances `readAt`.
  - `chat:message:read` / `POST /conversations/:id/read`: Sets `ConversationParticipant.lastReadAt = GREATEST(COALESCE(lastReadAt, timestamp), NOW())` AND updates `MessageReceipt` rows (`deliveredAt = COALESCE(deliveredAt, NOW())`, `readAt = COALESCE(readAt, NOW())`) for `recipientId === auth.userId` and `createdAt <= lastReadAt`.
  - Also expose lightweight REST endpoints `POST /conversations/:id/delivered` and `GET /conversations/unread-summary` alongside `POST /conversations/:id/read` so reconnect sync works cleanly over HTTP too.

---

## 5. System-Generated Task Activity Messages

Triggered transactionally inside `tasks.service.ts` (never by mobile clients) and published via Socket.IO strictly AFTER transaction commit:
1. `TASK_ASSIGNED`: On `createAdminTask` (and on `manageTaskAssignments` when `addEmployeeIds` adds new assignees).
2. `TASK_REASSIGNED`: On `reassignAdminTask` when `existing.assigneeId !== target.id` (after updating participants so the new assignee can read the event immediately while old assignee loses active access).
3. `DEADLINE_CHANGED`: On `changeAdminTaskDeadline` and `editAdminTask` ONLY when `nextDeadline.getTime() !== existing.submissionDeadline.getTime()`.
4. `PRIORITY_CHANGED`: On `editAdminTask` ONLY when `input.priority && input.priority !== existing.priority`.
5. `TASK_SUBMITTED`: On `submitEmployeeWork` ONLY on new submission creation (never on idempotent replay or draft/progress-only edits).
6. `TASK_APPROVED`: On `approveTaskSubmission` cleanly inside approval transaction.
7. `TASK_REJECTED`: On `rejectTaskSubmission` cleanly inside rejection transaction.

Each system message stores:
- `senderId: null`, `senderType: 'SYSTEM'`, `messageType: 'SYSTEM_EVENT'`
- `clientMessageId`: deterministic per-event idempotency key (e.g. `sys:TASK_ASSIGNED:{taskId}`, `sys:TASK_SUBMITTED:{submissionId}`, `sys:DEADLINE_CHANGED:{taskId}:{activityId}`) so retries never duplicate events.
- `metadata`: Strictly typed JSON `{ eventType, taskId, actorId, actorName, actorRole, previousValue?, newValue?, submissionId?, version?, targetUserId?, targetUserName? }`.

---

## 6. Typing, Presence & Reconnect Design

- **Typing Tracker (`backend/src/realtime/chatRealtime.ts`)**:
  - Ephemeral in-memory map `(conversationId -> Map<userId, NodeJS.Timeout>)` with 6-second auto-expiration timer.
  - Clears immediately on `chat:typing:stop`, `chat:conversation:leave`, or socket `disconnect` (when user has no other socket viewing that conversation).
  - Never written to DB and never creates notifications.
- **Chat Presence Tracker**:
  - Separate `ChatPresenceTracker` / `ChatPresence` DB table keyed by `userId`.
  - Multiple sockets supported cleanly: `isOnline = true` on first socket connect; `isOnline = false` + `lastSeenAt` written when last socket disconnects or expires heartbeat sweep.
  - Emits `chat:presence:updated` ONLY to users who share an active `ConversationParticipant` conversation with `userId`.
- **Notification Hook Readiness (Phase 3 Prep)**:
  - Exports `shouldNotifyChatMessageRecipient(conversationId, senderId, recipientId)` / `onChatMessagePersisted` hook interface reporting whether `recipientId` has an active socket currently viewing `conversationId`, ensuring future Phase 3 push dispatch skips sender and suppresses duplicate push for active viewers while leaving `NotificationOutbox` untouched in Phase 2.

---

## 7. Mobile Real-Time Layer & Verification Plan

- Extend [chatTypes.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/chat/types/chatTypes.ts), [chatService.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/services/chatService.ts), [chatHelpers.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/chat/utils/chatHelpers.ts), [useChatQueries.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/features/chat/hooks/useChatQueries.ts), and [socketClient.ts](file:///c:/Users/Central%20library/Desktop/Task_manager/mobile/src/services/socketClient.ts):
  - Subscribe to `chat:*` events, deduplicate by `eventId` and `message.id`/`clientMessageId`, update TanStack Query caches (`chatConversations`, `chatConversationMessages`, `chatUnreadSummary`), emit throttled typing events (1.5s throttle / 4s stop), handle optimistic `SENDING`/`FAILED` retry without duplicates, reconcile missed messages + delivery ACKs on reconnect, and expose `useChatTyping`, `useChatPresence`, `useChatUnreadSummary`, and `useOptimisticSendMessage` hooks cleanly without altering Admin/Employee bottom navigation or adding unrequested Phase 4 UI.
- **Verification**:
  - Prisma validate + migrate deploy (`taskflow_dev` & `taskflow_test`) + generate.
  - Backend: `typecheck`, `lint`, `build`, full Jest suite (`chatPhase2.test.ts` testing real multi-client Socket.IO `socket.io-client` against an ephemeral `httpServer` + Express + PostgreSQL + full existing regression suite).
  - Mobile: `tsc --noEmit`, `lint`, full Jest suite (`chatPhase2.test.tsx`), Android `assembleDebug --max-workers=1`.
