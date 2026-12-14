# 08 — Database and Data Relationships

## 1. Database Overview

- **Engine**: PostgreSQL (`pg_trgm` extension enabled in `20261209110000`).
- **ORM & Schema**: Prisma v6 (`backend/prisma/schema.prisma`) with **34 models**, **35 enums**, and **17 SQL migrations**.
- **Privacy & Ownership Domains**:
  1. **Identity & Sessions**: `User`, `RefreshToken`, `PasswordResetToken`, `EmployeeInvitationToken`, `DeviceToken`, `NotificationPreference`.
  2. **Organization Operations**: `Task`, `TaskAssignment`, `TaskSubmission`, `TaskLink`, `TaskActivity`, `Notification`, `NotificationOutbox`, `MonthlyReportDelivery`, `BuzzerCall`.
  3. **Employee Availability**: `EmployeeAvailability`, `EmployeeBreakSession`, `EmployeeAvailabilityEvent`.
  4. **Communication & Chat (`organizationId`-scoped)**: `Conversation`, `ConversationParticipant`, `Message`, `MessageReaction`, `MessageReceipt`, `ChatPresence`, `MessageEditHistory`.
  5. **Personal Productivity (`ownerId`-private)**: `PersonalTaskCategory`, `PersonalTask`, `PersonalTaskRecurrence`, `PersonalTaskOccurrence`, `PersonalTaskReminder`, `PersonalTaskActivity`.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ REFRESH_TOKEN : "owns sessions"
    USER ||--o{ DEVICE_TOKEN : "registers devices"
    USER ||--|| NOTIFICATION_PREFERENCE : "configures"
    USER ||--o{ NOTIFICATION : "receives"
    USER ||--o{ NOTIFICATION_OUTBOX : "queues"
    USER ||--o{ MONTHLY_REPORT_DELIVERY : "receives"

    USER ||--o{ TASK : "createdBy / assignee"
    TASK ||--o{ TASK_ASSIGNMENT : "assigns"
    USER ||--o{ TASK_ASSIGNMENT : "assigned to"
    TASK ||--o{ TASK_SUBMISSION : "has submissions"
    TASK_ASSIGNMENT ||--o{ TASK_SUBMISSION : "tracks"
    TASK ||--o{ TASK_LINK : "reference links"
    TASK_SUBMISSION ||--o{ TASK_LINK : "deliverable links"
    TASK ||--o{ TASK_ACTIVITY : "audits"

    USER ||--o{ BUZZER_CALL : "sends / receives"
    BUZZER_CALL ||--o{ NOTIFICATION_OUTBOX : "dispatches"

    USER ||--|| EMPLOYEE_AVAILABILITY : "declares work status"
    USER ||--o{ EMPLOYEE_BREAK_SESSION : "takes breaks"
    USER ||--o{ EMPLOYEE_AVAILABILITY_EVENT : "logs availability"

    TASK ||--o| CONVERSATION : "has task thread"
    CONVERSATION ||--o{ CONVERSATION_PARTICIPANT : "authorizes"
    USER ||--o{ CONVERSATION_PARTICIPANT : "joins"
    CONVERSATION ||--o{ MESSAGE : "contains"
    MESSAGE ||--o{ MESSAGE : "replies to"
    MESSAGE ||--o{ MESSAGE_EDIT_HISTORY : "audits edits"
    MESSAGE ||--o{ MESSAGE_REACTION : "has emojis"
    MESSAGE ||--o{ MESSAGE_RECEIPT : "tracks delivery/read"
    USER ||--|| CHAT_PRESENCE : "online presence"

    USER ||--o{ PERSONAL_TASK_CATEGORY : "owns categories"
    USER ||--o{ PERSONAL_TASK : "owns privately"
    PERSONAL_TASK_CATEGORY ||--o{ PERSONAL_TASK : "groups"
    PERSONAL_TASK ||--o| PERSONAL_TASK_RECURRENCE : "repeats"
    PERSONAL_TASK ||--o{ PERSONAL_TASK_OCCURRENCE : "spawns"
    PERSONAL_TASK_RECURRENCE ||--o{ PERSONAL_TASK_OCCURRENCE : "generates"
    PERSONAL_TASK_OCCURRENCE ||--o{ PERSONAL_TASK_REMINDER : "schedules"
    PERSONAL_TASK ||--o{ PERSONAL_TASK_ACTIVITY : "audits privately"
```

---

## 3. Models, Constraints & Cascading Behavior

### Identity, Notifications & Buzzer
- **`User`**: PK UUID, unique `email`, `organizationId` (default `...0001`), `role` (`ADMIN|EMPLOYEE`), `isActive`, `mustChangePassword`. Self-relation `UserCreatedBy` (`SET NULL` in SQL). Indexed on `(role, isActive)`, `(organizationId, role, isActive)`, `fullName`.
- **`RefreshToken` / `DeviceToken` / `PasswordResetToken` / `EmployeeInvitationToken` / `NotificationPreference`**: `onDelete: Cascade` to `User`. *(Note: `PasswordResetToken` is defined in schema/DB, unused by backend routes.)*
- **`BuzzerCall`**: `sender`/`recipient` (`Restrict`), `pace` (`SLOW|NORMAL|FAST`), `status` (`PENDING|ACKNOWLEDGED|EXPIRED|CANCELLED|FAILED`), `@unique clientRequestId`.
- **`Notification`**: `Cascade` to `User`, `SetNull` to `Task`.
- **`NotificationOutbox`**: Unique `idempotencyKey`, `channel` (`FCM|RESEND`), `status` (`PENDING|PROCESSING|SENT|FAILED|DEAD_LETTER`), `attempts`/`maxAttempts`/`nextRetryAt`. FKs: `User` (`Cascade`), `Task`/`MonthlyReportDelivery`/`Conversation`/`Message` (`SetNull`), `BuzzerCall` (`Cascade`). *(Scalar `notificationId` has no FK relation.)* Indexed on `(status, nextRetryAt)`.
- **`MonthlyReportDelivery`**: Unique `(reportType, recipientUserId, reportingPeriodStart)`, unique `idempotencyKey`, `CHECK ("reportingPeriodEnd" >= "reportingPeriodStart")`.

### Tasks & Submissions
- **`Task`**: FKs `assignee`/`createdBy` (`Restrict`), unique `clientRequestId`. SQL CHECKs: `submissionDeadline >= startDate`, `progressPercent IS NULL OR 0..100`.
- **`TaskAssignment`**: Unique `(taskId, employeeId)`, `Cascade` on `Task`, `Restrict` on `User`, `assignmentRole` (`LEAD|MEMBER`).
- **`TaskSubmission`**: Unique `(taskId, submittedById, version)`, unique `clientRequestId`, `CHECK ("version" >= 1)`. `Cascade` on `Task`/`TaskAssignment`, `Restrict` on `submittedBy`, `SetNull` on `reviewedBy`.
- **`TaskLink`**: `Cascade` on `Task`/`TaskSubmission`, SQL XOR constraint `chk_task_link_ownership_xor` (`REFERENCE <-> taskId` only, `SUBMISSION <-> submissionId` only).
- **`TaskActivity`**: `Cascade` on `Task`, `SetNull` on `targetUser`, `Restrict` on `actor`.

### Availability & Breaks
- **`EmployeeAvailability`**: 1:1 `User` (`Cascade`), `SetNull` on `activeBreakId` and `activePresenceSessionId`. `CHECK (("status" = 'ON_BREAK' AND "activeBreakId" IS NOT NULL) OR ("status" <> 'ON_BREAK' AND "activeBreakId" IS NULL))`.

### Employee Live Presence Sessions (`backend/prisma/migrations/20261210120000_employee_live_presence_sessions/migration.sql`)
- **`EmployeePresenceSession`**: Server-managed online/offline work presence sessions (`id`, `employeeId`, `startedAt`, `endedAt?`, `lastHeartbeatAt`, `status: PresenceSessionStatus (ONLINE | CONNECTION_LOST | ENDED)`, `endReason?: PresenceEndReason (EXPLICIT_OFFLINE | STALE_EXPIRED | ACCOUNT_DEACTIVATED | ADMIN_REVOKED)`).
  - Enforces partial unique index `EmployeePresenceSession_one_active_per_employee` (`WHERE "status" IN ('ONLINE', 'CONNECTION_LOST')`) and state-consistency CHECK (`ENDED <-> endedAt IS NOT NULL`).
- **Extensions**: `ConnectionPresenceStatus` extended with `CONNECTION_LOST`; `AvailabilityEventType` extended with `WENT_ONLINE`, `WENT_OFFLINE`, `CONNECTION_LOST`, `SESSION_EXPIRED`; `EmployeeAvailability.activePresenceSessionId` unique FK added.
- **`EmployeeBreakSession`**: Partial unique index `EmployeeBreakSession_one_active_per_user` (`WHERE "status" = 'ACTIVE'`), plus 3 CHECK constraints on timestamps and `ACTIVE <-> returnedAt IS NULL`.
- **`EmployeeAvailabilityEvent`**: Separate availability audit table (`Cascade` on `User`, `SetNull` on `breakSessionId`).

### Communication & Chat
- **`Conversation`**: `type` (`DIRECT|TASK`), nullable unique `taskId` (`Cascade` on `Task`), nullable unique `directPairKey`, `createdBy` (`Restrict`). `CHECK` enforces `DIRECT <-> directPairKey` and `TASK <-> taskId`.
- **`ConversationParticipant`**: Unique `(conversationId, userId)`, tracks `lastReadAt` and `isActive`.
- **`Message`**: Unique `(conversationId, clientMessageId)`, self-relation `replyTo` (`SetNull`), `sender`/`deletedBy` (`SetNull`), indexed `(conversationId, createdAt, id)`. Partial GIN trigram index `Message_content_trgm_idx` (`WHERE "deletedAt" IS NULL`). SQL CHECKs enforce length `1..4000` trimmed and `USER/TEXT/senderId` vs `SYSTEM/SYSTEM_EVENT/NULL`.
- **`MessageReaction`**: Unique `(messageId, userId, emoji)`, `Cascade` on `Message` & `User`.
- **`MessageReceipt`**: Unique `(messageId, recipientId)`, `Cascade` on `Message` & `User`.
- **`ChatPresence`**: `userId` PK (`Cascade`), indexed `(organizationId, isOnline)`.
- **`MessageEditHistory`**: `Cascade` on `Message`, `Restrict` on `editedBy`.

### Personal Productivity (Isolated via `ownerId`)
- **`PersonalTaskCategory`**: Unique `(ownerId, nameNormalized)`.
- **`PersonalTask`**: `Cascade` on `User`, `SetNull` on `categoryId`, unique `clientRequestId`. CHECKs on `dueAt >= startAt` and positive duration.
- **`PersonalTaskRecurrence`**: 1:1 `PersonalTask` (`Cascade`), CHECKs on `interval` (1..365), `dayOfMonth` (1..31), `timeOfDayMinutes` (0..1439), `durationMinutes` (1..1440), `horizonDays` (1..90), `endDate >= startDate`.
- **`PersonalTaskOccurrence`**: Unique `(recurrenceId, scheduledFor)`, `Cascade` on `PersonalTask`, `SetNull` on `PersonalTaskRecurrence`. CHECK `dueAt >= scheduledFor`.
- **`PersonalTaskReminder`**: Unique `(occurrenceId, offsetType, reminderAt)`, indexed `(status, reminderAt)` & `(status, nextRetryAt)`.
- **`PersonalTaskActivity`**: Private audit trail (`Cascade` on `PersonalTask` & `User`).


### Team Management Foundation (`backend/prisma/migrations/20261209183000_team_management_foundation/migration.sql`)
- **`Team`**: Organization-scoped team (`id`, `organizationId`, `name`, normalized unique `(organizationId, normalizedName)`, `description`, `status: TeamStatus (ACTIVE | INACTIVE)`, `leadEmployeeId?`, `createdById`, `deactivatedById?`, `deactivatedAt?`).
- **`TeamMembership`**: Stint-based M:N relation (`teamId`, `employeeId`, `isPrimary`, `isActive`, `joinedAt`, `removedAt?`, `addedById`, `removedById?`). PostgreSQL partial unique indexes enforce `UNIQUE ("teamId", "employeeId") WHERE "isActive" = true` and `UNIQUE ("employeeId") WHERE "isActive" = true AND "isPrimary" = true`, plus `CHECK ("TeamMembership_active_state_consistency")`.
- **`TeamMembershipEvent`**: Immutable chronological audit ledger (`TEAM_CREATED`, `TEAM_UPDATED`, `TEAM_DEACTIVATED`, `TEAM_REACTIVATED`, `MEMBER_ADDED`, `MEMBER_REMOVED`, `PRIMARY_SET`, `PRIMARY_CLEARED`, `LEAD_APPOINTED`, `LEAD_CHANGED`, `LEAD_CLEARED`) linked to `Team`, optional subject `User`, optional `TeamMembership`, and actor `User`.
- **Enum & Relation Extensions**: `ActivityType` extended with 10 `TEAM_*` / `PRIMARY_TEAM_CHANGED` values and `TaskActivity.teamId` FK; `NotificationType` extended with 5 `TEAM_*` values and `Notification.teamId` FK.

### Team Task Assignments, Snapshots & Batch Discussions (`backend/prisma/migrations/20261209200000_team_task_assignment_snapshot_chat/migration.sql`)
- **`TaskAssignmentGroup`**: Batch container storing `targetType: AssignmentTargetType (INDIVIDUAL_EMPLOYEE | MULTIPLE_EMPLOYEES | ENTIRE_TEAM)`, `executionMode: TaskExecutionMode (SINGLE | COLLABORATIVE | INDIVIDUAL)`, `sourceTeamId?`, immutable `sourceTeamName?`, `statusSnapshotAt`, `taskLeadId?`, `cancelledAt?`, `cancellationReason?`, linked 1:N to `Task`, `TeamMembershipSnapshot`, `TaskActivity`, `Notification`, and 1:1 optionally to `Conversation`.
- **`TeamMembershipSnapshot`**: Immutable snapshot ledger (`assignmentGroupId`, `taskId?`, `employeeId`, `teamId?`, `teamNameAtAssignment?`, `membershipId?`, `taskRole`, `wasTeamLeadAtAssignment`, `isActiveParticipant`, `removedFromTaskAt?`, `removedFromTaskById?`, `capturedAt`). Unique partial constraint on `(assignmentGroupId, employeeId) WHERE taskId IS NULL` and `(taskId, employeeId) WHERE taskId IS NOT NULL`.
- **Extended Relations & Constraints**:
  - `Task`: added `assignmentGroupId?`, `executionMode` (default `SINGLE`), `sourceTeamId?`, `sourceTeamName?`.
  - `Conversation`: added unique `assignmentGroupId?` (`SetNull` / `Cascade` per group FK) and updated PostgreSQL `CHECK ("Conversation_type_link_consistency")` so `TASK` conversations must link strictly to `taskId` XOR `assignmentGroupId`.
  - `ActivityType` extended with `TEAM_TASK_BATCH_CREATED`, `TEAM_TASK_BATCH_CANCELLED`, `TASK_PARTICIPANT_REMOVED`; `NotificationType` extended with `INDIVIDUAL_TASK_ASSIGNED`, `COLLABORATIVE_TASK_ASSIGNED`, `TASK_BATCH_CANCELLED`.

### Meetings Management & Calendar Foundation (`backend/prisma/migrations/20261210150000_meetings_management_foundation/migration.sql` & `20261210170000_meeting_notifications_and_reminders/migration.sql`)
- **`Meeting`**: Organization-scoped meeting record (`id`, `organizationId`, `title`, `description?`, `startAt`, `endAt`, `timeZone`, `location?`, `externalUrl?`, `status: MeetingStatus (SCHEDULED | CANCELLED | COMPLETED)`, `scheduleVersion`, `clientRequestId? @unique`, `createdById`, `cancelledAt?`, `cancelledById?`, `cancellationReason?`, `completedAt?`, `completedById?`). Enforces SQL CHECKs `"endAt" > "startAt"` and cancellation state consistency (`CANCELLED <-> cancelledAt IS NOT NULL`); indexed on `(organizationId, status, startAt)`, `(organizationId, startAt, endAt)`, `(createdById, startAt)`.
- **`MeetingParticipant`**: M:N invited employee roster (`id`, `meetingId`, `employeeId`, `addedById`, `status: MeetingParticipantStatus (INVITED)`, `addedAt`), `Cascade` on `Meeting`, `Restrict` on `employee`/`addedBy`, unique `(meetingId, employeeId)` and index `(employeeId, meetingId)`.
- **`MeetingReminder`**: Persistent server-side scheduled reminder jobs (`id`, `organizationId`, `meetingId` Cascade, `recipientId` Cascade, `scheduleVersion`, `reminderType: REMINDER_24H | REMINDER_30M | REMINDER_IMMEDIATE | CUSTOM`, `offsetMinutes`, `reminderAt`, `status: MeetingReminderStatus`, `attempts`, `maxAttempts`, `nextRetryAt`, `lastAttemptAt`, `deliveredAt`, `cancelledAt`, `idempotencyKey @unique`), indexed on `(status, reminderAt)`, `(status, nextRetryAt)`, `(meetingId, status)`, `(recipientId, status)`.
- **Outbox & Notification FKs**: `NotificationType` extended with 6 `MEETING_*` enums; `Notification.meetingId?` and `NotificationOutbox.meetingId?` added (`onDelete: SetNull`, indexed).

### Voice Notes Foundation (`backend/prisma/migrations/20261214120000_voice_notes_foundation/migration.sql`)
- **`VoiceNote`**: Private user-owned voice discussion metadata (`id`, `organizationId`, `ownerId` Cascade to `User`, `title`, `storageKey?`, `originalFilename?`, `mimeType`, `fileSizeBytes`, `checksumSha256?`, `durationMs`, `recordingStartedAt`, `recordingEndedAt?`, `uploadStatus: VoiceNoteUploadStatus (PENDING_UPLOAD | UPLOADING | UPLOADED | FAILED | DELETED)`, `uploadError?`, `clientRequestId? @unique`, `deletedAt?`). Enforces non-negative SQL CHECKs (`durationMs >= 0`, `fileSizeBytes >= 0`), indexes on `(ownerId, deletedAt, recordingStartedAt DESC)`, `(ownerId, uploadStatus, deletedAt)`, and `(organizationId, createdAt DESC)`. Binary audio bytes are stored outside PostgreSQL in private backend storage (`VOICE_STORAGE_LOCAL_DIR`).
- **`VoiceNoteMarker`**: Position-ordered timestamp markers belonging to a Voice Note (`id`, `voiceNoteId` Cascade, `ownerId` Cascade, `positionMs`, `label`, `createdAt`, `updatedAt`). Enforces SQL CHECK `positionMs >= 0` and index `(voiceNoteId, positionMs)`.

### Voice Notes Task Linking, Controlled Sharing & Audit (`backend/prisma/migrations/20261214170000_voice_notes_task_linking_sharing/migration.sql`)
- **`VoiceNoteTaskLink`**: M:N link between `VoiceNote` and `Task` (`id`, `voiceNoteId` Cascade, `taskId` Cascade, `linkedById` Restrict, `contextNote?`, `sharingStatus: VoiceNoteSharingStatus (PRIVATE | SHARED | REVOKED)` defaulting to `PRIVATE`, `linkedAt`, `sharedAt?`, `unlinkedAt?`). Enforces partial unique index `VoiceNoteTaskLink_active_unique` (`("voiceNoteId", "taskId") WHERE "unlinkedAt" IS NULL`) to block duplicate active links while retaining historical unlinked rows; indexed on `(voiceNoteId, unlinkedAt)` and `(taskId, unlinkedAt, sharingStatus)`.
- **`VoiceNoteAuditEvent`**: Audit ledger (`id`, `voiceNoteId` Cascade, `taskId?` SetNull, `actorId` Restrict, `action: VoiceNoteAuditAction (LINKED | UNLINKED | CONTEXT_UPDATED | SHARED | REVOKED)`, `previousStatus?`, `nextStatus?`, `metadata?`), indexed on `(voiceNoteId, createdAt DESC)` and `(taskId, createdAt DESC)`.
- **`NotificationType`**: Extended with `VOICE_NOTE_SHARED`.
