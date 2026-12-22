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
  | 'BUZZER_CANCELLED'
  | 'TEAM_CREATED'
  | 'TEAM_UPDATED'
  | 'TEAM_DEACTIVATED'
  | 'TEAM_REACTIVATED'
  | 'TEAM_MEMBER_ADDED'
  | 'TEAM_MEMBER_REMOVED'
  | 'TEAM_LEAD_APPOINTED'
  | 'TEAM_LEAD_CHANGED'
  | 'TEAM_LEAD_CLEARED'
  | 'PRIMARY_TEAM_CHANGED'
  | 'TEAM_TASK_BATCH_CREATED'
  | 'TEAM_TASK_BATCH_CANCELLED'
  | 'TASK_PARTICIPANT_REMOVED';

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

export type TeamStatus = 'ACTIVE' | 'INACTIVE';

export type TeamMembershipEventType =
  | 'TEAM_CREATED'
  | 'TEAM_UPDATED'
  | 'TEAM_DEACTIVATED'
  | 'TEAM_REACTIVATED'
  | 'MEMBER_ADDED'
  | 'MEMBER_REMOVED'
  | 'PRIMARY_SET'
  | 'PRIMARY_CLEARED'
  | 'LEAD_APPOINTED'
  | 'LEAD_CHANGED'
  | 'LEAD_CLEARED';

export interface EmployeePrimaryTeamSummary {
  id: string;
  name: string;
}

export interface EmployeeTeamMembershipItem {
  membershipId: string;
  teamId: string;
  teamName: string;
  teamDescription?: string | null;
  teamStatus: TeamStatus;
  isPrimary: boolean;
  isTeamLead: boolean;
  joinedAt: string;
  addedBy?: { id: string; fullName: string } | null;
  leadEmployee?: { id: string; fullName: string } | null;
  activeMemberCount?: number;
}

export interface OrganizationTeamListItem {
  id: string;
  name: string;
  description: string | null;
  status: TeamStatus;
  leadEmployeeId: string | null;
  createdById: string;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  activeMemberCount: number;
  leadEmployee: {
    id: string;
    fullName: string;
    email: string;
    jobTitle?: string | null;
    isActive: boolean;
  } | null;
  createdBy: { id: string; fullName: string };
}

export interface TeamMemberItem {
  membershipId: string;
  employeeId: string;
  isPrimary: boolean;
  isActive: boolean;
  isTeamLead: boolean;
  joinedAt: string;
  removedAt?: string | null;
  employee: {
    id: string;
    fullName: string;
    email: string;
    jobTitle?: string | null;
    isActive: boolean;
  };
  addedBy: { id: string; fullName: string };
  removedBy?: { id: string; fullName: string } | null;
  availability?: {
    workStatus: AvailabilityStatus;
    connectionStatus: ConnectionPresenceStatus;
    lastSeenAt: string | null;
    statusUpdatedAt: string | null;
    sessionStartedAt: string | null;
    lastHeartbeatAt: string | null;
    activeBreak: ActiveBreakRecord | null;
  };
}

export interface TeamMembershipEventItem {
  id: string;
  eventType: TeamMembershipEventType;
  previousValue?: string | null;
  newValue?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; fullName: string };
  employee?: { id: string; fullName: string; email?: string } | null;
  team?: { id: string; name: string } | null;
  membership?: {
    id: string;
    joinedAt: string;
    removedAt?: string | null;
    isActive: boolean;
    isPrimary: boolean;
  } | null;
}

export interface TeamDetailResponse {
  team: {
    id: string;
    name: string;
    description: string | null;
    status: TeamStatus;
    leadEmployeeId: string | null;
    leadEmployee: {
      id: string;
      fullName: string;
      email: string;
      jobTitle?: string | null;
      isActive: boolean;
    } | null;
    createdBy: { id: string; fullName: string };
    deactivatedBy?: { id: string; fullName: string } | null;
    deactivatedAt?: string | null;
    createdAt: string;
    updatedAt: string;
    activeMemberCount: number;
    historicalMemberCount: number;
  };
  members: TeamMemberItem[];
  recentHistory: TeamMembershipEventItem[];
}

export interface EmployeeTeamHistoryStint {
  id: string;
  teamId: string;
  isPrimary: boolean;
  isActive: boolean;
  isTeamLead: boolean;
  joinedAt: string;
  removedAt?: string | null;
  team: {
    id: string;
    name: string;
    status: TeamStatus;
    leadEmployeeId: string | null;
  };
  addedBy: { id: string; fullName: string };
  removedBy?: { id: string; fullName: string } | null;
  availability?: {
    workStatus: AvailabilityStatus;
    connectionStatus: ConnectionPresenceStatus;
    lastSeenAt: string | null;
    statusUpdatedAt: string | null;
    sessionStartedAt: string | null;
    lastHeartbeatAt: string | null;
    activeBreak: ActiveBreakRecord | null;
  };
}

export interface EmployeeRecord {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  jobTitle: string;
  isActive: boolean;
  joinedAtLabel: string;
  createdAt?: string;
  teamsCount?: number;
  primaryTeam?: EmployeePrimaryTeamSummary | null;
  isTeamLead?: boolean;
  teams?: Array<
    EmployeeTeamMembershipItem & {
      id?: string;
      name?: string;
    }
  >;
  availability?: UserProfile['availability'];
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

export type AssignmentTargetType =
  | 'INDIVIDUAL_EMPLOYEE'
  | 'MULTIPLE_EMPLOYEES'
  | 'ENTIRE_TEAM';

export type TaskExecutionMode = 'SINGLE' | 'COLLABORATIVE' | 'INDIVIDUAL';

export interface TeamMembershipSnapshotRecord {
  id: string;
  employeeId: string;
  teamId?: string | null;
  teamNameAtAssignment?: string | null;
  membershipId?: string | null;
  taskId?: string | null;
  taskRole: AssignmentRole;
  wasTeamLeadAtAssignment: boolean;
  isActiveParticipant: boolean;
  removedFromTaskAt?: string | null;
  removedFromTaskBy?: { id: string; fullName: string } | null;
  capturedAt: string;
  employee?: {
    id: string;
    fullName: string;
    email?: string;
    jobTitle?: string | null;
    isActive?: boolean;
  };
  task?: {
    id: string;
    title: string;
    status: TaskStatus;
    progressPercent?: number | null;
    submissionDeadline: string;
    isOverdue?: boolean;
  } | null;
}

export interface TaskAssignmentGroupSummary {
  id: string;
  targetType: AssignmentTargetType;
  executionMode: TaskExecutionMode;
  sourceTeamId?: string | null;
  sourceTeamName?: string | null;
  title: string;
  description?: string;
  priority: TaskPriority;
  startDate?: string;
  submissionDeadline: string;
  statusSnapshotAt: string;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  taskLeadId?: string | null;
  taskLead?: { id: string; fullName: string; jobTitle?: string | null } | null;
  conversation?: { id: string } | null;
  conversationId?: string | null;
  snapshotCount?: number;
  tasksCount?: number;
  createdAt?: string;
  statusRollup?: {
    approved: number;
    submitted: number;
    inProgress: number;
    notStarted: number;
    rejected: number;
    cancelled: number;
    overdue: number;
  };
}

export interface AdminAssignmentGroupDetailResponse {
  assignmentGroup: TaskAssignmentGroupSummary & {
    currentTeam?: { id: string; name: string; status: TeamStatus } | null;
    createdBy?: { id: string; fullName: string; email?: string };
  };
  snapshots: TeamMembershipSnapshotRecord[];
  tasks: Array<{
    id: string;
    title: string;
    status: TaskStatus;
    priority: TaskPriority;
    submissionDeadline: string;
    progressPercent?: number | null;
    isOverdue: boolean;
    assignee: { id: string; fullName: string; email: string; jobTitle?: string | null };
    submissions?: Array<{
      id: string;
      version: number;
      decision: SubmissionDecision;
      submittedAt: string;
      isLateSubmission: boolean;
    }>;
  }>;
}

export interface EmployeeAssignmentGroupDetailResponse {
  assignmentGroup: TaskAssignmentGroupSummary;
  participants: Array<{
    id: string;
    employeeId: string;
    taskId?: string | null;
    taskRole: AssignmentRole;
    wasTeamLeadAtAssignment: boolean;
    employee: { id: string; fullName: string; jobTitle?: string | null };
  }>;
  myTask: {
    id: string;
    title: string;
    status: TaskStatus;
    progressPercent?: number | null;
    submissionDeadline: string;
  } | null;
}

export interface AdminTeamAnalyticsResponse {
  domain: 'ORGANIZATION_TEAM_ANALYTICS_ONLY';
  period: { preset: string; label: string; from: string; to: string };
  summary: {
    totalActiveTeams: number;
    totalTeamMembers: number;
    totalActiveTeamMemberships: number;
    teamTasksAssigned: number;
    collaborativeTaskCount: number;
    individualTaskInstanceCount: number;
    individualBatchCount: number;
    approvedCount: number;
    inProgressCount: number;
    pendingCount: number;
    overdueCount: number;
    onTimeCompletionRate: number | null;
    avgCompletionDurationHours: number | null;
    avgReviewTurnaroundHours: number | null;
  };
  teams: Array<{
    teamId: string;
    teamName: string;
    isTeamActive: boolean;
    currentActiveMembers: number;
    leadName: string | null;
    teamTasksAssigned: number;
    collaborativeTaskCount: number;
    individualTaskInstanceCount: number;
    individualBatchCount: number;
    approvedCount: number;
    inProgressCount: number;
    pendingCount: number;
    overdueCount: number;
    onTimeCompletionRate: number | null;
  }>;
  employeeWorkload: Array<{
    employeeId: string;
    fullName: string;
    jobTitle: string | null;
    collaborativeParticipations: number;
    individualInstances: number;
    approvedCount: number;
    overdueCount: number;
  }>;
}

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  instructions?: string;
  status: TaskStatus;
  priority: TaskPriority;
  executionMode?: TaskExecutionMode;
  sourceTeamId?: string | null;
  sourceTeamName?: string | null;
  assignmentGroupId?: string | null;
  assignmentGroup?: TaskAssignmentGroupSummary | null;
  snapshots?: TeamMembershipSnapshotRecord[];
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
  recipientRole?: UserRole;
  recipientId?: string;
  taskId?: string | null;
  meetingId?: string | null;
  teamId?: string | null;
  assignmentGroupId?: string | null;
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
    | 'BUZZER_CALL'
    | 'MEETING_SCHEDULED'
    | 'MEETING_RESCHEDULED'
    | 'MEETING_CANCELLED'
    | 'MEETING_REMINDER'
    | 'MEETING_INVITATION_UPDATED'
    | 'MEETING_PARTICIPANT_REMOVED'
    | 'MEETING_SUBMISSION_OPENED'
    | 'MEETING_SUBMISSION_REMINDER'
    | 'MEETING_SUBMISSION_CLOSED'
    | 'MEETING_SUBMISSION_REOPENED'
    | 'MEETING_REPORT_READY'
    | 'TEAM_MEMBER_ADDED'
    | 'TEAM_MEMBER_REMOVED'
    | 'TEAM_LEAD_APPOINTED'
    | 'TEAM_LEAD_CHANGED'
    | 'TEAM_STATUS_CHANGED'
    | string;
  title: string;
  body: string;
  timestampLabel: string;
  group: 'Today' | 'Yesterday' | 'Earlier';
  isRead: boolean;
  metadata?: Record<string, unknown> | null;
  createdAt?: string;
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
  teams?: Array<{
    id: string;
    name: string;
    isPrimary: boolean;
    isTeamLead: boolean;
  }>;
  availability?: {
    workStatus: AvailabilityStatus;
    connectionStatus: ConnectionPresenceStatus;
    lastSeenAt: string | null;
    statusUpdatedAt: string | null;
    sessionStartedAt: string | null;
    lastHeartbeatAt: string | null;
    activeBreak: ActiveBreakRecord | null;
  };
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
export type ConnectionPresenceStatus = 'ONLINE' | 'OFFLINE' | 'CONNECTION_LOST';
export type BreakType = 'LUNCH' | 'TEA_BREAK' | 'PERSONAL' | 'OTHER';
export type BreakSessionStatus = 'ACTIVE' | 'COMPLETED';
export type AvailabilityEventType =
  | 'AVAILABILITY_INITIALIZED'
  | 'MARKED_AVAILABLE'
  | 'BREAK_STARTED'
  | 'BREAK_ENDED'
  | 'WENT_ONLINE'
  | 'WENT_OFFLINE'
  | 'CONNECTION_LOST'
  | 'SESSION_EXPIRED';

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
  sessionStartedAt?: string | null;
  lastHeartbeatAt?: string | null;
  recordedOnlineSeconds?: number;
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
  sessionStartedAt?: string | null;
  lastHeartbeatAt?: string | null;
  recordedOnlineSeconds?: number;
  teams?: Array<{
    id: string;
    name: string;
    isPrimary: boolean;
    isTeamLead: boolean;
  }>;
  activeBreak: ActiveBreakRecord | null;
}

export interface AdminAvailabilitySummary {
  totalEmployees: number;
  availableCount: number;
  onBreakCount: number;
  unconfirmedCount: number;
  onlineCount: number;
  connectionLostCount?: number;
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
  sessionStartedAt?: string | null;
  lastHeartbeatAt?: string | null;
  activeBreak: ActiveBreakRecord | null;
  completedBreak?: CompletedBreakRecord | null;
}

// ============================================================================
// Meetings Management, Scheduling & Calendar Foundation (Prompt 1)
// ============================================================================

export type MeetingStatus = 'DRAFT' | 'SCHEDULED' | 'CANCELLED' | 'COMPLETED';
export type MeetingSubmissionStatus = 'NOT_OPEN' | 'OPEN' | 'CLOSED';
export type MeetingSubmissionType = 'AGENDA' | 'SUGGESTION' | 'DISCUSSION_POINT';
export type MeetingSubmissionReviewStatus =
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'SHORTLISTED'
  | 'NOT_SELECTED';
export type MeetingParticipantStatus = 'INVITED';

export interface MeetingUserSummary {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string | null;
  isActive: boolean;
}

export interface MeetingParticipantItem {
  id: string;
  employeeId: string;
  status: MeetingParticipantStatus;
  notifiedAt?: string | null;
  addedAt: string;
  employee: {
    id: string;
    fullName: string;
    email?: string;
    jobTitle: string | null;
    isActive: boolean;
  };
}

export interface MeetingSubmissionSummary {
  totalInvited: number;
  submittedEmployees: number;
  notSubmittedEmployees: number;
  totalSubmissions: number;
  agendaCount: number;
  suggestionCount: number;
  discussionPointCount: number;
}

export interface MeetingAttachmentRef {
  url: string;
  label?: string | null;
  domain?: string;
}

export interface MeetingSubmissionReviewHistoryItem {
  id: string;
  previousStatus: MeetingSubmissionReviewStatus;
  newStatus: MeetingSubmissionReviewStatus;
  remarks: string | null;
  reviewedBy: {
    id: string;
    fullName: string;
  };
  createdAt: string;
}

export interface MeetingSubmissionItem {
  id: string;
  meetingId: string;
  employeeId: string;
  employee: {
    id: string;
    fullName: string;
    jobTitle: string | null;
    employeeCode?: string;
    isActive: boolean;
    departments: Array<{
      id: string;
      name: string;
      isPrimary: boolean;
    }>;
  };
  submissionType: MeetingSubmissionType;
  title: string;
  description: string;
  category: string | null;
  attachments: MeetingAttachmentRef[];
  reviewStatus: MeetingSubmissionReviewStatus;
  reviewRemarks: string | null;
  reviewedBy: {
    id: string;
    fullName: string;
  } | null;
  reviewedAt: string | null;
  submittedAt: string;
  createdAt: string;
  updatedAt: string;
  reviewHistory?: MeetingSubmissionReviewHistoryItem[];
}

export interface MeetingItem {
  id: string;
  organizationId: string;
  title: string;
  description: string | null;
  objective?: string | null;
  departmentId?: string | null;
  department?: {
    id: string;
    name: string;
    status: string;
  } | null;
  startAt: string;
  endAt: string;
  submissionOpensAt?: string | null;
  submissionClosesAt?: string | null;
  timeZone: string;
  dateKey: string;
  location: string | null;
  externalUrl: string | null;
  meetingLink?: string | null;
  status: MeetingStatus;
  meetingStatus?: MeetingStatus;
  submissionStatus?: MeetingSubmissionStatus;
  scheduleVersion?: number;
  isInProgress: boolean;
  isPast: boolean;
  organizerId?: string;
  organizer?: MeetingUserSummary;
  createdById: string;
  createdBy: MeetingUserSummary;
  publishedAt?: string | null;
  publishedBy?: MeetingUserSummary | null;
  closedAt?: string | null;
  closedBy?: MeetingUserSummary | null;
  closureReason?: string | null;
  reportGeneratedAt?: string | null;
  cancelledAt: string | null;
  cancelledBy: MeetingUserSummary | null;
  cancellationReason: string | null;
  completedAt: string | null;
  completedBy: MeetingUserSummary | null;
  submissionCount?: number;
  mySubmissionCount?: number;
  participantCount: number;
  participants: MeetingParticipantItem[];
  createdAt: string;
  updatedAt: string;
}

export interface MeetingReportParticipantProfile {
  employeeId: string;
  fullName: string;
  jobTitle: string | null;
  employeeCode: string;
  isActive: boolean;
  departments: Array<{
    id: string;
    name: string;
    isPrimary: boolean;
  }>;
}

export interface MeetingConsolidatedReport {
  meeting: {
    id: string;
    title: string;
    objective: string | null;
    description: string | null;
    department: { id: string; name: string } | null;
    location: string | null;
    externalUrl: string | null;
    meetingLink: string | null;
    startAt: string;
    endAt: string;
    submissionOpensAt: string | null;
    submissionClosesAt: string | null;
    timeZone: string;
    status: MeetingStatus;
    submissionStatus: MeetingSubmissionStatus;
    publishedAt: string | null;
    closedAt: string | null;
    closedBy: { id: string; fullName: string } | null;
    closureReason: string | null;
    reportGeneratedAt: string | null;
    organizer: MeetingUserSummary;
  };
  summary: {
    totalInvitedParticipants: number;
    employeesSubmittedCount: number;
    employeesNotSubmittedCount: number;
    totalSubmissions: number;
    countsByType: {
      AGENDA: number;
      SUGGESTION: number;
      DISCUSSION_POINT: number;
    };
    countsByReviewStatus: {
      SUBMITTED: number;
      UNDER_REVIEW: number;
      SHORTLISTED: number;
      NOT_SELECTED: number;
    };
    submittedEmployees: MeetingReportParticipantProfile[];
    notSubmittedEmployees: MeetingReportParticipantProfile[];
  };
  submissions: MeetingSubmissionItem[];
}

export interface MeetingDayMarker {
  dateKey: string;
  total: number;
  scheduled: number;
  completed: number;
  cancelled: number;
}

export interface MeetingCalendarResponse {
  mode: 'month' | 'week';
  year: number;
  month: number;
  fromDateKey: string;
  toDateKey: string;
  todayDateKey: string;
  selectedDateKey: string;
  timeZone: string;
  dayMarkers: Record<string, MeetingDayMarker>;
  selectedDateMeetings: MeetingItem[];
  meetings: MeetingItem[];
}

export interface MeetingParticipantConflict {
  employeeId: string;
  fullName: string;
  jobTitle: string | null;
  email: string;
  conflicts: Array<{
    meetingId: string;
    title: string;
    startAt: string;
    endAt: string;
    timeZone: string;
    location: string | null;
  }>;
}

export interface MeetingConflictCheckResult {
  hasConflicts: boolean;
  conflictCount: number;
  checkedParticipantCount: number;
  resolvedParticipantIds: string[];
  conflictingEmployees: MeetingParticipantConflict[];
}

export type VoiceNoteUploadStatus =
  | 'PENDING_UPLOAD'
  | 'UPLOADING'
  | 'UPLOADED'
  | 'FAILED'
  | 'DELETED';

export type VoiceRecorderLifecycleState =
  | 'IDLE'
  | 'RECORDING'
  | 'PAUSED'
  | 'FINALIZING'
  | 'SAVED'
  | 'UPLOADING'
  | 'UPLOAD_FAILED';

export interface VoiceNoteMarkerItem {
  id: string;
  voiceNoteId: string;
  positionMs: number;
  label: string;
  createdAt: string;
  updatedAt: string;
}

export type VoiceNoteSharingStatus = 'PRIVATE' | 'SHARED' | 'REVOKED';
export type VoiceNoteLinkFilter =
  | 'ALL'
  | 'LINKED'
  | 'UNLINKED'
  | 'PRIVATE'
  | 'SHARED';

export interface VoiceNoteTaskLinkItem {
  id: string;
  voiceNoteId: string;
  taskId: string;
  taskTitle: string;
  taskStatus: TaskStatus;
  taskPriority: TaskPriority;
  executionMode: TaskExecutionMode;
  sourceTeamName: string | null;
  contextNote: string | null;
  sharingStatus: VoiceNoteSharingStatus;
  linkedAt: string;
  sharedAt: string | null;
}

export interface VoiceNoteLinkableTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  executionMode: TaskExecutionMode;
  sourceTeamName: string | null;
  submissionDeadline: string;
  alreadyLinked: boolean;
}

export interface VoiceNoteAuditEventItem {
  id: string;
  voiceNoteId: string;
  taskId: string | null;
  taskTitle: string | null;
  actorId: string;
  actorName: string;
  action: 'LINKED' | 'UNLINKED' | 'CONTEXT_UPDATED' | 'SHARED' | 'REVOKED';
  previousStatus: VoiceNoteSharingStatus | null;
  nextStatus: VoiceNoteSharingStatus | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface TaskVoiceNoteItem {
  linkId: string;
  taskId: string;
  contextNote: string | null;
  sharingStatus: VoiceNoteSharingStatus;
  linkedAt: string;
  sharedAt: string | null;
  voiceNote: {
    id: string;
    title: string;
    ownerId: string;
    ownerName: string;
    isOwner: boolean;
    durationMs: number;
    recordingStartedAt: string;
    uploadStatus: VoiceNoteUploadStatus;
    markerCount: number;
    markers: VoiceNoteMarkerItem[];
  };
}

export interface VoiceNoteItem {
  id: string;
  ownerId: string;
  ownerName?: string | null;
  isOwner?: boolean;
  title: string;
  mimeType: string;
  originalFilename: string | null;
  fileSizeBytes: number;
  checksumSha256: string | null;
  durationMs: number;
  recordingStartedAt: string;
  recordingEndedAt: string | null;
  uploadStatus: VoiceNoteUploadStatus;
  uploadError: string | null;
  linkedTaskId: string | null;
  linkedTaskCount?: number;
  sharedTaskCount?: number;
  linkedTasks?: VoiceNoteTaskLinkItem[];
  markerCount: number;
  markers: VoiceNoteMarkerItem[];
  createdAt: string;
  updatedAt: string;
}

export interface VoiceUploadDescriptor {
  uploadToken: string;
  expiresAt: string;
  uploadUrl: string;
  completeUrl: string;
  maxFileBytes: number;
}

export interface VoicePlaybackDescriptor {
  playbackUrl: string;
  expiresAt: string;
  mimeType: string;
  fileSizeBytes: number;
  durationMs: number;
}

export interface LocalVoiceDraft {
  localId: string;
  ownerId: string | null;
  clientRequestId: string;
  serverId?: string;
  title: string;
  filePath: string;
  mimeType: string;
  durationMs: number;
  fileSizeBytes?: number;
  recordingStartedAt: string;
  recordingEndedAt?: string;
  status: VoiceRecorderLifecycleState;
  uploadError?: string | null;
  markers: Array<{
    localMarkerId: string;
    positionMs: number;
    label: string;
    createdAt: string;
  }>;
  updatedAt: string;
}

export * from '../features/chat/types/chatTypes';
