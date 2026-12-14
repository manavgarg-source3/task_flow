# 09 — Complete Backend API Reference

**Base Prefix**: `/api/v1` (configurable via `API_PREFIX`)  
**Response Envelopes (`backend/src/utils/response.ts`)**:  
- Success: `{ "success": true, "data": ..., "meta"?: { page, limit, total, totalPages } | { limit, hasMore, nextCursor } }`  
- Error: `{ "success": false, "error": { "code": ApiErrorCode, "message": string, "details"?: [{ field, issue }], "requestId"?: string } }`

*(Auth columns: `Public` = no token; `JWT` = valid Bearer JWT, works even if `mustChangePassword=true`; `JWT+Pwd` = requires `requirePasswordChanged`; `+ADMIN` / `+EMP` = `requireRole`.)*

## 1. Health (`backend/src/routes/health.routes.ts`)
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | Public | Liveness probe -> `200 { status: 'ok', service, timestamp }` |
| `GET` | `/health/ready` | Public | DB readiness (`SELECT 1`) -> `200` or `503 SERVICE_UNAVAILABLE` |

## 2. Authentication (`backend/src/modules/auth/auth.routes.ts`)
| Method | Endpoint | Auth | Notes / Body |
|---|---|---|---|
| `POST` | `/auth/login` | Public (`loginRateLimiter` 10/15m) | `{ email, password, deviceId? }` -> `200 { accessToken, refreshToken, sessionId, user }` |
| `POST` | `/auth/refresh` | Public (`refreshRateLimiter` 30/15m) | `{ refreshToken }` -> rotates tokens (`200`), reuse revokes all sessions (`401`) |
| `POST` | `/auth/logout` | `JWT` | `{ refreshToken }` -> `200 { loggedOut: true }` |
| `POST` | `/auth/logout-all` | `JWT` | Revokes all active sessions -> `200 { loggedOutAll: true, revokedCount }` |
| `GET` | `/auth/me` | `JWT` | Returns current DB user + notificationPrefs subset |
| `POST` | `/auth/change-password` | `JWT` | `{ currentPassword, newPassword }` -> updates Argon2id hash, clears `mustChangePassword`, revokes refresh tokens |
| `GET` | `/auth/sessions` | `JWT+Pwd` | Lists active `RefreshToken` sessions |
| `DELETE` | `/auth/sessions/:sessionId` | `JWT+Pwd` | Revokes single session (`404` if missing) |
| `POST` | `/auth/accept-invitation` | Public (`invitationRateLimiter` 10/15m) | Mounted in `notifications.routes.ts`. Consumes `token` + sets `newPassword` |

*(Gap: `/auth/forgot-password` and `/auth/reset-password` called by mobile `authService.ts` are **not implemented**.)*

## 3. Employees (`backend/src/modules/employees/employees.routes.ts`)
| Method | Endpoint | Auth | Notes |
|---|---|---|---|
| `GET` | `/admin/employees` | `JWT+Pwd+ADMIN` | Query: `status?`, `search?`, `page`, `limit` |
| `POST` | `/admin/employees` | `JWT+Pwd+ADMIN` | Creates Employee (`mustChangePassword: true`), prefs, availability, `EMPLOYEE_INVITATION` email outbox (`201`) |
| `GET` | `/admin/employees/:id` | `JWT+Pwd+ADMIN` | Employee profile, summary & tasks (`assigneeId`) |
| `PATCH` | `/admin/employees/:id` | `JWT+Pwd+ADMIN` | Updates `fullName`, `phone`, `jobTitle` + `TaskActivity` |
| `PATCH` | `/admin/employees/:id/status` | `JWT+Pwd+ADMIN` | `{ isActive }`; deactivating revokes sessions + disconnects Socket.IO (`auth:session_revoked`) |
| `GET` | `/admin/employees/:id/performance` | `JWT+Pwd+ADMIN` | Query `range=30d\|90d\|all` |

## 4. Notifications & Devices (`backend/src/modules/notifications/notifications.routes.ts`)
| Method | Endpoint | Auth | Notes |
|---|---|---|---|
| `GET` | `/notifications` | `JWT+Pwd` | Paginated in-app feed (excludes `BUZZER_CALL`) + `unreadCount` |
| `POST` | `/notifications/read-all` | `JWT+Pwd` | Marks all unread read |
| `PATCH` | `/notifications/:id/read` | `JWT+Pwd` | Marks single notification read |
| `GET` | `/settings/notifications` | `JWT+Pwd` | Upserts & returns all 7 `NotificationPreference` flags |
| `PATCH` | `/settings/notifications` | `JWT+Pwd` | Updates subset of `pushEnabled`, `emailEnabled`, `deadlineReminders`, `buzzerEnabled`, `chatDirectPushEnabled`, `chatTaskPushEnabled`, `chatMuteActiveConversation` |
| `POST` | `/devices/token` | `JWT` (30/15m) | Upserts `{ fcmToken, platform }` |
| `DELETE` | `/devices/token` | `JWT` | Revokes caller's `{ fcmToken }` |

## 5. Tasks & Submissions (`backend/src/modules/tasks/tasks.routes.ts`)
| Method | Endpoint | Auth | Notes |
|---|---|---|---|
| `GET` | `/admin/dashboard` | `JWT+Pwd+ADMIN` | Task & employee metrics + recent activities |
| `GET` | `/admin/activity` | `JWT+Pwd+ADMIN` | Paginated org activity feed |
| `GET` | `/admin/tasks` | `JWT+Pwd+ADMIN` | Filtered/paginated task list |
| `POST` | `/admin/tasks` | `JWT+Pwd+ADMIN` | Creates Task, multi-assignments (`LEAD`/`MEMBER`), `REFERENCE` links, outbox emails, & `TASK` chat |
| `GET` | `/admin/tasks/:id` | `JWT+Pwd+ADMIN` | Task detail with assignments, links, submissions, activities |
| `PATCH` | `/admin/tasks/:id` | `JWT+Pwd+ADMIN` | Edits task (`.strict()`, blocks `APPROVED|CANCELLED`), emits deadline/priority chat events |
| `PATCH` | `/admin/tasks/:id/deadline` | `JWT+Pwd+ADMIN` | Changes deadline, resets reminder flags, notifies assignees + chat event |
| `PATCH` | `/admin/tasks/:id/reassign` | `JWT+Pwd+ADMIN` | Updates `Task.assigneeId`, resets `IN_PROGRESS|REJECTED->NOT_STARTED`, revokes prior assignee chat access |
| `POST` | `/admin/tasks/:id/assignments` | `JWT+Pwd+ADMIN` | Add/remove `TaskAssignment`s, update `teamLeadId`, sync chat participants |
| `POST` | `/admin/tasks/:id/cancel` | `JWT+Pwd+ADMIN` | Optimistic status transition -> `CANCELLED` + reason |
| `GET` | `/admin/submissions/pending` | `JWT+Pwd+ADMIN` | Pending submission queue |
| `POST` | `/admin/tasks/:id/approve` | `JWT+Pwd+ADMIN` | Approves submission & assignment; approves task if all assignments approved + chat event |
| `POST` | `/admin/tasks/:id/reject` | `JWT+Pwd+ADMIN` | Requires `feedback` (>=5 chars); rejects submission, assignment & task + chat event |
| `GET` | `/employee/dashboard` | `JWT+Pwd+EMP` | Assigned metrics (`assigneeId`), today & upcoming tasks |
| `GET` | `/employee/tasks` | `JWT+Pwd+EMP` | Assigned tasks list (`assigneeId` or active `TaskAssignment`) |
| `GET` | `/employee/tasks/:id` | `JWT+Pwd+EMP` | Task details filtering submissions to `submittedById === caller` |
| `POST` | `/employee/tasks/:id/start` | `JWT+Pwd+EMP` | `NOT_STARTED -> IN_PROGRESS` on active assignment |
| `POST` | `/employee/tasks/:id/progress` | `JWT+Pwd+EMP` | Updates `progressPercent` (0..100) + `PROGRESS_UPDATED` activity |
| `POST` | `/employee/tasks/:id/submit` | `JWT+Pwd+EMP` | Creates immutable `TaskSubmission`, marks `SUBMITTED`, notifies Admins + chat event (`201`) |
| `GET` | `/employee/submissions` | `JWT+Pwd+EMP` | Employee's own submissions |

## 6. Office Buzzer (`backend/src/modules/buzzer/buzzer.routes.ts`)
| Method | Endpoint | Auth | Notes |
|---|---|---|---|
| `POST` | `/buzzer-calls` | `JWT+Pwd+ADMIN` | `{ recipientId, message?, pace?, clientRequestId? }` -> `201` (enqueues high-priority FCM if prefs allow) |
| `GET` | `/buzzer-calls/sent` | `JWT+Pwd+ADMIN` | Admin's sent buzzer history |
| `GET` | `/buzzer-calls/received` | `JWT+Pwd` | Caller's received buzzer calls |
| `GET` | `/buzzer-calls/:id` | `JWT+Pwd` | Sender, recipient, or `ADMIN` only |
| `POST` | `/buzzer-calls/:id/acknowledge` | `JWT+Pwd` | Recipient only while `PENDING` & unexpired |
| `POST` | `/buzzer-calls/:id/cancel` | `JWT+Pwd` | Sender or `ADMIN` only while `PENDING` |

## 7. Personal Productivity (`backend/src/modules/personalTasks/personalTasks.routes.ts`)
All endpoints require `JWT+Pwd` and enforce `ownerId === req.auth.userId`.
- **Categories**: `GET/POST /personal-tasks/categories`, `PATCH/DELETE /personal-tasks/categories/:id`
- **Tasks**: `GET /personal-tasks/summary`, `POST/GET /personal-tasks`, `GET/PATCH/DELETE /personal-tasks/:id`, `POST /personal-tasks/:id/{start,complete,reopen,cancel}`
- **Recurrences**: `POST/GET/PATCH/DELETE /personal-tasks/:taskId/recurrence`, `POST /personal-tasks/:taskId/recurrence/{pause,resume}`
- **Occurrences**: `GET /personal-tasks/occurrences`, `GET /personal-tasks/occurrences/:occurrenceId`, `POST /personal-tasks/occurrences/:occurrenceId/{complete,skip}`, `PATCH /personal-tasks/occurrences/:occurrenceId/reschedule` (`THIS_ONLY|THIS_AND_FUTURE`)
- **Reminders**: `POST /personal-tasks/occurrences/:occurrenceId/reminders`, `GET /personal-tasks/reminders/upcoming`, `PATCH/DELETE /personal-tasks/reminders/:reminderId`, `POST /personal-tasks/reminders/:reminderId/{snooze,dismiss,ack-delivery}`

## 8. Analytics & Monthly Reports (`backend/src/modules/analytics/analytics.routes.ts`)
- **Personal (`JWT+Pwd`, owner-only)**: `GET /personal-productivity/{summary,trends,status-distribution,category-breakdown,priority-breakdown,recurrence-consistency,calendar-heatmap,monthly-report,export}`
- **Employee Org (`JWT+Pwd+EMP` via prefix spillover)**: `GET /employee/org-analytics`
- **Admin Org (`JWT+Pwd+ADMIN`)**: `GET /admin/analytics/{summary,task-trends,status-distribution,employee-performance,workload-distribution,monthly-report,export}`, `POST /admin/analytics/monthly-reports/trigger`

## 9. Availability & Breaks (`backend/src/modules/availability/availability.routes.ts`)
- **Employee (`JWT+Pwd+EMP`)**: `GET /availability/me`, `POST /availability/me/available`, `POST /availability/me/presence/online`, `POST /availability/me/presence/offline`, `POST /availability/me/presence/heartbeat`, `POST /availability/me/breaks`, `POST /availability/me/back-to-work`, `GET /availability/me/history`
- **Admin (`JWT+Pwd+ADMIN`, same `organizationId`)**: `GET /admin/availability` (supports `status`, `presence`, `teamId`, `search`, `includeInactive`), `GET /admin/availability/:employeeId`

## 10. Chat & Messaging (`backend/src/modules/chat/chat.routes.ts`)
All routes require `JWT+Pwd`, verify `organizationId`, and verify active `ConversationParticipant`.
- `POST /conversations/direct` (`ADMIN <-> EMPLOYEE` canonical thread; `201` or `200`)
- `GET /conversations` (`type?`, `unreadOnly?`, `search?`, `cursor?`, `limit<=50`)
- `GET /conversations/unread-summary` (`totalUnreadCount`, `unreadConversationCount`, `byConversation`)
- `GET /conversations/contacts` (`ADMIN` gets active org Employees; `EMPLOYEE` gets active org Admins)
- `GET /conversations/search` (`chatSearchRateLimiter` 60/min, `q` 2..120 chars, excludes deleted messages)
- `GET /conversations/:conversationId`
- `GET /conversations/:conversationId/messages` (`cursor`, `after`, or `aroundMessageId`, `limit<=100`)
- `POST /conversations/:conversationId/messages` (`chatMessageRateLimiter` 60/min, `content` 1..4000, optional `clientMessageId` & `replyToMessageId`)
- `PATCH /conversations/:conversationId/messages/:messageId` (sender-only `<=15m` edit, logs `MessageEditHistory`)
- `DELETE /conversations/:conversationId/messages/:messageId` (sender-only soft delete, scrubs visible text)
- `POST /conversations/:conversationId/messages/:messageId/reactions`, `DELETE .../reactions`, `DELETE .../reactions/:emoji`
- `POST /conversations/:conversationId/delivered`, `POST /conversations/:conversationId/read`
- `GET /tasks/:taskId/conversation` (canonical `TASK` discussion; blocks `PersonalTask` and unassigned/revoked users)


## Team Management & Membership APIs (Prompt 1)

All `/admin/teams*` and `/admin/employees/:id/{teams,team-history,primary-team}` endpoints require `authenticateJwt`, `requirePasswordChanged`, and `requireRole('ADMIN')`.

| Method | Path | Purpose | Request / Query / Key Responses |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/teams` | List teams with active member counts & Team Lead | Query: `search`, `status=ACTIVE\|INACTIVE\|ALL`, `page`, `limit` |
| `POST` | `/api/v1/admin/teams` | Create `ACTIVE` team with optional members & Team Lead | Body: `{ name, description?, memberIds?, leadEmployeeId? }` (`409` duplicate name) |
| `GET` | `/api/v1/admin/teams/:id` | Get team metadata, Team Lead, active members & recent history | Returns `{ team, members, recentHistory }` |
| `PATCH` | `/api/v1/admin/teams/:id` | Update team name / description | Body: `{ name?, description? }` (`409` duplicate normalized name) |
| `PATCH` | `/api/v1/admin/teams/:id/status` | Deactivate or reactivate team | Body: `{ status: 'ACTIVE' \| 'INACTIVE' }` |
| `GET` | `/api/v1/admin/teams/:id/members` | List team memberships | Query: `includeInactive=true\|false` |
| `POST` | `/api/v1/admin/teams/:id/members` | Add employee(s) to an `ACTIVE` team | Body: `{ employeeIds?, employeeId?, makePrimary? }` (`409` if inactive team or duplicate active member) |
| `DELETE` | `/api/v1/admin/teams/:id/members/:employeeId` | Soft-remove member (preserves history) | `409 TEAM_LEAD_REQUIRES_REASSIGNMENT` if active Team Lead |
| `PATCH` | `/api/v1/admin/teams/:id/lead` | Appoint, replace, or explicitly clear Team Lead | Body: `{ leadEmployeeId: uuid \| null }` (requires active Employee + active team member) |
| `GET` | `/api/v1/admin/teams/:id/history` | Paginated immutable team & membership history | Query: `page`, `limit` |
| `GET` | `/api/v1/admin/employees/:id/teams` | Get employee's active teams & primary team | Returns `{ employeeId, primaryTeam, teams }` |
| `GET` | `/api/v1/admin/employees/:id/team-history` | Get employee's membership stints & audit timeline | Returns `{ employee, stints, events }` |
| `PUT` / `PATCH` | `/api/v1/admin/employees/:id/primary-team` | Set or clear single active primary team | Body: `{ teamId: uuid \| null }` |
| `POST` | `/api/v1/admin/employees` *(extended)* | Onboard employee with optional `teamIds` & `primaryTeamId` | Atomic transaction rollback if any team invalid/inactive |
| `GET` | `/api/v1/employee/teams` | Read-only own active teams for authenticated Employee | Requires `EMPLOYEE` role |

## Team-Based Task Assignment, Snapshots, Batch Chat & Team Analytics APIs (Prompt 2)

| Method | Path | Auth | Purpose / Key Request & Response |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/admin/tasks` *(extended)* | `JWT+Pwd+ADMIN` | Supports `targetType` (`INDIVIDUAL_EMPLOYEE \| MULTIPLE_EMPLOYEES \| ENTIRE_TEAM`), `executionMode` (`SINGLE \| COLLABORATIVE \| INDIVIDUAL`), `teamId?`, `taskLeadId?`; creates atomic `TaskAssignmentGroup` + `TeamMembershipSnapshot`s + `Task`(s) |
| `GET` | `/api/v1/admin/assignment-groups` | `JWT+Pwd+ADMIN` | Paginated team/multi-assignee assignment batches (`teamId?`, `executionMode?`, status rollup) |
| `GET` | `/api/v1/admin/assignment-groups/:groupId` | `JWT+Pwd+ADMIN` | Batch metadata, immutable `snapshots[]`, `tasks[]`, and batch conversation ID |
| `POST` | `/api/v1/admin/assignment-groups/:groupId/cancel` | `JWT+Pwd+ADMIN` | Cancels non-approved batch tasks, notifies participants, logs activity & `TASK_CANCELLED` chat system event |
| `DELETE` | `/api/v1/admin/assignment-groups/:groupId/participants/:employeeId` | `JWT+Pwd+ADMIN` | Explicitly revokes employee's active task/batch & discussion access while keeping historical `TeamMembershipSnapshot` |
| `GET` | `/api/v1/employee/assignment-groups/:groupId` | `JWT+Pwd+EMP` | Active snapshot participant summary & employee's linked `myTask` |
| `GET` | `/api/v1/assignment-groups/:groupId/conversation` | `JWT+Pwd` | Retrieves or creates canonical `TASK` discussion bound to `assignmentGroupId` for authorized participants/Admin |
| `GET` | `/api/v1/admin/analytics/teams` | `JWT+Pwd+ADMIN` | Organization Team Analytics (`preset`, `from`, `to`, `granularity`): active teams, non-double-counted collaborative vs individual metrics, per-team stats, and snapshot-based employee workload |

## 13. Meetings Management, Scheduling & Calendar APIs (`backend/src/modules/meetings/meetings.routes.ts`)

| Method | Path | Auth | Purpose / Key Request & Response |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/admin/meetings/conflicts` | `JWT+Pwd+ADMIN` | Checks overlapping `SCHEDULED` meetings for resolved `participantIds` / `teamIds` (`excludeMeetingId?` supported) |
| `GET` | `/api/v1/admin/meetings` | `JWT+Pwd+ADMIN` | Organization meeting list (`view=upcoming\|past\|all\|date\|range`, `status`, `date`, `from`, `to`, `search`, `participantId`, `page`, `limit`) |
| `POST` | `/api/v1/admin/meetings` | `JWT+Pwd+ADMIN` | Creates `SCHEDULED` meeting (`title`, `startAt`, `endAt`, `timeZone?`, `location?`, `externalUrl?`, `participantIds?`, `teamIds?`, `clientRequestId?`), notifies & emails participants + Admin, and schedules automatic `MeetingReminder`s inside `$transaction` |
| `PATCH` | `/api/v1/admin/meetings/:id` | `JWT+Pwd+ADMIN` | Edits/reschedules a `SCHEDULED` meeting and optionally replaces participant roster |
| `PUT` | `/api/v1/admin/meetings/:id/participants` | `JWT+Pwd+ADMIN` | Replaces participant roster on a `SCHEDULED` meeting (`participantIds?`, `teamIds?`) |
| `POST` | `/api/v1/admin/meetings/:id/cancel` | `JWT+Pwd+ADMIN` | Marks a `SCHEDULED` meeting `CANCELLED` with optional `reason` |
| `POST` | `/api/v1/admin/meetings/:id/complete` | `JWT+Pwd+ADMIN` | Marks a `SCHEDULED` meeting `COMPLETED` |
| `GET` | `/api/v1/employee/meetings` | `JWT+Pwd+EMP` | Returns organization meetings where caller is an invited `MeetingParticipant` |
| `GET` | `/api/v1/meetings/calendar` | `JWT+Pwd` | Returns org-timezone localized `dayMarkers`, `selectedDateMeetings`, `todayDateKey`, and `meetings[]` for Month or Week (`mode`, `year`, `month`, `weekStart`, `selectedDate`, `status`); scoped to all org for Admin or invited-only for Employee |
| `GET` | `/api/v1/meetings/:id` | `JWT+Pwd` | Returns meeting details & participants (`403` for uninvited Employee, `404` across organizations) |

## 14. Voice Notes Foundation APIs (`backend/src/modules/voiceNotes/voiceNotes.routes.ts`)

All routes enforce owner-only authorization (`note.ownerId === req.auth.userId`, returning `403` otherwise and `404` when soft-deleted). `GET /voice-notes/:id/stream` accepts either a short-lived HMAC signed `?token=` or `Authorization: Bearer ...`.

| Method | Path | Auth | Purpose / Key Request & Response |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/voice-notes` | `JWT+Pwd` | Creates `PENDING_UPLOAD` metadata (`title`, `mimeType`, `durationMs`, `recordingStartedAt`, `clientRequestId?` idempotency, `markers?`) and returns signed upload descriptor (`uploadToken`, `uploadUrl`, `completeUrl`, `maxFileBytes`) |
| `GET` | `/api/v1/voice-notes` | `JWT+Pwd` | Lists owner's voice notes with `search?` (title or marker label), `fromDate?`, `toDate?`, `uploadStatus?`, `page`, `limit` |
| `GET` | `/api/v1/voice-notes/:id` | `JWT+Pwd` | Returns voice note details, `markers[]`, and Prompt 2 placeholder `linkedTaskId: null` |
| `PATCH` | `/api/v1/voice-notes/:id` | `JWT+Pwd` | Renames owner's voice note (`title`) |
| `POST` | `/api/v1/voice-notes/:id/upload/initiate` | `JWT+Pwd` | Re-issues fresh signed `uploadToken` for retrying unverified/failed uploads (`409` if already `UPLOADED`) |
| `PUT` | `/api/v1/voice-notes/:id/upload` | `JWT+Pwd` + optional `x-voice-upload-token` | Streams raw audio binary (`express.raw`), validates MIME/magic-bytes (`ftyp`/`ADTS`/`RIFF`/etc.) and per-user storage quota, writes atomically to private `LocalPrivateVoiceStorageAdapter` |
| `POST` | `/api/v1/voice-notes/:id/complete` | `JWT+Pwd` | Verifies stored private audio object, stores finalized `durationMs`/`recordingEndedAt`/`markers?`, transitions status to `UPLOADED` |
| `GET` | `/api/v1/voice-notes/:id/playback-url` | `JWT+Pwd` | Issues short-lived HMAC-signed `/api/v1/voice-notes/:id/stream?token=...` playback URL (`VOICE_SIGNED_URL_TTL_SECONDS`) |
| `GET` | `/api/v1/voice-notes/:id/stream` | Signed `?token=` or `JWT+Pwd` | Streams private audio file with `Accept-Ranges: bytes` & HTTP `206 Partial Content` seeking support (`Cache-Control: private, no-store`) |
| `POST` | `/api/v1/voice-notes/:id/markers` | `JWT+Pwd` | Adds timestamp marker (`positionMs <= durationMs`, `label`) |
| `PATCH` | `/api/v1/voice-notes/:id/markers/:markerId` | `JWT+Pwd` | Updates marker `label` and/or `positionMs` (bounded by duration) |
| `DELETE` | `/api/v1/voice-notes/:id/markers/:markerId` | `JWT+Pwd` | Deletes marker from owner's voice note |
| `DELETE` | `/api/v1/voice-notes/:id` | `JWT+Pwd` | Soft-deletes voice note (`DELETED`) and unlinks stored private audio file |

## 15. Voice Notes Task Linking & Controlled Sharing APIs (Prompt 2)

| Method | Path | Auth | Purpose / Key Request & Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/voice-notes/:id/linkable-tasks` | `JWT+Pwd` (Owner) | Lists authorized organization tasks (`search?`) with `alreadyLinked` flags for the Link-to-Task picker |
| `GET` | `/api/v1/voice-notes/:id/tasks` | `JWT+Pwd` (Owner) | Returns active `links[]` and `auditEvents[]` for owner's Voice Note |
| `POST` | `/api/v1/voice-notes/:id/tasks` | `JWT+Pwd` (Owner) | Links owner's Voice Note to an authorized task (`{ taskId, contextNote? }`, always defaults `PRIVATE`; `409` on duplicate active link) |
| `PATCH` | `/api/v1/voice-notes/:id/tasks/:taskId` | `JWT+Pwd` (Owner) | Updates `contextNote` on active link and writes `CONTEXT_UPDATED` audit event |
| `DELETE` | `/api/v1/voice-notes/:id/tasks/:taskId` | `JWT+Pwd` (Owner) | Soft-unlinks (`unlinkedAt = NOW()`, sets `REVOKED` if previously `SHARED`), preserves recording & audit history |
| `PATCH` | `/api/v1/voice-notes/:id/tasks/:taskId/sharing` | `JWT+Pwd` (Owner) | Toggles `{ sharingStatus: 'PRIVATE' \| 'SHARED' }`; notifies authorized task participants (`VOICE_NOTE_SHARED`, no audio/URLs) on `SHARED`, immediately revokes future playback & stream tokens on `PRIVATE` |
| `GET` | `/api/v1/tasks/:taskId/voice-notes` | `JWT+Pwd` (Task Auth) | Returns active `SHARED` recordings (and caller's own `PRIVATE` linked notes) for `taskId` after checking task authorization |
