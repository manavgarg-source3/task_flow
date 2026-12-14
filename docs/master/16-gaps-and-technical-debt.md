# 16. Gaps and Technical Debt

This audit classifies incomplete features, bugs, dead code, security gaps, scalability constraints, and unverified behaviors directly observed in the TaskFlow repository. No code was altered during this documentation audit.

---

## Critical Severity

### C1. Broken Forgot / Reset Password Flow (Frontend Calls Missing `404` Endpoints)
- **Where**:
  - Mobile: `mobile/src/features/auth/screens/ForgotPasswordScreen.tsx`, `ResetPasswordScreen.tsx`, `mobile/src/services/authService.ts:186-195`
  - Backend: `backend/src/modules/auth/auth.routes.ts` (absent), `backend/prisma/schema.prisma` (`PasswordResetToken` model unused)
- **Detail**: `authService.forgotPassword()` calls `POST /api/v1/auth/forgot-password` and `authService.resetPassword()` calls `POST /api/v1/auth/reset-password`. Neither route is implemented in `auth.routes.ts`, causing guaranteed HTTP `404` responses in production. Users who forget passwords must currently have an Admin issue a reset manually (which only invalidates sessions or resets via DB/Admin workflow if implemented).

### C2. Hardcoded External Email CC Leakage (`drmohitgarg9@gmail.com`)
- **Where**: `backend/src/modules/notifications/email.provider.ts:33-36` (`ResendEmailProvider`), `97-100` (`SmtpEmailProvider`)
- **Detail**: Every outgoing email where `!input.suppressCc` is truthy automatically adds `cc: 'drmohitgarg9@gmail.com'`. Only `MONTHLY_REPORT` sets `suppressCc: true`. `EMPLOYEE_INVITATION` emails (containing plaintext `initialPassword`) and all organization task notifications (`TASK_ASSIGNED`, `WORK_SUBMITTED`, etc.) leak to that hardcoded personal Gmail address.

### C3. Android Release Signing Uses Debug Keystore & Hardcoded ngrok API URL
- **Where**:
  - `mobile/android/app/build.gradle:114-121`
  - `mobile/src/config/env.ts:5-7`
- **Detail**:
  1. `buildTypes.release` uses `signingConfig signingConfigs.debug` and `enableProguardInReleaseBuilds = false` (rejected by Google Play Store).
  2. `!__DEV__` builds hardcode `NGROK_API_URL = 'https://bacterium-tattling-pulverize.ngrok-free.dev/api/v1'`, tying release APKs to a temporary ngrok tunnel instead of a managed production HTTPS domain.

---

## High Severity

### H1. Organization Analytics Date-Window Overwrite Bug *(Fixed in Prompt 2)*
- **Where**: `backend/src/modules/analytics/orgAnalytics.service.ts` (`loadOrganizationTasksInWindow`)
- **Detail**: **Resolved.** Replaced top-level `where.OR` overwrite with `where.AND` combining the date-window `OR` (`createdAt | submissionDeadline | approvedAt`) and the `employeeId` `OR` (`assigneeId | assignments`). (`adminPerformanceFilterQuerySchema` still omits date `.superRefine()`.)

### H2. Worker-Process Active-Conversation Push Suppression Always False
- **Where**: `backend/src/worker/outboxWorker.ts:236-241`, `backend/src/realtime/chatEvents.ts`
- **Detail**: `outboxWorker.ts` checks `isUserActivelyViewingChatConversation(userId, conversationId)` to suppress FCM chat push notifications while a user is viewing the thread. However, `worker.ts` runs as a separate Node.js OS process from `server.ts`, so its module-level `activeChatTransport` is `null` and the check always returns `false` in separated process deployments.

### H3. Single-Instance Socket.IO & Process-Local Presence State
- **Where**: `backend/src/realtime/socketServer.ts`, `presenceTracker.ts`, `chatPresenceTracker.ts`, `availabilityEvents.ts`
- **Detail**:
  - Socket.IO has no Redis adapter (`@socket.io/redis-adapter`), preventing horizontal scaling or PM2 cluster mode.
  - `PresenceTracker` and `ChatPresenceTracker` store online sockets in memory; a server restart disconnects everyone and loses in-flight typing timers.
  - Note: `sweepExpiredHeartbeats` sweeps `PresenceTracker` only and does not sweep `ChatPresenceTracker`, though `ChatPresence` DB timestamps are persisted.

### H4. Incomplete Multi-Tenant Organization Isolation
- **Where**: `backend/src/modules/employees/`, `tasks/`, `buzzer/`, `analytics/orgAnalytics.service.ts`, `worker/monthlyReportWorker.ts`
- **Detail**: `chat` and `availability` enforce `organizationId` scoping, whereas `employees`, `tasks`, `buzzer`, `orgAnalytics`, and `monthlyReportWorker` do not filter queries by `organizationId`. Running multiple distinct organizations in one PostgreSQL database today would expose cross-organization tasks, employees, analytics, and buzzer recipients.

### H5. iOS Build & Notification Pipeline Incomplete
- **Where**: `mobile/ios/`
- **Detail**: Missing `GoogleService-Info.plist`, Firebase (`FirebaseApp.configure()`) & APNs token forwarding in `AppDelegate.swift`, `UIBackgroundModes: remote-notification` in `Info.plist`, Push entitlements, `Podfile.lock` CocoaPods lock, and an iOS native `BuzzerSoundModule` (`AVAudioPlayer`). Also `__DEV__` defaults to `10.0.2.2:4001` (Android emulator loopback), failing on iOS Simulator unless manually switched.

### H6. Optional Server Firebase Credentials Silently Disable Worker Push
- **Where**: `backend/src/config/env.ts:64-66`, `backend/src/worker.ts`
- **Detail**: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` are optional in Zod env validation. If omitted, `worker.ts` boots with `pushProvider = null` and all FCM outbox items fail until dead-lettered.

---

## Medium Severity

### M1. `EmployeePerformanceScreen` Stubbed with Hardcoded Metrics
- **Where**: `mobile/src/features/admin/screens/EmployeePerformanceScreen.tsx`
- **Detail**: Ignores the date range filter chip, does not call `/api/v1/admin/employees/:id/performance` cleanly, and hardcodes `empSubmissions = []`, causing `onTimeRate` to always display `100%`.

### M2. Multi-Assignee vs Legacy Single-Assignee (`Task.assigneeId`) Mismatches
- **Where**: `backend/src/modules/tasks/tasks.service.ts`, `backend/src/modules/employees/employees.service.ts`, `backend/src/worker/deadlineScheduler.ts`
- **Detail**:
  - `getAdminDashboard`, `getEmployeeDashboard`, `listAdminTasks(assigneeId)`, `getEmployeeDetails`, `getEmployeePerformance`, `cancelAdminTask` notification recipients, and `deadlineScheduler` upcoming `DEADLINE_APPROACHING` notifications only inspect `Task.assigneeId`, missing non-lead `TaskAssignment` `MEMBER`s.
  - `reassignAdminTask` updates `Task.assigneeId` without synchronizing `TaskAssignment` rows.
  - A single assignee submitting, starting, or having work rejected mutates the shared global `Task.status` / `Task.progressPercent`.

### M3. Middleware Prefix Spillover (`router.use('/admin', ...)` in `tasks.routes.ts`)
- **Where**: `backend/src/modules/tasks/tasks.routes.ts` and route mounting in `backend/src/app.ts`
- **Detail**: `tasks.routes.ts` attaches `router.use('/admin', authenticate, requireRole('ADMIN'))`, which runs before `analytics` and `availability` `/admin/*` endpoints mounted later on `/api/v1`, causing redundant DB user lookups and implicitly shielding `/api/v1/employee/org-analytics` through sibling route order sensitivity.

### M4. Chat Conversation Cursor Skew (`lastMessageAt` vs `updatedAt`)
- **Where**: `backend/src/modules/chat/chat.service.ts` (`listUserConversations`)
- **Detail**: Conversations sort by `lastMessageAt DESC, updatedAt DESC`, but cursor pagination filters exclusively on `updatedAt`, risking skipped or repeated conversations if `updatedAt` and `lastMessageAt` diverge.

### M5. Unused Buzzer Rate-Limit Configuration
- **Where**: `backend/src/config/env.ts:56-57`, `backend/src/modules/buzzer/buzzer.routes.ts`
- **Detail**: `BUZZER_RATE_LIMIT_MAX` and `BUZZER_RATE_LIMIT_WINDOW_SECONDS` are validated in `env.ts` and documented in `.env.example`, but `POST /api/v1/buzzer-calls` applies only global/standard rate limits rather than per-target buzzer throttling.

### M6. Personal Productivity Sync & Reschedule Edge Cases
- **Where**: `backend/src/modules/personalTasks/`
- **Detail**:
  - `reopenPersonalTask` and `startPersonalTask` do not mirror status transitions to standalone `PersonalTaskOccurrence` rows (`recurrenceId: null`).
  - `THIS_AND_FUTURE` occurrence rescheduling does not flag the target occurrence `isCustomized: true` or recompute its `PersonalReminder` rows (`remindAt`).

### M7. Minor Mobile UX & Routing Gaps
- **Where**:
  - `AddEmployeeScreen.tsx`: Fixed in Prompt 1 — now persists `phone` alongside `teamIds` and `primaryTeamId` (`CreateEmployeeInput`).
  - `employeesService.ts`: Fixed in Prompt 1 — `activateEmployee` / `deactivateEmployee` now call `PATCH /admin/employees/:id/status` consistently.
  - `EditTaskScreen.tsx`: Initializes form fields only once cleanly, risking stale form fields if task query data refreshes later.
  - `NotificationCenterScreen.tsx`: Row press navigation only handles items carrying `taskId`, ignoring deep-link routing for chat, buzzer, team, or personal notifications inside the in-app list.
- **Availability Check Status**: Verify `Notification.metadata` population if expanding in-app deep links later.

### M8. Prompt 2 Team Capabilities *(Implemented)*
- **Where**: `TeamDetailsScreen.tsx`, `AdminTaskFormScreen.tsx`, `AssignmentGroupDetailsScreen.tsx`, `tasks.service.ts`, `assignmentGroups.service.ts`, `orgAnalytics.service.ts`
- **Detail**: **Resolved in Prompt 2.** Implemented team/multi-employee/individual target assignment, Collaborative vs Individual modes, atomic `TeamMembershipSnapshot` & `TaskAssignmentGroup` persistence, batch/collaborative task group discussions, and Team Analytics.

---

## Low Severity & Dead Code

### L1. Dead Code & Unreachable Artifacts
- `mobile/src/features/workspace/workspaceSlice.ts` — Redux slice never registered or imported.
- `mobile/src/components/layout/PlaceholderScreen.tsx` — unused layout component.
- `mobile/src/features/chat/screens/ChatPlaceholderScreen.tsx` — registered in navigators and referenced as a union type in `notificationRouting.ts`, but unreachable by any real flow.
- `mobile/src/constants/mockData.ts` — static mock arrays left over from early UI work.
- `backend/src/middleware/auth.ts#requireSelfOrAdmin` & `backend/src/middleware/validate.ts#validateQuery` — unused exports.
- `backend/src/utils/taskLifecycle.ts#{ALLOWED_TRANSITIONS, canTransition}` — unused transition helpers.
- `backend/src/modules/chat/chatPush.service.ts#evaluateChatPushEligibility` — helper whose return value was left unused when push checks moved inline.
- `backend/src/modules/notifications/email.templates.ts#renderEmployeeInvitationEmail` token-link branch — unused alongside passwordless invitation flow.

### L2. Config, Env & Documentation Drift
- `backend/.env.example` lacks `PERSONAL_*`, `MONTHLY_REPORT_*`, `PRESENCE_*`, and `SMTP_FALLBACK_*` keys declared in `backend/src/config/env.ts`.
- `backend/ecosystem.config.cjs` contains Windows-specific `cmd.exe /c ngrok` launcher; no Linux `systemd` / `nginx` / Docker files exist.
- Uncommitted/stray artifacts in workspace root (`a.out`, `taskflow_dev.dump`).

### L3. Unverified Real-Device Behaviors
- Real-device Android & iOS FCM remote push receipt (background/killed state), cold-start notification tap routing under real APNs/FCM tokens, custom `office_buzzer.wav` playback while device is locked/Doze, physical Android microphone recording (`MediaRecorder` + foreground service) & iOS Xcode CocoaPods/AVFoundation recording build remain unverified end-to-end on physical hardware.

### L4. Voice Notes Scope & Operational Assumptions
- `VoiceAudioModule.swift` + `VoiceAudioBridge.m` implement iOS AVFoundation audio capture/playback/upload/recovery parity in source, but iOS compilation (`xcodebuild`), CocoaPods integration, and real iPhone interruption/background behavior cannot be compiled or tested on the Windows development host.
- Private audio binaries are stored on the backend host filesystem (`VOICE_STORAGE_LOCAL_DIR`, defaulting to `backend/storage/voice-notes`) rather than cloud S3 object storage; multi-server horizontal scaling requires moving `VoiceAudioStorageAdapter` to shared S3-compatible private storage (architecture already abstracted behind `voiceStorage.ts`).
- Revoking sharing (`SHARED -> PRIVATE`), unlinking a task, or removing a task participant immediately blocks future playback and signed stream URLs, while any audio bytes already downloaded/cached by a participant prior to revocation cannot be remotely recalled (explicitly disclosed in `ShareVoiceNoteModal`).
