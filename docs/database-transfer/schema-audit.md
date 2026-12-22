# TaskFlow Database Schema Audit & Transfer Inventory

**Generated from**: `backend/prisma/schema.prisma` (`Prisma.dmmf.datamodel`) and `backend/prisma/migrations/`  
**Total Prisma Models Discovered**: **44**

---

## 1. Special Characteristics & Cross-Cutting Constraints

- **Physical Table Names**: All 44 Prisma models currently map 1:1 to their PascalCase PostgreSQL table names (`dbName || name`). The transfer engine reads `dbName` and column `dbName` metadata dynamically from `Prisma.dmmf.datamodel` so any future `@map` / `@@map` annotations are respected automatically.
- **Primary Keys**: 43 models use UUID string `id` PKs (`@db.Uuid`); `ChatPresence` uses `userId` (`@id @db.Uuid`). Zero integer/auto-increment/composite PKs exist today, though the engine handles composite PKs (`m.primaryKey.fields`) and `BigInt`/`Decimal`/integer PKs generically.
- **Self-Referencing Relations**:
  1. `User.createdById -> User.id` (optional FK; two-phase deferred update if parent row appears after child).
  2. `Message.replyToMessageId -> Message.id` (optional FK; two-phase deferred update so reply chains never fail on order).
- **Circular Dependency Analysis**:
  - No mandatory multi-table cycle exists among the 44 models once runtime tables (`EmployeeAvailability`, `EmployeePresenceSession`, `ChatPresence`) are excluded.
  - Self-references (`User.createdById`, `Message.replyToMessageId`) form 1-node cycles handled by Phase A (`NULL` insert) + Phase B (`UPDATE` restoration within transaction).
- **Cross-Boundary Nullable FK (`EmployeeAvailabilityEvent.presenceSessionId`)**:
  - `EmployeeAvailabilityEvent` (durable audit) has optional `presenceSessionId` referencing `EmployeePresenceSession` (`EXCLUDED_RUNTIME`). Exporting non-null `presenceSessionId` into a target database that lacks excluded `EmployeePresenceSession` rows would fail FK validation; therefore, the exporter/sanitizer explicitly nulls dangling references to excluded parent tables (`sanitizedFields: ['presenceSessionId']`) and records it in the manifest.
- **SQL CHECK Constraints & Partial Unique Indexes in Migrations** *(not visible in DMMF alone)*:
  - `EmployeeMembership` / `TeamMembership`: partial unique active membership & single active primary team indexes (`WHERE "isActive" = true`).
  - `EmployeeBreakSession`: partial unique active break index (`WHERE "status" = 'ACTIVE'`).
  - `Conversation`: `CHECK` enforcing `DIRECT <-> directPairKey` and `TASK <-> taskId XOR assignmentGroupId`.
  - `Message`: trimmed non-empty content `CHECK (1..4000)` and `USER/TEXT/senderId` vs `SYSTEM/SYSTEM_EVENT/NULL` consistency.
  - `Meeting`: `"endAt" > "startAt"` and `CANCELLED <-> cancelledAt IS NOT NULL`.
  - `VoiceNote` / `VoiceNoteMarker`: non-negative `durationMs`, `fileSizeBytes`, `positionMs`, and `"recordingEndedAt" >= "recordingStartedAt"`.
  - `VoiceNoteTaskLink`: partial unique index `VoiceNoteTaskLink_active_unique` (`WHERE "unlinkedAt" IS NULL`).
- **Special Types**:
  - **Arrays (`Int[]`)**: `PersonalTaskRecurrence.weekdays`
  - **JSON / JSONB**: `TaskActivity.metadata`, `Notification.metadata`, `NotificationOutbox.payload` *(excluded)*, `PersonalTaskRecurrence.defaultReminderOffsets`, `PersonalTaskActivity.{previousValues,newValues}`, `EmployeeAvailabilityEvent.metadata`, `Message.metadata`, `TeamMembershipEvent.metadata`, `VoiceNoteAuditEvent.metadata`.
  - **DateTime (`Timestamptz(6)`)**: All 44 models use UTC timestamps; serialized strictly as ISO 8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`).
  - **Decimal / BigInt / Bytes**: Zero active columns in current schema, but explicitly supported cleanly by CSV serializer/deserializer (`Decimal` as exact string, `BigInt` as base-10 string, `Bytes` as prefixed hex/base64, `Unsupported` explicitly fails export).

---

## 2. Complete Model Inventory & Classification

### A. `INCLUDED` Models (34 Models)

| Model / Table | PK | Foreign Keys (Parent Tables) | Special Types & Enums | CSV File (`*.csv`) |
|---|---|---|---|---|
| `User` | `id` | `createdById -> User (OPT)` | `UserRole` | `user.csv` |
| `NotificationPreference` | `id` | `userId -> User (REQ)` | — | `notification_preference.csv` |
| `Team` | `id` | `leadEmployeeId, createdById, deactivatedById -> User` | `TeamStatus` | `team.csv` |
| `TeamMembership` | `id` | `teamId -> Team`, `employeeId, addedById, removedById -> User` | — | `team_membership.csv` |
| `TeamMembershipEvent` | `id` | `teamId -> Team`, `membershipId -> TeamMembership`, `employeeId, actorId -> User` | `Json`, `TeamMembershipEventType` | `team_membership_event.csv` |
| `TaskAssignmentGroup` | `id` | `sourceTeamId -> Team`, `taskLeadId, createdById -> User` | `AssignmentTargetType`, `TaskExecutionMode`, `TaskPriority` | `task_assignment_group.csv` |
| `Task` | `id` | `assigneeId, createdById -> User`, `assignmentGroupId -> TaskAssignmentGroup`, `sourceTeamId -> Team` | `TaskStatus`, `TaskPriority`, `TaskExecutionMode` | `task.csv` |
| `TaskAssignment` | `id` | `taskId -> Task`, `employeeId -> User` | `AssignmentRole`, `TaskStatus` | `task_assignment.csv` |
| `TeamMembershipSnapshot` | `id` | `assignmentGroupId -> TaskAssignmentGroup`, `teamId -> Team`, `membershipId -> TeamMembership`, `taskId -> Task`, `employeeId, createdById, removedFromTaskById -> User` | `AssignmentRole` | `team_membership_snapshot.csv` |
| `TaskSubmission` | `id` | `taskId -> Task`, `assignmentId -> TaskAssignment`, `submittedById, reviewedById -> User` | `SubmissionDecision` | `task_submission.csv` |
| `TaskLink` | `id` | `taskId -> Task`, `submissionId -> TaskSubmission` | `LinkKind` | `task_link.csv` |
| `TaskActivity` | `id` | `taskId -> Task`, `teamId -> Team`, `assignmentGroupId -> TaskAssignmentGroup`, `targetUserId, actorId -> User` | `Json`, `ActivityType` | `task_activity.csv` |
| `Meeting` | `id` | `createdById, cancelledById, completedById -> User` | `MeetingStatus` | `meeting.csv` |
| `MeetingParticipant` | `id` | `meetingId -> Meeting`, `employeeId, addedById -> User` | `MeetingParticipantStatus` | `meeting_participant.csv` |
| `Notification` | `id` | `userId -> User`, `taskId -> Task`, `teamId -> Team`, `assignmentGroupId -> TaskAssignmentGroup`, `meetingId -> Meeting` | `Json`, `NotificationType` | `notification.csv` |
| `MonthlyReportDelivery` | `id` | `recipientUserId -> User` | `MonthlyReportType`, `MonthlyReportStatus` | `monthly_report_delivery.csv` |
| `PersonalTaskCategory` | `id` | `ownerId -> User` | — | `personal_task_category.csv` |
| `PersonalTask` | `id` | `ownerId -> User`, `categoryId -> PersonalTaskCategory` | `PersonalTaskPriority`, `PersonalTaskStatus` | `personal_task.csv` |
| `PersonalTaskRecurrence` | `id` | `personalTaskId -> PersonalTask`, `ownerId -> User` | `Int[]`, `Json`, `RecurrenceFrequency`, `MonthlyRecurrenceRule`, `CustomRecurrenceUnit` | `personal_task_recurrence.csv` |
| `PersonalTaskOccurrence` | `id` | `personalTaskId -> PersonalTask`, `ownerId -> User`, `recurrenceId -> PersonalTaskRecurrence` | `PersonalOccurrenceStatus`, `PersonalTaskPriority` | `personal_task_occurrence.csv` |
| `PersonalTaskReminder` | `id` | `occurrenceId -> PersonalTaskOccurrence`, `ownerId -> User` | `PersonalReminderOffsetType`, `PersonalReminderStatus` | `personal_task_reminder.csv` |
| `PersonalTaskActivity` | `id` | `personalTaskId -> PersonalTask`, `userId -> User` | `Json`, `PersonalTaskActivityType` | `personal_task_activity.csv` |
| `EmployeeBreakSession` | `id` | `userId -> User` | `BreakType`, `BreakSessionStatus` | `employee_break_session.csv` |
| `EmployeeAvailabilityEvent` | `id` | `userId -> User`, `breakSessionId -> EmployeeBreakSession`, `presenceSessionId -> (NULLIFIED on export)` | `Json`, `AvailabilityEventType`, `AvailabilityStatus`, `BreakType` | `employee_availability_event.csv` |
| `Conversation` | `id` | `taskId -> Task`, `assignmentGroupId -> TaskAssignmentGroup`, `createdById -> User` | `ConversationType` | `conversation.csv` |
| `ConversationParticipant` | `id` | `conversationId -> Conversation`, `userId -> User` | — | `conversation_participant.csv` |
| `Message` | `id` | `conversationId -> Conversation`, `senderId, deletedById -> User`, `replyToMessageId -> Message (OPT)` | `Json`, `MessageSenderType`, `MessageType` | `message.csv` |
| `MessageReaction` | `id` | `messageId -> Message`, `userId -> User` | — | `message_reaction.csv` |
| `MessageReceipt` | `id` | `messageId -> Message`, `recipientId -> User` | — | `message_receipt.csv` |
| `MessageEditHistory` | `id` | `messageId -> Message`, `editedById -> User` | — | `message_edit_history.csv` |
| `VoiceNote` | `id` | `ownerId -> User` | `VoiceNoteUploadStatus` (metadata only; binary tracked in `storage-manifest.json`) | `voice_note.csv` |
| `VoiceNoteMarker` | `id` | `voiceNoteId -> VoiceNote`, `ownerId -> User` | — | `voice_note_marker.csv` |
| `VoiceNoteTaskLink` | `id` | `voiceNoteId -> VoiceNote`, `taskId -> Task`, `linkedById -> User` | `VoiceNoteSharingStatus` | `voice_note_task_link.csv` |
| `VoiceNoteAuditEvent` | `id` | `voiceNoteId -> VoiceNote`, `taskId -> Task`, `actorId -> User` | `Json`, `VoiceNoteAuditAction`, `VoiceNoteSharingStatus` | `voice_note_audit_event.csv` |

### B. Excluded & Manual Review Models (10 Models)

| Model | Classification | Reason |
|---|---|---|
| `RefreshToken` | `EXCLUDED_SECURITY` | Stores hashed rotating JWT refresh tokens, user-agent/IP session metadata, and revocation state. |
| `DeviceToken` | `EXCLUDED_SECURITY` | Stores environment-specific FCM/APNs push registration tokens from development devices. |
| `PasswordResetToken` | `EXCLUDED_SECURITY` | Stores hashed password reset challenges and expiration timestamps. |
| `EmployeeInvitationToken` | `EXCLUDED_SECURITY` | Stores hashed invitation onboarding tokens. |
| `EmployeePresenceSession` | `EXCLUDED_RUNTIME` | Ephemeral online/offline/heartbeat presence state from dev usage. |
| `EmployeeAvailability` | `EXCLUDED_RUNTIME` | Ephemeral live availability state pointing to runtime presence & break sessions. |
| `ChatPresence` | `EXCLUDED_RUNTIME` | Real-time Socket.IO connection online status & typing/presence timestamps. |
| `NotificationOutbox` | `EXCLUDED_TEMPORARY` | Transactional worker queue holding pending/failed push/email retry jobs. |
| `MeetingReminder` | `EXCLUDED_TEMPORARY` | Worker-scheduled push/email reminder jobs holding attempt locks and retry schedules. |
| `BuzzerCall` | `MANUAL_REVIEW_REQUIRED` | Urgent cabin buzzer call records with 120s TTL & push dispatch status; typically dev test artifacts unless audit retention is explicitly desired. |

---

## 3. External Storage Considerations (Voice Notes)

- `VoiceNote.storageKey` references audio files managed by `VOICE_STORAGE_PROVIDER` (`local` -> `LocalPrivateVoiceStorageAdapter` on backend disk, or `s3`).
- Exporting `voice_note.csv` exports **metadata rows only** — zero audio bytes or signed URLs are placed in CSV.
- Every export generates `storage-manifest.json` listing each Voice Note's `id`, `storageProvider`, `storageKey`, `mimeType`, `fileSizeBytes`, `checksumSha256`, local existence check (`exists | missing | external`), and `requiresManualTransfer: true`.
- Target environments importing `VoiceNote` metadata must transfer the underlying private storage directory separately before playback will succeed.
