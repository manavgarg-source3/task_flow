# 05 — Screen and Navigation Inventory

## 1. Navigation Architecture Overview (`mobile/src/app/navigation/`)

- **Root Guard (`RootNavigator.tsx`)**:
  - `!isHydrated` -> `SplashScreen`
  - `!isAuthenticated || !user` -> `AuthNavigator` (`Login`, `ForgotPassword`, `ResetPassword`)
  - `user.mustChangePassword === true` -> `ChangePasswordScreen`
  - `user.role === 'ADMIN'` -> `AdminNavigator` (`AdminTabs` 5-tab bottom bar + Native Stack)
  - `user.role === 'EMPLOYEE'` -> `EmployeeNavigator` (`EmployeeTabs` 4-tab bottom bar + Native Stack)
- **Deep Linking (`notificationRouting.ts`, `fcmService.ts`, `nativeNotifications.ts`)**: No URL `linking` prop is configured on `NavigationContainer`. Deep links execute exclusively from FCM/Notifee tap payloads queued in `pendingTapRef` and dispatched via `resolveNotificationNavigation` once hydrated, authenticated, and past `mustChangePassword`.
- **Android Hardware Back**: Uses React Navigation defaults + `Modal.onRequestClose` handlers (`ConfirmModal`, `TakeBreakModal`, `ForegroundBuzzerHost`, `MessageActionMenu`, contact/reassign modals). No custom `BackHandler` listeners exist. *(Note: On root `ChangePassword` gate, `AppHeader` still shows a back button even though `navigation.canGoBack()` is `false`.)*

---

## 2. Navigation Diagrams

### Admin Navigation Map
```mermaid
flowchart TD
  Root["RootNavigator (ADMIN)"] --> AdminTabs["AdminTabs (BottomTabBar)"]
  AdminTabs --> Overview["Overview: AdminDashboardScreen"]
  AdminTabs --> Tasks["Tasks: AdminTaskListScreen"]
  AdminTabs --> Employees["Employees: EmployeeListScreen"]
  AdminTabs --> Activity["Activity: ActivityHistoryScreen"]
  AdminTabs --> Profile["Profile: ProfileScreen"]

  Overview --> ChatInbox["ChatInboxScreen"]
  Overview --> NotificationCenter["NotificationCenterScreen"]
  Overview --> CreateTask["AdminTaskFormScreen"]
  Overview --> CallEmployee["CallEmployeeScreen"]
  Overview --> AdminAvailability["AdminAvailabilityScreen"]
  Overview --> AdminOrgAnalytics["AdminOrgAnalyticsScreen"]
  Overview --> PersonalProductivity["PersonalProductivityScreen"]

  Tasks --> AdminTaskDetails["AdminTaskDetailsScreen"]
  AdminTaskDetails --> EditTask["AdminTaskFormScreen"]
  AdminTaskDetails --> SubmissionReview["SubmissionReviewScreen"]
  AdminTaskDetails --> TaskDiscussion["TaskDiscussionScreen"]

  Employees --> AddEmployee["AddEmployeeScreen"]
  Employees --> EmployeeDetails["EmployeeDetailsScreen"]
  EmployeeDetails --> EmployeePerformance["EmployeePerformanceScreen"]
  EmployeeDetails --> AdminEmpAvail["AdminEmployeeAvailabilityScreen"]
  EmployeeDetails --> DirectChat["DirectChatScreen"]

  ChatInbox --> DirectChat
  ChatInbox --> TaskDiscussion
  ChatInbox --> ChatSearch["ChatSearchScreen"]

  AdminOrgAnalytics --> AdminOrgReport["AdminOrgMonthlyReportScreen"]
  Profile --> Settings["SettingsScreen"]
  Settings --> ChangePassword["ChangePasswordScreen"]
```

### Employee Navigation Map
```mermaid
flowchart TD
  Root["RootNavigator (EMPLOYEE)"] --> EmpTabs["EmployeeTabs (BottomTabBar)"]
  Root -. "Foreground/Tap Modal" .-> BuzzerHost["ForegroundBuzzerHost"]
  BuzzerHost --> BuzzerCall["BuzzerCallScreen"]

  EmpTabs --> Home["Home: EmployeeDashboardScreen"]
  EmpTabs --> MyTasks["MyTasks: MyTasksScreen"]
  EmpTabs --> Notifications["Notifications: NotificationCenterScreen"]
  EmpTabs --> Profile["Profile: ProfileScreen"]

  Home --> ChatInbox["ChatInboxScreen"]
  Home --> BuzzerCall
  Home --> EmpBreakHist["EmployeeBreakHistoryScreen"]
  Home --> EmpOrgAnalytics["EmployeeOrgAnalyticsScreen"]
  Home --> RejectedTasks["RejectedTasksScreen"]
  Home --> PersonalProductivity["PersonalProductivityScreen"]

  MyTasks --> EmpTaskDetails["EmployeeTaskDetailsScreen"]
  EmpTaskDetails --> ProgressUpdate["ProgressUpdateScreen"]
  EmpTaskDetails --> WorkSubmission["WorkSubmissionScreen"]
  EmpTaskDetails --> TaskDiscussion["TaskDiscussionScreen"]

  ChatInbox --> DirectChat["DirectChatScreen"]
  ChatInbox --> TaskDiscussion
  ChatInbox --> ChatSearch["ChatSearchScreen"]

  Profile --> SubmissionHistory["SubmissionHistoryScreen"]
  Profile --> RejectedTasks
  Profile --> PersonalProductivity
  Profile --> Settings["SettingsScreen"]
  Settings --> ChangePassword["ChangePasswordScreen"]
```

---

## 3. Complete Screen Inventory

| Screen Name | Route Name(s) | File Path (`mobile/src/`) | Allowed Role(s) | Route Params | Status |
|---|---|---|---|---|---|
| **Splash** | `Splash` | `features/auth/screens/SplashScreen.tsx` | Pre-hydration | None | Complete |
| **Login** | `Login` | `features/auth/screens/LoginScreen.tsx` | Unauth | None | Complete |
| **Forgot Password** | `ForgotPassword` | `features/auth/screens/ForgotPasswordScreen.tsx` | Unauth | `{ prefillEmail?: string }` | **UI Complete / Backend Missing (404)** |
| **Reset Password** | `ResetPassword` | `features/auth/screens/ResetPasswordScreen.tsx` | Unauth | `{ email: string }` | **UI Complete / Backend Missing (404)** |
| **Change Password** | `ChangePassword` | `features/auth/screens/ChangePasswordScreen.tsx` | Root gate / Both | None | Complete |
| **Admin Dashboard** | `Overview` (Tab) | `features/dashboard/screens/AdminDashboardScreen.tsx` | `ADMIN` | None | Complete |
| **Admin Task List** | `Tasks` (Tab) | `features/tasks/screens/AdminTaskListScreen.tsx` | `ADMIN` | `{ initialFilter?: ... }` | Complete |
| **Employee List** | `Employees` (Tab) | `features/employees/screens/EmployeeListScreen.tsx` | `ADMIN` | None | Complete |
| **Activity History** | `Activity` (Tab) | `features/dashboard/screens/ActivityHistoryScreen.tsx` | `ADMIN` | None | Complete |
| **Admin Task Form** | `CreateTask`, `EditTask` | `features/tasks/screens/AdminTaskFormScreen.tsx` | `ADMIN` | `{ preselectedEmployeeId?: string; preselectedTeamId?: string }` / `{ taskId: string }` | Complete (Prompt 2 target/mode/snapshot flow; Edit initial state caveat) |
| **Admin Task Details** | `AdminTaskDetails` | `features/tasks/screens/AdminTaskDetailsScreen.tsx` | `ADMIN` | `{ taskId: string }` | Complete |
| **Assignment Group Details** | `AssignmentGroupDetails` | `features/tasks/screens/AssignmentGroupDetailsScreen.tsx` | `ADMIN` | `{ groupId: string }` | Complete |
| **Submission Review** | `SubmissionReview` | `features/tasks/screens/SubmissionReviewScreen.tsx` | `ADMIN` | `{ taskId: string }` | Complete |
| **Add Employee** | `AddEmployee` | `features/employees/screens/AddEmployeeScreen.tsx` | `ADMIN` | None | Complete (omits phone on submit) |
| **Employee Details** | `EmployeeDetails` | `features/employees/screens/EmployeeDetailsScreen.tsx` | `ADMIN` | `{ employeeId: string }` | Complete |
| **Employee Performance** | `EmployeePerformance` | `features/employees/screens/EmployeePerformanceScreen.tsx` | `ADMIN` | `{ employeeId: string }` | **Partial (hardcoded empty submissions, ignores range)** |
| **Admin Availability** | `AdminAvailability` | `features/availability/screens/AdminAvailabilityScreen.tsx` | `ADMIN` | None | Complete |
| **Admin Employee Availability** | `AdminEmployeeAvailability` | `features/availability/screens/AdminEmployeeAvailabilityScreen.tsx` | `ADMIN` | `{ employeeId: string }` | Complete |
| **Call Employee** | `CallEmployee` | `features/buzzer/screens/CallEmployeeScreen.tsx` | `ADMIN` | `{ preselectedEmployeeId?: string }` | Complete |
| **Admin Org Analytics** | `AdminOrgAnalytics` | `features/analytics/screens/AdminOrgAnalyticsScreen.tsx` | `ADMIN` | None | Complete |
| **Admin Org Monthly Report** | `AdminOrgMonthlyReport` | `features/analytics/screens/AdminOrgMonthlyReportScreen.tsx` | `ADMIN` | None | Complete |
| **Employee Dashboard** | `Home` (Tab) | `features/dashboard/screens/EmployeeDashboardScreen.tsx` | `EMPLOYEE` | None | Complete |
| **My Tasks** | `MyTasks` (Tab) | `features/tasks/screens/MyTasksScreen.tsx` | `EMPLOYEE` | `{ initialFilter?: ... }` | Complete |
| **Employee Task Details** | `EmployeeTaskDetails` | `features/tasks/screens/EmployeeTaskDetailsScreen.tsx` | `EMPLOYEE` | `{ taskId: string }` | Complete |
| **Progress Update** | `ProgressUpdate` | `features/tasks/screens/ProgressUpdateScreen.tsx` | `EMPLOYEE` | `{ taskId: string }` | Complete |
| **Work Submission** | `WorkSubmission` | `features/tasks/screens/WorkSubmissionScreen.tsx` | `EMPLOYEE` | `{ taskId: string }` | Complete |
| **Submission History** | `SubmissionHistory` | `features/tasks/screens/SubmissionHistoryScreen.tsx` | `EMPLOYEE` | None | Complete |
| **Rejected Tasks** | `RejectedTasks` | `features/tasks/screens/RejectedTasksScreen.tsx` | `EMPLOYEE` | None | Complete |
| **Buzzer Call** | `BuzzerCall` | `features/buzzer/screens/BuzzerCallScreen.tsx` | `EMPLOYEE` | `{ buzzerId?: string }` | Complete (Android audio; iOS silent) |
| **Employee Org Analytics** | `EmployeeOrgAnalytics` | `features/analytics/screens/EmployeeOrgAnalyticsScreen.tsx` | `EMPLOYEE` | None | Complete |
| **Employee Break History** | `EmployeeBreakHistory` | `features/availability/screens/EmployeeBreakHistoryScreen.tsx` | `EMPLOYEE` | None | Complete |
| **Notification Center** | `NotificationCenter` / `Notifications` | `features/notifications/screens/NotificationCenterScreen.tsx` | Both | None | Complete |
| **Profile** | `Profile` (Tab) | `features/profile/screens/ProfileScreen.tsx` | Both | None | Complete |
| **Settings** | `Settings` | `features/profile/screens/SettingsScreen.tsx` | Both | None | Complete |
| **Personal Productivity** | `PersonalProductivity` | `features/personal/screens/PersonalProductivityScreen.tsx` | Both | None | Complete |
| **Personal Task List** | `PersonalTaskList` | `features/personal/screens/PersonalTaskListScreen.tsx` | Both | `{ initialView?: PersonalTaskViewFilter }` | Complete |
| **Personal Task Form** | `PersonalTaskForm` | `features/personal/screens/PersonalTaskFormScreen.tsx` | Both | `{ taskId?: string; recurrenceOnly?: boolean }` | Complete |
| **Personal Task Details** | `PersonalTaskDetails` | `features/personal/screens/PersonalTaskDetailsScreen.tsx` | Both | `{ taskId: string }` | Complete |
| **Personal Occurrence Details** | `PersonalOccurrenceDetails` | `features/personal/screens/PersonalOccurrenceDetailsScreen.tsx` | Both | `{ occurrenceId: string }` | Complete |
| **Personal Categories** | `PersonalCategories` | `features/personal/screens/PersonalCategoriesScreen.tsx` | Both | None | Complete |
| **Personal Analytics** | `PersonalAnalytics` | `features/analytics/screens/PersonalAnalyticsScreen.tsx` | Both | None | Complete |
| **Personal Monthly Report** | `PersonalMonthlyReport` | `features/analytics/screens/PersonalMonthlyReportScreen.tsx` | Both | None | Complete |
| **Chat Inbox** | `ChatInbox` | `features/chat/screens/ChatInboxScreen.tsx` | Both | `{ initialFilter?: 'ALL'\|'UNREAD'\|'DIRECT'\|'TASK' }` | Complete |
| **Direct Chat** | `DirectChat` | `features/chat/screens/DirectChatScreen.tsx` | Both | `{ conversationId?, recipientId?, recipientName?, highlightMessageId? }` | Complete |
| **Task Discussion** | `TaskDiscussion` | `features/chat/screens/TaskDiscussionScreen.tsx` | Both | `{ taskId?, assignmentGroupId?, conversationId?, title?, highlightMessageId? }` | Complete |
| **Chat Search** | `ChatSearch` | `features/chat/screens/ChatSearchScreen.tsx` | Both | `{ conversationId?, conversationTitle? }` | Complete |
| **Chat Placeholder** | `ChatPlaceholder` | `features/chat/screens/ChatPlaceholderScreen.tsx` | Both (legacy) | `ChatPlaceholderRouteParams` | **Placeholder (unused/unreachable)** |
| **Generic Placeholder** | None | `components/layout/PlaceholderScreen.tsx` | N/A | N/A | **Unused file** |

---

## 4. Deep-Link Routing Matrix (`notificationRouting.ts`)

| Incoming Payload Condition | Admin Target | Employee Target | Auth Guard |
|---|---|---|---|
| `!isHydrated \|\| !isAuthenticated \|\| mustChangePassword` | Deferred (`null`) | Deferred (`null`) | Held in `pendingTapRef` |
| `CHAT_TASK_MESSAGE` / `conversationType === 'TASK'` / `payload.taskId` or `payload.assignmentGroupId` (in chat event) | `TaskDiscussion` (`{ conversationId, taskId?, assignmentGroupId?, highlightMessageId }`) | `TaskDiscussion` (`{ conversationId, taskId?, assignmentGroupId?, highlightMessageId }`) | Thread verifies `403/404` on mount |
| Non-chat `assignmentGroupId` (`INDIVIDUAL_TASK_ASSIGNED`, `TASK_BATCH_CANCELLED`) | `AssignmentGroupDetails` (`{ groupId }`) | `TaskDiscussion` (`{ assignmentGroupId }`) | Role-gated |
| `CHAT_DIRECT_MESSAGE` / `DIRECT` / reply | `DirectChat` (`{ conversationId, recipientName, highlightMessageId }`) | `DirectChat` (`{ conversationId, recipientName, highlightMessageId }`) | Thread verifies `403/404` on mount |
| `PERSONAL_TASK_REMINDER` / `occurrenceId` | `PersonalOccurrenceDetails` (`{ occurrenceId }`) | `PersonalOccurrenceDetails` (`{ occurrenceId }`) | Owner-scoped API |
| `BUZZER_CALL` / `buzzerId` | `CallEmployee` | `BuzzerCall` (`{ buzzerId }`) | Role-gated |
| `targetScreen === 'SubmissionReview'` + `taskId` | `SubmissionReview` (`{ taskId }`) | `EmployeeTaskDetails` (`{ taskId }`) | Role-gated |
| Generic `taskId` | `AdminTaskDetails` (`{ taskId }`) | `EmployeeTaskDetails` (`{ taskId }`) | Role-gated |

### Team Management Screens (Prompt 1 — Zero Top-Level Tabs Added)

| Screen | File Path | Navigator Stack | Role | Entry Point |
| :--- | :--- | :--- | :--- | :--- |
| `TeamListScreen` | `mobile/src/features/teams/screens/TeamListScreen.tsx` | `AdminStackParamList.TeamList` | Admin | `EmployeeListScreen` banner / `ProfileScreen` |
| `TeamFormScreen` | `mobile/src/features/teams/screens/TeamFormScreen.tsx` | `AdminStackParamList.CreateTeam`, `.EditTeam` | Admin | `TeamListScreen` (`+`), `TeamDetailsScreen` (Edit) |
| `TeamDetailsScreen` | `mobile/src/features/teams/screens/TeamDetailsScreen.tsx` | `AdminStackParamList.TeamDetails` | Admin | `TeamListScreen`, `EmployeeDetailsScreen`, `TEAM_*` push |
| `TeamHistoryScreen` | `mobile/src/features/teams/screens/TeamHistoryScreen.tsx` | `AdminStackParamList.TeamHistory` | Admin | `TeamDetailsScreen`, `EmployeeDetailsScreen` |
| `EmployeeTeamsScreen` | `mobile/src/features/teams/screens/EmployeeTeamsScreen.tsx` | `EmployeeStackParamList.MyTeams` | Employee | `ProfileScreen` ("My Teams"), `TEAM_*` push |

### Voice Notes Screens & Modals (Prompt 1 & 2 — Zero Top-Level Tabs Added)

| Screen / Component | File Path | Navigator Stack / Parent | Role | Entry Point |
| :--- | :--- | :--- | :--- | :--- |
| `VoiceNotesLibraryScreen` | `mobile/src/features/voiceNotes/screens/VoiceNotesLibraryScreen.tsx` | `AdminStackParamList.VoiceNotesLibrary`, `EmployeeStackParamList.VoiceNotesLibrary` | Both (owner-private) | Dashboard `VoiceNotesQuickCard` ("My Voice Notes"); supports `All\|Not Linked\|Linked\|Private\|Shared` filters and direct task navigation |
| `VoiceRecorderScreen` | `mobile/src/features/voiceNotes/screens/VoiceRecorderScreen.tsx` | `AdminStackParamList.VoiceRecorder`, `EmployeeStackParamList.VoiceRecorder` | Both (owner-private) | Dashboard `VoiceNotesQuickCard` ("Record Discussion"), Library (`Record`), or local draft recovery card (`{ localDraftId? }`) |
| `VoiceNoteDetailsScreen` | `mobile/src/features/voiceNotes/screens/VoiceNoteDetailsScreen.tsx` | `AdminStackParamList.VoiceNoteDetails`, `EmployeeStackParamList.VoiceNoteDetails` | Owner or authorized shared task participant | `VoiceNotesLibraryScreen` row tap, `TaskVoiceNotesSection`, or post-upload navigation |
| `LinkTaskModal` & `ShareVoiceNoteModal` | `mobile/src/features/voiceNotes/components/{LinkTaskModal,ShareVoiceNoteModal}.tsx` | Modals inside `VoiceNoteDetailsScreen` | Owner only | "Link to Task" & "Change Privacy" actions in `VoiceNoteDetailsScreen` |
| `TaskVoiceNotesSection` | `mobile/src/features/voiceNotes/components/TaskVoiceNotesSection.tsx` | Embedded inside `AdminTaskDetailsScreen` & `EmployeeTaskDetailsScreen` | Authorized task participants + Admin | Task Details ("Voice Notes" section) |
