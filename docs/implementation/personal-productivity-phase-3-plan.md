# Personal Productivity Module — Phase 3 Implementation Plan
## Productivity Analytics, Visual Reports, Trends & Monthly Email Summaries

---

## 1. Phase 1 & 2 Inspection Findings & Identified Gaps

Inspecting the actual codebase prior to implementation revealed five concrete architectural findings that govern Phase 3:

1. **Email Provider CC Privacy Risk (`backend/src/modules/notifications/email.provider.ts`)**:
   - `ResendEmailProvider.sendEmail` and `SmtpEmailProvider.sendEmail` currently apply an automatic `cc` (`drmohitgarg9@gmail.com`) whenever `to` is a different address.
   - Because Employee monthly productivity emails contain **strictly private personal task analytics (Section B)**, forwarding/CCing another address would violate privacy rules. `SendEmailInput` must support `suppressCc?: boolean`, and all personal/monthly report outbox dispatches must set `suppressCc: true`.
2. **Estimated Duration vs Actual Time Spent**:
   - Phase 1 `PersonalTask.estimatedDurationMinutes` stores user-entered **planned duration**, not tracked actual elapsed work time. Analytics and monthly reports must display estimated duration cleanly as **Planned Estimated Duration** and never label or fabricate it as actual time spent.
3. **Recurring Occurrences vs Parent Task Double-Counting**:
   - Phase 1/2 stores non-recurring tasks in `PersonalTask` (with `recurrence === null`) and recurring task instances in `PersonalTaskOccurrence` (each linked to `PersonalTask` via `personalTaskId`). Analytics queries must aggregate **non-recurring `PersonalTask` rows + `PersonalTaskOccurrence` rows** so parent recurring definitions are never double-counted alongside generated occurrences.
4. **Vector Charting Ready Without Bloating Native Dependencies**:
   - `react-native-svg` (`15.16.1`) is already installed and natively linked in both Android and iOS (`mobile/package.json`). Building Warm-Minimal native SVG Line/Bar Charts, Donut Charts, Horizontal Comparison Bars, and Calendar Heatmaps directly on `react-native-svg` avoids adding unmaintained wrapper libraries or extra native linking steps.
5. **Monthly Report Tracking & Outbox Integration (`MonthlyReportDelivery`)**:
   - `NotificationOutbox` handles durable retries and `DEAD_LETTER`, while `MonthlyReportDelivery` is needed to enforce idempotent one-per-period-per-recipient monthly report generation, record generation/delivery lifecycle timestamps, prevent duplicate monthly emails, and allow authorized manual recovery.

---

## 2. Two Separate Productivity Domains & Privacy Enforcement

1. **Organization Domain (`Task`, `TaskAssignment`, `TaskSubmission`, `TaskActivity`, `User`)**:
   - Served through dedicated `/admin/analytics/*` (requires `ADMIN`) and `/employee/org-analytics` (requires authenticated user; employee-scoped).
   - Never queries `PersonalTask`, `PersonalTaskCategory`, `PersonalTaskRecurrence`, `PersonalTaskOccurrence`, `PersonalTaskReminder`, or `PersonalTaskActivity`.
2. **Personal Productivity Domain (`PersonalTask*` tables)**:
   - Served through `/personal-productivity/*` (authenticated user, strictly `ownerId === req.auth.userId`).
   - Admin has access only to Admin's own personal analytics (`ownerId === adminId`) and is blocked from viewing Employee personal analytics or exports (`403` / zero cross-user endpoints).
3. **Monthly Email Separation**:
   - **Employee Monthly Email**: Section A (Organization Task Performance) + Section B (Private Personal Productivity) — sent strictly to `employee.email` (`suppressCc: true`).
   - **Admin Monthly Email**: Organization Task Performance ONLY — zero Admin personal productivity and zero Employee personal data.

---

## 3. Documented Analytics Metric Definitions

1. **Date Ranges**: Supports `this_week`, `last_week`, `this_month`, `last_month`, `last_3_months`, `this_year`, and `custom` (`from`..`to`, max 366 days). Emits `isPartialPeriod: boolean` when comparing incomplete current periods so UI never misleads users.
2. **Personal Completion Rate**:
   - `completed / (totalInPeriod - cancelled - skipped) * 100` (returns `0` when eligible denominator is `0`). Excluded: cancelled items & future un-elapsed pending occurrences (`scheduledFor > now`) when evaluating elapsed periods.
3. **Overdue / Missed**:
   - Non-recurring task overdue: `status IN ('NOT_STARTED', 'IN_PROGRESS') AND dueAt < now`.
   - Occurrence missed: `status IN ('PENDING', 'IN_PROGRESS') AND COALESCE(dueAt, scheduledFor) < now`. Never marks future occurrences as missed. Overdue is reported as a dedicated KPI & derived count—never double-counted inside the Status Distribution primary slices.
4. **On-Time Completion Rate**:
   - `completedWithDueAtOnTime / completedWithDueAt * 100` where `completedAt <= dueAt`. Returns `null` (`N/A`) when no completed item in the period had a due time.
5. **Recurrence Consistency**:
   - `completedOccurrences / elapsedEligibleOccurrences * 100` where `elapsedEligibleOccurrences = completed + missed + pastPendingOrInProgress + skipped` (excluding future scheduled pending occurrences and cancelled occurrences). Skipped and cancelled counts are returned explicitly alongside consistency %.
6. **Streak**:
   - Consecutive calendar days (in user's timezone) with **at least one completed personal task or occurrence**, anchored at today (if today already has a completion) or yesterday (if today is still in progress), so the user is never penalized for an incomplete current day.
7. **Planned Duration (Non-Actual)**:
   - Sum of `estimatedDurationMinutes` labeled explicitly as `plannedMinutes` / *Planned Estimated Time*, never claimed as actual time tracked.

---

## 4. Database & Schema Additions

Add to `backend/prisma/schema.prisma` + new migration:
- Extend `NotificationType` with `PERSONAL_MONTHLY_REPORT`, `ORGANIZATION_MONTHLY_REPORT`.
- Extend `NotificationOutbox` with nullable `monthlyReportDeliveryId String? @db.Uuid` (`onDelete: SetNull`, indexed).
- Add enum `MonthlyReportType`: `EMPLOYEE_MONTHLY`, `ADMIN_ORG_MONTHLY`.
- Add enum `MonthlyReportStatus`: `PENDING`, `PROCESSING`, `SENT`, `FAILED`, `DEAD_LETTER`.
- Add model `MonthlyReportDelivery`:
  - `id`, `recipientUserId` (`User` FK `onDelete: Cascade`), `reportType`, `reportingPeriodStart` (`DateTime`), `reportingPeriodEnd` (`DateTime`), `timezone` (`String`), `status`, `idempotencyKey` (`@unique`), `outboxId` (`String?`), `lastError` (`String?`), `generatedAt`, `sentAt`, `failedAt`, `createdAt`, `updatedAt`.
  - Unique constraint: `@@unique([reportType, recipientUserId, reportingPeriodStart])`.
  - Indexes: `[status, createdAt]`, `[recipientUserId, reportingPeriodStart]`.

---

## 5. Backend API Contracts (`/api/v1`)

### Personal Analytics (Owner-Scoped)
- `GET /personal-productivity/summary`
- `GET /personal-productivity/trends` (`granularity=daily|weekly|monthly`)
- `GET /personal-productivity/status-distribution`
- `GET /personal-productivity/category-breakdown`
- `GET /personal-productivity/priority-breakdown`
- `GET /personal-productivity/recurrence-consistency`
- `GET /personal-productivity/calendar-heatmap` (`year`, `month`, `timezoneOffsetMinutes`)
- `GET /personal-productivity/monthly-report` (`year`, `month`, `timezoneOffsetMinutes`)
- `GET /personal-productivity/export` (authenticated CSV summary of owner's personal tasks/occurrences in period; zero access to other users)

### Employee Organization Performance (Employee-Scoped)
- `GET /employee/org-analytics` (KPIs, trend, status distribution, monthly org comparison for the authenticated user's assigned organization tasks)

### Admin Organization Analytics (`ADMIN` Only)
- `GET /admin/analytics/summary`
- `GET /admin/analytics/task-trends`
- `GET /admin/analytics/status-distribution`
- `GET /admin/analytics/employee-performance` (supports date range, `employeeId`, `status`, `priority`)
- `GET /admin/analytics/workload-distribution`
- `GET /admin/analytics/monthly-report` (`year`, `month`)
- `POST /admin/analytics/monthly-reports/trigger` (authorized manual regeneration of completed past-month reports cleanly without duplicates; never exposes Employee personal data in HTTP response)
- `GET /admin/analytics/export` (CSV org summary export — org tasks only)

---

## 6. Worker Monthly Report Generation & Resend Email Templates

- `monthlyReportWorker.ts`: Scheduled cron (`MONTHLY_REPORT_CRON_INTERVAL_MS`, configurable send hour/day `MONTHLY_REPORT_SEND_DAY`, `MONTHLY_REPORT_SEND_HOUR_UTC`). Targets the **previous completed calendar month** cleanly in org/user timezone boundaries.
- Uses `NotificationPreference.emailEnabled` check (`isActive = true`), generates HTML + plain-text via `email.templates.ts`, inserts `MonthlyReportDelivery` + `NotificationOutbox` (`channel: RESEND`, `payload.suppressCc = true`) atomically, and updates `MonthlyReportDelivery` status when `outboxWorker.ts` delivers or dead-letters.

---

## 7. Mobile Navigation, SVG Charts & Screens

- Maintain Admin 5-tab & Employee 4-tab bottom navigation unchanged.
- Add stack screens in `AdminStackParamList` and `EmployeeStackParamList`:
  - Shared/Owner-Private: `PersonalAnalytics`, `PersonalMonthlyReport`
  - Employee-only: `EmployeeOrgAnalytics`
  - Admin-only: `AdminOrgAnalytics`, `AdminOrgMonthlyReport`
- Build clean `react-native-svg` visualizations in `mobile/src/features/analytics/components/`:
  - `InteractiveTrendChart` (Line & Bar modes + point/bar tap tooltip + period comparison toggle)
  - `StatusDonutChart` (Donut + accessible legend + overdue note)
  - `BreakdownBarList` (Category & Priority bars + completion %)
  - `CalendarHeatmap` (Interactive month grid + day tap summary + legend + month switcher)
  - `PeriodComparisonCard` & `DateRangeFilterBar`
