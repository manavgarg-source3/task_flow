# 10 — React Native Mobile Application Architecture

## 1. Folder Structure (Feature-Oriented)

```text
mobile/src/
├── app/
│   ├── App.tsx                  # Root providers (Redux, React Query, SafeArea, Theme)
│   ├── store.ts                 # Redux Toolkit store (auth, ui state)
│   └── queryClient.ts           # TanStack React Query config & retry rules
├── theme/
│   ├── tokens.ts                # Warm Minimal colors, spacing, radii, typography
│   └── components/              # Button, Input, StatusPill, TaskCard, LinkCard, LinkBuilder, BottomSheet
├── navigation/
│   ├── RootNavigator.tsx        # Splash -> AuthStack | ForcePassword | AdminTabs | EmployeeTabs
│   ├── AdminNavigator.tsx       # 5-tab Admin navigator + native stacks
│   ├── EmployeeNavigator.tsx    # 4-tab Employee navigator + native stacks
│   └── linking.ts               # Push notification & deep-link routing
├── services/
│   ├── apiClient.ts             # Axios instance + single-flight JWT refresh interceptor
│   ├── secureStorage.ts         # react-native-keychain wrapper for tokens
│   └── notifications.ts         # FCM permission, token registration, foreground/tap handlers
├── features/
│   ├── auth/                    # Login, ForgotPassword, ResetPassword, ChangePassword
│   ├── admin/                   # Dashboard, Employees, Tasks, SubmissionReview, Activity
│   ├── buzzer/                  # CallEmployeeScreen, BuzzerCallScreen, ForegroundBuzzerHost
│   ├── personal/                # PersonalProductivity, PersonalTaskList, PersonalTaskForm, PersonalTaskDetails, PersonalCategories
│   ├── employee/                # Home, MyTasks, TaskDetails, ProgressUpdate, WorkSubmission, History
│   └── shared/                  # NotificationCenter, Profile, Settings
└── utils/
    ├── urlValidator.ts          # Client-side HTTPS/HTTP URL validation & domain parser
    └── date.ts                  # UTC -> local timezone formatting & relative deadlines
```

---

## 2. State Management Split

| Concern | Tool | Rationale |
| :--- | :--- | :--- |
| **Auth Session & Role** | Redux Toolkit + Keychain | Holds `user`, `isAuthenticated`, `mustChangePassword` in memory; tokens persisted in `react-native-keychain`. |
| **Server Data & Caching** | TanStack React Query | Handles dashboards, task lists, task details, activity feeds, pull-to-refresh, and automatic cache invalidation on mutations. |
| **Form & Draft State** | React Hook Form + Zod | Validates Task Creation, Work Submission links, and mandatory Rejection feedback inline. |

### Single-Flight Token Refresh
If multiple parallel React Query requests receive `401 TOKEN_EXPIRED`, `apiClient.ts` queues concurrent requests behind a single `POST /auth/refresh` promise. Once rotated, queued requests replay with the new `accessToken`; if refresh fails, Redux clears auth state and navigates to `Login`.

---

## 3. Warm Minimal UI & Link-First Components

- **No File Pickers or Uploaders**: `CreateTask`, `EditTask`, and `WorkSubmission` use `LinkBuilder` (repeatable URL + optional label rows with inline validation) instead of native document/image pickers.
- **Safe External Link Opening**: `LinkCard` opens reference and submission URLs via `Linking.openURL` (or `InAppBrowser`) after verifying the `https://` / `http://` scheme.
- **Optimistic UX**: Notification read-state and Settings toggles update optimistically and roll back cleanly on error.

---

## 4. Personal Productivity Recurrence & Reminder UI (Phase 2)

- **Stack Registration**: Registers `PersonalOccurrenceDetails: { occurrenceId: string }` in both `AdminStackParamList` and `EmployeeStackParamList` while keeping Admin 5-tab and Employee 4-tab bottom bars unchanged.
- **Recurrence & Reminder Form (`PersonalTaskFormScreen`)**: Extends personal task creation/editing with opt-in `Repeat Schedule` (Daily/Weekly weekdays/Monthly rule & day-of-month/Custom unit, start & optional end date, local IANA timezone display, and explicit `This & Future` vs `Entire Schedule` edit impact selection) plus opt-in `Personal Reminders` (multi-reminder presets & custom date/time, disabled by default).
- **Occurrence & Overview Screens**: `PersonalTaskDetailsScreen` shows recurrence pattern, next occurrence, pause/resume/stop controls, and occurrence list; `PersonalOccurrenceDetailsScreen` enables complete, skip, scoped reschedule with confirmation modal, inline reminder add/snooze/dismiss/delete, and previous/future history; `PersonalProductivityScreen` surfaces compact sections for today's recurring schedule, missed occurrences, and upcoming scheduled instances; `personalReminderScheduler.ts` + `notificationRouting.ts` reconcile Notifee triggers and route `PERSONAL_TASK_REMINDER` notification taps to `PersonalOccurrenceDetails`.

---

## 5. Visual Analytics, Native SVG Charts & Reporting UI (Phase 3)

- **Native SVG Charting (`react-native-svg` 15.16.1)**: Reusable components under `mobile/src/features/analytics/components/` (`InteractiveTrendChart`, `StatusDonutChart`, `BreakdownBarList`, `CalendarHeatmap`, `PeriodComparisonCard`, `DateRangeFilterBar`) render responsive Warm Minimal line/bar trends with tappable data-point tooltips, donut rings, horizontal progress bars, and interactive calendar heatmaps without external bloat.
- **Role-Isolated Screens**:
  - **Shared Personal Analytics**: `PersonalAnalyticsScreen` and `PersonalMonthlyReportScreen` (accessible via `PersonalProductivityScreen`), displaying only caller's private personal tasks/occurrences + Employee's separate org summary block on `PersonalMonthlyReportScreen`.
  - **Employee Organization Analytics**: `EmployeeOrgAnalyticsScreen` (accessible via `EmployeeDashboardScreen`), showing assigned org task approval/on-time submission trends.
  - **Admin Organization Analytics**: `AdminOrgAnalyticsScreen` and `AdminOrgMonthlyReportScreen` (accessible via `AdminDashboardScreen`), displaying filterable organization KPIs, team trends, status donut, workload bars, and employee org performance (zero personal task metrics).

---

## 6. Employee Availability & Real-Time Presence Integration (Phase 1)

- **Authenticated Socket.IO Client (`mobile/src/services/socketClient.ts`)**: Connects `socket.io-client` using in-memory Bearer access token upon session restoration/login, emits `presence:heartbeat` every 25s, deduplicates incoming `eventId`s, updates TanStack Query availability caches (`myAvailability`, `adminAvailability`, `adminEmployeeAvailability`), reconciles missed state on `connect` / `reconnect` and `AppState` foregrounding, and tears down cleanly on logout or `auth:session_revoked`.
- **Employee Integration**: `EmployeeAvailabilityCard` embedded in `EmployeeDashboardScreen` (`UNCONFIRMED` -> Mark Available, `AVAILABLE` -> Start Break modal with 4 categories + optional expected return estimate, `ON_BREAK` -> elapsed timer + Back to Work), plus `EmployeeBreakHistoryScreen` on `EmployeeStackParamList` (preserving the 4-tab bar).
- **Admin Integration**: `AdminAvailabilitySummaryCard` on `AdminDashboardScreen` + `AdminAvailabilityScreen` and read-only `AdminEmployeeAvailabilityScreen` on `AdminStackParamList` (preserving the 5-tab bar), displaying work status (`AVAILABLE` / `ON_BREAK` / `UNCONFIRMED`) separately from connection state (`ONLINE` / `OFFLINE` and `lastSeenAt`).

---

## 7. Communication & Chat Feature UI & Real-Time Layer (Phases 1–4)

- **Shared Authenticated Socket Client (`socketClient.ts` + `mobile/src/features/chat/realtime/chatRealtimeClient.ts`)**: Extends the single app-wide Socket.IO connection via observer hooks (never creating a duplicate connection or storing tokens outside `tokenStorage.ts`), updates socket auth on access token rotation (`registerTokenRefreshedHandler`), auto-rejoins active conversations and catches up missed messages via `after` cursor on reconnect, synchronizes real-time `chat:message:edited`, `chat:message:deleted`, and `chat:message:reaction_updated` into TanStack Query caches, tracks `isViewingChatConversation(...)` for foreground local-notification suppression, and tears down typing/presence/dedup state cleanly on logout or `auth:session_revoked`.
- **Hooks & Controller (`useChatQueries.ts`, `useChatThreadController.ts`, `chatHelpers.ts`)**: Provides `useChatUnreadSummary`, `useDirectChatContacts`, `useConversationRealtimeSync`, `useChatTyping`, `useChatParticipantPresence`, `useOptimisticSendMessage` (`SENDING` -> `SENT` / `DELIVERED` / `READ` / `FAILED` with `clientMessageId` retry), `useEditMessage`, `useDeleteMessage`, `useToggleMessageReaction`, `useDebouncedChatSearch`, `useMessageContextJump`, `useReplyDraft`, `useChatNotificationPreferences`, and the unified `useChatThreadController` shared across direct chats and task discussions.
- **User-Facing Warm Minimal Screens & Components (`mobile/src/features/chat/`)**:
  - **Screens**: `ChatInboxScreen` (`All`/`Unread`/`Direct`/`Tasks` filters, contact picker modal via `/conversations/contacts`), `DirectChatScreen` (1-to-1 chat, live presence, delivery states, reply/edit/delete/react/retry), `TaskDiscussionScreen` (sticky Task Context Header, compact `TaskSystemMessage` timeline cards, `View Task` shortcut, revoked-access state), and `ChatSearchScreen` (debounced search with context jumps).
  - **Components**: `ConversationListItem`, `MessageList`, `MessageBubble`, `TaskSystemMessage`, `MessageComposer`, `MessageActionMenu`, `MessageStatusIndicator`, `ChatTypingIndicator`, `ChatPresenceIndicator`, `ReplyPreviewBanner`, `ReactionBar`, `ChatEmptyState`, and `ChatLoadingState`.
  - **Entry Points & Navigation Preserved**: Admin 5-tab (`Overview`, `Tasks`, `Employees`, `Activity`, `Profile`) and Employee 4-tab (`Home`, `MyTasks`, `Notifications`, `Profile`) bottom bars remain unchanged. Header Messages icons + live unread badges appear on `AdminDashboardScreen` and `EmployeeDashboardScreen`; `EmployeeDetailsScreen` adds `Message Employee`; `AdminTaskDetailsScreen` and `EmployeeTaskDetailsScreen` expose `Open Task Discussion`; `SettingsScreen` provides separate `Chat Notifications` switches; and `notificationRouting.ts` deep links directly into `DirectChat` or `TaskDiscussion`.
