# TaskFlow Communication & Chat System — Phase 4 Implementation Plan

**Phase**: 4 of 4 — Complete Mobile UI/UX, Inbox, Chat Screens & Final Integration QA  
**Date**: 2026-12-09  
**Prerequisites Reviewed**:
- [`chat-phase-1-report.md`](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/implementation/chat-phase-1-report.md)
- [`chat-phase-2-report.md`](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/implementation/chat-phase-2-report.md)
- [`chat-phase-3-report.md`](file:///c:/Users/Central%20library/Desktop/Task_manager/docs/implementation/chat-phase-3-report.md)

---

## 1. Existing Architecture, UI & Navigation Findings

1. **No Phase 3.1 Hardening Report Present**: Only Phases 1–3 reports exist; Phase 3 report explicitly notes that physical-device APNs/FCM push delivery has not yet been tested on real Android/iOS hardware (automated backend worker tests and mocked FCM client tests passed).
2. **Backend Readiness (`backend/src/modules/chat/`, `backend/src/realtime/`)**:
   - Canonical `DIRECT` and `TASK` conversations, cursor pagination (`cursor`, `after`, `aroundMessageId`), transactional `POST /messages` + `NotificationOutbox` enqueue, 15-minute `PATCH` edit + `MessageEditHistory`, soft `DELETE` redaction, emoji reactions, `pg_trgm` `/conversations/search`, Socket.IO typing/presence/receipts/edits/deletes/reactions, and `NotificationPreference` chat flags are implemented and passing.
   - **Minor Integration Defect Identified**: Employees currently lack an endpoint to discover their organization's active `ADMIN` user(s) when initiating a brand-new direct conversation from the Inbox (Admins already have `/employees`, whereas Employees cannot call Admin-only `/employees`). Similarly, filtering the Inbox specifically to `Unread` conversations at the server pagination level requires an optional `unreadOnly` boolean query filter on `GET /conversations`. We will add `GET /conversations/contacts` (role-scoped strictly to opposite role within caller's `organizationId`) and optional `unreadOnly` query filter on `GET /conversations`, keeping all existing authorization, `Employee ↔ Employee` blocks, and `PersonalTask` separation unchanged.
3. **Mobile Infrastructure Readiness (`mobile/src/features/chat/`, `mobile/src/services/`)**:
   - `chatService.ts`, `queryKeys.ts`, `chatTypes.ts`, `chatHelpers.ts`, `chatRealtimeClient.ts`, and `useChatQueries.ts` already implement queries, optimistic sends/retries, reply drafts, edit/delete/reaction mutations, debounced search, typing/presence observers, read acks, and notification preference hooks.
   - `ReplyPreviewBanner.tsx` and `ReactionBar.tsx` exist cleanly under `mobile/src/features/chat/components/`.
4. **Navigation & Entry Points Gaps**:
   - `AdminNavigator` keeps 5 bottom tabs (`Overview`, `Tasks`, `Employees`, `Activity`, `Profile`) and `EmployeeNavigator` keeps 4 bottom tabs (`Home`, `MyTasks`, `Notifications`, `Profile`) — we will preserve both tab structures unchanged.
   - Stack routes currently register only `ChatPlaceholder`; Phase 4 adds `ChatInbox`, `DirectChat`, `TaskDiscussion`, and `ChatSearch` (keeping `ChatPlaceholder` only as a thin alias or removing placeholder copy from navigation targets so deep links open `DirectChat` / `TaskDiscussion`).
   - `AdminDashboardScreen` and `EmployeeDashboardScreen` headers lack Messages + unread badge shortcuts; `EmployeeDetailsScreen` lacks a "Message" button; `AdminTaskDetailsScreen` and `EmployeeTaskDetailsScreen` lack a "Task Discussion" entry point; `SettingsScreen` lacks toggles for `chatDirectPushEnabled`, `chatTaskPushEnabled`, and `chatMuteActiveConversation`.
5. **Design System Compliance (`mobile/src/theme/`)**:
   - Strict Warm Minimal tokens (`bgPrimary: #F5F1E9`, `bgSecondary: #EEE9DF`, `surface: #FFFCF7`, `textPrimary: #292A26`, `textSecondary: #77766E`, `accentPrimary: #A66B52`, `accentSoft: #EFE0D6`, `accentSage: #75816B`, `border: #E5DED2`, `success: #64816A`, `warning: #B68A49`, `error: #B65F52`, Plus Jakarta Sans typography, 44–48px touch targets).

---

## 2. Target Screens & Navigation Architecture

### Stack Routes Added to `AdminStackParamList` & `EmployeeStackParamList`
- `ChatInbox`: `{ initialFilter?: 'ALL' | 'UNREAD' | 'DIRECT' | 'TASK' } | undefined`
- `DirectChat`: `{ conversationId?: string; recipientId?: string; recipientName?: string; highlightMessageId?: string }`
- `TaskDiscussion`: `{ taskId?: string; conversationId?: string; title?: string; highlightMessageId?: string }`
- `ChatSearch`: `{ conversationId?: string; conversationTitle?: string } | undefined`

### Header & Screen Entry Points (Preserving Existing Bottom Tabs)
1. **Admin Header (`AdminDashboardScreen`)**: Messages icon button with numeric/dot badge (powered by `useChatUnreadSummary`) next to Call/Notifications icons -> `ChatInbox`.
2. **Employee Header (`EmployeeDashboardScreen`)**: Messages icon button with unread badge right-aligned in the greeting header -> `ChatInbox`.
3. **Employee Profile (`EmployeeDetailsScreen`)**: Secondary "Message" button -> calls `createOrGetDirectConversation({ employeeId })` -> `DirectChat`.
4. **Organization Task Details (`AdminTaskDetailsScreen`, `EmployeeTaskDetailsScreen`)**: "Task Discussion" entry button (header action & summary strip link) -> `TaskDiscussion` (`{ taskId, title: task.title }`). Personal tasks (`PersonalTask*Screen`) remain untouched and excluded.
5. **Notification Deep Linking (`notificationRouting.ts`, `RootNavigator.tsx`)**: Routes `CHAT_TASK_MESSAGE` / `conversationType === 'TASK'` notifications directly to `TaskDiscussion`, and `CHAT_DIRECT_MESSAGE` / `DIRECT` replies directly to `DirectChat` (preserving `highlightMessageId` & cold-start/revoked access handling).
6. **Settings (`SettingsScreen.tsx`)**: Adds a dedicated **"Chat Notifications"** section (`chatDirectPushEnabled`, `chatTaskPushEnabled`, `chatMuteActiveConversation`) visibly separated from **"Notifications"** (`pushEnabled`, `emailEnabled`, `deadlineReminders`, `buzzerEnabled`).

---

## 3. Component & Screen Architecture (`mobile/src/features/chat/`)

### Screens
- `ChatInboxScreen.tsx`: Warm Minimal header ("Messages", Search action, `+ New` contact picker modal sourced from `/conversations/contacts`), `FilterChips` (`All`, `Unread`, `Direct`, `Tasks`), FlatList of `ConversationListItem` with backend ordering, pull-to-refresh, cursor pagination ("Load older conversations" / `onEndReached`), offline/reconnecting strip, skeleton loading, empty inbox/filter states, and inline retry error state.
- `DirectChatScreen.tsx`: Participant header (back button, `Avatar`, name, role/job title, `ChatPresenceIndicator`, Search-in-chat shortcut), offline/reconnecting/session banner, `MessageList` (date dividers, incoming/outgoing Warm Minimal bubbles, reply preview tap-to-jump, edited tag, soft-delete placeholder, `ReactionBar`, `MessageStatusIndicator`, optimistic retry banner on `FAILED`), typing footer (`ChatTypingIndicator`), `ReplyPreviewBanner` / inline edit banner, `MessageComposer` (4,000-char limit indicator, KeyboardAvoidingView + safe areas, send/save button, zero file/media/call pickers), and accessible `MessageActionMenu` modal (Reply, React, Edit within 15m, Delete with ConfirmModal, Copy via RN Clipboard/safe handler).
- `TaskDiscussionScreen.tsx`: Task header with back navigation + "View Task" jump to `AdminTaskDetails` / `EmployeeTaskDetails`, sticky Warm Ivory/Sand **Task Context Header** (Title, `StatusPill`, `PriorityPill`, Deadline, Assignee/Participant summary), compact timeline-style `TaskSystemMessage` cards interleaved with user chat bubbles, same `MessageList` / `MessageComposer` / `MessageActionMenu` / `ChatTypingIndicator` / reply jump / search actions, and dedicated revoked-access view (`403` / `404`).
- `ChatSearchScreen.tsx`: Debounced server-backed `/conversations/search` (`useDebouncedChatSearch`) supporting global authorized or conversation-scoped search, sender/conversation/date context rows, reply indicator, loading/empty/min-2-char/error/rate-limit states, cursor load-more, and tap-to-open `DirectChat` / `TaskDiscussion` with `highlightMessageId` auto-scroll + temporary highlight ring.

### Modular Components (`mobile/src/features/chat/components/`)
- `ConversationListItem.tsx`: Unified row for `DIRECT` (user avatar + live `ChatPresenceIndicator`) and `TASK` (structured task badge + task status chip + title + last message preview + timestamp + unread badge).
- `MessageList.tsx`: Shared `FlatList` message viewport with date-group headers, pagination ("Load older messages"), scroll-to-message & flash highlight (`highlightMessageId`), and empty/loading/error handling.
- `MessageBubble.tsx`: Role/sender-aware Warm Minimal bubble (`surface` for incoming, `accentSoft` / Warm Sand tint for outgoing), long-press + explicit accessible action button (`...` / `"Message actions"`), reply quote box (tap to jump to original), deleted placeholder, `"Edited"` label, `ReactionBar`, `MessageStatusIndicator` (`SENDING` / `SENT` / `DELIVERED` / `READ` / `FAILED`), and tap-to-retry for `FAILED`.
- `TaskSystemMessage.tsx`: Compact timeline pill card with neutral Warm Sand styling, subtle icon per event (`TASK_ASSIGNED`, `TASK_REASSIGNED`, `DEADLINE_CHANGED`, `PRIORITY_CHANGED`, `TASK_SUBMITTED`, `TASK_APPROVED`, `TASK_REJECTED`), timestamp, and optional reply button.
- `MessageComposer.tsx`: Keyboard-safe input + character counter (`4000` max, live counter near limit) + active reply or edit banner + accessible Send/Save button.
- `MessageActionMenu.tsx`: Accessible modal sheet offering Reply, Quick Emoji Reactions (`👍 ❤️ 😂 🎉 😮 🙏 🔥 👏 ✅ 👀`), Edit (only eligible own message inside 15m window), Delete (with `ConfirmModal`), and Copy Text (when non-deleted).
- `MessageStatusIndicator.tsx`: Clock (`Sending`), single check (`Sent`), double check muted (`Delivered`), double check sage/terracotta (`Read`), error/retry icon (`Failed`).
- `ChatTypingIndicator.tsx`: Animated/subtle inline typing status (`Admin is typing...`, `Employee is typing...`, or actor name in Task Discussions).
- `ChatPresenceIndicator.tsx`: Small sage dot (`Online`) vs muted dot (`Last seen ...`) cleanly labelled separately from Work Availability / Break status.
- `ChatEmptyState.tsx` & `ChatLoadingState.tsx`: Warm Minimal skeletons & clear empty/revoked/offline feedback.
- Existing `ReplyPreviewBanner.tsx` & `ReactionBar.tsx`: Reused directly inside `MessageComposer` and `MessageBubble`.

---

## 4. State Handling & Error Matrix

| State | Screen / Component Handling |
|---|---|
| Loading | `ChatLoadingState` shimmer/card skeleton in Inbox, Thread, Search |
| Empty | Custom Warm Minimal empty states for Inbox, Filter, Search (<2 chars vs no matches), New Conversation |
| Failed Send | Inline `"Failed to send · Tap to retry"` on bubble with idempotent `clientMessageId` resend |
| Offline / Socket Down | Subtle `"Reconnecting..."` strip using `getSocketInstance()?.connected` + network error banner without hiding cached messages |
| Access Revoked (`403`/`404`) | Safe inline "Conversation Unavailable / Access Revoked" view masking message body & disabling composer |
| Edit Window Expired (`409`) | Inline toast/notice inside composer + refreshing message state without losing user text |
| Expired Session | Existing `apiClient` / `RootNavigator` session-expired signOut notice |

---

## 5. Testing & Verification Strategy

1. **Backend Regression + Additions**:
   - Add integration tests for `GET /conversations/contacts` (`ADMIN` gets active org employees; `EMPLOYEE` gets active org admins; cross-org/self excluded) and `GET /conversations?unreadOnly=true`.
   - Re-run full Prisma checks, TypeScript, ESLint, Build, and Jest suite (`87+` tests).
2. **Mobile Jest Suite**:
   - Comprehensive Phase 4 tests (`__tests__/chatPhase4.test.tsx`) covering Inbox filters/unread/contacts modal/empty/error/offline states, `DirectChatScreen` send/reply/edit/delete/react/delivery/typing/presence/retry, `TaskDiscussionScreen` context header/system timeline/view-task/revoked access, `ChatSearchScreen` results & navigation jump, `SettingsScreen` chat notification toggles independent of task reminders/buzzer, updated `notificationRouting.ts` deep links (`DirectChat` & `TaskDiscussion`), and existing Admin/Employee navigation regression checks.
3. **Android Build & Live Dual-Emulator QA**:
   - `.\gradlew.bat assembleDebug --max-workers=1`.
   - Install updated debug APK onto both running Android emulators (`emulator-5554` as Admin, `emulator-5556` as Employee) connected to live backend (`http://10.0.2.2:4001/api/v1`) and verify real end-to-end UI flows across both screens via ADB UI snapshots & interactions.
4. **Scope & Device Boundary Check**:
   - iOS native Simulator/physical-device verification requires macOS/Xcode (unavailable on Windows host) and live physical-device FCM push token testing requires physical hardware; both will be stated clearly in the final report.
