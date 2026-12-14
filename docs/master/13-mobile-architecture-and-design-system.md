# 13. Mobile Architecture and Design System

This document describes the React Native CLI client architecture (`mobile/package.json` and `mobile/src/`) and the warm-minimal TaskFlow / CAD design system.

---

## 1. Runtime Stack (`mobile/package.json`)

- **Framework**: React `19.3.0`, React Native `0.88.1` (New Architecture / Hermes enabled), TypeScript.
- **Navigation**: `@react-navigation/native` `^7.1.33`, `@react-navigation/native-stack` `^7.14.5`, `@react-navigation/bottom-tabs` `^7.15.5`, `react-native-screens`, `react-native-safe-area-context`.
- **State & Server Cache**:
  - Global Auth/App Redux store (`@reduxjs/toolkit` `^2.11.2`, `react-redux` `^9.2.0`): actively uses `authSlice.ts`. (Note: `mobile/src/features/workspace/workspaceSlice.ts` exists in the tree as dead/unused code.)
  - Remote Data Fetching & Mutations: `@tanstack/react-query` `^5.91.3`.
- **Networking & Real-Time**:
  - REST Client: `axios` `^1.13.6` (`mobile/src/services/apiClient.ts`) with JWT bearer attachment and single-flight refresh-token rotation lock on HTTP `401`.
  - WebSocket Client: `socket.io-client` `^4.8.4` (`mobile/src/services/socketClient.ts`) shared across employee availability real-time events and chat (`chatRealtimeClient.ts`).
- **Local Storage & Security**:
  - Sensitive tokens (access + refresh tokens, plus cached user session snapshot): `react-native-keychain` `^10.0.0` (`mobile/src/services/tokenStorage.ts`).
- **UI & Native Modules**:
  - Icons: `lucide-react-native` `^1.0.1` + `react-native-svg` `^15.15.4`.
  - Date/Time Picker: `@react-native-community/datetimepicker` `^9.1.0`.
  - Push & Local Notifications: `@react-native-firebase/app` + `@react-native-firebase/messaging` `^27.2.0`, `@notifee/react-native` `^9.1.8`.
  - Custom Native Modules:
    - Android & iOS Voice Audio Bridge (`VoiceAudioModule.kt` + `VoiceRecordingService.kt`, and `VoiceAudioModule.swift` + `VoiceAudioBridge.m`): native M4A/AAC recording with pause/resume/interruption focus handling, Android foreground microphone service (`FOREGROUND_SERVICE_MICROPHONE`), authenticated streaming playback + seeking, chunked binary upload, and JSON local draft recovery index (`voice_notes_index.json`).
    - Android Buzzer Audio (`BuzzerSoundModule.kt`): exposes `playBuzzer()` / `stopBuzzer()` using `res/raw/office_buzzer.wav`. No iOS buzzer equivalent exists.

---

## 2. Mobile Folder & Data Flow Architecture

```text
mobile/src/
├── app/
│   ├── navigation/          # RootNavigator, AuthNavigator, AdminNavigator, EmployeeNavigator, notificationRouting.ts
│   ├── store/               # Redux store (authSlice only wired) & hooks
│   └── providers/           # QueryClientProvider, Auth hydration, Socket & Notification bootstrap
├── components/              # Shared UI primitives (ui/, layout/, feedback/, task/, availability/)
├── config/
│   └── env.ts               # __DEV__ -> http://10.0.2.2:4001/api/v1; Release -> hardcoded ngrok HTTPS URL
├── constants/               # Branding/constants (includes unused mockData.ts)
├── features/
│   ├── auth/                # Login, ForceChangePassword, ForgotPassword (404), ResetPassword (404)
│   ├── admin/               # Dashboard, Tasks, Employees, Activity, Submissions, Buzzer, Profile
│   ├── employee/            # Dashboard, My Tasks, Task Details, Submission, Break/Availability, Buzzer, Profile
│   ├── chat/                # Inbox, DirectChat, TaskDiscussion, Search, NotificationSettings, realtime/, hooks/
│   ├── voiceNotes/          # Library (link/privacy filters), Recorder, Details (Linked Tasks, LinkTaskModal, ShareVoiceNoteModal), TaskVoiceNotesSection, engine/
│   ├── notifications/       # NotificationCenterScreen
│   ├── personal/            # PersonalTasksList, Create/Edit, Details, OccurrenceDetails, Analytics, Reports
│   └── workspace/           # Unused workspaceSlice.ts
├── hooks/                   # Global lifecycle hooks (socket, buzzer, permissions)
├── services/                # apiClient, authService, chatService, socketClient, fcmService, nativeNotifications, buzzerSoundService, etc.
├── theme/                   # colors.ts, typography.ts, spacing.ts, radius.ts, shadows.ts
├── types/                   # API & domain TS types
└── utils/                   # URL validator, date/formatting helpers
```

### 2.1 Authentication & Offline/Session Behavior
- `apiClient.ts` resolves base URL via `getApiBaseUrl()` (`mobile/src/config/env.ts`).
- `authSlice.ts` hydrates persisted Keychain session on launch (`hydrateAuth`), silently refreshes expired access tokens when possible, and falls back to `LoginScreen` when refresh fails or session is revoked.
- `apiClient.ts` handles concurrent `401` responses with a shared refresh promise so multiple in-flight React Query calls do not trigger overlapping token rotations.
- On logout (`logoutThunk`), mobile clears local scheduled personal reminders (`personalReminderScheduler.ts`), unregisters the current FCM device token from `/api/v1/notifications/device-token`, revokes the backend refresh session, disconnects Socket.IO, and wipes Keychain tokens + Redux/Query state.
- **Offline Behavior**: There is no general offline mutation queue (e.g., task submission/chat requires connectivity); TanStack Query keeps in-memory cached reads, Chat composer surfaces failed sends with manual retry via `clientMessageId` idempotency, and personal task local Notifee reminders still fire offline if pre-scheduled on-device.

---

## 3. Design System Tokens

TaskFlow enforces a warm minimal palette (with **CAD — Computer Application Division** internal branding integrated into login/headers/profile) paired with **Plus Jakarta Sans**.

### 3.1 Color Palette (`mobile/src/theme/colors.ts`)

| Token | Hex Value | Semantic Role |
| :--- | :--- | :--- |
| `bgPrimary` | `#F5F1E9` | Warm Ivory — primary screen background |
| `bgSecondary` | `#EEE9DF` | Soft Sand — subtle secondary containers / headers |
| `surface` | `#FFFCF7` | Warm White — cards, modals, sheets |
| `border` | `#E5DED2` | Warm subtle hairline border |
| `textPrimary` | `#292A26` | Deep Charcoal — primary copy & headings |
| `textSecondary` | `#77766E` | Muted Grey — metadata, timestamps, hints |
| `accentPrimary` | `#A66B52` | Muted Terracotta — primary CTAs & active accents |
| `accentPrimaryPressed` | `#8F5942` | Pressed state for primary accent |
| `accentSoft` | `#EFE0D6` | Soft terracotta tint for badges/bubbles |
| `accentSage` | `#75816B` | Natural Sage — secondary balanced accent |
| `success` | `#64816A` | Positive states |
| `warning` | `#B68A49` | Caution / deadline states |
| `error` | `#B65F52` | Errors / destructive actions |
| `neutral` | `#89877F` | Inactive / cancelled states |
| `backdrop` | `rgba(41, 42, 38, 0.35)` | Modal scrim |

Includes dedicated semantic status-pill token triplets (`Bg`, `Border`, `Text`) for: `NotStarted`, `InProgress`, `Submitted`, `Approved`, `Rejected`, `Cancelled`, and `Break` (`statusBreakBg: #F7EFE1`, `statusBreakBorder: #E5CFA8`, `statusBreakText: #8E6224`).

### 3.2 Typography (`mobile/src/theme/typography.ts`)

Bundled font files live in `mobile/android/app/src/main/assets/fonts/` (`PlusJakartaSans-Regular.ttf`, `Medium.ttf`, `SemiBold.ttf`, `Bold.ttf`) and are registered in `mobile/ios/TaskFlowMobile/Info.plist`. On Android, `weightStyle()` omits numeric `fontWeight` so Android does not silently fall back to system Roboto.

| Variant | Size (`px`) | Line Height | Letter Spacing | Family |
| :--- | :--- | :--- | :--- | :--- |
| `display` | `28` | `34` | `-0.4` | `PlusJakartaSans-SemiBold` |
| `h1` | `22` | `28` | `-0.3` | `PlusJakartaSans-SemiBold` |
| `h2` | `18` | `24` | `-0.2` | `PlusJakartaSans-SemiBold` |
| `title` | `16` | `22` | `-0.1` | `PlusJakartaSans-SemiBold` |
| `body` | `15` | `22` | `0` | `PlusJakartaSans-Regular` |
| `bodyMedium` | `15` | `22` | `0` | `PlusJakartaSans-Medium` |
| `caption` | `13` | `18` | `0` | `PlusJakartaSans-Regular` |
| `micro` | `12` | `16` | `0.1` | `PlusJakartaSans-Medium` |

### 3.3 Spacing, Touch Targets & Radii (`mobile/src/theme/spacing.ts`, `radius.ts`)

- **Spacing Scale**: `xxs: 4`, `xs: 8`, `sm: 12`, `md: 16`, `lg: 20`, `xl: 24`, `xxl: 32`, `xxxl: 40`, `huge: 48`.
- **Touch Targets**: `minHeight: 44`, `buttonHeight: 48`, `inputHeight: 48`.
- **Border Radii**: `sm: 8`, `md: 12`, `lg: 20`, `full: 9999`.

---

## 4. Screen Implementation Classification

| Status Category | Screens / Components | Notes |
| :--- | :--- | :--- |
| **Implemented & Wired** | Auth (`Login`, `ForceChangePassword`), Admin (`Overview`, `Tasks`, `CreateTask`, `EditTask`, `TaskDetails`, `AssignmentGroupDetails`, `SubmissionReview`, `Employees`, `EmployeeDetails`, `AddEmployee`, `TeamList`, `TeamForm`, `TeamDetails`, `TeamHistory`, `Activity`, `CallEmployee`, `BuzzerHistory`, `Profile`, `AvailabilityOverview`, `AdminOrgAnalytics` w/ Team Analytics), Employee (`Home`, `MyTasks`, `MyTeams`, `TaskDetails`, `SubmitWork`, `SubmissionStatus`, `Notifications`, `Profile`, `BreakHistory`, `BuzzerCall`, `BuzzerHistory`), Personal (`List`, `Create`, `Edit`, `Details`, `OccurrenceDetails`, `Analytics`, `MonthlyReports`), Chat (`ChatInbox`, `DirectChat`, `TaskDiscussion` w/ batch context, `ChatSearch`, `ChatNotificationSettings`), Common (`ChangePassword`, `ActiveSessions`). | Live API + Query integration verified in code and automated Jest suites (subject to minor caveats below). |
| **Implemented UI Calling Non-Existent Backend API (Broken)** | `ForgotPasswordScreen.tsx`, `ResetPasswordScreen.tsx` | Call `POST /api/v1/auth/forgot-password` and `/reset-password` (`authService.ts:186-195`), which do not exist in backend (`404`). |
| **Stubbed / Misleading Metrics** | `EmployeePerformanceScreen.tsx` | Hardcodes `empSubmissions = []` (`onTimeRate` always 100%) and ignores range filter chips instead of calling `/admin/employees/:id/performance`. |
| **Partially Wired / Minor UX Bugs** | `AddEmployeeScreen.tsx` (ignores phone input), `EditTaskScreen.tsx` (single initial form hydration), `NotificationCenterScreen.tsx` (only handles taps with `taskId`), `EmployeeTaskDetails` / team lead UX (`Task.assigneeId` mismatches). | Documented in `16-gaps-and-technical-debt.md`. |
| **Unused / Dead Code** | `PlaceholderScreen.tsx`, `ChatPlaceholderScreen.tsx` (registered in navigators but unreachable), `workspaceSlice.ts`, `mockData.ts`. | Safe to remove during cleanup. |
