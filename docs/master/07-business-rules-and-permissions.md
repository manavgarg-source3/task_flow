# 07 — Business Rules and Permissions

## 1. Role-Permission Matrix (`ADMIN` vs `EMPLOYEE`)

| Capability / Resource | `ADMIN` | `EMPLOYEE` | Notes / Enforcement Location |
|---|---|---|---|
| Login / Refresh / Logout / Change Own Password | Allowed | Allowed | Public `/login`, `/refresh`; JWT for others (`auth.routes.ts`) |
| Forgot Password / Reset Password OTP | **Unimplemented (`404`)** | **Unimplemented (`404`)** | Mobile UI calls `/auth/forgot-password` & `/auth/reset-password`, no backend route |
| Create / List / Edit / Activate-Deactivate Employees | Allowed | Denied (`403`) | `requireRole('ADMIN')` (`employees.routes.ts`) |
| Create / Edit / Reassign / Manage Assignments / Cancel Org Tasks | Allowed | Denied (`403`) | `requireRole('ADMIN')` (`tasks.routes.ts`) |
| Start / Progress / Submit Assigned Org Task | Denied (`403`) | Allowed (Assigned only) | `requireRole('EMPLOYEE')` + `TaskAssignment` active check |
| Approve / Reject Org Task Submissions | Allowed | Denied (`403`) | `requireRole('ADMIN')` |
| Send / Cancel Office Buzzer Call | Allowed (`-> Active Employee`) | Denied (`403`) | `requireRole('ADMIN')` (`buzzer.routes.ts`) |
| Acknowledge Received Office Buzzer | N/A (`403`) | Allowed (`recipientId` only) | Checked in `acknowledgeBuzzerCall` (`buzzer.service.ts`) |
| Set Own Availability / Start & End Break | Denied (`403`) | Allowed | `requireRole('EMPLOYEE')` (`availability.routes.ts`) |
| Monitor Team Availability & Break History | Allowed (Same Org) | Denied (`403`) | `requireRole('ADMIN')` (`availability.service.ts`) |
| Manage Own Personal Productivity / Recurrence / Reminders | Allowed (Private) | Allowed (Private) | Owner-isolated (`ownerId === req.auth.userId`) |
| View Another User's Personal Productivity | Denied (`403`/`404`) | Denied (`403`/`404`) | Enforced in all `personalTasks`/`personalAnalytics` services |
| View Org Analytics & Monthly Org Report | Allowed (Org-wide, no personal) | Own Org Analytics Only (`/employee/org-analytics`) | `analytics.routes.ts` |
| Direct Chat Initiation (`POST /conversations/direct`) | `->` Same-org `EMPLOYEE` only | `->` Same-org `ADMIN` only | Cross-org `404`; same-role `403` (`chat.service.ts`) |
| Task Discussion (`GET /tasks/:taskId/conversation`) | Same-org Org Tasks | Currently assigned active Employees | Excludes `PersonalTask` (`404`); removed assignee blocked (`403`) |
| Chat Edit / Soft Delete Message | Own non-deleted `USER` msg (edit <= 15m) | Own non-deleted `USER` msg (edit <= 15m) | `senderId === auth.userId`; `SYSTEM_EVENT` blocked (`403`) |

---

## 2. Core Implemented Domain Rules

### Organization Isolation & Multi-Tenancy
- **Implemented**: Every user carries `organizationId` (default `'00000000-0000-0000-0000-000000000001'`). `chat` and `availability` strictly filter every query and Socket.IO broadcast by `auth.organizationId`.
- **Gap (Single-Org Assumption)**: `employees`, `tasks`, `buzzer`, `orgAnalytics`, and `monthlyReport` do **not** filter queries by `organizationId` — isolating multiple organizations in those modules is not yet enforced.

### Task Ownership, Multi-Assignment & Reassignment
- Each `Task` has `createdById` (Admin) and `assigneeId` (primary/Team Lead), plus `TaskAssignment` rows (`LEAD` or `MEMBER`, unique `(taskId, employeeId)`).
- Removing an employee via `/assignments` is **blocked (`409 CONFLICT`)** if they have existing submissions or if zero active assignees would remain.
- `reassignAdminTask` updates `Task.assigneeId`, resets `IN_PROGRESS|REJECTED -> NOT_STARTED`, and syncs task chat participation, but does **not** update `TaskAssignment` rows.
- Overdue status (`now > submissionDeadline` while `status` in `NOT_STARTED|IN_PROGRESS|REJECTED`) is computed dynamically, never stored as a DB `TaskStatus`.

### Submissions & Approval Rules
- Submissions require either `>= 1` valid public URL (`HTTPS` enforced in production via `validateExternalUrl`) or `completionDescription.length >= 10`.
- `TaskSubmission.version` auto-increments per `(taskId, submittedById)`. Submissions are immutable once created.
- Rejecting requires `feedback.trim().length >= 5`. Approving sets assignment `APPROVED`; overall `Task.status` becomes `APPROVED` only once all active `TaskAssignment` rows are `APPROVED`.

### Personal Task & Notification Privacy
- `PersonalTask`, categories, recurrences, occurrences, reminders, and personal analytics query strictly `where: { ownerId: auth.userId }` — Admins never see Employee personal records.
- Monthly emails (`EMPLOYEE_MONTHLY`, `ADMIN_ORG_MONTHLY`) are sent with `suppressCc: true` so private employee metrics are never CC'd. *(By contrast, `ResendEmailProvider`/`SmtpEmailProvider` hardcode `cc: 'drmohitgarg9@gmail.com'` when `!suppressCc`.)*

### Chat Permissions, Editing, Deletion & Retention
- **Direct Chats**: Canonical `directPairKey` (`sorted(userA, userB).join(':')`) enforces 1 thread per Admin–Employee pair; Employee-to-Employee and Admin-to-Admin DMs are rejected (`403`).
- **Task Discussions**: Reassignment or removal sets `ConversationParticipant.isActive = false` (preserving historical messages in DB while revoking removed user's read/write/subscribe access). Completed and cancelled tasks retain discussions permanently.
- **Edit Policy**: Original sender only, `USER` text messages only, non-deleted only, strictly within **15 minutes** (`CHAT_EDIT_WINDOW_MS`, `409 EDIT_WINDOW_EXPIRED`). Prior content is written to `MessageEditHistory`.
- **Soft Delete Policy**: Original sender only, `USER` messages only. Archives pre-delete text to `MessageEditHistory`, sets `deletedAt`/`deletedById`, and overwrites `Message.content = 'This message was deleted'` so no deleted text leaks via search, replies, or APIs. No automatic deletion/purge job exists.
- **Input & Rate Limits**: Strips unsafe ASCII control chars, trims (`1..4000` chars). `chatMessageRateLimiter` & `chatSearchRateLimiter` cap 60 req/min/user (skipped in dev/test unless `NODE_ENV === 'production'` or `ENABLE_TEST_RATE_LIMIT === 'true'`).

### Availability & Buzzer Rules
- Work status (`UNCONFIRMED | AVAILABLE | ON_BREAK`) never auto-changes on socket disconnect; partial unique index prevents `>1` active break per employee; breaks remain open past `expectedReturnAt` until `Back to Work` is explicitly called.
- Only `ADMIN` can trigger/cancel Buzzer Calls; only `recipientId` can acknowledge an active (`PENDING && expiresAt > now`) call.

### Deactivation & Session Rules
- Accounts are deactivated (`isActive = false`), never hard-deleted via API. Deactivation revokes all `RefreshToken`s and disconnects active Socket.IO sessions (`auth:session_revoked`).
- Password change revokes all active `RefreshToken`s. Reuse of a revoked `RefreshToken` revokes **all** sessions for that user.
- Short-lived Access Tokens (`15m`) are stored **only in mobile JS memory**; Refresh Tokens (`30d`) are stored in OS Keychain/Keystore (`react-native-keychain`) only when `rememberMe = true`.


## Team Management, Team Lead vs Task Lead & Prompt 2 Snapshot Architecture (Prompt 1)

### Team & Membership Rules (Implemented)
- **Admin-Only Governance**: Creating, editing, deactivating/reactivating teams, adding/removing members, changing primary team, and appointing/clearing Team Lead require `ADMIN` role (`403 FORBIDDEN` for Employees including Team Leads).
- **Name Uniqueness**: Normalized name (`trim + collapse spaces + lowercase`) unique per `organizationId` (`Team_organizationId_normalizedName_key`).
- **Membership Invariants (DB-Enforced)**:
  - At most 1 active membership per `(teamId, employeeId)` (`TeamMembership_teamId_employeeId_active_key WHERE isActive = true`).
  - At most 1 active primary team per `employeeId` (`TeamMembership_employeeId_primary_active_key WHERE isActive = true AND isPrimary = true`).
  - Historical memberships are never hard-deleted (`TeamMembership` stint closure + immutable `TeamMembershipEvent`).
- **Team Lead Invariants**:
  - Team Lead is **not** an app-wide RBAC role (`User.role` remains `EMPLOYEE`).
  - Team Lead must be an active Employee (`isActive = true`) AND hold an active `TeamMembership` on that team.
  - One active `leadEmployeeId` per team; cannot remove or deactivate the employee while holding active Team Lead without replacement or explicit `null` clear.
- **Boundaries Preserved**: Prompt 1 does not grant team group chat access or modify `Task` / `TaskAssignment` workflows.

### Team Lead vs Task Lead (Implemented Separation in Prompt 2)
- **Team Lead (`Team.leadEmployeeId`)**: Long-lived organizational leadership designation on a CAD `Team` entity, managed exclusively in Team Management by an Admin.
- **Task Lead (`TaskAssignment.assignmentRole = 'LEAD'` / `TaskAssignmentGroup.taskLeadId`)**: Task-scoped operational designation chosen when assigning collaborative work. On `COLLABORATIVE` tasks (`executionMode === 'COLLABORATIVE'`), if an active `LEAD` assignment exists, **only the Task Lead** may submit or resubmit deliverables (`403 FORBIDDEN` for `MEMBER` participants, even if that member is an organizational Team Lead).

### Immutable Team Membership Snapshot Rules (Implemented in Prompt 2)
- Assignment snapshots (`TaskAssignmentGroup` + `TeamMembershipSnapshot`) capture `teamId`, `teamNameAtAssignment`, `membershipId`, `taskRole`, `wasTeamLeadAtAssignment`, and `capturedAt` inside the atomic creation transaction.
- **Immutability Invariants**:
  - Employees added to the team *after* assignment creation are excluded from historical snapshots, tasks, and group chats.
  - Employees removed from a team retain historical task and batch-chat participation until explicitly removed from that task/batch by an Admin (`DELETE /admin/assignment-groups/:groupId/participants/:employeeId`), which marks `isActiveParticipant = false` without deleting snapshot rows.
  - Renaming or deactivating a team never mutates historical `sourceTeamName` or `teamNameAtAssignment`, though `INACTIVE` or `0`-member teams cannot accept new `ENTIRE_TEAM` assignments.
- **Chat Isolation**: Team-task group discussions bind strictly to `Task` (`taskId`) or `TaskAssignmentGroup` (`assignmentGroupId`) via `Conversation_type_link_consistency`; no general-purpose team chat room or employee-to-employee direct messaging exists.
- **Team Analytics Rules**: `GET /admin/analytics/teams` counts each `COLLABORATIVE` task once (zero member-count multiplication) and each `INDIVIDUAL` task instance once per employee, strictly excluding `PersonalTask` records.

## Meetings Management, Emails & Reminders Rules (Prompt 1 & 2)
- **Permissions**: Only `ADMIN` can schedule, edit, reschedule, change participants, complete, or cancel meetings (`403` for Employees). Employees may view only meetings where they are listed in `MeetingParticipant` (`403` otherwise, `404` across organizations).
- **Idempotency & Privacy**: `POST /admin/meetings` supports optional `clientRequestId` deduplicating retried creations across DB, outbox notifications, emails, and reminders. Every meeting email is dispatched individually (`suppressCc: true`, listing participant display names only without exposing private emails).
- **Reminder Rules (`MEETING_REMINDER_OFFSETS_MINUTES`, default `"1440,30"`)**: Deduplicated recipients `[createdById, ...participantIds]` receive `REMINDER_24H` and `REMINDER_30M` (`REMINDER_IMMEDIATE` when scheduled `< 30m` before start; none if started/ended). Rescheduling increments `scheduleVersion`, cancels old pending reminders, and recalculates new ones; cancellation/participant removal cancels pending reminders and suppresses worker-time pushes (`NotificationOutbox`) cleanly. Mandatory schedule/reschedule/cancellation notices ignore `deadlineReminders: false` while respecting channel opt-outs (`pushEnabled` / `emailEnabled`).
