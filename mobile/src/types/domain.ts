export type UserRole = 'ADMIN' | 'EMPLOYEE';
export type AssignmentRole = 'LEAD' | 'MEMBER';

export type TaskStatus =
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export type SubmissionDecision = 'PENDING' | 'APPROVED' | 'REJECTED';

export type ActivityType =
  | 'TASK_CREATED'
  | 'TASK_UPDATED'
  | 'DEADLINE_CHANGED'
  | 'TASK_REASSIGNED'
  | 'TASK_CANCELLED'
  | 'TASK_STARTED'
  | 'PROGRESS_UPDATED'
  | 'WORK_SUBMITTED'
  | 'SUBMISSION_APPROVED'
  | 'SUBMISSION_REJECTED'
  | 'WORK_RESUBMITTED'
  | 'BUZZER_SENT'
  | 'BUZZER_ACKNOWLEDGED'
  | 'BUZZER_CANCELLED';

export type BuzzerStatus =
  | 'PENDING'
  | 'ACKNOWLEDGED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'FAILED';

export type BuzzerPace = 'SLOW' | 'NORMAL' | 'FAST';

export interface BuzzerParticipant {
  id: string;
  fullName: string;
  jobTitle?: string | null;
  isActive?: boolean;
}

export interface BuzzerCallRecord {
  id: string;
  senderId: string;
  recipientId: string;
  sender: BuzzerParticipant;
  recipient: BuzzerParticipant;
  message: string | null;
  pace?: BuzzerPace;
  status: BuzzerStatus;
  pushDispatched: boolean;
  pushSentAt: string | null;
  outboxStatus: string | null;
  failureReason: string | null;
  createdAt: string;
  expiresAt: string;
  acknowledgedAt: string | null;
  cancelledAt: string | null;
}

export interface TaskLinkItem {
  id: string;
  url: string;
  label?: string;
  domain: string;
}

export interface TaskSummary {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  startDate: string;
  submissionDeadline: string;
  isOverdue: boolean;
  overdueLabel?: string;
  assigneeName: string;
  assigneeTitle?: string;
  referenceLinksCount?: number;
}

export interface EmployeeRecord {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  jobTitle: string;
  isActive: boolean;
  joinedAtLabel: string;
}

export interface TaskAssignmentRecord {
  id: string;
  taskId: string;
  employeeId: string;
  assignmentRole: AssignmentRole;
  status: TaskStatus;
  progressPercent: number;
  assignedAt: string;
  startedAt?: string | null;
  lastSubmittedAt?: string | null;
  approvedAt?: string | null;
  revisionCount: number;
  employee?: {
    id: string;
    fullName: string;
    email: string;
    jobTitle?: string | null;
    isActive?: boolean;
  };
}

export interface TeamOverview {
  totalAssigned: number;
  notStarted: number;
  inProgress: number;
  submitted: number;
  rejected: number;
  approved: number;
}

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  instructions?: string;
  status: TaskStatus;
  priority: TaskPriority;
  startDateIso: string;
  deadlineIso: string;
  assignedAtLabel: string;
  startedAtLabel?: string;
  assigneeId: string;
  createdById: string;
  referenceLinks: TaskLinkItem[];
  progressPercent?: number;
  revisionCount: number;
  cancellationReason?: string;
  assignments?: TaskAssignmentRecord[];
  myAssignment?: TaskAssignmentRecord | null;
  teamOverview?: TeamOverview;
}

export interface SubmissionVersion {
  id: string;
  taskId: string;
  version: number;
  submittedById: string;
  submittedByName: string;
  submittedAtIso: string;
  submittedAtLabel: string;
  isLateSubmission: boolean;
  completionDescription: string;
  progressRemarks?: string;
  links: TaskLinkItem[];
  decision: SubmissionDecision;
  adminFeedback?: string;
  reviewedByName?: string;
  reviewedAtLabel?: string;
}

export interface TaskActivityRecord {
  id: string;
  taskId: string;
  taskTitle: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  type: ActivityType;
  summary: string;
  timestampLabel: string;
  createdAtIso: string;
  status?: TaskStatus;
}

export interface NotificationRecord {
  id: string;
  recipientRole: UserRole;
  recipientId: string;
  taskId?: string;
  type:
    | 'TASK_ASSIGNED'
    | 'DEADLINE_APPROACHING'
    | 'TASK_UPDATED'
    | 'SUBMISSION_APPROVED'
    | 'SUBMISSION_REJECTED'
    | 'ADMIN_FEEDBACK'
    | 'TASK_CANCELLED'
    | 'TASK_STARTED'
    | 'PROGRESS_UPDATED'
    | 'WORK_SUBMITTED'
    | 'DEADLINE_MISSED'
    | 'WORK_RESUBMITTED'
    | 'BUZZER_CALL';
  title: string;
  body: string;
  timestampLabel: string;
  group: 'Today' | 'Yesterday' | 'Earlier';
  isRead: boolean;
}

export interface NotificationPreferences {
  pushEnabled: boolean;
  emailEnabled: boolean;
  deadlineReminders: boolean;
  buzzerEnabled: boolean;
  chatDirectPushEnabled?: boolean;
  chatTaskPushEnabled?: boolean;
  chatMuteActiveConversation?: boolean;
}

export interface ActivityItem {
  id: string;
  actorName: string;
  actionText: string;
  taskTitle: string;
  timestampLabel: string;
  status?: TaskStatus;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  jobTitle?: string;
  mustChangePassword?: boolean;
}

export type PersonalTaskStatus =
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type PersonalTaskPriority = 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';

export type PersonalTaskActivityType =
  | 'TASK_CREATED'
  | 'TASK_UPDATED'
  | 'TASK_STARTED'
  | 'TASK_COMPLETED'
  | 'TASK_REOPENED'
  | 'TASK_CANCELLED'
  | 'TASK_RESCHEDULED'
  | 'RECURRENCE_CREATED'
  | 'RECURRENCE_UPDATED'
  | 'RECURRENCE_PAUSED'
  | 'RECURRENCE_RESUMED'
  | 'RECURRENCE_STOPPED'
  | 'OCCURRENCE_COMPLETED'
  | 'OCCURRENCE_SKIPPED'
  | 'OCCURRENCE_RESCHEDULED'
  | 'REMINDER_SNOOZED'
  | 'REMINDER_DISMISSED';

export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';
export type CustomRecurrenceUnit = 'DAYS' | 'WEEKS' | 'MONTHS';
export type MonthlyRecurrenceRule = 'CLAMP_TO_MONTH_END' | 'SKIP_MISSING_DAY';
export type PersonalOccurrenceStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'SKIPPED'
  | 'CANCELLED';
export type PersonalReminderOffsetType =
  | 'AT_TIME'
  | 'MINUTES_5'
  | 'MINUTES_10'
  | 'MINUTES_15'
  | 'MINUTES_30'
  | 'HOURS_1'
  | 'DAYS_1'
  | 'CUSTOM';
export type PersonalReminderStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SENT'
  | 'SNOOZED'
  | 'DISMISSED'
  | 'CANCELLED'
  | 'FAILED'
  | 'DEAD_LETTER';

export interface ReminderOffsetConfig {
  offsetType: PersonalReminderOffsetType;
  customReminderAt?: string | null;
}

export interface PersonalTaskRecurrenceRecord {
  id: string;
  personalTaskId: string;
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays: number[];
  dayOfMonth: number | null;
  monthlyRule: MonthlyRecurrenceRule;
  customUnit: CustomRecurrenceUnit | null;
  timeOfDayMinutes: number;
  durationMinutes: number | null;
  startDate: string;
  endDate: string | null;
  timezone: string;
  horizonDays: number;
  isActive: boolean;
  pausedAt: string | null;
  nextOccurrenceAt: string | null;
  defaultReminders: ReminderOffsetConfig[];
}

export interface PersonalTaskReminderRecord {
  id: string;
  occurrenceId: string;
  offsetType: PersonalReminderOffsetType;
  offsetMinutes: number | null;
  reminderAt: string;
  effectiveReminderAt: string;
  status: PersonalReminderStatus;
  snoozedUntil: string | null;
  deliveredAt: string | null;
  dismissedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalTaskOccurrenceRecord {
  id: string;
  personalTaskId: string;
  recurrenceId: string | null;
  scheduledFor: string;
  dueAt: string | null;
  status: PersonalOccurrenceStatus;
  isMissed: boolean;
  isCustomized: boolean;
  title: string;
  description: string | null;
  priority: PersonalTaskPriority;
  category: PersonalTaskCategoryRecord | null;
  estimatedDurationMinutes: number | null;
  completedAt: string | null;
  skippedAt: string | null;
  cancelledAt: string | null;
  notes: string | null;
  recurrence: Omit<PersonalTaskRecurrenceRecord, 'personalTaskId' | 'horizonDays' | 'pausedAt' | 'defaultReminders'> | null;
  reminders: PersonalTaskReminderRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface UpcomingPersonalReminderSyncItem extends PersonalTaskReminderRecord {
  taskId: string;
  taskTitle: string;
  scheduledFor: string;
  dueAt: string | null;
}

export interface PersonalTaskCategoryRecord {
  id: string;
  name: string;
  color: string;
  icon: string;
  isDefault: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PersonalTaskRecord {
  id: string;
  title: string;
  description: string | null;
  categoryId: string | null;
  category: PersonalTaskCategoryRecord | null;
  priority: PersonalTaskPriority;
  status: PersonalTaskStatus;
  isOverdue: boolean;
  startAt: string | null;
  dueAt: string | null;
  estimatedDurationMinutes: number | null;
  completedAt: string | null;
  cancelledAt: string | null;
  recurrence?: PersonalTaskRecurrenceRecord | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalTaskActivityRecord {
  id: string;
  personalTaskId: string;
  activityType: PersonalTaskActivityType;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  createdAt: string;
}

export interface PersonalTasksSummary {
  total: number;
  today: number;
  notStarted: number;
  inProgress: number;
  completed: number;
  overdue: number;
  cancelled: number;
  upcoming: number;
  recurringActive?: number;
  missedOccurrences?: number;
  upcomingOccurrences?: number;
}

// Phase 3 Analytics & Monthly Report Types
export type AnalyticsPreset =
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'last_3_months'
  | 'this_year'
  | 'custom';

export type AnalyticsGranularity = 'daily' | 'weekly' | 'monthly';

export interface PersonalAnalyticsSummaryResponse {
  period: {
    preset: AnalyticsPreset;
    label: string;
    prevLabel: string;
    from: string;
    to: string;
    isPartialPeriod: boolean;
  };
  kpis: {
    totalTasks: number;
    eligibleTasks: number;
    completedTasks: number;
    pendingTasks: number;
    overdueTasks: number;
    completionRate: number;
    onTimeCompletionRate: number | null;
    currentStreakDays: number;
    longestStreakDays: number;
    plannedEstimatedMinutes: number;
  };
  comparison: {
    previousCompleted: number;
    completedDelta: number;
    previousCompletionRate: number;
    completionRateDelta: number;
    isPartialPeriodWarning: string | null;
  };
  definitions: {
    completionRateFormula: string;
    streakDefinition: string;
    plannedDurationNote: string;
  };
}

export interface PersonalTrendPoint {
  key: string;
  label: string;
  start: string;
  end: string;
  completedCount: number;
  createdCount: number;
  previousCompletedCount: number;
}

export interface StatusDistributionSlice {
  key: string;
  label: string;
  count: number;
  percentage: number;
  color: string;
}

export interface PersonalCategoryAnalyticsItem {
  categoryId: string | null;
  name: string;
  color: string;
  total: number;
  completed: number;
  completionRate: number;
  plannedMinutes: number;
}

export interface PersonalPriorityAnalyticsItem {
  priority: PersonalTaskPriority;
  total: number;
  completed: number;
  completionRate: number;
}

export interface PersonalRecurrenceConsistencyResponse {
  scheduledTotal: number;
  elapsedEligible: number;
  completed: number;
  skipped: number;
  missed: number;
  cancelled: number;
  futurePending: number;
  consistencyRate: number | null;
  ruleNote: string;
  series: Array<{
    taskId: string;
    title: string;
    scheduledElapsed: number;
    completed: number;
    missed: number;
    skipped: number;
    consistencyRate: number;
  }>;
}

export interface CalendarHeatmapDay {
  day: number;
  dateKey: string;
  weekday: number;
  completedCount: number;
  scheduledCount: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
}

export interface PersonalCalendarHeatmapResponse {
  year: number;
  month: number;
  daysInMonth: number;
  firstWeekday: number;
  note: string;
  days: CalendarHeatmapDay[];
}

export interface PersonalMonthlyReportResponse {
  reportMeta: {
    year: number;
    month: number;
    monthLabel: string;
    periodStart: string;
    periodEnd: string;
    isCompleteMonth: boolean;
  };
  overview: PersonalAnalyticsSummaryResponse['kpis'];
  comparisonWithPreviousMonth: {
    previousCompleted: number;
    completedDelta: number;
    previousCompletionRate: number;
    completionRateDelta: number;
  };
  statusDistribution: {
    total: number;
    overdueCount: number;
    overdueNote: string;
    slices: StatusDistributionSlice[];
  };
  categoryBreakdown: PersonalCategoryAnalyticsItem[];
  priorityBreakdown: PersonalPriorityAnalyticsItem[];
  recurrenceConsistency: PersonalRecurrenceConsistencyResponse;
  trendSeries: PersonalTrendPoint[];
  calendarHeatmap: PersonalCalendarHeatmapResponse;
}

export interface EmployeeOrgAnalyticsResponse {
  domain: 'ORGANIZATION_ASSIGNED_ONLY';
  period: {
    preset: AnalyticsPreset;
    label: string;
    prevLabel: string;
    from: string;
    to: string;
    isPartialPeriod: boolean;
  };
  kpis: {
    assigned: number;
    approved: number;
    submitted: number;
    rejected: number;
    pending: number;
    inProgress: number;
    notStarted: number;
    overdue: number;
    approvalRate: number;
    onTimeSubmissionRate: number | null;
    totalSubmissions: number;
  };
  comparison: {
    previousApproved: number;
    approvedDelta: number;
    previousApprovalRate: number;
    approvalRateDelta: number;
  };
  trendSeries: Array<{
    key: string;
    label: string;
    approvedCount: number;
    submittedCount: number;
  }>;
}

export interface AdminOrgAnalyticsSummaryResponse {
  domain: 'ORGANIZATION_ASSIGNED_ONLY';
  period: {
    preset: AnalyticsPreset;
    label: string;
    prevLabel: string;
    from: string;
    to: string;
    isPartialPeriod: boolean;
  };
  kpis: {
    totalTasks: number;
    assignedTasks: number;
    approved: number;
    submitted: number;
    rejected: number;
    pending: number;
    inProgress: number;
    notStarted: number;
    cancelled: number;
    overdue: number;
    approvalRate: number;
    onTimeSubmissionRate: number | null;
  };
  comparison: {
    previousApproved: number;
    approvedDelta: number;
    previousApprovalRate: number;
    approvalRateDelta: number;
    isPartialPeriodWarning: string | null;
  };
}

export interface AdminOrgTrendPoint {
  key: string;
  label: string;
  approvedCount: number;
  submittedCount: number;
  createdCount: number;
  previousApprovedCount: number;
}

export interface AdminEmployeePerformanceRow {
  employeeId: string;
  fullName: string;
  jobTitle: string | null;
  assigned: number;
  approved: number;
  submitted: number;
  rejected: number;
  pending: number;
  overdue: number;
  approvalRate: number;
  onTimeSubmissionRate: number | null;
  lowSampleWarning: boolean;
}

export interface AdminWorkloadItem {
  employeeId: string;
  fullName: string;
  assignedCount: number;
  activeOpenCount: number;
  overdueCount: number;
  sharePercent: number;
}

export interface AdminOrgMonthlyReportResponse {
  domain: 'ORGANIZATION_ASSIGNED_ONLY';
  reportMeta: {
    year: number;
    month: number;
    monthLabel: string;
    periodStart: string;
    periodEnd: string;
    isCompleteMonth: boolean;
  };
  overview: AdminOrgAnalyticsSummaryResponse['kpis'];
  comparisonWithPreviousMonth: AdminOrgAnalyticsSummaryResponse['comparison'];
  statusDistribution: {
    total: number;
    overdueCount: number;
    slices: StatusDistributionSlice[];
  };
  trendSeries: AdminOrgTrendPoint[];
  employeePerformance: AdminEmployeePerformanceRow[];
  workloadDistribution: AdminWorkloadItem[];
}

export type AvailabilityStatus = 'UNCONFIRMED' | 'AVAILABLE' | 'ON_BREAK';
export type ConnectionPresenceStatus = 'ONLINE' | 'OFFLINE';
export type BreakType = 'LUNCH' | 'TEA_BREAK' | 'PERSONAL' | 'OTHER';
export type BreakSessionStatus = 'ACTIVE' | 'COMPLETED';
export type AvailabilityEventType =
  | 'AVAILABILITY_INITIALIZED'
  | 'MARKED_AVAILABLE'
  | 'BREAK_STARTED'
  | 'BREAK_ENDED';

export interface ActiveBreakRecord {
  id: string;
  breakType: BreakType;
  breakTypeLabel: string;
  startedAt: string;
  expectedReturnAt: string | null;
  elapsedSeconds?: number;
}

export interface CompletedBreakRecord {
  id: string;
  breakType: BreakType;
  breakTypeLabel: string;
  startedAt: string;
  expectedReturnAt: string | null;
  returnedAt: string;
  durationSeconds: number;
}

export interface EmployeeAvailabilitySnapshot {
  userId: string;
  workStatus: AvailabilityStatus;
  connectionStatus: ConnectionPresenceStatus;
  lastSeenAt: string | null;
  statusUpdatedAt: string;
}

export interface MyAvailabilityResponse {
  availability: EmployeeAvailabilitySnapshot;
  activeBreak: ActiveBreakRecord | null;
}

export interface BackToWorkResponse {
  availability: EmployeeAvailabilitySnapshot;
  completedBreak: CompletedBreakRecord;
}

export interface BreakHistoryItem {
  id: string;
  breakType: BreakType;
  breakTypeLabel: string;
  startedAt: string;
  expectedReturnAt: string | null;
  returnedAt: string | null;
  durationSeconds: number;
  status: BreakSessionStatus;
}

export interface AdminEmployeeAvailabilityItem {
  employeeId: string;
  fullName: string;
  jobTitle: string | null;
  isActive: boolean;
  workStatus: AvailabilityStatus;
  connectionStatus: ConnectionPresenceStatus;
  lastSeenAt: string | null;
  statusUpdatedAt: string | null;
  activeBreak: ActiveBreakRecord | null;
}

export interface AdminAvailabilitySummary {
  totalEmployees: number;
  availableCount: number;
  onBreakCount: number;
  unconfirmedCount: number;
  onlineCount: number;
  offlineCount: number;
}

export interface AdminAvailabilityListResponse {
  employees: AdminEmployeeAvailabilityItem[];
  summary: AdminAvailabilitySummary;
}

export interface AdminEmployeeAvailabilityEventItem {
  id: string;
  eventType: AvailabilityEventType;
  previousStatus: AvailabilityStatus | null;
  newStatus: AvailabilityStatus;
  breakType: BreakType | null;
  breakTypeLabel: string | null;
  createdAt: string;
}

export interface AdminEmployeeAvailabilityDetailResponse {
  employee: AdminEmployeeAvailabilityItem;
  history: BreakHistoryItem[];
  historyMeta: {
    page: number;
    limit: number;
    total: number;
    hasMore: boolean;
  };
  events: AdminEmployeeAvailabilityEventItem[];
}

export type AvailabilityRealtimeEventName =
  | 'employee:availability:updated'
  | 'employee:break:started'
  | 'employee:break:ended'
  | 'employee:presence:updated';

export interface AvailabilityRealtimeEventPayload {
  eventId: string;
  eventType: AvailabilityRealtimeEventName;
  timestamp: string;
  organizationId: string;
  employeeId: string;
  employeeName?: string;
  workStatus: AvailabilityStatus;
  connectionStatus: ConnectionPresenceStatus;
  lastSeenAt: string | null;
  statusUpdatedAt: string;
  activeBreak: ActiveBreakRecord | null;
  completedBreak?: CompletedBreakRecord | null;
}

export * from '../features/chat/types/chatTypes';
