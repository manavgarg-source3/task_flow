# 15. Testing and Quality Status

This document records the **currently verified** automated checks across TaskFlow's backend and mobile codebases, the test suites present, what each covers, and which workflows remain untested or unverified on physical hardware.

---

## 1. Latest Executed Check Summary

All checks below were executed cleanly without skipping assertions:

| Check | Command | Latest Result | Duration | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Backend Build & TS** | `cd backend; npm run build` | **Passed** (`exit 0`) | — | Zero compile or type errors (`dist/` regenerated cleanly). |
| **Backend Voice Notes Suites** | `cd backend; npx jest tests/voiceNotes.test.ts tests/voiceNotesPhase2.test.ts --runInBand` | **2 / 2 suites passed, 5 / 5 tests passed** (`exit 0`) | 6.542s | Prompt 1 (`voiceNotes.test.ts`: 3/3) + Prompt 2 (`voiceNotesPhase2.test.ts`: 2/2 covering private linking defaults, Admin isolation, duplicate-link `409`, explicit sharing + `VOICE_NOTE_SHARED` notifications, team-only & individual-batch isolation, participant removal revocation, sharing revocation, unlinking, and audit trail). |
| **Backend Jest Suite** | `cd backend; npx jest --runInBand` | **26 / 27 suites passed, 110 / 112 tests passed** (`exit 1`) | 95.473s | Executed against PostgreSQL `taskflow_test` (`localhost:5433`). Pre-existing 2 timezone assertion mismatches in `tests/meetingNotificationsAndReminders.test.ts` (`Asia/Kolkata` vs `IST` / DST `11:00 AM` vs `8:30 PM`). Zero failures in `voiceNotes*` or task authorization suites. |
| **Mobile TypeScript** | `cd mobile; npx tsc --noEmit` | **Passed** (`exit 0`) | — | Zero compile or type errors across source and tests. |
| **Mobile Voice Notes Suites** | `cd mobile; npx jest __tests__/voiceNotes.test.tsx __tests__/voiceNotesPhase2.test.tsx --runInBand --forceExit` | **2 / 2 suites passed, 7 / 7 tests passed** (`exit 0`) | — | Prompt 1 (`voiceNotes.test.tsx`: 4/4) + Prompt 2 (`voiceNotesPhase2.test.tsx`: 3/3 covering `LinkTaskModal`, `ShareVoiceNoteModal`, revocation/unlink confirmation, `TaskVoiceNotesSection`, and library link filters/navigation). |
| **Mobile Jest Suite** | `cd mobile; npx jest --runInBand --forceExit` | **16 / 21 suites passed, 93 / 98 tests passed** (`exit 1`) | 17.901s | Includes `voiceNotes.test.tsx`, `voiceNotesPhase2.test.tsx`, and `teamTasksPrompt2.test.tsx` (all passing); 5 pre-existing copy-mismatch assertions in `chatPhase4.test.tsx`, `employeeAvailability.test.tsx`, `employeeLivePresence.test.tsx`, `chatPhase1.test.tsx`, `officeBuzzer.test.ts`. |
| **Android Debug Build** | `cd mobile\android; .\gradlew.bat assembleDebug` | **Passed** (`exit 0`) | 26s | Debug APK assembled cleanly (`BUILD SUCCESSFUL`, 322 tasks: 14 executed, 308 up-to-date). |

---

## 2. Backend Test Inventory (`backend/tests/`)

| Test File | Scope Covered |
| :--- | :--- |
| `app.test.ts` | Express app boot, health endpoint, security/CORS basics. |
| `env.test.ts` | Zod environment parsing, required secrets validation, defaults (`backend/src/config/env.ts`). |
| `urlValidator.test.ts` | External HTTPS submission URL enforcement & dev localhost exception. |
| `rbac.test.ts` | `ADMIN` vs `EMPLOYEE` role authorization guards across protected routes. |
| `seedAdmin.test.ts` | Initial Admin provisioning script (`seedAdmin.ts`). |
| `auth.test.ts` | Argon2 login, JWT access tokens, single-use refresh rotation, reuse detection, logout/sessions, password change. |
| `employees.test.ts` | Employee provisioning, directory listing, activation/deactivation. |
| `tasksAndSubmissions.test.ts` | Organization task creation, submission, approval/rejection, cancellation, audit activity. |
| `multiEmployeeAndStartTask.test.ts` | Multi-assignee `TaskAssignment`, team lead roles, and employee `start` task flow. |
| `notificationsAndOutbox.test.ts` | Outbox enqueueing, idempotency keys, mocked FCM/Email worker dispatch, retries & dead-lettering, preferences. |
| `officeBuzzer.test.ts` & `officeBuzzer.unit.test.ts` | Office Buzzer call lifecycle, expiry, acknowledgement, FCM data-only behavior. |
| `employeeAvailability.test.ts` & `employeeAvailabilityRealtime.test.ts` | Employee availability transitions, break sessions, Admin notifications, explicit presence updates, Socket.IO `employee:availability:updated` & `employee:presence:updated` room isolation. |
| `employeeLivePresence.test.ts` | Explicit `Go Online`/`Go Offline`, duplicate session reconciliation & DB partial unique index, heartbeat renewal, disconnect -> `CONNECTION_LOST` -> reconnect recovery, worker stale expiry (`90s`/`300s`), multi-team authoritative consistency, zero push notifications for presence transitions, and RBAC guards. |
| `personalProductivity.test.ts` | Personal tasks, categories, privacy isolation (`ownerId`), search/filtering. |
| `personalRecurrenceAndReminders.test.ts` | Recurring series materialization (`PersonalRecurrence`), occurrence edits/reschedules, due reminders. |
| `personalAndOrgAnalytics.test.ts` | Personal productivity analytics, monthly summary metrics, organization dashboard/analytics aggregations. |
| `chatPhase1.test.ts` | Direct & Task conversations, canonical pair uniqueness, DB `CHECK` constraints, task participant sync, pagination. |
| `chatPhase2.test.ts` | Socket.IO chat auth, delivery/read receipts, unread counts, typing indicators, presence, system-generated task activity messages. |
| `chatPhase3.test.ts` | Message replies, 15-min edit window & history, soft delete privacy, reactions, `pg_trgm` message search, chat notification preferences, push/suppression rules. |
| `teams.test.ts` | Prompt 1 Team CRUD, normalized duplicate names, active/inactive rules, multi-team & single-primary DB constraints, membership history/rejoin, Team Lead membership/deactivation/replacement guards, atomic employee provisioning + rollback, non-Admin RBAC boundaries. |
| `teamTasksAndSnapshots.test.ts` | Prompt 2 Collaborative vs Individual team tasks, immutable assignment snapshots (post-assignment joiner exclusion, leaver retention, rename/deactivation preservation), Task Lead vs Team Lead separation & submit guard, batch group chat + `403` isolation & explicit participant removal revocation, batch cancellation, atomic invalid-lead rollback, Team Analytics double-counting prevention & Personal Privacy isolation. |
| `meetings.test.ts` | Prompt 1 Meetings scheduling, static team resolution at save time, validation (`endAt > startAt`, URL safety, inactive team/cross-org guards), participant overlap conflict detection (`excludeMeetingId` & cancelled exclusion), invited-only Employee visibility (`403` uninvited / `404` cross-org), calendar month markers, lifecycle transitions, and Socket.IO room-scoped `meeting:created` fan-out. |
| `meetingNotificationsAndReminders.test.ts` | Prompt 2 Meeting invitations & Admin confirmation outbox/emails (`clientRequestId` idempotency, privacy-safe `suppressCc: true`, zero participant email leakage), 24h/30m/`<24h`/`<30m` immediate/DST-aware reminders, reschedule invalidation & recalculation, cancellation & participant add/remove sync, worker stale lock recovery, concurrent `SKIP LOCKED` claiming, and transient email/push retry recovery. |
| `voiceNotes.test.ts` | Prompt 1 Voice Notes idempotent metadata creation (`clientRequestId`), private storage binary signature/MIME validation, HMAC signed upload/stream tokens, quota enforcement & retry (`upload/initiate`), HTTP `206` Byte-Range playback streaming, strict `403` owner isolation (Admin & peer Employees blocked), markers CRUD & duration bounds, and soft-delete physical file cleanup. |
| `voiceNotesPhase2.test.ts` | Prompt 2 Voice Notes task linking defaults (`PRIVATE`), ownership & task authorization guards, duplicate link `409` rejection, Admin privacy isolation, explicit sharing & `VOICE_NOTE_SHARED` notifications, team-membership-only denial, individual assignment batch isolation, participant removal & sharing revocation blocking live stream tokens, unlinking, and `VoiceNoteAuditEvent` logging. |

---

## 3. Mobile Test Inventory (`mobile/__tests__/`)

| Test File | Scope Covered |
| :--- | :--- |
| `App.test.tsx` | Root application tree render check with mocked native dependencies. |
| `integration.test.ts` | Mobile API client integration & error handling helpers. |
| `persistentLogin.test.ts` | Keychain token hydration and single-flight refresh-token rotation. |
| `taskLifecycle.test.ts` | Mobile task status helper & lifecycle utilities. |
| `urlValidator.test.ts` | Client-side HTTPS URL validation rules. |
| `officeBuzzer.test.ts` | Buzzer audio/notification state and UI helpers. |
| `employeeAvailability.test.tsx` | Availability card/break UI and mutation interactions. |
| `personalProductivity.test.tsx` | Personal task lists, creation/filtering UI & hooks. |
| `personalRecurrenceAndReminders.test.tsx` | Recurrence rule selector and reminder scheduling logic. |
| `analyticsAndReports.test.tsx` | Personal analytics and monthly reports screen rendering. |
| `chatPhase1.test.tsx` | Chat API service, query keys, and Phase 1 hooks. |
| `chatPhase2.test.tsx` | Real-time socket client events, delivery states (`SENDING`/`SENT`/`FAILED`), deduplication. |
| `chatPhase3.test.tsx` | Replies, edit/delete actions, reactions, search debouncing, chat preferences, `resolveNotificationNavigation` deep links. |
| `chatPhase4.test.tsx` | Phase 4 UI screen/component rendering (`ChatInboxScreen`, `DirectChatScreen`, `TaskDiscussionScreen`, etc.). |
| `teamsFoundation.test.tsx` | Team List (loading/empty/error/data), Team Details, Create/Edit Team Form, Add Employee multi-team/primary selection, Employee Details team cards & Set Primary mutation, and read-only Employee Teams screen. |
| `teamTasksPrompt2.test.tsx` | Prompt 2 `AdminTaskFormScreen` (target selector, snapshot banner, execution modes), `AssignmentGroupDetailsScreen`, `EmployeeTaskDetailsScreen` collaborative Lead submit guard, `AdminTaskDetailsScreen` batch link, `TaskDiscussionScreen` batch header + notification routing, and `AdminOrgAnalyticsScreen` Team Analytics UI. |
| `employeeLivePresence.test.tsx` | `EmployeeAvailabilityCard` (`Go Online`, `Go Offline`, `Online · On Break`), `AdminAvailabilityScreen` (`Online`/`Offline`/`Available`/`On Break` + `Team` filters, session start & last update), `EmployeeListScreen` & `TeamDetailsScreen` consistent multi-team presence rendering. |
| `meetingsFoundation.test.tsx` | Prompt 1 `UpcomingMeetingsCard` Admin/Employee role views, `MeetingCalendarScreen` date markers & role-aware Schedule CTA, `MeetingDetailsScreen` Admin action visibility guards, and `ScheduleMeetingScreen` team-resolution + participant overlap conflict modal flow. |
| `meetingsNotificationsPrompt2.test.tsx` | Prompt 2 `meeting_updates` Notifee channel routing, FCM `meetingId` payload extraction & `MeetingDetails` navigation, `/notifications` live timestamp/group mapping, `NotificationCenterScreen` category pills & tap routing, cancelled state UI, and revoked access error state. |
| `voiceNotes.test.tsx` | Prompt 1 `VoiceAudioEngine` duration formatting & draft recovery, explicit mic permission & consent enforcement, `RECORDING`/`PAUSED`/`UPLOAD_FAILED` state transitions, interruption pause recovery, local preservation on upload failure + retry, `VoiceNotesLibraryScreen` filters, and `VoiceNoteDetailsScreen` playback & marker seek/add flows. |
| `voiceNotesPhase2.test.tsx` | Prompt 2 `LinkTaskModal`, `ShareVoiceNoteModal`, `VoiceNoteDetailsScreen` linking/sharing/revocation/unlinking confirmations, `TaskVoiceNotesSection` inside Task Details, and `VoiceNotesLibraryScreen` link filters & task navigation. |

---

## 4. Missing Coverage & Unverified Functionality

1. **Email & Firebase Live External E2E**: Backend outbox tests mock `EmailProvider` and `PushProvider`. Live Resend API delivery, SMTP failover, and real Firebase Cloud Messaging delivery from PostgreSQL `worker.ts` have not been verified in automated tests.
2. **Real Physical Device Testing (Android & iOS)**:
   - Physical Android device receipt of background/killed-state FCM pushes (Task, Chat, and `office_buzzer_v2` custom audio under Doze/lock screen) is unverified.
   - iOS build, CocoaPods linking, APNs push delivery, cold-start iOS notification deep linking, and iOS buzzer audio are unbuilt and unverified (macOS/Xcode missing in current environment + missing iOS Firebase/APNs setup).
3. **Production Signed Android `.aab` & Release APK ProGuard Build**: Release builds currently sign with debug keys and have `enableProguardInReleaseBuilds = false`; Play Store release bundle generation is unverified.
4. **Known Failing / Unwired Flows**:
   - `ForgotPasswordScreen` / `ResetPasswordScreen` have no backend endpoints (`404`) and no passing E2E flow.
   - `EmployeePerformanceScreen` renders hardcoded metrics and lacks truthful backend-integrated tests.
   - Worker-process vs Server-process `isUserActivelyViewingChatConversation` suppression across separate OS processes lacks cross-process tests (only same-process unit/integration behavior is tested).
   - *(Resolved in Prompt 2)*: The `orgAnalytics.service.ts` `where.OR` date-window overwrite bug was fixed cleanly so employee-filtered analytics combine date-window `OR` and assignee `OR` via `AND`.
