# 03 — Entity Relationships

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ TASK : "assignedTo (assigneeId)"
    USER ||--o{ TASK : "createdBy (createdById)"
    USER ||--o{ TASK_SUBMISSION : "submits"
    USER ||--o{ TASK_SUBMISSION : "reviews"
    USER ||--o{ TASK_ACTIVITY : "performs"
    USER ||--o{ NOTIFICATION : "receives"
    USER ||--o{ NOTIFICATION_OUTBOX : "target of"
    USER ||--|| NOTIFICATION_PREFERENCE : "configures"
    USER ||--o{ REFRESH_TOKEN : "holds"
    USER ||--o{ DEVICE_TOKEN : "registers"
    USER ||--o{ PASSWORD_RESET_TOKEN : "requests"
    USER ||--o{ PERSONAL_TASK : "owns privately"
    USER ||--o{ PERSONAL_TASK_CATEGORY : "owns categories"
    USER ||--o{ PERSONAL_TASK_ACTIVITY : "logs private activity"

    PERSONAL_TASK_CATEGORY ||--o{ PERSONAL_TASK : "categorizes"
    PERSONAL_TASK ||--o{ PERSONAL_TASK_ACTIVITY : "tracks lifecycle"
    PERSONAL_TASK ||--o| PERSONAL_TASK_RECURRENCE : "configures repeat rule"
    PERSONAL_TASK ||--o{ PERSONAL_TASK_OCCURRENCE : "schedules instances"
    PERSONAL_TASK_RECURRENCE ||--o{ PERSONAL_TASK_OCCURRENCE : "generates"
    PERSONAL_TASK_OCCURRENCE ||--o{ PERSONAL_TASK_REMINDER : "fires reminders"
    USER ||--o{ MONTHLY_REPORT_DELIVERY : "receives monthly summary"
    MONTHLY_REPORT_DELIVERY ||--o{ NOTIFICATION_OUTBOX : "enqueues email"

    TASK ||--o{ TASK_LINK : "has reference links"
    TASK ||--o{ TASK_SUBMISSION : "has versioned submissions"
    TASK ||--o{ TASK_ACTIVITY : "logs"
    TASK ||--o{ NOTIFICATION : "references"
    TASK ||--o{ NOTIFICATION_OUTBOX : "triggers"

    USER ||--o{ EMPLOYEE_BREAK_SESSION : "takes"
    CONVERSATION ||--o{ CONVERSATION_PARTICIPANT : "authorizes"
    CONVERSATION ||--o{ MESSAGE : "contains"
    USER ||--o{ CONVERSATION_PARTICIPANT : "participates"
    USER ||--o{ MESSAGE : "authors"
    TASK ||--o| CONVERSATION : "has discussion"
    MESSAGE ||--o{ MESSAGE_EDIT_HISTORY : "tracks edits"
    MESSAGE ||--o{ MESSAGE_RECEIPT : "tracks delivery/read"
    MESSAGE ||--o{ MESSAGE_REACTION : "has reactions"
    MESSAGE ||--o{ MESSAGE : "replies to"
    USER ||--o{ MESSAGE_RECEIPT : "acknowledges"
    USER ||--o{ MESSAGE_REACTION : "reacts"
    USER ||--o| CHAT_PRESENCE : "reports chat presence"
    CONVERSATION ||--o{ NOTIFICATION_OUTBOX : "triggers chat push"
    MESSAGE ||--o{ NOTIFICATION_OUTBOX : "references chat message"
```

---

## 2. Relationship & Cardinality Rules

| Relationship | Cardinality | Delete / Integrity Behavior |
| :--- | :--- | :--- |
| **User → Task (Assignee)** | 1 : N | Restricted (`Restrict` on User delete). Employees are **deactivated** (`isActive = false`), never hard-deleted, preserving audit history. |
| **User → Task (Creator)** | 1 : N | Restricted. Tracks which Admin created each task. |
| **Task → TaskSubmission** | 1 : N | `Cascade` (if a task is ever purged in dev/admin). In production, tasks are `CANCELLED`, never deleted. Each submission has a unique `(taskId, version)` pair. |
| **Task → TaskLink (`REFERENCE`)** | 1 : N | `Cascade`. Reference URLs attached by Admin during task creation/editing. |
| **TaskSubmission → TaskLink (`SUBMISSION`)** | 1 : N | `Cascade`. Immutable URLs attached to a specific submission version (`v1`, `v2`, etc.). |
| **Task → TaskActivity** | 1 : N | `Cascade`. Append-only audit log of every lifecycle transition, progress remark, edit, and review. |
| **User → Notification** | 1 : N | `Cascade`. Stores per-user in-app notifications with optional `taskId` (`SetNull` if task removed). |
| **User / Task → NotificationOutbox** | 1 : N | `Cascade` on User, `SetNull` on Task, Conversation, and Message. Transactional outbox rows for reliable async FCM & Resend dispatch. |
| **User → RefreshToken / DeviceToken** | 1 : N | `Cascade`. Supports multi-device login; password change or deactivation revokes all `RefreshToken` rows. |
| **User → PersonalTaskCategory** | 1 : N | `Cascade`. Owner-scoped categories with unique `(ownerId, nameNormalized)`. Deleting a custom category sets `PersonalTask.categoryId = NULL`. |
| **User → PersonalTask → PersonalTaskActivity** | 1 : N : N | `Cascade`. Strictly private to `ownerId`; zero cross-references to organization `Task` or `TaskActivity`. |
| **PersonalTask → PersonalTaskRecurrence** | 1 : 1 | `Cascade`. Deleting parent task removes recurrence; deleting recurrence alone sets `PersonalTaskOccurrence.recurrenceId = NULL` to preserve history. |
| **PersonalTask / Recurrence → PersonalTaskOccurrence** | 1 : N | `Cascade` on `PersonalTask`, `SetNull` on `PersonalTaskRecurrence`. Unique `(recurrenceId, scheduledFor)` prevents duplicates; completing one occurrence never resets parent task. |
| **PersonalTaskOccurrence → PersonalTaskReminder** | 1 : N | `Cascade`. Maximum 5 active reminders per occurrence with unique `(occurrenceId, offsetType, reminderAt)`. |
| **User → MonthlyReportDelivery → NotificationOutbox** | 1 : N : N | `Cascade` on `User`, `SetNull` on `MonthlyReportDelivery`. Unique `(reportType, recipientUserId, reportingPeriodStart)` enforces one email delivery per user per completed month. |
| **User → EmployeeAvailability** | 1 : 1 | `Cascade` on `User`, `SetNull` on `activeBreakId`. Enforces `ON_BREAK <-> activeBreakId IS NOT NULL` while keeping presence (`ONLINE \| OFFLINE`) separate. |
| **User → EmployeeBreakSession** | 1 : N | `Cascade` on `User`. Partial unique index guarantees at most one `ACTIVE` break per employee; `COMPLETED` sessions remain immutable history. |
| **User / Break → EmployeeAvailabilityEvent** | 1 : N | `Cascade` on `User`, `SetNull` on `breakSessionId`. Stores lifecycle transitions without polluting `TaskActivity` or personal task logs. |
| **Task → Conversation (`TASK`)** | 1 : 0..1 | `Cascade`. Canonical organization task discussion (`@unique taskId`). Never linked to `PersonalTask`. |
| **Conversation → ConversationParticipant** | 1 : N | `Cascade`. Unique `(conversationId, userId)`; task reassignment sets removed user `isActive = false` rather than deleting history. |
| **Conversation → Message → MessageEditHistory** | 1 : N : N | `Cascade`. Server timestamps preserved; `senderId` & `deletedById` use `SetNull` if an account were ever pruned. |
| **Message → Message (Reply)** | 1 : N | `SetNull` on `replyToMessageId`. Same-conversation reference validated at write time; replies retain deleted placeholders when parent is soft-deleted. |
| **Message / User → MessageReaction** | 1 : N | `Cascade` on `Message` and `User`. Unique `(messageId, userId, emoji)` enforces at most one reaction per emoji per user per message. |
