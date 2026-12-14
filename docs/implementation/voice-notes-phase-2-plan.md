# Voice Notes Prompt 2 — Implementation Plan
## Task Linking, Controlled Sharing & Task Integration

### 1. Phase 0 Audit Findings
- **Prompt 1 Backend (`backend/src/modules/voiceNotes/`)**:
  - `VoiceNote` and `VoiceNoteMarker` exist in `backend/prisma/schema.prisma` (`20261214120000_voice_notes_foundation`).
  - `voiceNotes.service.ts` currently enforces strict `note.ownerId === ownerId` everywhere (`getOwnedVoiceNoteOrThrow`, `resolveVoiceNoteStreamContext`).
  - `voiceStorage.ts` stores private binaries under `VOICE_STORAGE_LOCAL_DIR` (`LocalPrivateVoiceStorageAdapter`) and issues short-lived HMAC-SHA256 `upload` and `stream` tokens (`verifyVoiceToken` checks `purpose`, `voiceNoteId`, `ownerId`, and `exp`).
- **Existing Task Authorization (`tasks.service.ts` & `chat.service.ts`)**:
  - Organization tasks belong to an organization (`task.createdBy.organizationId`).
  - An **Employee** is currently authorized on a task only if `(task.assigneeId === userId OR task.assignments.some(a => a.employeeId === userId && a.isActive))`.
  - An **Admin** is authorized on tasks in their `organizationId`.
  - In **Collaborative** mode, active `TaskAssignment` rows hold all authorized participants; in **Individual** batch mode, each employee gets their own `Task` row (`TaskAssignmentGroup`), so linking to one `taskId` never crosses into sibling individual tasks.
  - Note: Reusing this exact task authorization policy (`isUserAuthorizedOnTask`) ensures removed/reassigned employees immediately lose access without duplicating task permissions.
- **Notifications (`backend/src/modules/notifications/outbox.service.ts`)**:
  - `enqueueNotification(tx, ...)` atomically persists an in-app `Notification` and enqueues `FCM` outbox jobs. `notificationRouting.ts` on mobile routes `targetScreen: 'TaskDetails'` + `taskId` directly to `AdminTaskDetails` or `EmployeeTaskDetails`.
- **Mobile (`mobile/src/features/voiceNotes/`, `mobile/src/features/tasks/screens/`)**:
  - `VoiceNoteDetailsScreen.tsx`, `VoiceNotesLibraryScreen.tsx`, `VoiceNotesQuickCard.tsx` follow CAD Warm Ivory/Soft Sand/Terracotta/Sage tokens (`Plus Jakarta Sans`).
  - `AdminTaskDetailsScreen.tsx` and `EmployeeTaskDetailsScreen.tsx` render task metadata, discussion button, links, submissions, and activity timeline.

---

### 2. Database Design (`backend/prisma/schema.prisma`)
- Add enums:
  - `VoiceNoteSharingStatus`: `PRIVATE | SHARED | REVOKED`
  - `VoiceNoteAuditAction`: `LINKED | UNLINKED | CONTEXT_UPDATED | SHARED | REVOKED`
  - Extend `NotificationType` with `VOICE_NOTE_SHARED`
- Add model `VoiceNoteTaskLink`:
  - `id`, `voiceNoteId`, `taskId`, `linkedById`, `contextNote` (`VarChar(300)` nullable), `sharingStatus` (default `PRIVATE`), `linkedAt`, `sharedAt?`, `unlinkedAt?`, `createdAt`, `updatedAt`.
  - PostgreSQL partial unique index: `UNIQUE ("voiceNoteId", "taskId") WHERE "unlinkedAt" IS NULL` (prevents duplicate active links while preserving unlinked historical rows).
  - Indexes on `(taskId, unlinkedAt, sharingStatus)` and `(voiceNoteId, unlinkedAt)`.
- Add model `VoiceNoteAuditEvent`:
  - `id`, `voiceNoteId`, `taskId?`, `actorId`, `action`, `previousStatus?`, `nextStatus?`, `metadata` (`JsonB?`), `createdAt`.
  - Never stores audio payloads, storage keys, or playback tokens.

---

### 3. Authorization & Playback Security Design
- **Ownership Rules**: Only `note.ownerId === actorId` may link/unlink tasks, edit `contextNote`, rename/delete the note, manage markers, or toggle `sharingStatus` (`PRIVATE <-> SHARED`). Admin cannot bypass private ownership isolation.
- **Read / Playback Access (`resolveVoiceNoteReadAccess`)**:
  1. Owner (`note.ownerId === userId`) always retains full access (even if removed from a linked task or after unlinking).
  2. Non-owner (`note.ownerId !== userId`) is allowed **only if**:
     - `note.deletedAt IS NULL` and `note.uploadStatus === 'UPLOADED'`, AND
     - There exists at least one active `VoiceNoteTaskLink` (`unlinkedAt IS NULL` AND `sharingStatus === 'SHARED'`) on a task `T`, AND
     - The user is currently authorized on task `T` (`createdBy.organizationId === actor.organizationId` AND (`actor.role === 'ADMIN'` OR `T.assigneeId === actor.id` OR active `TaskAssignment(taskId=T.id, employeeId=actor.id, isActive=true)`)).
- **Ticket Issuance & Stream Re-Validation**:
  - `GET /voice-notes/:id/playback-url` mints a short-lived `stream` token bound to `(voiceNoteId, viewerId: actor.id)` only after `resolveVoiceNoteReadAccess` passes.
  - `GET /voice-notes/:id/stream` **re-checks** `resolveVoiceNoteReadAccess` for `tokenPayload.ownerId` (or Bearer `req.auth.userId`) on every stream request, so revoking sharing, unlinking, or removing a participant immediately blocks future stream requests even before token TTL expires.

---

### 4. Backend APIs (`/api/v1`)
- `GET /api/v1/voice-notes/:id/linkable-tasks` (`search?`) — lists tasks the owner is authorized to access for the Link-to-Task picker.
- `POST /api/v1/voice-notes/:id/tasks` (`{ taskId, contextNote? }`) — links owner's note (defaults `PRIVATE`), writes `LINKED` audit event.
- `GET /api/v1/voice-notes/:id/tasks` — returns active task links + audit history for the owner.
- `PATCH /api/v1/voice-notes/:id/tasks/:taskId` (`{ contextNote }`) — updates context note, writes `CONTEXT_UPDATED` audit event.
- `DELETE /api/v1/voice-notes/:id/tasks/:taskId` — soft-unlinks (`unlinkedAt = NOW()`, `sharingStatus = REVOKED` if previously `SHARED`), preserves recording & audit history.
- `PATCH /api/v1/voice-notes/:id/tasks/:taskId/sharing` (`{ sharingStatus: 'PRIVATE' | 'SHARED' }`) — toggles explicit sharing; when transitioning `-> SHARED`, notifies authorized task participants via `enqueueNotification` (`VOICE_NOTE_SHARED`, no audio/playback URLs); when transitioning `SHARED -> PRIVATE`, writes `REVOKED` audit event.
- `GET /api/v1/tasks/:taskId/voice-notes` — returns accessible linked Voice Notes for `taskId` (`SHARED` notes for authorized participants + caller's own `PRIVATE` linked notes).
- `GET /api/v1/voice-notes` (extended) — adds optional `linkFilter` (`ALL | LINKED | UNLINKED | PRIVATE | SHARED`) and includes `linkedTasksSummary[]` on each item.

---

### 5. Mobile UI & Testing Plan
- **Mobile**:
  - `LinkTaskModal.tsx` (searchable authorized tasks, status & team/project badge, context note input, duplicate-link guard).
  - `ShareVoiceNoteModal.tsx` (explicit two-option privacy selector defaulting to `Keep Private`, explicit confirmation warning on `Share with Task Participants`, and revocation notice that downloaded copies cannot be remotely recalled).
  - `VoiceNoteDetailsScreen.tsx`: **Linked Tasks** section (`Private — Only you can access` / `Shared with task participants`, edit context note, unlink confirmation, change privacy).
  - `AdminTaskDetailsScreen.tsx` & `EmployeeTaskDetailsScreen.tsx`: **Voice Notes** section (`TaskVoiceNotesSection.tsx`) displaying accessible shared notes + user's own private linked notes with Play / Open Details actions.
  - `VoiceNotesLibraryScreen.tsx`: `All | Not Linked | Linked | Private | Shared` filters and tappable linked task chips.
- **Verification**:
  - Backend: 20+ security/authorization/workflow assertions in `backend/tests/voiceNotesPhase2.test.ts` + full Jest suite + `npm run build`.
  - Mobile: linking/sharing/revoking/task-details integration tests in `mobile/__tests__/voiceNotesPhase2.test.tsx` + `npx tsc --noEmit` + full Jest suite + `gradlew.bat assembleDebug`.
