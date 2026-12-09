# 02 — PostgreSQL Database Design & Prisma Data Model

> **Note**: This document defines the architectural Prisma schema, PostgreSQL constraints, and indexing strategy. Do not run `prisma migrate` in Phase 2.

---

## 1. Enums

```prisma
enum UserRole {
  ADMIN
  EMPLOYEE
}

enum TaskStatus {
  NOT_STARTED
  IN_PROGRESS
  SUBMITTED
  APPROVED
  REJECTED
  CANCELLED
}

enum TaskPriority {
  LOW
  MEDIUM
  HIGH
  URGENT
}

enum ActivityType {
  TASK_CREATED
  TASK_UPDATED
  DEADLINE_CHANGED
  TASK_REASSIGNED
  TASK_CANCELLED
  TASK_STARTED
  PROGRESS_UPDATED
  WORK_SUBMITTED
  SUBMISSION_APPROVED
  SUBMISSION_REJECTED
  WORK_RESUBMITTED
  BUZZER_SENT
  BUZZER_ACKNOWLEDGED
  BUZZER_CANCELLED
}

enum NotificationType {
  TASK_ASSIGNED
  DEADLINE_APPROACHING
  TASK_UPDATED
  SUBMISSION_APPROVED
  SUBMISSION_REJECTED
  ADMIN_FEEDBACK
  TASK_CANCELLED
  TASK_STARTED
  PROGRESS_UPDATED
  WORK_SUBMITTED
  DEADLINE_MISSED
  WORK_RESUBMITTED
  BUZZER_CALL
}

enum BuzzerStatus {
  PENDING
  ACKNOWLEDGED
  EXPIRED
  CANCELLED
  FAILED
}

enum LinkKind {
  REFERENCE
  SUBMISSION
}

enum SubmissionDecision {
  PENDING
  APPROVED
  REJECTED
}

enum OutboxChannel {
  FCM
  RESEND
}

enum OutboxStatus {
  PENDING
  PROCESSING
  SENT
  FAILED
  DEAD_LETTER
}
```

---

## 2. Core Prisma Models (Reference Blueprint)

```prisma
model User {
  id                  String    @id @default(uuid()) @db.Uuid
  email               String    @unique @db.VarChar(255)
  passwordHash        String    @db.VarChar(255)
  fullName            String    @db.VarChar(120)
  phone               String?   @db.VarChar(30)
  jobTitle            String?   @db.VarChar(120)
  role                UserRole  @default(EMPLOYEE)
  isActive            Boolean   @default(true)
  mustChangePassword  Boolean   @default(true)
  lastLoginAt         DateTime? @db.Timestamptz(6)
  createdById         String?   @db.Uuid
  createdAt           DateTime  @default(now()) @db.Timestamptz(6)
  updatedAt           DateTime  @updatedAt @db.Timestamptz(6)

  // Relations
  createdBy           User?                  @relation("UserCreatedBy", fields: [createdById], references: [id])
  createdEmployees    User[]                 @relation("UserCreatedBy")
  assignedTasks       Task[]                 @relation("TaskAssignee")
  createdTasks        Task[]                 @relation("TaskCreator")
  submissions         TaskSubmission[]       @relation("SubmissionAuthor")
  reviewedSubmissions TaskSubmission[]       @relation("SubmissionReviewer")
  activities          TaskActivity[]         @relation("ActivityActor")
  notifications       Notification[]
  notificationOutbox  NotificationOutbox[]
  notificationPref    NotificationPreference?
  refreshTokens       RefreshToken[]
  deviceTokens        DeviceToken[]
  passwordResets      PasswordResetToken[]

  @@index([role, isActive])
  @@index([fullName])
}

model Task {
  id                  String       @id @default(uuid()) @db.Uuid
  title               String       @db.VarChar(200)
  description         String       @db.Text
  instructions        String?      @db.Text
  status              TaskStatus   @default(NOT_STARTED)
  priority            TaskPriority @default(MEDIUM)
  startDate           DateTime     @db.Timestamptz(6)
  submissionDeadline  DateTime     @db.Timestamptz(6)
  assignedAt          DateTime     @default(now()) @db.Timestamptz(6)
  startedAt           DateTime?    @db.Timestamptz(6)
  lastSubmittedAt     DateTime?    @db.Timestamptz(6)
  approvedAt          DateTime?    @db.Timestamptz(6)
  cancelledAt         DateTime?    @db.Timestamptz(6)
  cancellationReason  String?      @db.Text
  revisionCount       Int          @default(0)
  progressPercent     Int?         @db.SmallInt
  clientRequestId     String?      @unique @db.VarChar(64)

  // Notification deduplication flags (reset if deadline changes)
  reminderSentAt      DateTime?    @db.Timestamptz(6)
  overdueAlertSentAt  DateTime?    @db.Timestamptz(6)

  assigneeId          String       @db.Uuid
  createdById         String       @db.Uuid
  createdAt           DateTime     @default(now()) @db.Timestamptz(6)
  updatedAt           DateTime     @updatedAt @db.Timestamptz(6)

  // Relations
  assignee            User             @relation("TaskAssignee", fields: [assigneeId], references: [id])
  createdBy           User             @relation("TaskCreator", fields: [createdById], references: [id])
  referenceLinks      TaskLink[]       @relation("TaskReferenceLinks")
  submissions         TaskSubmission[]
  activities          TaskActivity[]
  notifications       Notification[]
  outboxEvents        NotificationOutbox[]

  @@index([assigneeId, status])
  @@index([status, submissionDeadline])
  @@index([submissionDeadline])
  @@index([createdById])
  @@index([priority])
}

model TaskSubmission {
  id                    String             @id @default(uuid()) @db.Uuid
  taskId                String             @db.Uuid
  submittedById         String             @db.Uuid
  version               Int                @db.Integer
  completionDescription String             @db.Text
  progressRemarks       String?            @db.Text
  isLateSubmission      Boolean            @default(false)
  decision              SubmissionDecision @default(PENDING)
  adminFeedback         String?            @db.Text
  reviewedById          String?            @db.Uuid
  reviewedAt            DateTime?          @db.Timestamptz(6)
  clientRequestId       String?            @unique @db.VarChar(64)
  submittedAt           DateTime           @default(now()) @db.Timestamptz(6)

  // Relations
  task                  Task               @relation(fields: [taskId], references: [id], onDelete: Cascade)
  submittedBy           User               @relation("SubmissionAuthor", fields: [submittedById], references: [id])
  reviewedBy            User?              @relation("SubmissionReviewer", fields: [reviewedById], references: [id])
  links                 TaskLink[]         @relation("SubmissionLinks")

  @@unique([taskId, version])
  @@index([submittedById, submittedAt(sort: Desc)])
  @@index([taskId, decision])
}

model TaskLink {
  id           String    @id @default(uuid()) @db.Uuid
  kind         LinkKind
  url          String    @db.VarChar(2048)
  label        String?   @db.VarChar(120)
  domain       String    @db.VarChar(255)
  taskId       String?   @db.Uuid
  submissionId String?   @db.Uuid
  createdAt    DateTime  @default(now()) @db.Timestamptz(6)

  task         Task?           @relation("TaskReferenceLinks", fields: [taskId], references: [id], onDelete: Cascade)
  submission   TaskSubmission? @relation("SubmissionLinks", fields: [submissionId], references: [id], onDelete: Cascade)

  @@index([taskId])
  @@index([submissionId])
}

model TaskActivity {
  id          String       @id @default(uuid()) @db.Uuid
  taskId      String       @db.Uuid
  actorId     String       @db.Uuid
  type        ActivityType
  summary     String       @db.VarChar(300)
  metadata    Json?        @db.JsonB
  createdAt   DateTime     @default(now()) @db.Timestamptz(6)

  task        Task         @relation(fields: [taskId], references: [id], onDelete: Cascade)
  actor       User         @relation("ActivityActor", fields: [actorId], references: [id])

  @@index([taskId, createdAt(sort: Desc)])
  @@index([createdAt(sort: Desc)])
}

model Notification {
  id          String           @id @default(uuid()) @db.Uuid
  userId      String           @db.Uuid
  taskId      String?          @db.Uuid
  type        NotificationType
  title       String           @db.VarChar(160)
  body        String           @db.VarChar(500)
  isRead      Boolean          @default(false)
  readAt      DateTime?        @db.Timestamptz(6)
  metadata    Json?            @db.JsonB
  createdAt   DateTime         @default(now()) @db.Timestamptz(6)

  user        User             @relation(fields: [userId], references: [id], onDelete: Cascade)
  task        Task?            @relation(fields: [taskId], references: [id], onDelete: SetNull)

  @@index([userId, isRead, createdAt(sort: Desc)])
  @@index([userId, createdAt(sort: Desc)])
}

model NotificationPreference {
  id                String   @id @default(uuid()) @db.Uuid
  userId            String   @unique @db.Uuid
  pushEnabled       Boolean  @default(true)
  emailEnabled      Boolean  @default(true)
  deadlineReminders Boolean  @default(true)
  buzzerEnabled     Boolean  @default(true)
  updatedAt         DateTime @updatedAt @db.Timestamptz(6)

  user              User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model RefreshToken {
  id          String    @id @default(uuid()) @db.Uuid
  userId      String    @db.Uuid
  tokenHash   String    @unique @db.VarChar(128)
  deviceId    String?   @db.VarChar(128)
  expiresAt   DateTime  @db.Timestamptz(6)
  revokedAt   DateTime? @db.Timestamptz(6)
  createdAt   DateTime  @default(now()) @db.Timestamptz(6)

  user        User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, revokedAt])
  @@index([expiresAt])
}

model DeviceToken {
  id          String   @id @default(uuid()) @db.Uuid
  userId      String   @db.Uuid
  fcmToken    String   @unique @db.VarChar(512)
  platform    String   @db.VarChar(16) // 'ios' | 'android'
  lastSeenAt  DateTime @default(now()) @db.Timestamptz(6)
  createdAt   DateTime @default(now()) @db.Timestamptz(6)

  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
}

model PasswordResetToken {
  id          String    @id @default(uuid()) @db.Uuid
  userId      String    @db.Uuid
  codeHash    String    @db.VarChar(128)
  expiresAt   DateTime  @db.Timestamptz(6)
  usedAt      DateTime? @db.Timestamptz(6)
  createdAt   DateTime  @default(now()) @db.Timestamptz(6)

  user        User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, expiresAt])
}

model BuzzerCall {
  id              String       @id @default(uuid()) @db.Uuid
  senderId        String       @db.Uuid
  recipientId     String       @db.Uuid
  message         String?      @db.VarChar(240)
  status          BuzzerStatus @default(PENDING)
  clientRequestId String?      @unique @db.VarChar(64)
  pushSentAt      DateTime?    @db.Timestamptz(6)
  failureReason   String?      @db.VarChar(500)
  createdAt       DateTime     @default(now()) @db.Timestamptz(6)
  expiresAt       DateTime     @db.Timestamptz(6)
  acknowledgedAt  DateTime?    @db.Timestamptz(6)
  cancelledAt     DateTime?    @db.Timestamptz(6)

  sender       User                 @relation("BuzzerSender", fields: [senderId], references: [id], onDelete: Restrict)
  recipient    User                 @relation("BuzzerRecipient", fields: [recipientId], references: [id], onDelete: Restrict)
  outboxEvents NotificationOutbox[]

  @@index([senderId, createdAt(sort: Desc)])
  @@index([recipientId, status, createdAt(sort: Desc)])
  @@index([senderId, recipientId, createdAt(sort: Desc)])
  @@index([status, expiresAt])
}

model NotificationOutbox {
  id              String           @id @default(uuid()) @db.Uuid
  idempotencyKey  String           @unique @db.VarChar(128)
  userId          String           @db.Uuid
  taskId          String?          @db.Uuid
  buzzerCallId    String?          @db.Uuid
  notificationId  String?          @db.Uuid
  channel         OutboxChannel
  eventType       NotificationType
  status          OutboxStatus     @default(PENDING)
  payload         Json             @db.JsonB
  attempts        Int              @default(0) @db.SmallInt
  maxAttempts     Int              @default(5) @db.SmallInt
  nextRetryAt     DateTime         @default(now()) @db.Timestamptz(6)
  lastAttemptAt   DateTime?        @db.Timestamptz(6)
  lastError       String?          @db.Text
  sentAt          DateTime?        @db.Timestamptz(6)
  createdAt       DateTime         @default(now()) @db.Timestamptz(6)
  updatedAt       DateTime         @updatedAt @db.Timestamptz(6)

  user            User             @relation(fields: [userId], references: [id], onDelete: Cascade)
  task            Task?            @relation(fields: [taskId], references: [id], onDelete: SetNull)
  buzzerCall      BuzzerCall?      @relation(fields: [buzzerCallId], references: [id], onDelete: Cascade)

  @@index([status, nextRetryAt])
  @@index([userId, createdAt(sort: Desc)])
  @@index([buzzerCallId])
}
```

---

## 3. PostgreSQL Constraints & Indexes Rationale

### Database-Level Check Constraints (via raw SQL in migration)
1. **Deadline Order**: `CHECK (submission_deadline >= start_date)` on `Task`.
2. **Progress Bounds**: `CHECK (progress_percent IS NULL OR (progress_percent >= 0 AND progress_percent <= 100))` on `Task`.
3. **Link Ownership XOR**: `CHECK ((kind = 'REFERENCE' AND task_id IS NOT NULL AND submission_id IS NULL) OR (kind = 'SUBMISSION' AND submission_id IS NOT NULL AND task_id IS NULL))` on `TaskLink`.
4. **Submission Version Positive**: `CHECK (version >= 1)` on `TaskSubmission`.

### Key Performance Indexes
- `Task(assigneeId, status)`: Powers Employee **Home**, **My Tasks**, and **Employee Details** task history.
- `Task(status, submissionDeadline)`: Powers **Overdue** queries, **Admin Overview** awaiting-approval/overdue counts, and the scheduled deadline cron job.
- `TaskSubmission(taskId, version)` (`UNIQUE`): Guarantees atomic, collision-free submission versioning.
- `Notification(userId, isRead, createdAt DESC)`: Powers fast unread badge counts and grouped notification feeds.
- `NotificationOutbox(status, nextRetryAt)`: Powers the background worker's polling/claiming query (`WHERE status IN ('PENDING', 'FAILED') AND next_retry_at <= now()`) without full table scans.
- `NotificationOutbox(idempotencyKey)` (`UNIQUE`): Prevents duplicate outbox event insertion on retries.
- `TaskActivity(createdAt DESC)` & `TaskActivity(taskId, createdAt DESC)`: Powers Admin **Activity History** and per-task timelines.

---

## 4. Personal Productivity Models (Phase 1)

Strictly separated from organization `Task` and `TaskActivity`:
- **`PersonalTaskCategory`**: Per-user categories with unique `(ownerId, nameNormalized)` constraint (case-insensitive per owner), 8 idempotent defaults, and `isDefault` deletion protection.
- **`PersonalTask`**: Owner-scoped tasks (`ownerId`, `categoryId?`, `title`, `description?`, `priority` in `URGENT|HIGH|NORMAL|LOW`, `status` in `NOT_STARTED|IN_PROGRESS|COMPLETED|CANCELLED`, optional `startAt`, optional `dueAt`, `estimatedDurationMinutes?`, `completedAt?`, `cancelledAt?`, `clientRequestId?`). Enforces `CHECK ("dueAt" IS NULL OR "startAt" IS NULL OR "dueAt" >= "startAt")` and `CHECK ("estimatedDurationMinutes" IS NULL OR "estimatedDurationMinutes" > 0)`.
- **`PersonalTaskActivity`**: Private audit trail (`TASK_CREATED`, `TASK_UPDATED`, `TASK_STARTED`, `TASK_COMPLETED`, `TASK_REOPENED`, `TASK_CANCELLED`, `TASK_RESCHEDULED`, plus Phase 2 `RECURRENCE_*`, `OCCURRENCE_*`, `REMINDER_*` events) with JSONB `previousValues` and `newValues`.

### Personal Recurrence, Occurrence & Reminder Models (Phase 2)
- **`PersonalTaskRecurrence`**: 1:1 with `PersonalTask` (`@unique personalTaskId`), owner-scoped (`ownerId`), supports `DAILY`, `WEEKLY` (`weekdays Int[]`), `MONTHLY` (`dayOfMonth`, `monthlyRule` in `CLAMP_TO_MONTH_END | SKIP_MISSING_DAY`), and `CUSTOM` (`interval`, `customUnit` in `DAYS | WEEKS | MONTHS`), DST-safe local wall-clock `timeOfDayMinutes` + IANA `timezone`, `defaultReminderOffsets` (JSONB), `horizonDays`, `isActive`, `pausedAt`, `lastGeneratedAt`, `nextOccurrenceAt`, plus SQL `CHECK` constraints (`interval` 1..365, `dayOfMonth` 1..31, `timeOfDayMinutes` 0..1439, `durationMinutes` 1..1440, `horizonDays` 1..90, `endDate >= startDate`).
- **`PersonalTaskOccurrence`**: Independent scheduled instances (`personalTaskId`, `ownerId`, `recurrenceId?` with `onDelete: SetNull` so stopping recurrence preserves completed/skipped history), `scheduledFor`, `dueAt?`, `status` (`PENDING`, `IN_PROGRESS`, `COMPLETED`, `SKIPPED`, `CANCELLED`), per-occurrence overrides (`titleOverride`, `descriptionOverride`, `priorityOverride`, `isCustomized`), `@@unique([recurrenceId, scheduledFor])` preventing duplicate generation under concurrent workers, and `CHECK ("dueAt" IS NULL OR "dueAt" >= "scheduledFor")`.
- **`PersonalTaskReminder`**: Per-occurrence reminders (`occurrenceId` `onDelete: Cascade`, `ownerId`), `offsetType` (`AT_TIME`, `MINUTES_5`, `MINUTES_10`, `MINUTES_15`, `MINUTES_30`, `HOURS_1`, `DAYS_1`, `CUSTOM`), `reminderAt`, `status` (`PENDING`, `PROCESSING`, `SENT`, `SNOOZED`, `DISMISSED`, `CANCELLED`, `FAILED`, `DEAD_LETTER`), `snoozedUntil`, retry tracking (`attempts`, `maxAttempts`, `nextRetryAt`, `lastAttemptAt`, `lastError`), `deliveredAt`, `dismissedAt`, and `@@unique([occurrenceId, offsetType, reminderAt])`.

### Monthly Reporting & Outbox Audit Model (Phase 3)
- **`MonthlyReportDelivery`**: Tracks idempotent completed-month email generation (`recipientUserId`, `reportType` in `EMPLOYEE_MONTHLY | ADMIN_ORG_MONTHLY`, `reportingPeriodStart`, `reportingPeriodEnd`, `timezone`, `status` in `PENDING | PROCESSING | SENT | FAILED | DEAD_LETTER`, unique `idempotencyKey`, `generatedAt`, `sentAt`, `failedAt`, `lastError`). Enforces `@@unique([reportType, recipientUserId, reportingPeriodStart])` and `CHECK ("reportingPeriodEnd" >= "reportingPeriodStart")`.
- **`NotificationOutbox.monthlyReportDeliveryId`**: Nullable FK (`onDelete: SetNull`) linking transactional Resend email jobs to `MonthlyReportDelivery` for automatic `SENT`, `FAILED`, and `DEAD_LETTER` synchronization.

---

## 5. Employee Availability & Break Management Models (Phase 1)

- **`User.organizationId`**: UUID (`@default("00000000-0000-0000-0000-000000000001")`) indexed by `(organizationId, role, isActive)` for server-enforced organization isolation.
- **`EmployeeAvailability`**: 1:1 with `User` (`@unique userId`, `onDelete: Cascade`), storing declared work status (`UNCONFIRMED | AVAILABLE | ON_BREAK`), nullable `@unique activeBreakId` (`EmployeeBreakSession`, `onDelete: SetNull`), separate connection presence (`ONLINE | OFFLINE`), `lastSeenAt`, and `statusUpdatedAt`. Enforces `CHECK (("status" = 'ON_BREAK' AND "activeBreakId" IS NOT NULL) OR ("status" <> 'ON_BREAK' AND "activeBreakId" IS NULL))`.
- **`EmployeeBreakSession`**: Immutable historical break sessions (`userId` `onDelete: Cascade`, `breakType` in `LUNCH | TEA_BREAK | PERSONAL | OTHER`, `startedAt`, nullable `expectedReturnAt`, nullable `returnedAt`, nullable `durationSeconds`, `status` in `ACTIVE | COMPLETED`). Protected by partial unique index `EmployeeBreakSession_one_active_per_user` (`WHERE "status" = 'ACTIVE'`) and `CHECK` constraints (`expectedReturnAt >= startedAt`, `returnedAt >= startedAt`, status/return consistency).
- **`EmployeeAvailabilityEvent`**: Separate availability audit trail (`AVAILABILITY_INITIALIZED`, `MARKED_AVAILABLE`, `BREAK_STARTED`, `BREAK_ENDED`) isolated from organization `TaskActivity` and private `PersonalTaskActivity`.

---

## 6. Communication & Chat Models (Phase 1)

Unified messaging schema supporting organization `DIRECT` (1-to-1) and `TASK` conversations without duplicating storage across chat types:

- **`Conversation`**: Stores `organizationId`, `type` (`DIRECT | TASK`), nullable unique `taskId` (`Task.id`, `onDelete: Cascade`), nullable unique `directPairKey` (sorted UUID pair `uuidA:uuidB` scoped with `organizationId`), `createdById`, `lastMessageAt`, and `archivedAt`. Protected by SQL `CHECK ("Conversation_type_link_consistency")`: `DIRECT` requires `taskId IS NULL` and `directPairKey IS NOT NULL`; `TASK` requires `taskId IS NOT NULL` and `directPairKey IS NULL`. Indexed on `(organizationId, type, lastMessageAt DESC)`.
- **`ConversationParticipant`**: Stores membership (`conversationId`, `userId`, `joinedAt`, nullable `lastReadAt`, `isActive`) with `@@unique([conversationId, userId])` and composite indexes `(userId, isActive, conversationId)` and `(conversationId, isActive)`. Controls active access and authoritative unread badge counts without deleting historical membership on task reassignment.
- **`Message`**: Stores `conversationId`, nullable `senderId` (`User.id`, `onDelete: SetNull`), `senderType` (`USER | SYSTEM`), `messageType` (`TEXT`), nullable `clientMessageId` (unique per `conversationId` for idempotent sends), `content` (`@db.Text`), `metadata` (nullable `JsonB` reserved for system events), nullable `replyToMessageId` (self-relation reserved for Phase 3), `editedAt`, and `deletedAt`. Enforces `CHECK ("Message_content_length_valid")` (`char_length(trim(content)) >= 1 AND char_length(content) <= 4000`) and `CHECK ("Message_sender_type_consistency")` (`USER` requires non-null `senderId`; `SYSTEM` requires null `senderId`). Indexed on `(conversationId, createdAt DESC, id DESC)` for deterministic keyset pagination.
- **`MessageEditHistory`**: Audit trail storing `messageId`, `previousContent`, `editedById`, and `editedAt` (indexed on `(messageId, editedAt DESC)`), isolating schema readiness for Phase 3 edits.

### Phase 2 Real-Time, Receipt, Presence & System Event Extensions
- **`MessageType.SYSTEM_EVENT`**: Added to `"MessageType"` enum alongside `TEXT`; updated SQL `CHECK ("Message_sender_type_consistency")` enforces `USER` requires non-null `senderId` + `TEXT`, while `SYSTEM` requires null `senderId` + `SYSTEM_EVENT`.
- **`MessageReceipt`**: Per-recipient delivery and read state (`id`, `messageId` `onDelete: Cascade`, `recipientId` `onDelete: Cascade`, nullable `deliveredAt`, nullable `readAt`, `createdAt`, `updatedAt`). Enforces `@@unique([messageId, recipientId])` and indexes on `(recipientId, readAt)` and `(messageId)`. Never created for the sender's own messages.
- **`ChatPresence`**: Dedicated chat online/offline status (`userId` PK `onDelete: Cascade`, `organizationId`, `isOnline`, `lastSeenAt`, `updatedAt`) indexed on `(organizationId, isOnline)`. Strictly isolated from `EmployeeAvailability` / break sessions and reset to `isOnline = false` on server startup.

### Phase 3 Advanced Messaging, Search & Push Extensions
- **`Message` Extensions**: Activates same-conversation `replyToMessageId` self-relation (`onDelete: SetNull`, indexed `(conversationId, replyToMessageId)`), adds nullable `deletedById` (`User.id`, `onDelete: SetNull`), creates PostgreSQL `pg_trgm` GIN index `Message_content_trgm_idx` (`ON "Message" USING gin (lower("content") gin_trgm_ops) WHERE "deletedAt" IS NULL`) for authorized partial-text search, and adds `CHECK ("Message_deleted_state_consistency")` (`deletedAt IS NULL` iff `deletedById IS NULL`). On soft delete, pre-delete text is archived into `MessageEditHistory` and `Message.content` is overwritten with `'This message was deleted'` so no deleted text leaks through APIs or search.
- **`MessageReaction`**: Emoji reactions (`id`, `messageId` `onDelete: Cascade`, `userId` `onDelete: Cascade`, `emoji`, `createdAt`, `updatedAt`) with `@@unique([messageId, userId, emoji])` and index `(messageId, createdAt)`.
- **`NotificationType`, `NotificationPreference` & `NotificationOutbox` Extensions**:
  - Added `NotificationType` values: `CHAT_DIRECT_MESSAGE`, `CHAT_TASK_MESSAGE`, `CHAT_MESSAGE_REPLY`.
  - Extended `NotificationPreference` with `chatDirectPushEnabled` (default `true`), `chatTaskPushEnabled` (default `true`), and `chatMuteActiveConversation` (default `true`), isolated from task deadline reminders, emails, and buzzer preferences.
  - Extended `NotificationOutbox` with nullable `conversationId` (`Conversation.id`, `onDelete: SetNull`) and `messageId` (`Message.id`, `onDelete: SetNull`) indexed on `(conversationId, messageId)` so the worker verifies active participation, non-deleted message state, preferences, and active conversation viewing suppression before dispatching FCM.
