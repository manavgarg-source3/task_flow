# TaskFlow — Prompt 1: Meetings Management, Scheduling & Calendar Foundation Plan

## 1. Repository Inspection Findings & Reusable Assets
- **Existing Schema (`backend/prisma/schema.prisma`)**: No `Meeting` or `MeetingParticipant` models exist yet. `User` uses `UUID` IDs, `organizationId` (default `00000000-0000-0000-0000-000000000001`), `role` (`ADMIN | EMPLOYEE`), and `isActive`. `Team` & `TeamMembership` exist (`ACTIVE` status + active membership rows) and can resolve active team members at save time.
- **Timezone & Date Utilities**: `backend/src/config/env.ts` already defines `ORG_TIMEZONE` (`default('UTC')`), and `backend/src/modules/personalTasks/recurrenceEngine.ts` exports `isValidIanaTimeZone`, `getZonedDateParts`, and `zonedWallClockToUtc`. These handle org-timezone day/month/week boundary calculations while persisting `startAt` and `endAt` in UTC `Timestamptz(6)`.
- **URL Validation**: `backend/src/utils/urlValidator.ts` (`validateExternalUrl`) enforces valid HTTPS URLs (with controlled dev localhost option) and rejects unsafe protocols/private targets.
- **Realtime Transport**: `backend/src/realtime/teamEvents.ts` and `socketServer.ts` demonstrate the exact non-global room broadcast pattern (`getOrgAdminsRoom(organizationId)` + `user:{id}` rooms) and cleanup on `close()`.
- **Mobile Navigation & UI**:
  - `AdminTabs` (5 tabs) and `EmployeeTabs` (4 tabs) remain intact; meeting screens are pushed inside `AdminStack` and `EmployeeStack`.
  - Reusable CAD UI tokens (`#F5F1E9`, `#EEE9DF`, `#FFFCF7`, `#292A26`, `#A66B52`, `#75816B`), shared components (`AppHeader`, `AppCard`, `AppButton`, `AppInput`, `Avatar`, `ConfirmModal`, `FilterChips`, `SearchInput`, `EmptyState`, `ErrorState`, `LoadingState`), `@react-native-community/datetimepicker`, and `CalendarHeatmap`'s 7-column grid pattern are reused.

## 2. Database Design (`backend/prisma/schema.prisma` + SQL Migration)
- **Enums**:
  - `MeetingStatus`: `SCHEDULED`, `CANCELLED`, `COMPLETED`
  - `MeetingParticipantStatus`: `INVITED`
- **`Meeting`**:
  - `id`, `organizationId`, `title` (`VarChar(200)`), `description` (`Text?`), `startAt` (`Timestamptz(6)`), `endAt` (`Timestamptz(6)`), `timeZone` (`VarChar(64)`), `location` (`VarChar(255)?`), `externalUrl` (`VarChar(500)?`), `status` (`MeetingStatus`, default `SCHEDULED`), `createdById`, `cancelledAt`, `cancelledById`, `cancellationReason`, `completedAt`, `completedById`, `createdAt`, `updatedAt`.
  - Indexes: `[organizationId, status, startAt]`, `[organizationId, startAt, endAt]`, `[createdById, startAt]`.
  - DB Check constraints: `"endAt" > "startAt"`, cancellation consistency.
- **`MeetingParticipant`**:
  - `id`, `meetingId` (cascade delete), `employeeId` (restrict delete), `addedById` (restrict delete), `status` (`MeetingParticipantStatus`, default `INVITED`), `addedAt`, `createdAt`, `updatedAt`.
  - Unique `[meetingId, employeeId]`; index `[employeeId, meetingId]`.

## 3. API Contracts (`/api/v1`)
- **Admin Endpoints (`ADMIN` only)**:
  - `POST /admin/meetings/conflicts` — Pre-save overlap check across selected employees / optional team resolution (supports `excludeMeetingId`).
  - `POST /admin/meetings` — Atomically resolve selected employees + optional team's active members at save time, check org/active status, persist `Meeting` + `MeetingParticipant[]`, emit `meeting:created`.
  - `PATCH /admin/meetings/:id` — Edit details, reschedule `startAt`/`endAt`, update optional location/URL, and/or replace participant roster cleanly inside transaction, emit `meeting:updated`.
  - `PUT /admin/meetings/:id/participants` — Replace/update participant roster cleanly, emit `meeting:updated`.
  - `POST /admin/meetings/:id/cancel` — Cancel `SCHEDULED` meeting with optional reason, emit `meeting:cancelled`.
  - `POST /admin/meetings/:id/complete` — Mark `SCHEDULED` meeting `COMPLETED`, emit `meeting:completed`.
  - `GET /admin/meetings` — Filter by `view=upcoming|past|all|date|range`, `status`, `date`, `from`, `to`, `search`, `participantId`, `page`, `limit`.
- **Employee Endpoints (`EMPLOYEE`)**:
  - `GET /employee/meetings` — Scoped strictly to meetings in caller's `organizationId` where caller is a `MeetingParticipant`.
- **Shared Authenticated Endpoints (`ADMIN` sees org-wide, `EMPLOYEE` sees invited-only)**:
  - `GET /meetings/calendar` — Month or Week range summary (`dayCounts`, `meetingsByDate`, date-localized in organization timezone) + meetings list for optional `selectedDate`.
  - `GET /meetings/:id` — Detailed meeting view with participants, timezone, location/URL, creator/cancellation metadata, and authorization check (403/404 if non-participant employee).

## 4. Boundaries (Deferred to Prompt 2)
- No push notifications, email invitations, reminders, or outbox jobs are emitted in Prompt 1.
- No Google Meet / Zoom OAuth or third-party conferencing API integration.
