export const queryKeys = {
  adminDashboard: ['admin', 'dashboard'] as const,
  adminEmployees: (params?: Record<string, unknown>) =>
    ['admin', 'employees', params ?? {}] as const,
  adminEmployeeDetail: (id: string) => ['admin', 'employees', id] as const,
  adminEmployeePerformance: (id: string) =>
    ['admin', 'employees', id, 'performance'] as const,
  adminEmployeeTeams: (id: string) =>
    ['admin', 'employees', id, 'teams'] as const,
  adminEmployeeTeamHistory: (id: string, page?: number) =>
    ['admin', 'employees', id, 'team-history', page ?? 1] as const,
  adminTeams: (params?: Record<string, unknown>) =>
    ['admin', 'teams', params ?? {}] as const,
  adminTeamDetail: (teamId: string) =>
    ['admin', 'teams', 'detail', teamId] as const,
  adminTeamMembers: (teamId: string, includeInactive?: boolean) =>
    ['admin', 'teams', 'members', teamId, Boolean(includeInactive)] as const,
  adminTeamHistory: (teamId: string, page?: number) =>
    ['admin', 'teams', 'history', teamId, page ?? 1] as const,
  employeeMyTeams: ['employee', 'teams'] as const,
  adminTasks: (params?: Record<string, unknown>) =>
    ['admin', 'tasks', params ?? {}] as const,
  adminTaskDetail: (id: string) => ['admin', 'tasks', id] as const,
  adminActivity: (page?: number) => ['admin', 'activity', page ?? 1] as const,

  employeeDashboard: ['employee', 'dashboard'] as const,
  employeeTasks: (params?: Record<string, unknown>) =>
    ['employee', 'tasks', params ?? {}] as const,
  employeeTaskDetail: (id: string) => ['employee', 'tasks', id] as const,
  employeeSubmissions: (page?: number) =>
    ['employee', 'submissions', page ?? 1] as const,

  notifications: (page?: number) => ['notifications', page ?? 1] as const,
  notificationPreferences: ['notifications', 'preferences'] as const,

  buzzerSent: (params?: Record<string, unknown>) =>
    ['buzzer', 'sent', params ?? {}] as const,
  buzzerReceived: (params?: Record<string, unknown>) =>
    ['buzzer', 'received', params ?? {}] as const,
  buzzerDetail: (id: string) => ['buzzer', 'detail', id] as const,

  personalSummary: ['personal', 'summary'] as const,
  personalTasks: (params?: Record<string, unknown>) =>
    ['personal', 'tasks', params ?? {}] as const,
  personalTaskDetail: (id: string) => ['personal', 'tasks', 'detail', id] as const,
  personalCategories: ['personal', 'categories'] as const,
  personalOccurrences: (params?: Record<string, unknown>) =>
    ['personal', 'occurrences', params ?? {}] as const,
  personalOccurrenceDetail: (id: string) =>
    ['personal', 'occurrences', 'detail', id] as const,
  personalUpcomingReminders: ['personal', 'reminders', 'upcoming'] as const,

  // Phase 3 Analytics
  personalAnalyticsSummary: (params?: Record<string, unknown>) =>
    ['personal', 'analytics', 'summary', params ?? {}] as const,
  personalTrends: (params?: Record<string, unknown>) =>
    ['personal', 'analytics', 'trends', params ?? {}] as const,
  personalStatusDist: (params?: Record<string, unknown>) =>
    ['personal', 'analytics', 'status', params ?? {}] as const,
  personalCategoryBreakdown: (params?: Record<string, unknown>) =>
    ['personal', 'analytics', 'categories', params ?? {}] as const,
  personalPriorityBreakdown: (params?: Record<string, unknown>) =>
    ['personal', 'analytics', 'priorities', params ?? {}] as const,
  personalRecurrenceConsistency: (params?: Record<string, unknown>) =>
    ['personal', 'analytics', 'recurrence', params ?? {}] as const,
  personalHeatmap: (year?: number, month?: number) =>
    ['personal', 'analytics', 'heatmap', year ?? 0, month ?? 0] as const,
  personalMonthlyReport: (year?: number, month?: number) =>
    ['personal', 'analytics', 'monthly', year ?? 0, month ?? 0] as const,

  employeeOrgAnalytics: (params?: Record<string, unknown>) =>
    ['employee', 'org-analytics', params ?? {}] as const,

  adminOrgSummary: (params?: Record<string, unknown>) =>
    ['admin', 'analytics', 'summary', params ?? {}] as const,
  adminOrgTrends: (params?: Record<string, unknown>) =>
    ['admin', 'analytics', 'trends', params ?? {}] as const,
  adminOrgStatusDist: (params?: Record<string, unknown>) =>
    ['admin', 'analytics', 'status', params ?? {}] as const,
  adminOrgEmpPerf: (params?: Record<string, unknown>) =>
    ['admin', 'analytics', 'emp-perf', params ?? {}] as const,
  adminOrgWorkload: (params?: Record<string, unknown>) =>
    ['admin', 'analytics', 'workload', params ?? {}] as const,
  adminOrgMonthlyReport: (year?: number, month?: number) =>
    ['admin', 'analytics', 'monthly', year ?? 0, month ?? 0] as const,

  // Employee Availability & Break Management
  myAvailability: ['availability', 'me'] as const,
  myBreakHistory: (params?: Record<string, unknown>) =>
    ['availability', 'me', 'history', params ?? {}] as const,
  adminAvailability: (params?: Record<string, unknown>) =>
    ['admin', 'availability', params ?? {}] as const,
  adminEmployeeAvailability: (
    employeeId: string,
    params?: Record<string, unknown>,
  ) => ['admin', 'availability', 'detail', employeeId, params ?? {}] as const,

  // Phase 1, 2 & 3 Chat Foundation
  chatRoot: ['chat'] as const,
  chatUnreadSummary: ['chat', 'unread-summary'] as const,
  chatContacts: ['chat', 'contacts'] as const,
  chatConversationsRoot: ['chat', 'conversations'] as const,
  chatSearch: (params?: Record<string, unknown>) =>
    ['chat', 'search', params ?? {}] as const,
  chatConversations: (params?: Record<string, unknown>) =>
    ['chat', 'conversations', params ?? {}] as const,
  chatConversationDetail: (conversationId: string) =>
    ['chat', 'conversation', conversationId] as const,
  chatConversationMessagesRoot: (conversationId: string) =>
    ['chat', 'messages', conversationId] as const,
  chatConversationMessages: (
    conversationId: string,
    params?: Record<string, unknown>,
  ) => ['chat', 'messages', conversationId, params ?? {}] as const,
  taskConversation: (taskId: string) =>
    ['chat', 'task-conversation', taskId] as const,
  batchConversation: (groupId: string) =>
    ['chat', 'batch-conversation', groupId] as const,
  adminAssignmentGroups: (params?: Record<string, unknown>) =>
    ['admin', 'assignment-groups', params ?? {}] as const,
  adminAssignmentGroupDetail: (groupId: string) =>
    ['admin', 'assignment-groups', 'detail', groupId] as const,
  employeeAssignmentGroupDetail: (groupId: string) =>
    ['employee', 'assignment-groups', 'detail', groupId] as const,
  adminTeamAnalytics: (params?: Record<string, unknown>) =>
    ['admin', 'analytics', 'teams', params ?? {}] as const,

  // Meetings Management (Prompt 1 & 2)
  meetingsRoot: ['meetings'] as const,
  adminMeetings: (params?: Record<string, unknown>) =>
    ['meetings', 'admin', 'list', params ?? {}] as const,
  employeeMeetings: (params?: Record<string, unknown>) =>
    ['meetings', 'employee', 'list', params ?? {}] as const,
  myMeetings: (params?: Record<string, unknown>) =>
    ['meetings', 'my', 'list', params ?? {}] as const,
  myMeetingDetail: (meetingId: string) =>
    ['meetings', 'my', 'detail', meetingId] as const,
  myMeetingSubmissions: (meetingId: string) =>
    ['meetings', 'my', 'submissions', meetingId] as const,
  adminMeetingSubmissions: (meetingId: string, params?: Record<string, unknown>) =>
    ['meetings', 'admin', 'submissions', meetingId, params ?? {}] as const,
  adminMeetingReport: (meetingId: string, params?: Record<string, unknown>) =>
    ['meetings', 'admin', 'report', meetingId, params ?? {}] as const,
  meetingCalendar: (params?: Record<string, unknown>) =>
    ['meetings', 'calendar', params ?? {}] as const,
  meetingDetail: (meetingId: string) =>
    ['meetings', 'detail', meetingId] as const,

  // Voice Notes (Prompt 1 & 2)
  voiceNotesRoot: ['voiceNotes'] as const,
  voiceNotes: (params?: Record<string, unknown>) =>
    ['voiceNotes', 'list', params ?? {}] as const,
  voiceNoteDetail: (voiceNoteId: string) =>
    ['voiceNotes', 'detail', voiceNoteId] as const,
  voiceNoteLinkableTasks: (voiceNoteId: string, search?: string) =>
    ['voiceNotes', 'linkable-tasks', voiceNoteId, search ?? ''] as const,
  voiceNoteTaskLinks: (voiceNoteId: string) =>
    ['voiceNotes', 'task-links', voiceNoteId] as const,
  taskVoiceNotes: (taskId: string) =>
    ['voiceNotes', 'by-task', taskId] as const,
};
