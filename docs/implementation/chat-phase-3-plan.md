# TaskFlow Communication & Chat System — Phase 3 Implementation Plan

**Phase:** Phase 3 of 4 — Advanced Messaging, Message Management, Search & Push Notifications  
**Builds On:** Phase 1 schema/REST APIs and Phase 2 Socket.IO real-time engine, receipts, chat presence, and task system messages.

---

## 1. Repository Inspection Findings

### Existing Capabilities Verified
1. **Chat Schema & Services (`backend/prisma/schema.prisma`, `backend/src/modules/chat/`)**:
   - `Message` already has `replyToMessageId`, `editedAt`, `deletedAt`, and `MessageEditHistory` (`messageId`, `previousContent`, `editedById`, `editedAt`). Missing: `deletedById`, `MessageReaction` model, context jump support (`aroundMessageId`), edit/delete/reaction/search services & endpoints, and chat search trigram index.
   - `sendConversationMessage` and `createTaskSystemMessageInTx` operate inside `prisma.$transaction` with `clientMessageId` idempotency.
2. **Real-Time Transport (`backend/src/realtime/chatEvents.ts`, `socketServer.ts`, `chatPresenceTracker.ts`)**:
   - Authenticated Socket.IO server enforces JWT + DB `isActive` + `!mustChangePassword` and server-controlled rooms (`user:{userId}`, `conversation:{conversationId}`).
   - `ChatPresenceTracker` already tracks per-socket `joinedConversations` (`isUserViewingConversation(userId, conversationId)`) cleanly isolated from `EmployeeAvailability`.
   - `evaluateChatPushEligibility` stub already exists in `chatEvents.ts`.
3. **Notification & Outbox Infrastructure (`backend/src/modules/notifications/`, `backend/src/worker/outboxWorker.ts`)**:
   - `NotificationPreference` currently stores `pushEnabled`, `emailEnabled`, `deadlineReminders`, `buzzerEnabled` (`GET`/`PATCH /settings/notifications`).
   - `DeviceToken` stores FCM tokens (`POST`/`DELETE /devices/token`).
   - `NotificationOutbox` + `outboxWorker.ts` (`FOR UPDATE SKIP LOCKED`, exponential backoff retries `[30s, 2m, 10m, 30m, 2h]`, `DEAD_LETTER`, and automatic invalid FCM token pruning via `FcmPushProvider`) already power `FCM` and `RESEND` dispatch cleanly.
4. **Mobile Notifications & Routing (`mobile/src/services/fcmService.ts`, `nativeNotifications.ts`, `notificationsService.ts`, `notificationRouting.ts`, `RootNavigator.tsx`)**:
   - `RootNavigator.tsx` handles session restoration, cold-start taps (`getInitialNotification`), background taps (`onNotificationOpenedApp`), Notifee taps, and deferred pending navigation (`pendingTapRef`) until `isHydrated && isAuthenticated && !mustChangePassword`.
   - Missing: `chat_messages` notification channel, foreground chat push suppression while viewing the active conversation, chat notification preference fields, deep linking to `ChatPlaceholder` (`ChatThread`), and Phase 3 message management/search UI/hooks.
5. **Product Documentation Check (`docs/product/*.md`)**:
   - No pre-existing chat message edit time window was defined in `docs/product/`; per prompt policy, Phase 3 implements a server-enforced **15-minute edit window** (`CHAT_EDIT_WINDOW_MS = 15 * 60 * 1000`) for normal `USER` messages.

---

## 2. Database Changes

### 2.1 Migration: `20261209110000_chat_phase3_advanced_messaging_push`
1. **`Message`**:
   - Add `deletedById UUID` nullable FK -> `User.id` (`onDelete: SetNull`).
   - Index `Message(replyToMessageId)` for fast reply context checks.
   - Index `Message_content_trgm_idx` (`USING GIN ("content" gin_trgm_ops) WHERE "deletedAt" IS NULL`) if `pg_trgm` is enabled cleanly in PostgreSQL.
2. **`MessageReaction`**:
   - Fields: `id`, `messageId` (FK -> `Message` `onDelete: Cascade`), `userId` (FK -> `User` `onDelete: Cascade`), `emoji` (`VARCHAR(16)`), `createdAt`, `updatedAt`.
   - Unique `(messageId, userId, emoji)`, indexes on `(messageId)` and `(userId)`.
3. **`NotificationPreference`**:
   - Add `chatDirectPushEnabled BOOLEAN NOT NULL DEFAULT true`, `chatTaskPushEnabled BOOLEAN NOT NULL DEFAULT true`, `chatMuteActiveConversation BOOLEAN NOT NULL DEFAULT true`.
4. **`NotificationType` & `NotificationOutbox`**:
   - Extend `NotificationType` with `CHAT_DIRECT_MESSAGE`, `CHAT_TASK_MESSAGE`, `CHAT_MESSAGE_REPLY`.
   - Add nullable `conversationId UUID` (FK -> `Conversation` `onDelete: SetNull`) and `messageId UUID` (FK -> `Message` `onDelete: SetNull`) to `NotificationOutbox`, indexed on `(conversationId)` and `(messageId)`.

---

## 3. Feature & API Design (`/api/v1`)

### 3.1 Message Replies & Context Jump
- `POST /conversations/:conversationId/messages`:
  - Accepts optional `replyToMessageId` (UUID). Verifies target message exists in the exact same `conversationId` (`400`/`404` on cross-conversation or invalid ID).
  - Supports replying to both `USER` and `SYSTEM_EVENT` messages.
  - Message DTO exposes `replyTo: { id, senderId, senderName, senderType, messageType, isDeleted, previewText } | null`. If the parent message is later edited, live current text is reflected cleanly; if soft-deleted, `isDeleted: true` and `"This message was deleted"` are returned without leaking deleted text.
- `GET /conversations/:conversationId/messages`:
  - Supports optional `aroundMessageId` (mutually exclusive with `cursor`/`after`) returning a chronological window centered around that message for tap-to-scroll reply preview and search result navigation.

### 3.2 Edit Message (15-Minute Server Policy)
- `PATCH /conversations/:conversationId/messages/:messageId`:
  - Zod `.strict()` validates sanitized `content` (`1..4000` chars).
  - Enforces: caller is active participant in same org, `message.conversationId === conversationId`, `message.senderType === 'USER'` (system events blocked with `403`), `message.deletedAt === null` (`409`), `message.senderId === auth.userId` (`403`), and `Date.now() - message.createdAt.getTime() <= 15 * 60 * 1000` (`409 EDIT_WINDOW_EXPIRED`).
  - Transactionally writes `MessageEditHistory` (`previousContent`, `editedById`, `editedAt`) and updates `Message.content` + `editedAt`.
  - Emits `chat:message:edited` post-commit (`eventId`, `timestamp`, `conversationId`, `message`).

### 3.3 Soft-Delete Message
- `DELETE /conversations/:conversationId/messages/:messageId`:
  - Enforces: caller is active participant in same org, `message.senderType === 'USER'` (system events blocked with `403`), `message.senderId === auth.userId` (`403`), `message.deletedAt === null` (`409`).
  - Transactionally archives `previousContent` to `MessageEditHistory` (`editedById = auth.userId`), overwrites `Message.content = 'This message was deleted'`, sets `deletedAt = now`, `deletedById = auth.userId`, ensuring deleted content never leaks via DB/DTO/search.
  - Emits `chat:message:deleted` post-commit (`{ eventId, timestamp, conversationId, messageId, deletedAt, deletedById }`).

### 3.4 Emoji Reactions
- Allowed emoji allowlist: `['👍', '❤️', '😂', '🎉', '😮', '🙏', '🔥', '👏', '✅', '👀']`.
- Policy: Users can react to non-deleted `USER` messages; `SYSTEM_EVENT` and deleted messages reject reactions cleanly (`400`/`409`).
- Endpoints:
  - `POST /conversations/:conversationId/messages/:messageId/reactions` (`{ emoji }`) — idempotent upsert (`ON CONFLICT DO NOTHING` / catch `P2002`).
  - `DELETE /conversations/:conversationId/messages/:messageId/reactions` (`{ emoji }` query or body) & `DELETE /conversations/:conversationId/messages/:messageId/reactions/:emoji`.
- Returns aggregated `reactions: Array<{ emoji, count, users: Array<{ id, fullName }> }>` (mobile derives `reactedByMe` cleanly from `users` / current `userId`), batched in `listConversationMessages` with zero N+1 queries.
- Emits `chat:message:reaction_updated` (`{ eventId, timestamp, conversationId, messageId, reactions }`).

### 3.5 Authorized Conversation Message Search
- `GET /conversations/search` (`q`, optional `conversationId`, `cursor`, `limit <= 30`):
  - Rate-limited via `chatSearchRateLimiter` (60/min/user).
  - Enforces organization isolation (`c.organizationId === auth.organizationId`), active `ConversationParticipant`, and (for `TASK`) active assignment/Admin role.
  - Excludes soft-deleted messages (`m.deletedAt IS NULL`).
  - Returns parameterized case-insensitive partial matches with `id`, `conversationId`, `conversationType`, `conversationTitle`, `sender`, `preview`, `replyTo`, `createdAt`.

### 3.6 Chat Notification Preferences, Outbox Push & Active Viewing Suppression
- `GET /settings/notifications` & `PATCH /settings/notifications`:
  - Extended with `chatDirectPushEnabled`, `chatTaskPushEnabled`, `chatMuteActiveConversation` without affecting `deadlineReminders`, `buzzerEnabled`, or task emails.
- `sendConversationMessage`:
  - Inside `$transaction`, enqueues `NotificationOutbox` (`channel: 'FCM'`, `conversationId`, `messageId`) for each eligible non-sender recipient (`user.isActive`, `prefs.pushEnabled`, relevant `chatDirectPushEnabled`/`chatTaskPushEnabled` enabled, not actively suppressed). Uses deterministic `idempotencyKey = sha256("chat-push:" + messageId + ":" + recipientId)`.
  - Notification content:
    - Direct message: `title = senderName`, `body = contentPreview` (up to 140 chars).
    - Task discussion: `title = task.title`, `body = "${senderName}: ${contentPreview}"`.
    - Reply: `title = senderName` (or `task.title`), `body = "Replied: ${contentPreview}"` (never exposing deleted parent text).
  - Push failure or worker downtime never rolls back committed chat messages.
- **Active Conversation Suppression Policy (Multi-Device)**:
  - Uses server-authoritative `ChatPresenceTracker.isUserViewingConversation(recipientId, conversationId)` AND `prefs.chatMuteActiveConversation`.
  - Policy: If **any** active authenticated socket of `recipientId` has currently joined `conversation:{conversationId}` AND `chatMuteActiveConversation === true`, push notifications for new messages in that conversation are suppressed to prevent disruptive buzzing while actively reading; if no device is viewing that thread, all registered devices for that user receive the FCM push. Both at enqueue time AND inside `outboxWorker.ts` at dispatch time, participant status, non-deleted message check, and active-viewer suppression are re-verified.

---

## 4. Mobile & Verification Plan

- Extend `chatTypes.ts`, `chatService.ts`, `chatHelpers.ts`, `chatRealtimeClient.ts`, `useChatQueries.ts`, `notificationsService.ts`, `hooks.ts`, `nativeNotifications.ts`, `fcmService.ts`, `notificationRouting.ts`, and `RootNavigator.tsx`.
- Provide reusable Phase 3 components (`ReplyPreviewBanner`, `ReactionBar`, `MessageActionSheet`, `ChatPlaceholderScreen` updates preserving navigation tabs without building full Phase 4 Inbox/Thread visual redesign).
- Comprehensive tests:
  - Backend: `backend/tests/chatPhase3.test.ts` (replies, 15m edit window + history, soft delete privacy, reactions, authorized search + rate limit, FCM outbox enqueue, sender/pref/active-viewer/removed-participant suppression, retry + invalid-token cleanup) + full regression suite.
  - Mobile: `mobile/__tests__/chatPhase3.test.tsx` (reply state/cancel/scroll jump, edit/delete actions, reactions, debounced search, notification prefs, notification tap & cold-start/revoked deep linking, foreground suppression, socket sync) + full regression suite + Android `assembleDebug`.
