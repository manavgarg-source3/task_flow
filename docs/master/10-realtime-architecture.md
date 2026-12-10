# 10 — Real-Time Architecture (Socket.IO)

## 1. Server Lifecycle & Authentication (`backend/src/realtime/socketServer.ts`)
- **Transport**: Single Socket.IO `4.8.4` server attached to the Express HTTP server (`transports: ['websocket', 'polling']`), CORS restricted to missing `Origin` (native apps) or `env.corsOriginsList`.
- **Handshake Auth (`io.use`)**: Extracts JWT from `socket.handshake.auth?.token` or `Authorization: Bearer ...` and calls `verifyAuthenticatedToken(token, env)` (verifies JWT signature + queries DB `User` for active status & `mustChangePassword === false`). Rejects expired, missing, password-pending, or deactivated sessions.
- **Server-Derived Rooms** (joined strictly by server logic on handshake/validated event — arbitrary client room names are never accepted):
  - `user:{userId}`: joined by all authenticated sockets.
  - `org:{organizationId}:admins`: joined only by `ADMIN` sockets.
  - `conversation:{conversationId}`: joined only via `chat:conversation:join` after `canUserSubscribeToConversation` validates organization, active `ConversationParticipant`, and (for `TASK`) active assignment or active `TeamMembershipSnapshot` batch participation / Admin role.

---

## 2. REST vs Socket.IO Division of Responsibility
- **Authoritative Writes via REST (`/api/v1`)**: Creating direct/task conversations, sending/editing/deleting chat messages, reacting, searching, changing work availability/breaks, sending/acknowledging/canceling Office Buzzers, and task lifecycle transitions are **always persisted first via PostgreSQL REST transactions**.
- **Real-Time Transport via Socket.IO**: Typing indicators (`chat:typing:*` — in-memory only, zero DB writes), connection heartbeats (`presence:heartbeat`), low-latency delivery/read acknowledgements (`chat:message:delivered`, `chat:message:read` delegate to the same transactional service helpers as REST), and post-commit push fan-out of committed state (`chat:message:new`, `employee:availability:updated`, etc.).

---

## 3. Event Inventory

### Client -> Server (`socketServer.ts`)
1. `presence:heartbeat`: Refreshes in-memory socket TTL in both `PresenceTracker` & `ChatPresenceTracker` (DB `lastSeenAt` throttled to >= 15s).
2. `chat:conversation:join` `{ conversationId }`: Validates access and joins `conversation:{conversationId}`.
3. `chat:conversation:leave` `{ conversationId }`: Leaves room and clears active typing if last socket for that user.
4. `chat:message:delivered` `{ conversationId, messageIds }`: Runs `acknowledgeMessagesDelivered` (`recipientId === auth.userId`), emits `chat:message:delivery_updated`.
5. `chat:message:read` `{ conversationId, upToMessageId? }`: Runs `markConversationRead`, emits `chat:message:delivery_updated`, `chat:message:read_updated`, `chat:conversation:unread_updated`.
6. `chat:typing:start` / `chat:typing:stop` `{ conversationId }`: Authorizes participant, manages 6s expiry timer, broadcasts `chat:typing:updated`.

### Server -> Client (`availabilityEvents.ts`, `chatEvents.ts`, `socketServer.ts`)
- **Availability/Security**: `employee:availability:updated`, `employee:break:started`, `employee:break:ended`, `employee:presence:updated` (sent to `org:{orgId}:admins` + `user:{empId}`); `auth:session_revoked` (emitted on employee deactivation before forceful socket disconnect).
- **Meetings (`meetingEvents.ts`)**: `meeting:created`, `meeting:updated`, `meeting:cancelled`, `meeting:completed` (emitted strictly to `org:{orgId}:admins` + `user:{id}` rooms for current & previously invited participants so calendar/upcoming views refresh in real time without global broadcast).
- **Chat**: `chat:message:new`, `chat:message:edited`, `chat:message:deleted`, `chat:message:reaction_updated`, `chat:conversation:updated` (sent to participant `user:{id}` rooms; includes `TASK_CANCELLED` system timeline events for cancelled tasks & assignment batches); `chat:message:delivery_updated`, `chat:message:read_updated`, `chat:typing:updated` (sent to `conversation:{id}`); `chat:conversation:unread_updated` (to `user:{id}`); `chat:presence:updated` (to verified active co-participants via `getChatCoParticipantIds`); `chat:sync:required` (`PARTICIPANT_REVOKED`, sent to removed users including explicit batch participant removal after `socketsLeave`).

---

## 4. Mobile Socket Client (`socketClient.ts` & `chatRealtimeClient.ts`)
- Single shared `socket.io-client` connection per authenticated app session (`reconnectionAttempts: Infinity`), emitting `presence:heartbeat` every **30s** (configurable via `PRESENCE_HEARTBEAT_INTERVAL_MS`).
- Server-side `PresenceTracker` and `presenceExpiryWorker` mark active `ONLINE` sessions `CONNECTION_LOST` on abrupt disconnect or `>90s` stale heartbeat (`PRESENCE_STALE_THRESHOLD_MS`), reconcile `CONNECTION_LOST -> ONLINE` on reconnect/heartbeat without creating duplicate sessions, and expire stale sessions to `OFFLINE` (`STALE_EXPIRED`) after `PRESENCE_EXPIRY_TIMEOUT_MS` (default `300s`). App-open alone never creates an online session.
- Deduplicates incoming events via bounded `seenEventIds` queues (`200` availability, `300` chat) and handles token refresh seamlessly (`registerTokenRefreshedHandler -> refreshSocketAuthToken`).
- **Cache Updates Without Refetch Flicker**: Incoming `chat:message:new`, `edited`, `deleted`, `reaction_updated`, `delivery_updated`, `read_updated`, and `unread_updated` update TanStack Query caches in-place via `setQueriesData`; `chat:conversation:updated` only invalidates `queryKeys.chatConversationsRoot` and `queryKeys.chatUnreadSummary` (never invalidating active thread `chatConversationMessagesRoot` caches).
- **Reconnection Recovery**: `reconcileAvailabilityAfterReconnect` invalidates availability queries; `reconcileChatAfterReconnect` re-emits `chat:conversation:join` for open rooms, syncs inbox/unread summary, fetches missed messages via `?after=<createdAt>|<id>`, merges chronologically, and ACKs delivery.

---

## 5. Multi-Device, Single-Instance & Separate-Worker Limitations
1. **In-Memory Adapter Only**: Socket.IO uses the default in-memory adapter (no Redis adapter). Running multiple backend API instances will break cross-instance room fan-out, `socketsLeave`, and presence tracking.
2. **Stale Heartbeat Sweep**: `sweepExpiredHeartbeats` (`timeout 60s`) currently sweeps `PresenceTracker` (Employee work availability presence), NOT `ChatPresenceTracker` (chat presence relies on TCP `disconnect` + `reconcileStartupPresence`).
3. **Separate Worker Process Limitation**: `worker.ts` runs as a separate Node process without `createSocketServer`, so `activeChatTransport` is `null` inside `outboxWorker.ts` — meaning active-conversation push suppression works at **enqueue time** (`sendConversationMessage` in `server.ts`), while the **worker-side** active-viewer check (`isUserActivelyViewingChatConversation`) returns `false` when API & worker run as separate processes.
4. **No Dedicated Buzzer Socket Events**: Office Buzzer uses FCM push + 15s polling (`useReceivedBuzzerCalls`) rather than Socket.IO events.
