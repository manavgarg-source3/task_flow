# 06 — End-to-End Business Workflows

Every workflow below traces actual implemented paths in `backend/src/` and `mobile/src/`.

---

## 1. Employee Provisioning Workflow
- **Actors**: Admin (`ADMIN`), Target Employee (`EMPLOYEE`), Background Worker.
- **Preconditions**: Admin authenticated with `mustChangePassword = false`.
- **Flow**:
  1. Admin opens `AddEmployeeScreen`, enters `fullName`, `email`, `jobTitle`, `initialPassword`. *(Note: `phone` state is not transmitted by `createEmployeeMutation`.)*
  2. `POST /api/v1/admin/employees` (`createEmployee` in `employees.service.ts`) validates password strength (`>=8`, `<=128`, lower, upper, digit), checks email uniqueness (`409 DUPLICATE_EMAIL`), hashes via **Argon2id**.
  3. **DB Transaction**: Creates `User` (`role: 'EMPLOYEE'`, `mustChangePassword: true`), `NotificationPreference` (all defaults `true`), `EmployeeAvailability` (`UNCONFIRMED`/`OFFLINE`), `EmployeeAvailabilityEvent` (`AVAILABILITY_INITIALIZED`), `TaskActivity` (`EMPLOYEE_CREATED`), `EmployeeInvitationToken` (72h expiry), and `NotificationOutbox` (`RESEND`, template `EMPLOYEE_INVITATION`).
  4. **Outbox Worker**: Sends invitation email containing email + `initialPassword` (and CCs hardcoded `drmohitgarg9@gmail.com` unless `to` matches).
  5. Employee signs in via `POST /api/v1/auth/login` -> `RootNavigator` detects `mustChangePassword === true` -> mounts `ChangePasswordScreen` -> Employee submits `POST /api/v1/auth/change-password` -> sets `mustChangePassword = false` and revokes all prior `RefreshToken`s (`changeUserPassword`).
- **Failure / Edge Cases**: Re-entering the same email fails with `409 DUPLICATE_EMAIL`. `ForgotPassword` / `ResetPassword` screens in Auth fail with `404 NOT_FOUND` because backend routes do not exist.

---

## 2. Organization Task Workflow
- **Actors**: Admin (`ADMIN`), Assigned Employee(s) (`EMPLOYEE`).
- **Preconditions**: Active Admin & active Employee(s).
- **Flow**:
  1. **Creation**: Admin uses `AdminTaskFormScreen` -> `POST /api/v1/admin/tasks` (`createAdminTask`). Validates `submissionDeadline >= startDate` and HTTPS/public URLs (`validateExternalUrl`). Transactionally creates `Task`, `TaskAssignment` (`LEAD` for lead/first, `MEMBER` for others), `TaskLink` (`REFERENCE`), `TaskActivity` (`TASK_CREATED`), `Notification` + `NotificationOutbox` (`TASK_ASSIGNED`, `sendEmail: true`) per assignee, canonical `TASK` `Conversation` + participants, and `SYSTEM_EVENT` message (`TASK_ASSIGNED`). Emits Socket.IO chat events after commit.
  2. **Execution**: Employee opens `EmployeeTaskDetailsScreen` -> taps `Start Task` (`POST /employee/tasks/:id/start`) -> transitions `TaskAssignment` (`NOT_STARTED -> IN_PROGRESS`) and sets `Task.startedAt`/`status`. Optionally logs `ProgressUpdateScreen` (`POST /employee/tasks/:id/progress`).
  3. **Submission**: Employee opens `WorkSubmissionScreen` -> `POST /employee/tasks/:id/submit` (`submitEmployeeWork`). Requires `>=1` valid link or description `>=10` chars. Computes `isLateSubmission = now > submissionDeadline`, creates immutable `TaskSubmission` (incrementing `version` per `(taskId, submittedById)`), marks `TaskAssignment` & `Task` `SUBMITTED` (`progressPercent = 100`), notifies Admins (`WORK_SUBMITTED`/`WORK_RESUBMITTED`), and inserts `TASK_SUBMITTED` chat system event.
  4. **Review**: Admin opens `SubmissionReviewScreen` -> either:
     - **Approve** (`POST /admin/tasks/:id/approve`): Marks submission `APPROVED`, assignment `APPROVED`; marks global `Task.status = APPROVED` iff ALL active assignments are `APPROVED`. Enqueues `SUBMISSION_APPROVED` (`sendEmail: true`) + `TASK_APPROVED` chat system event.
     - **Reject** (`POST /admin/tasks/:id/reject`, mandatory `feedback >= 5` chars): Marks submission `REJECTED`, assignment `REJECTED` (`revisionCount++`), global `Task.status = REJECTED`, notifies Employee (`SUBMISSION_REJECTED`, `sendEmail: true`) + `TASK_REJECTED` chat system event.
  5. **Reassignment / Cancellation**: `PATCH /admin/tasks/:id/reassign` updates `Task.assigneeId`, resets `IN_PROGRESS|REJECTED -> NOT_STARTED`, deactivates old assignee in Task Chat + emits `chat:sync:required` (`PARTICIPANT_REVOKED`) + `TASK_REASSIGNED` system message. `POST /admin/tasks/:id/cancel` sets `CANCELLED`.
- **Edge Cases**: `deadlineScheduler.ts` scans every 15m (`DEADLINE_APPROACHING` 24h before deadline; `DEADLINE_MISSED` after deadline without changing `Task.status`).

---

## 3. Personal Productivity Workflow
- **Actors**: Either `ADMIN` or `EMPLOYEE` (strictly own workspace).
- **Flow**:
  1. User opens `PersonalProductivityScreen` -> `PersonalTaskFormScreen`.
  2. Selects/creates `PersonalTaskCategory` (`GET/POST /personal-tasks/categories` lazily seeds 8 defaults), priority (`URGENT|HIGH|NORMAL|LOW`), start/due dates, optional recurrence (`DAILY|WEEKLY|MONTHLY|CUSTOM`, IANA timezone), and up to 5 reminder offsets.
  3. `POST /personal-tasks` + optional `POST /personal-tasks/:taskId/recurrence` persist task/recurrence + generate initial occurrences (`PersonalTaskOccurrence`, capped at 120) + reminders (`PersonalTaskReminder`) + `PersonalTaskActivity`.
  4. Mobile `personalReminderScheduler.ts` calls `GET /personal-tasks/reminders/upcoming` and reconciles up to 48 Notifee `TimestampTrigger` alarms (`personal_rem_<reminderId>`). Worker (`personalReminderWorker.ts`) polls every 15s for due unacknowledged reminders as FCM fallback.
  5. User completes/skips/reschedules tasks or occurrences (`THIS_ONLY` vs `THIS_AND_FUTURE`), views SVG analytics (`PersonalAnalyticsScreen`) and monthly breakdown (`PersonalMonthlyReportScreen`), and exports formula-safe CSV.
  6. `monthlyReportWorker.ts` enqueues monthly HTML/text emails (`EMPLOYEE_MONTHLY` includes Section A org + Section B personal; `ADMIN_ORG_MONTHLY` has org-only).
- **Privacy**: Every query filters by `ownerId = req.auth.userId`. Zero leakage between users or into Admin org views.

---

## 4. Employee Availability Workflow
- **Actors**: `EMPLOYEE` (updates), `ADMIN` (monitors).
- **Flow**:
  1. Opening Home fetches `GET /availability/me` (lazily inserts `UNCONFIRMED`/`OFFLINE` row).
  2. Socket connects (`connectAvailabilitySocket`), emits `presence:heartbeat` every 25s -> `PresenceTracker` sets `connectionStatus = ONLINE` and emits `employee:presence:updated` to `org:${organizationId}:admins` + `user:${employeeId}`.
  3. Employee taps `Mark Available` -> `POST /availability/me/available` (`FOR UPDATE` row lock) -> sets `AVAILABLE` + `EmployeeAvailabilityEvent`, emits `employee:availability:updated`.
  4. Employee taps `Take a Break` (`TakeBreakModal`) -> `POST /availability/me/breaks` (selects `breakType`, optional `expectedReturnAt >= now`) -> creates `ACTIVE` `EmployeeBreakSession`, sets `ON_BREAK`, notifies Admins (`EMPLOYEE_BREAK_STARTED`), emits `employee:break:started` + `employee:availability:updated`.
  5. Employee taps `Back to Work` -> `POST /availability/me/back-to-work` -> closes session (`COMPLETED`, computes `durationSeconds`), restores `AVAILABLE`, notifies Admins (`EMPLOYEE_BREAK_ENDED`), emits `employee:break:ended` + `employee:availability:updated`.
- **Edge Cases**: Concurrent break starts prevented by partial unique index `EmployeeBreakSession_one_active_per_user` + `FOR UPDATE`. If socket disconnects, `connectionStatus` becomes `OFFLINE` while `status: ON_BREAK` remains preserved.

---

## 5. Direct Chat Workflow
- **Actors**: `ADMIN` and `EMPLOYEE` in same `organizationId`.
- **Flow**:
  1. Caller opens `ChatInboxScreen` -> taps `+ Start direct message` (`GET /conversations/contacts`) or Admin taps `Message Employee` on `EmployeeDetailsScreen`.
  2. App calls `POST /conversations/direct` (`buildDirectPairKey(a, b)`, atomic `ON CONFLICT DO NOTHING` + participant activation) -> opens `DirectChatScreen`.
  3. Typing emits throttled `chat:typing:start` (1.5s send throttle / 3s stop / 6s server expiry) -> `ChatTypingIndicator`.
  4. Sending invokes `useOptimisticSendMessage` (inserts `SENDING` row with `clientMessageId`) -> `POST /conversations/:conversationId/messages`:
     - Sanitizes control chars, checks length (`1..4000`), validates same-conv `replyToMessageId`, creates `Message`, `MessageReceipt`s, and FCM `NotificationOutbox` rows (suppressed for sender and active viewers in API memory).
     - Emits `chat:message:new`, `chat:conversation:unread_updated`, `chat:conversation:updated` via Socket.IO.
  5. Recipient device receives `chat:message:new`, updates TanStack Query cache in-place (`setQueriesData`, zero HTTP reload), emits `chat:message:delivered` (`SENT -> DELIVERED`). Opening thread invokes `POST /conversations/:id/read` + `chat:message:read` (`DELIVERED -> READ`), keeping unread incoming messages bold during that open session.
  6. Sender/participants can Reply (jump via `aroundMessageId`), Edit within 15m (`PATCH` + `MessageEditHistory` + `chat:message:edited`), Soft-Delete (`DELETE` scrubs text to `'This message was deleted'` + `chat:message:deleted`), or React (`POST/DELETE /reactions` + `chat:message:reaction_updated`).
- **Failure Cases**: Network failure leaves optimistic bubble in `FAILED` state with `"Not sent · Tap to retry"` reusing original `clientMessageId` for idempotency.

---

## 6. Task Discussion Workflow
- **Actors**: Task creator `ADMIN` and currently assigned active `EMPLOYEE`(s).
- **Flow**:
  1. Created automatically inside `createAdminTask` (or lazily via `GET /tasks/:taskId/conversation`).
  2. Users open `TaskDiscussionScreen` from `ChatInboxScreen` or `AdminTaskDetailsScreen`/`EmployeeTaskDetailsScreen` (`Open Task Discussion`).
  3. Task lifecycle mutations (`TASK_ASSIGNED`, `TASK_REASSIGNED`, `DEADLINE_CHANGED`, `PRIORITY_CHANGED`, `TASK_SUBMITTED`, `TASK_APPROVED`, `TASK_REJECTED`) write immutable `SYSTEM_EVENT` rows inside their parent DB transaction (`createTaskSystemMessageInTx`).
  4. On reassignment or assignment removal, `ConversationParticipant.isActive` becomes `false` for removed users, active sockets are evicted (`socketsLeave`), `chat:sync:required` (`PARTICIPANT_REVOKED`) fires, and `TaskDiscussionScreen` displays `Access Unavailable` on `403`/`404`.

---

## 7. Office Buzzer Workflow
- **Actors**: `ADMIN` (sender), `EMPLOYEE` (recipient), Background Worker, Android Native `BuzzerSoundModule`.
- **Flow**:
  1. Admin opens `CallEmployeeScreen`, chooses active employee, message (optional <=240 chars), and `pace` (`SLOW|NORMAL|FAST`) -> `POST /api/v1/buzzer-calls` (`createBuzzerCall`). *(No rate limiter is mounted despite `BUZZER_RATE_LIMIT_*` env vars.)*
  2. Transaction expires stale calls, creates `BuzzerCall` (`PENDING`, TTL `BUZZER_EXPIRY_SECONDS = 120`), logs `TaskActivity` (`BUZZER_SENT`), and enqueues `NotificationOutbox` (`FCM`, `BUZZER_CALL`) if `pushEnabled && buzzerEnabled`.
  3. `outboxWorker.ts` sends high-priority `dataOnlyAndroid` FCM (`office_buzzer_v2`, sound `office_buzzer`, remaining TTL) + APNs (`office_buzzer.wav`, category `BUZZER_CALL`).
  4. On Employee device: `ForegroundBuzzerHost` polls `GET /buzzer-calls/received` every 15s **and** listens to FCM messages; when active `PENDING` call appears, `buzzerSoundService.ts` calls `NativeModules.BuzzerSoundModule.playBuzzer(true, pace)` (loops audio on Android while `RINGER_MODE_NORMAL`; no-ops on iOS) and opens modal with `"I'm Coming"`, `"Open Buzzer Screen"` (`BuzzerCallScreen`), `"Unable to respond"` (local mute only).
  5. Recipient taps `"I'm Coming"` -> `POST /api/v1/buzzer-calls/:id/acknowledge` -> validates `recipientId === auth.userId` and unexpired `PENDING` -> marks `ACKNOWLEDGED`, cancels notification, stops audio.
  6. If unacknowledged after 120s, status expires logically on next query/ack (`EXPIRED`). Admin can cancel `PENDING` calls via `POST /buzzer-calls/:id/cancel`.


## Team Management & Membership Workflows (Prompt 1)

### Team Creation & Member Provisioning
1. Admin opens `TeamFormScreen` (Create) or calls `POST /api/v1/admin/teams` with name, optional description, active `memberIds`, and optional `leadEmployeeId` (must be in `memberIds`).
2. `backend/src/modules/teams/teams.service.ts` normalizes name (`trim + collapse whitespace + lowercase`), verifies uniqueness per organization, verifies all members are active `EMPLOYEE` accounts, creates `Team`, creates active `TeamMembership` stints (`addedById`, `joinedAt`), records immutable `TeamMembershipEvent` & `TaskActivity` entries, enqueues `TEAM_MEMBER_ADDED` / `TEAM_LEAD_APPOINTED` FCM+In-App notifications, and emits `team:updated` via Socket.IO.
3. Alternatively, during employee onboarding (`AddEmployeeScreen` -> `POST /api/v1/admin/employees`), Admin picks 0+ active teams and at most 1 `primaryTeamId`; `createEmployee` runs atomically in a single DB transaction and rolls back completely if any referenced team is missing or inactive.

### Primary Team & Team Lead Lifecycle
- Switching Primary Team (`PUT /admin/employees/:id/primary-team`): Inside `$transaction`, clears existing active primary row (appending `PRIMARY_CLEARED`), sets target active membership `isPrimary = true` (appending `PRIMARY_SET` + `PRIMARY_TEAM_CHANGED` audit), leaving all other active memberships intact.
- Appointing/Changing/Clearing Team Lead (`PATCH /admin/teams/:id/lead`): Requires active employee + active membership in the team when non-null; allows explicit `null` clearing. Removing an active Team Lead from a team (`DELETE /admin/teams/:id/members/:employeeId`) or deactivating them (`PATCH /admin/employees/:id/status`) returns `409 TEAM_LEAD_REQUIRES_REASSIGNMENT` until Admin appoints a replacement or clears the designation.
- Soft Removal & Rejoin: Removing a non-lead member closes that stint (`isActive = false`, `isPrimary = false`, `removedAt`, `removedById`) while preserving history; re-adding later creates a new stint row cleanly.

## Team-Based Task Assignment, Snapshots & Batch Chat Workflows (Prompt 2)

### Team Assignment Target & Atomic Snapshot Workflow
1. Admin selects Target (`INDIVIDUAL_EMPLOYEE`, `MULTIPLE_EMPLOYEES`, or `ENTIRE_TEAM`) and Execution Mode (`COLLABORATIVE` or `INDIVIDUAL`) in `AdminTaskFormScreen` (`POST /api/v1/admin/tasks`).
2. Inside `prisma.$transaction`:
   - If `ENTIRE_TEAM`, verifies team exists (`404`), is `ACTIVE` (`409` if `INACTIVE`), has `>= 1` active eligible employee (`400` otherwise), and freezes `sourceTeamId`, `sourceTeamName`, `statusSnapshotAt`.
   - Creates `TaskAssignmentGroup` + immutable `TeamMembershipSnapshot` rows recording `employeeId`, `teamId`, `teamNameAtAssignment`, `membershipId`, `taskRole`, `wasTeamLeadAtAssignment`, `capturedAt`.
   - **`COLLABORATIVE`**: Creates 1 shared `Task` + N `TaskAssignment` rows (`taskLeadId` as `LEAD`, others `MEMBER`), links snapshots to `task.id`, creates/syncs task `Conversation`, enqueues `COLLABORATIVE_TASK_ASSIGNED` notifications.
   - **`INDIVIDUAL`**: Creates N independent `Task` records (1 per snapshot participant), each linked to `assignmentGroupId`, creates/syncs batch `Conversation` (`assignmentGroupId`), enqueues `INDIVIDUAL_TASK_ASSIGNED` notifications carrying `assignmentGroupId`, records `TEAM_TASK_BATCH_CREATED` activity.
   - If any validation or DB constraint fails (e.g. invalid `taskLeadId`), the entire transaction rolls back cleanly.

### Execution & Explicit Access Revocation
- **Collaborative Execution**: Any participant can start; `start`, `submit`, `approve`, and `reject` synchronize the shared `Task` + active `TaskAssignment` rows; only the `Task Lead` (`LEAD`) may call `POST /employee/tasks/:id/submit`.
- **Individual Batch Execution**: Each employee's `Task` progresses, submits, approves, rejects, or goes overdue independently; all original snapshot members communicate inside `GET /api/v1/assignment-groups/:groupId/conversation`.
- **Snapshot Immutability & Explicit Revocation**: Subsequent team roster edits never alter existing `TeamMembershipSnapshot` rows or batch chat membership. Explicit Admin removal (`DELETE /admin/assignment-groups/:groupId/participants/:employeeId` or `POST /admin/tasks/:id/assignments`) sets `TeamMembershipSnapshot.isActiveParticipant = false`, deactivates the assignment, sets `ConversationParticipant.isActive = false`, emits `chat:sync:required` (`PARTICIPANT_REVOKED`), and logs `TASK_PARTICIPANT_REMOVED`.
