import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AdminAvailabilityParams,
  BreakHistoryParams,
  fetchAdminAvailabilityList,
  fetchAdminEmployeeAvailabilityDetail,
  fetchMyAvailability,
  fetchMyBreakHistory,
  goOffline,
  goOnline,
  markMyAvailabilityAvailable,
  returnFromBreak,
  startMyBreak,
  StartBreakPayload,
} from './availabilityService';
import {
  cancelAdminMeeting,
  checkAdminMeetingConflicts,
  CheckMeetingConflictsPayload,
  closeMeetingSubmissionsEarly,
  completeAdminMeeting,
  createAdminMeeting,
  createDraftMeeting,
  CreateMeetingPayload,
  createMyMeetingSubmission,
  CreateMeetingSubmissionPayload,
  deleteMyMeetingSubmission,
  exportAdminMeetingReportCsv,
  getAdminMeetingReport,
  getMeetingCalendar,
  getMeetingDetails,
  getMyMeetingDetails,
  listAdminMeetings,
  listAdminMeetingSubmissions,
  listEmployeeMeetings,
  ListMeetingSubmissionsParams,
  ListMeetingsParams,
  listMyMeetings,
  ListMyMeetingsParams,
  listMyMeetingSubmissions,
  MeetingCalendarParams,
  MeetingReportParams,
  publishAdminMeeting,
  reopenMeetingSubmissions,
  reviewMeetingSubmission,
  ReviewMeetingSubmissionPayload,
  updateAdminMeeting,
  updateAdminMeetingParticipants,
  UpdateMeetingPayload,
  updateMyMeetingSubmission,
  UpdateMeetingSubmissionPayload,
} from './meetingsService';
import {
  addVoiceNoteMarker,
  deleteVoiceNote,
  deleteVoiceNoteMarker,
  getVoiceNoteDetails,
  getVoiceNoteTaskLinks,
  linkVoiceNoteToTask,
  listLinkableTasks,
  listTaskVoiceNotes,
  listVoiceNotes,
  ListVoiceNotesParams,
  unlinkVoiceNoteFromTask,
  updateVoiceNoteMarker,
  updateVoiceNoteTaskContext,
  updateVoiceNoteTaskSharing,
  updateVoiceNoteTitle,
} from './voiceNotesService';
import { uploadVoiceDraftWithRetry } from '../features/voiceNotes/engine/VoiceAudioEngine';
import { LocalVoiceDraft } from '../types/domain';
import {
  acknowledgeBuzzerCall,
  cancelBuzzerCall,
  createBuzzerCall,
  CreateBuzzerCallInput,
  getBuzzerCallById,
  listReceivedBuzzerCalls,
  ListBuzzerCallsParams,
  listSentBuzzerCalls,
} from './buzzerService';
import {
  activateEmployee,
  createEmployee,
  CreateEmployeeInput,
  deactivateEmployee,
  getEmployeeDetails,
  getEmployeePerformance,
  listEmployees,
  ListEmployeesParams,
  updateEmployee,
  UpdateEmployeeInput,
} from './employeesService';
import {
  addAdminTeamMembers,
  assignAdminTeamLead,
  createAdminTeam,
  CreateTeamPayload,
  getAdminEmployeeTeamHistory,
  getAdminEmployeeTeams,
  getAdminTeamDetails,
  getAdminTeamHistory,
  getEmployeeMyTeams,
  listAdminTeamMembers,
  listAdminTeams,
  ListTeamsParams,
  removeAdminTeamMember,
  setAdminEmployeePrimaryTeam,
  updateAdminTeam,
  UpdateTeamPayload,
  updateAdminTeamStatus,
} from './teamsService';
import {
  getNotificationPreferences,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NotificationPreferences,
  updateNotificationPreferences,
} from './notificationsService';
import {
  cancelPersonalTask,
  completePersonalOccurrence,
  completePersonalTask,
  createOccurrenceReminder,
  createPersonalCategory,
  CreatePersonalCategoryPayload,
  createPersonalRecurrence,
  createPersonalTask,
  CreatePersonalTaskPayload,
  CreateRecurrencePayload,
  deletePersonalCategory,
  deletePersonalRecurrence,
  deletePersonalReminder,
  deletePersonalTask,
  dismissPersonalReminder,
  getPersonalOccurrenceDetails,
  getPersonalRecurrence,
  getPersonalTaskDetails,
  getPersonalTasksSummary,
  listPersonalCategories,
  listPersonalOccurrences,
  ListOccurrencesParams,
  listPersonalTasks,
  ListPersonalTasksParams,
  pausePersonalRecurrence,
  reopenPersonalTask,
  reschedulePersonalOccurrence,
  RescheduleOccurrencePayload,
  resumePersonalRecurrence,
  skipPersonalOccurrence,
  snoozePersonalReminder,
  startPersonalTask,
  updatePersonalCategory,
  UpdatePersonalCategoryPayload,
  updatePersonalRecurrence,
  updatePersonalReminder,
  updatePersonalTask,
  UpdatePersonalTaskPayload,
  UpdateRecurrencePayload,
} from './personalTasksService';
import { reconcilePersonalReminderTriggers } from './personalReminderScheduler';
import {
  PersonalReminderOffsetType,
  PersonalTaskRecord,
  PersonalTaskStatus,
} from '../types/domain';
import {
  exportAdminOrgAnalyticsCsv,
  exportPersonalAnalyticsCsv,
  getAdminEmployeePerformanceAnalytics,
  getAdminOrgAnalyticsSummary,
  getAdminOrgMonthlyReport,
  getAdminOrgStatusDistribution,
  getAdminOrgTaskTrends,
  getAdminTeamAnalytics,
  getAdminWorkloadDistribution,
  getEmployeeOwnOrgAnalytics,
  getPersonalAnalyticsSummary,
  getPersonalCalendarHeatmap,
  getPersonalCategoryBreakdown,
  getPersonalMonthlyReport,
  getPersonalPriorityBreakdown,
  getPersonalRecurrenceConsistency,
  getPersonalStatusDistribution,
  getPersonalTrends,
  AnalyticsRangeParams,
} from './analyticsService';
import { queryKeys } from './queryKeys';
import { TaskPriority, TaskStatus } from '../types/domain';
import {
  approveTaskSubmission,
  cancelAssignmentGroup,
  cancelTask,
  changeTaskDeadline,
  createAdminTask,
  CreateTaskPayload,
  getAdminActivity,
  getAdminAssignmentGroupDetails,
  getAdminDashboard,
  getAdminTaskDetails,
  getEmployeeAssignmentGroupDetails,
  getEmployeeDashboard,
  getEmployeeTaskDetails,
  listAdminAssignmentGroups,
  listAdminTasks,
  listEmployeeSubmissions,
  listEmployeeTasks,
  ListTasksParams,
  manageTaskAssignments,
  ManageAssignmentsPayload,
  reassignTask,
  rejectTaskSubmission,
  removeAssignmentGroupParticipant,
  startEmployeeTask,
  submitEmployeeWork,
  SubmitWorkPayload,
  updateAdminTask,
  updateEmployeeProgress,
} from './tasksService';

// Admin Queries & Mutations
export function useAdminDashboard() {
  return useQuery({
    queryKey: queryKeys.adminDashboard,
    queryFn: getAdminDashboard,
  });
}

export function useAdminEmployees(params: ListEmployeesParams = {}) {
  return useQuery({
    queryKey: queryKeys.adminEmployees(params as Record<string, unknown>),
    queryFn: () => listEmployees(params),
  });
}

export function useAdminEmployeeDetail(employeeId: string) {
  return useQuery({
    queryKey: queryKeys.adminEmployeeDetail(employeeId),
    queryFn: () => getEmployeeDetails(employeeId),
    enabled: Boolean(employeeId),
  });
}

export function useAdminEmployeePerformance(employeeId: string) {
  return useQuery({
    queryKey: queryKeys.adminEmployeePerformance(employeeId),
    queryFn: () => getEmployeePerformance(employeeId),
    enabled: Boolean(employeeId),
  });
}

export function useCreateEmployeeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateEmployeeInput) => createEmployee(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'employees'] });
      qc.invalidateQueries({ queryKey: ['admin', 'teams'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminDashboard });
    },
  });
}

export function useUpdateEmployeeMutation(employeeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateEmployeeInput) => updateEmployee(employeeId, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'employees'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminEmployeeDetail(employeeId) });
    },
  });
}

export function useToggleEmployeeStatusMutation(employeeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (activate: boolean) =>
      activate ? activateEmployee(employeeId) : deactivateEmployee(employeeId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'employees'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminEmployeeDetail(employeeId) });
    },
  });
}

export function useAdminTasks(params: ListTasksParams = {}) {
  return useQuery({
    queryKey: queryKeys.adminTasks(params as Record<string, unknown>),
    queryFn: () => listAdminTasks(params),
  });
}

export function useAdminTaskDetail(taskId: string) {
  return useQuery({
    queryKey: queryKeys.adminTaskDetail(taskId),
    queryFn: () => getAdminTaskDetails(taskId),
    enabled: Boolean(taskId),
  });
}

export function useAdminActivity(page: number = 1) {
  return useQuery({
    queryKey: queryKeys.adminActivity(page),
    queryFn: () => getAdminActivity(page),
  });
}

export function useCreateTaskMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateTaskPayload) => createAdminTask(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminDashboard });
      qc.invalidateQueries({ queryKey: ['admin', 'activity'] });
      qc.invalidateQueries({ queryKey: ['admin', 'assignment-groups'] });
      qc.invalidateQueries({ queryKey: ['admin', 'analytics'] });
      qc.invalidateQueries({ queryKey: ['employee', 'tasks'] });
      qc.invalidateQueries({ queryKey: ['chat'] });
    },
  });
}

export function useUpdateTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<CreateTaskPayload>) => updateAdminTask(taskId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminTaskDetail(taskId) });
    },
  });
}

export function useChangeDeadlineMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (submissionDeadline: string) =>
      changeTaskDeadline(taskId, submissionDeadline),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminTaskDetail(taskId) });
    },
  });
}

export function useReassignTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (assigneeId: string) => reassignTask(taskId, assigneeId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminTaskDetail(taskId) });
    },
  });
}

export function useCancelTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason?: string) => cancelTask(taskId, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminTaskDetail(taskId) });
      qc.invalidateQueries({ queryKey: queryKeys.adminDashboard });
    },
  });
}

export function useManageAssignmentsMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: ManageAssignmentsPayload) =>
      manageTaskAssignments(taskId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminTaskDetail(taskId) });
    },
  });
}

export function useReviewSubmissionMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      decision: 'APPROVE' | 'REJECT';
      note?: string;
      assignmentId?: string;
      submissionId?: string;
    }): Promise<{ taskId: string; status: 'APPROVED' | 'REJECTED' }> =>
      input.decision === 'APPROVE'
        ? approveTaskSubmission(taskId, input.note, {
            assignmentId: input.assignmentId,
            submissionId: input.submissionId,
          })
        : rejectTaskSubmission(taskId, input.note ?? '', {
            assignmentId: input.assignmentId,
            submissionId: input.submissionId,
          }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminTaskDetail(taskId) });
      qc.invalidateQueries({ queryKey: queryKeys.adminDashboard });
    },
  });
}

// Employee Queries & Mutations
export function useEmployeeDashboard() {
  return useQuery({
    queryKey: queryKeys.employeeDashboard,
    queryFn: getEmployeeDashboard,
  });
}

export function useEmployeeTasks(params: ListTasksParams = {}) {
  return useQuery({
    queryKey: queryKeys.employeeTasks(params as Record<string, unknown>),
    queryFn: () => listEmployeeTasks(params),
  });
}

export function useEmployeeTaskDetail(taskId: string) {
  return useQuery({
    queryKey: queryKeys.employeeTaskDetail(taskId),
    queryFn: () => getEmployeeTaskDetails(taskId),
    enabled: Boolean(taskId),
  });
}

export function useEmployeeSubmissions(page: number = 1) {
  return useQuery({
    queryKey: queryKeys.employeeSubmissions(page),
    queryFn: () => listEmployeeSubmissions(page),
  });
}

export function useStartTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => startEmployeeTask(taskId),
    onSuccess: data => {
      qc.setQueryData(queryKeys.employeeTaskDetail(taskId), (prev: any) => {
        if (!prev) return prev;
        return {
          ...prev,
          status: 'IN_PROGRESS',
          myAssignment: prev.myAssignment
            ? {
                ...prev.myAssignment,
                status: 'IN_PROGRESS',
                startedAt:
                  (data as unknown as { startedAt?: string }).startedAt ??
                  new Date().toISOString(),
              }
            : prev.myAssignment,
        };
      });
      qc.invalidateQueries({ queryKey: ['employee', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.employeeTaskDetail(taskId) });
      qc.invalidateQueries({ queryKey: queryKeys.employeeDashboard });
    },
  });
}

export function useUpdateProgressMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { progressPercent: number; note?: string }) =>
      updateEmployeeProgress(taskId, input.progressPercent, input.note),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.employeeTaskDetail(taskId) });
    },
  });
}

export function useSubmitWorkMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: SubmitWorkPayload) => submitEmployeeWork(taskId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.employeeTaskDetail(taskId) });
      qc.invalidateQueries({ queryKey: queryKeys.employeeDashboard });
      qc.invalidateQueries({ queryKey: ['employee', 'submissions'] });
    },
  });
}

// Notifications & Preferences
export function useNotifications(page: number = 1) {
  return useQuery({
    queryKey: queryKeys.notifications(page),
    queryFn: () => listNotifications(page),
  });
}

export function useMarkNotificationReadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (notificationId: string) => markNotificationRead(notificationId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useMarkAllNotificationsReadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useNotificationPreferences() {
  return useQuery({
    queryKey: queryKeys.notificationPreferences,
    queryFn: getNotificationPreferences,
  });
}

export function useUpdateNotificationPreferencesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<NotificationPreferences>) =>
      updateNotificationPreferences(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.notificationPreferences });
    },
  });
}

// Office Buzzer Queries & Mutations (with bounded backoff polling while PENDING)
export function computeBuzzerPollingInterval(
  createdAtIso?: string,
  status?: string,
): number | false {
  if (status !== 'PENDING') {
    return false;
  }
  const ageMs = createdAtIso ? Math.max(0, Date.now() - new Date(createdAtIso).getTime()) : 0;
  if (ageMs < 30_000) return 3_000;
  if (ageMs < 90_000) return 5_000;
  return 10_000;
}

export function useSentBuzzerCalls(params: ListBuzzerCallsParams = {}) {
  return useQuery({
    queryKey: queryKeys.buzzerSent(params as Record<string, unknown>),
    queryFn: () => listSentBuzzerCalls(params),
    refetchInterval: query => {
      const calls = query.state.data?.buzzerCalls ?? [];
      const pending = calls.find(c => c.status === 'PENDING');
      if (!pending) return false;
      return computeBuzzerPollingInterval(pending.createdAt, pending.status);
    },
  });
}

export function useReceivedBuzzerCalls(
  params: ListBuzzerCallsParams = {},
  options: { enabled?: boolean; refetchInterval?: number | false } = {},
) {
  return useQuery({
    queryKey: queryKeys.buzzerReceived(params as Record<string, unknown>),
    queryFn: () => listReceivedBuzzerCalls(params),
    enabled: options.enabled ?? true,
    refetchInterval: options.refetchInterval ?? false,
  });
}

export function useBuzzerCallDetail(buzzerId: string) {
  return useQuery({
    queryKey: queryKeys.buzzerDetail(buzzerId),
    queryFn: () => getBuzzerCallById(buzzerId),
    enabled: Boolean(buzzerId),
    refetchInterval: query =>
      computeBuzzerPollingInterval(
        query.state.data?.createdAt,
        query.state.data?.status,
      ),
  });
}

export function useCreateBuzzerCallMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBuzzerCallInput) => createBuzzerCall(input),
    onSuccess: data => {
      qc.setQueryData(queryKeys.buzzerDetail(data.id), data);
      qc.invalidateQueries({ queryKey: ['buzzer', 'sent'] });
      qc.invalidateQueries({ queryKey: ['admin', 'activity'] });
    },
  });
}

export function useAcknowledgeBuzzerCallMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (buzzerId: string) => acknowledgeBuzzerCall(buzzerId),
    onSuccess: data => {
      qc.setQueryData(queryKeys.buzzerDetail(data.id), data);
      qc.invalidateQueries({ queryKey: ['buzzer', 'received'] });
      qc.invalidateQueries({ queryKey: ['buzzer', 'sent'] });
    },
  });
}

export function useCancelBuzzerCallMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (buzzerId: string) => cancelBuzzerCall(buzzerId),
    onSuccess: data => {
      qc.setQueryData(queryKeys.buzzerDetail(data.id), data);
      qc.invalidateQueries({ queryKey: ['buzzer', 'sent'] });
      qc.invalidateQueries({ queryKey: ['buzzer', 'received'] });
    },
  });
}

// Personal Productivity Queries & Mutations (Strictly user-private)
export function usePersonalSummary() {
  return useQuery({
    queryKey: queryKeys.personalSummary,
    queryFn: getPersonalTasksSummary,
  });
}

export function usePersonalTasks(params: ListPersonalTasksParams = {}) {
  return useQuery({
    queryKey: queryKeys.personalTasks(params as Record<string, unknown>),
    queryFn: () => listPersonalTasks(params),
  });
}

export function usePersonalTaskDetail(taskId: string) {
  return useQuery({
    queryKey: queryKeys.personalTaskDetail(taskId),
    queryFn: () => getPersonalTaskDetails(taskId),
    enabled: Boolean(taskId),
  });
}

export function usePersonalCategories() {
  return useQuery({
    queryKey: queryKeys.personalCategories,
    queryFn: listPersonalCategories,
  });
}

export function useCreatePersonalTaskMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreatePersonalTaskPayload) => createPersonalTask(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useUpdatePersonalTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdatePersonalTaskPayload) =>
      updatePersonalTask(taskId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useStartPersonalTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => startPersonalTask(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
    },
  });
}

export function useCompletePersonalTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => completePersonalTask(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useReopenPersonalTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => reopenPersonalTask(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
    },
  });
}

export function useTogglePersonalTaskCompletionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      taskId,
      complete,
    }: {
      taskId: string;
      complete: boolean;
    }) => (complete ? completePersonalTask(taskId) : reopenPersonalTask(taskId)),
    onMutate: async ({ taskId, complete }) => {
      await qc.cancelQueries({ queryKey: ['personal', 'tasks'] });
      const previousQueries = qc.getQueriesData<{
        tasks: PersonalTaskRecord[];
        meta?: { page: number; limit: number; total: number; hasMore: boolean };
      }>({
        queryKey: ['personal', 'tasks'],
      });
      const optimisticStatus: PersonalTaskStatus = complete
        ? 'COMPLETED'
        : 'NOT_STARTED';
      const optimisticCompletedAt = complete ? new Date().toISOString() : null;

      qc.setQueriesData<{
        tasks: PersonalTaskRecord[];
        meta?: { page: number; limit: number; total: number; hasMore: boolean };
      }>(
        { queryKey: ['personal', 'tasks'] },
        old => {
          if (!old || !Array.isArray(old.tasks)) {
            return old;
          }
          return {
            ...old,
            tasks: old.tasks.map(item =>
              item.id === taskId
                ? {
                    ...item,
                    status: optimisticStatus,
                    completedAt: optimisticCompletedAt,
                  }
                : item,
            ),
          };
        },
      );

      return { previousQueries };
    },
    onError: (_err, _vars, context) => {
      if (context?.previousQueries) {
        for (const [key, data] of context.previousQueries) {
          qc.setQueryData(key, data);
        }
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useCancelPersonalTaskMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => cancelPersonalTask(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useDeletePersonalTaskMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) => deletePersonalTask(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useCreatePersonalCategoryMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreatePersonalCategoryPayload) =>
      createPersonalCategory(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
    },
  });
}

export function useUpdatePersonalCategoryMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; payload: UpdatePersonalCategoryPayload }) =>
      updatePersonalCategory(input.id, input.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
    },
  });
}

export function useDeletePersonalCategoryMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (categoryId: string) => deletePersonalCategory(categoryId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
    },
  });
}

// Phase 2: Recurrence, Occurrences & Reminders Hooks
export function usePersonalRecurrence(taskId: string) {
  return useQuery({
    queryKey: [...queryKeys.personalTaskDetail(taskId), 'recurrence'] as const,
    queryFn: () => getPersonalRecurrence(taskId),
    enabled: Boolean(taskId),
  });
}

export function usePersonalOccurrences(params: ListOccurrencesParams = {}) {
  return useQuery({
    queryKey: queryKeys.personalOccurrences(params as Record<string, unknown>),
    queryFn: () => listPersonalOccurrences(params),
  });
}

export function usePersonalOccurrenceDetail(occurrenceId: string) {
  return useQuery({
    queryKey: queryKeys.personalOccurrenceDetail(occurrenceId),
    queryFn: () => getPersonalOccurrenceDetails(occurrenceId),
    enabled: Boolean(occurrenceId),
  });
}

export function useCreatePersonalRecurrenceMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateRecurrencePayload) =>
      createPersonalRecurrence(taskId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useUpdatePersonalRecurrenceMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateRecurrencePayload) =>
      updatePersonalRecurrence(taskId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function usePausePersonalRecurrenceMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => pausePersonalRecurrence(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useResumePersonalRecurrenceMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => resumePersonalRecurrence(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useDeletePersonalRecurrenceMutation(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => deletePersonalRecurrence(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useCompletePersonalOccurrenceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { occurrenceId: string; notes?: string | null }) =>
      completePersonalOccurrence(input.occurrenceId, input.notes),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useSkipPersonalOccurrenceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { occurrenceId: string; notes?: string | null }) =>
      skipPersonalOccurrence(input.occurrenceId, input.notes),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useReschedulePersonalOccurrenceMutation(occurrenceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: RescheduleOccurrencePayload) =>
      reschedulePersonalOccurrence(occurrenceId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useCreateOccurrenceReminderMutation(occurrenceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      offsetType: PersonalReminderOffsetType;
      customReminderAt?: string | null;
    }) => createOccurrenceReminder(occurrenceId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useUpdatePersonalReminderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      reminderId: string;
      offsetType?: PersonalReminderOffsetType;
      customReminderAt?: string | null;
    }) =>
      updatePersonalReminder(input.reminderId, {
        offsetType: input.offsetType,
        customReminderAt: input.customReminderAt,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useDeletePersonalReminderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reminderId: string) => deletePersonalReminder(reminderId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useSnoozePersonalReminderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { reminderId: string; minutes?: number; snoozeUntil?: string }) =>
      snoozePersonalReminder(input.reminderId, {
        minutes: input.minutes,
        snoozeUntil: input.snoozeUntil,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

export function useDismissPersonalReminderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reminderId: string) => dismissPersonalReminder(reminderId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['personal'] });
      reconcilePersonalReminderTriggers().catch(() => {});
    },
  });
}

// Phase 3 Analytics & Monthly Reports Hooks
export function usePersonalAnalyticsSummary(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.personalAnalyticsSummary(params as Record<string, unknown>),
    queryFn: () => getPersonalAnalyticsSummary(params),
  });
}

export function usePersonalTrends(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.personalTrends(params as Record<string, unknown>),
    queryFn: () => getPersonalTrends(params),
  });
}

export function usePersonalStatusDistribution(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.personalStatusDist(params as Record<string, unknown>),
    queryFn: () => getPersonalStatusDistribution(params),
  });
}

export function usePersonalCategoryBreakdown(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.personalCategoryBreakdown(params as Record<string, unknown>),
    queryFn: () => getPersonalCategoryBreakdown(params),
  });
}

export function usePersonalPriorityBreakdown(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.personalPriorityBreakdown(params as Record<string, unknown>),
    queryFn: () => getPersonalPriorityBreakdown(params),
  });
}

export function usePersonalRecurrenceConsistency(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.personalRecurrenceConsistency(params as Record<string, unknown>),
    queryFn: () => getPersonalRecurrenceConsistency(params),
  });
}

export function usePersonalCalendarHeatmap(year?: number, month?: number) {
  return useQuery({
    queryKey: queryKeys.personalHeatmap(year, month),
    queryFn: () => getPersonalCalendarHeatmap({ year, month }),
  });
}

export function usePersonalMonthlyReport(year?: number, month?: number) {
  return useQuery({
    queryKey: queryKeys.personalMonthlyReport(year, month),
    queryFn: () => getPersonalMonthlyReport({ year, month }),
  });
}

export function useEmployeeOwnOrgAnalytics(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.employeeOrgAnalytics(params as Record<string, unknown>),
    queryFn: () => getEmployeeOwnOrgAnalytics(params),
  });
}

export function useAdminOrgSummary(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.adminOrgSummary(params as Record<string, unknown>),
    queryFn: () => getAdminOrgAnalyticsSummary(params),
  });
}

export function useAdminOrgTrends(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.adminOrgTrends(params as Record<string, unknown>),
    queryFn: () => getAdminOrgTaskTrends(params),
  });
}

export function useAdminOrgStatusDist(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.adminOrgStatusDist(params as Record<string, unknown>),
    queryFn: () => getAdminOrgStatusDistribution(params),
  });
}

export function useAdminEmployeePerfAnalytics(
  params: AnalyticsRangeParams & {
    employeeId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
  } = {},
) {
  return useQuery({
    queryKey: queryKeys.adminOrgEmpPerf(params as Record<string, unknown>),
    queryFn: () => getAdminEmployeePerformanceAnalytics(params),
  });
}

export function useAdminWorkloadDist(params: AnalyticsRangeParams = {}) {
  return useQuery({
    queryKey: queryKeys.adminOrgWorkload(params as Record<string, unknown>),
    queryFn: () => getAdminWorkloadDistribution(params),
  });
}

export function useAdminOrgMonthlyReport(year?: number, month?: number) {
  return useQuery({
    queryKey: queryKeys.adminOrgMonthlyReport(year, month),
    queryFn: () => getAdminOrgMonthlyReport({ year, month }),
  });
}

export { exportAdminOrgAnalyticsCsv, exportPersonalAnalyticsCsv };

export function useMyAvailability() {
  return useQuery({
    queryKey: queryKeys.myAvailability,
    queryFn: fetchMyAvailability,
  });
}

export function useMyBreakHistory(params: BreakHistoryParams = {}) {
  return useQuery({
    queryKey: queryKeys.myBreakHistory(params as Record<string, unknown>),
    queryFn: () => fetchMyBreakHistory(params),
  });
}

export function useMarkAvailable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: markMyAvailabilityAvailable,
    onSuccess: data => {
      qc.setQueryData(queryKeys.myAvailability, data);
      qc.invalidateQueries({ queryKey: queryKeys.myAvailability });
    },
  });
}

export function useGoOnlineMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: goOnline,
    onSuccess: data => {
      qc.setQueryData(queryKeys.myAvailability, {
        availability: data.availability,
        activeBreak: data.activeBreak ?? null,
      });
      qc.invalidateQueries({ queryKey: queryKeys.myAvailability });
    },
  });
}

export function useGoOfflineMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: goOffline,
    onSuccess: data => {
      qc.setQueryData(queryKeys.myAvailability, prev => ({
        availability: data.availability,
        activeBreak:
          (prev as { activeBreak?: unknown } | undefined)?.activeBreak ?? null,
      }));
      qc.invalidateQueries({ queryKey: queryKeys.myAvailability });
    },
  });
}

export function useStartBreak() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: StartBreakPayload) => startMyBreak(payload),
    onSuccess: data => {
      qc.setQueryData(queryKeys.myAvailability, data);
      qc.invalidateQueries({ queryKey: ['availability'] });
    },
  });
}

export function useBackToWork() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: returnFromBreak,
    onSuccess: data => {
      qc.setQueryData(queryKeys.myAvailability, {
        availability: data.availability,
        activeBreak: null,
      });
      qc.invalidateQueries({ queryKey: ['availability'] });
    },
  });
}

export function useAdminAvailabilityList(params: AdminAvailabilityParams = {}) {
  return useQuery({
    queryKey: queryKeys.adminAvailability(params as Record<string, unknown>),
    queryFn: () => fetchAdminAvailabilityList(params),
    refetchInterval: 60_000, // Fallback reconciliation alongside Socket.IO live events
  });
}

export function useAdminEmployeeAvailabilityDetail(
  employeeId: string,
  params: BreakHistoryParams = {},
) {
  return useQuery({
    queryKey: queryKeys.adminEmployeeAvailability(
      employeeId,
      params as Record<string, unknown>,
    ),
    queryFn: () => fetchAdminEmployeeAvailabilityDetail(employeeId, params),
    enabled: Boolean(employeeId),
  });
}

// ============================================================================
// Team Management & Employee Integration Hooks (Prompt 1)
// ============================================================================

export function useAdminTeams(params: ListTeamsParams = {}) {
  return useQuery({
    queryKey: queryKeys.adminTeams(params as Record<string, unknown>),
    queryFn: () => listAdminTeams(params),
  });
}

export function useAdminTeamDetail(teamId: string) {
  return useQuery({
    queryKey: queryKeys.adminTeamDetail(teamId),
    queryFn: () => getAdminTeamDetails(teamId),
    enabled: Boolean(teamId),
  });
}

export function useAdminTeamMembers(teamId: string, includeInactive = false) {
  return useQuery({
    queryKey: queryKeys.adminTeamMembers(teamId, includeInactive),
    queryFn: () => listAdminTeamMembers(teamId, includeInactive),
    enabled: Boolean(teamId),
  });
}

export function useAdminTeamHistory(teamId: string, page: number = 1) {
  return useQuery({
    queryKey: queryKeys.adminTeamHistory(teamId, page),
    queryFn: () => getAdminTeamHistory(teamId, { page, limit: 30 }),
    enabled: Boolean(teamId),
  });
}

export function useAdminEmployeeTeams(employeeId: string) {
  return useQuery({
    queryKey: queryKeys.adminEmployeeTeams(employeeId),
    queryFn: () => getAdminEmployeeTeams(employeeId),
    enabled: Boolean(employeeId),
  });
}

export function useAdminEmployeeTeamHistory(employeeId: string, page: number = 1) {
  return useQuery({
    queryKey: queryKeys.adminEmployeeTeamHistory(employeeId, page),
    queryFn: () => getAdminEmployeeTeamHistory(employeeId, { page, limit: 30 }),
    enabled: Boolean(employeeId),
  });
}

export function useEmployeeMyTeams() {
  return useQuery({
    queryKey: queryKeys.employeeMyTeams,
    queryFn: getEmployeeMyTeams,
  });
}

function invalidateAllTeamCaches(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['admin', 'teams'] });
  qc.invalidateQueries({ queryKey: ['admin', 'employees'] });
  qc.invalidateQueries({ queryKey: ['admin', 'activity'] });
  qc.invalidateQueries({ queryKey: queryKeys.employeeMyTeams });
}

export function useCreateTeamMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateTeamPayload) => createAdminTeam(payload),
    onSuccess: () => {
      invalidateAllTeamCaches(qc);
    },
  });
}

export function useUpdateTeamMutation(teamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateTeamPayload) => updateAdminTeam(teamId, payload),
    onSuccess: () => {
      invalidateAllTeamCaches(qc);
      qc.invalidateQueries({ queryKey: queryKeys.adminTeamDetail(teamId) });
    },
  });
}

export function useUpdateTeamStatusMutation(teamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (status: 'ACTIVE' | 'INACTIVE') =>
      updateAdminTeamStatus(teamId, status),
    onSuccess: () => {
      invalidateAllTeamCaches(qc);
      qc.invalidateQueries({ queryKey: queryKeys.adminTeamDetail(teamId) });
    },
  });
}

export function useAddTeamMembersMutation(teamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      employeeIds?: string[];
      employeeId?: string;
      makePrimary?: boolean;
    }) => addAdminTeamMembers(teamId, payload),
    onSuccess: () => {
      invalidateAllTeamCaches(qc);
      qc.invalidateQueries({ queryKey: queryKeys.adminTeamDetail(teamId) });
    },
  });
}

export function useRemoveTeamMemberMutation(teamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (employeeId: string) => removeAdminTeamMember(teamId, employeeId),
    onSuccess: () => {
      invalidateAllTeamCaches(qc);
      qc.invalidateQueries({ queryKey: queryKeys.adminTeamDetail(teamId) });
    },
  });
}

export function useAssignTeamLeadMutation(teamId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (leadEmployeeId: string | null) =>
      assignAdminTeamLead(teamId, leadEmployeeId),
    onSuccess: () => {
      invalidateAllTeamCaches(qc);
      qc.invalidateQueries({ queryKey: queryKeys.adminTeamDetail(teamId) });
    },
  });
}

export function useSetEmployeePrimaryTeamMutation(employeeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (teamId: string | null) =>
      setAdminEmployeePrimaryTeam(employeeId, teamId),
    onSuccess: () => {
      invalidateAllTeamCaches(qc);
      qc.invalidateQueries({ queryKey: queryKeys.adminEmployeeTeams(employeeId) });
      qc.invalidateQueries({ queryKey: queryKeys.adminEmployeeDetail(employeeId) });
    },
  });
}

// Prompt 2: Team Task Assignment Groups & Team Analytics
export function useAdminAssignmentGroups(params: { teamId?: string; page?: number; limit?: number } = {}) {
  return useQuery({
    queryKey: queryKeys.adminAssignmentGroups(params),
    queryFn: () => listAdminAssignmentGroups(params),
  });
}

export function useAdminAssignmentGroupDetail(groupId?: string) {
  return useQuery({
    queryKey: queryKeys.adminAssignmentGroupDetail(groupId ?? ''),
    queryFn: () => getAdminAssignmentGroupDetails(groupId!),
    enabled: Boolean(groupId),
  });
}

export function useEmployeeAssignmentGroupDetail(groupId?: string) {
  return useQuery({
    queryKey: queryKeys.employeeAssignmentGroupDetail(groupId ?? ''),
    queryFn: () => getEmployeeAssignmentGroupDetails(groupId!),
    enabled: Boolean(groupId),
  });
}

export function useCancelAssignmentGroupMutation(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason?: string) => cancelAssignmentGroup(groupId, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminAssignmentGroupDetail(groupId) });
      qc.invalidateQueries({ queryKey: ['admin', 'assignment-groups'] });
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: queryKeys.adminDashboard });
      qc.invalidateQueries({ queryKey: ['admin', 'analytics'] });
      qc.invalidateQueries({ queryKey: ['chat'] });
    },
  });
}

export function useRemoveGroupParticipantMutation(groupId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { employeeId: string; reason?: string }) =>
      removeAssignmentGroupParticipant(groupId, payload.employeeId, payload.reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.adminAssignmentGroupDetail(groupId) });
      qc.invalidateQueries({ queryKey: ['admin', 'assignment-groups'] });
      qc.invalidateQueries({ queryKey: ['admin', 'tasks'] });
      qc.invalidateQueries({ queryKey: ['chat'] });
    },
  });
}

export function useAdminTeamAnalytics(params?: AnalyticsRangeParams) {
  return useQuery({
    queryKey: queryKeys.adminTeamAnalytics(params ? { ...params } : undefined),
    queryFn: () => getAdminTeamAnalytics(params),
  });
}

// Meetings Management (Prompt 1)
export function useAdminMeetings(
  params: ListMeetingsParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.adminMeetings({ ...params }),
    queryFn: () => listAdminMeetings(params),
    enabled: options?.enabled ?? true,
  });
}

export function useEmployeeMeetings(
  params: ListMeetingsParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.employeeMeetings({ ...params }),
    queryFn: () => listEmployeeMeetings(params),
    enabled: options?.enabled ?? true,
  });
}

export function useMeetingCalendar(
  params: MeetingCalendarParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.meetingCalendar({ ...params }),
    queryFn: () => getMeetingCalendar(params),
    enabled: options?.enabled ?? true,
  });
}

export function useMeetingDetail(meetingId?: string) {
  return useQuery({
    queryKey: queryKeys.meetingDetail(meetingId ?? ''),
    queryFn: () => getMeetingDetails(meetingId!),
    enabled: Boolean(meetingId),
  });
}

export function useCheckMeetingConflictsMutation() {
  return useMutation({
    mutationFn: (payload: CheckMeetingConflictsPayload) =>
      checkAdminMeetingConflicts(payload),
  });
}

export function useCreateMeetingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateMeetingPayload) => createAdminMeeting(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
    },
  });
}

export function useUpdateMeetingMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateMeetingPayload) =>
      updateAdminMeeting(meetingId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

export function useUpdateMeetingParticipantsMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { participantIds?: string[]; teamIds?: string[] }) =>
      updateAdminMeetingParticipants(meetingId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

export function useCancelMeetingMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason?: string | null) => cancelAdminMeeting(meetingId, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

export function useCompleteMeetingMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => completeAdminMeeting(meetingId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

// Meetings Agenda, Submissions, Review & Reports (Prompt 2)
export function useCreateDraftMeetingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateMeetingPayload) => createDraftMeeting(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
    },
  });
}

export function usePublishMeetingMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (targetMeetingId?: string) =>
      publishAdminMeeting(targetMeetingId ?? meetingId),
    onSuccess: (_data, targetMeetingId) => {
      const id = targetMeetingId ?? meetingId;
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(id) });
    },
  });
}

export function useCloseMeetingSubmissionsMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason?: string | null) =>
      closeMeetingSubmissionsEarly(meetingId, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

export function useReopenMeetingSubmissionsMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { reason: string; submissionClosesAt: string }) =>
      reopenMeetingSubmissions(meetingId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

export function useAdminMeetingSubmissions(
  meetingId?: string,
  params: ListMeetingSubmissionsParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.adminMeetingSubmissions(meetingId ?? '', { ...params }),
    queryFn: () => listAdminMeetingSubmissions(meetingId!, params),
    enabled: Boolean(meetingId) && (options?.enabled ?? true),
  });
}

export function useReviewMeetingSubmissionMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      submissionId: string;
      payload: ReviewMeetingSubmissionPayload;
    }) => reviewMeetingSubmission(meetingId, input.submissionId, input.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

export function useAdminMeetingReport(
  meetingId?: string,
  params: Omit<MeetingReportParams, 'format'> = {},
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.adminMeetingReport(meetingId ?? '', { ...params }),
    queryFn: () => getAdminMeetingReport(meetingId!, params),
    enabled: Boolean(meetingId) && (options?.enabled ?? true),
  });
}

export { exportAdminMeetingReportCsv };

export function useMyMeetings(
  params: ListMyMeetingsParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.myMeetings({ ...params }),
    queryFn: () => listMyMeetings(params),
    enabled: options?.enabled ?? true,
  });
}

export function useMyMeetingDetail(
  meetingId?: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.myMeetingDetail(meetingId ?? ''),
    queryFn: () => getMyMeetingDetails(meetingId!),
    enabled: Boolean(meetingId) && (options?.enabled ?? true),
  });
}

export function useMyMeetingSubmissions(
  meetingId?: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.myMeetingSubmissions(meetingId ?? ''),
    queryFn: () => listMyMeetingSubmissions(meetingId!),
    enabled: Boolean(meetingId) && (options?.enabled ?? true),
  });
}

export function useCreateMyMeetingSubmissionMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateMeetingSubmissionPayload) =>
      createMyMeetingSubmission(meetingId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.myMeetingDetail(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.myMeetingSubmissions(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

export function useUpdateMyMeetingSubmissionMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      submissionId: string;
      payload: UpdateMeetingSubmissionPayload;
    }) => updateMyMeetingSubmission(meetingId, input.submissionId, input.payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.myMeetingDetail(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.myMeetingSubmissions(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

export function useDeleteMyMeetingSubmissionMutation(meetingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (submissionId: string) =>
      deleteMyMeetingSubmission(meetingId, submissionId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.myMeetingDetail(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.myMeetingSubmissions(meetingId) });
      qc.invalidateQueries({ queryKey: queryKeys.meetingDetail(meetingId) });
    },
  });
}

// ==========================================
// Voice Notes (Prompt 1)
// ==========================================

export function useVoiceNotes(params: ListVoiceNotesParams = {}) {
  return useQuery({
    queryKey: queryKeys.voiceNotes(params as Record<string, unknown>),
    queryFn: () => listVoiceNotes(params),
  });
}

export function useVoiceNoteDetails(voiceNoteId: string) {
  return useQuery({
    queryKey: queryKeys.voiceNoteDetail(voiceNoteId),
    queryFn: () => getVoiceNoteDetails(voiceNoteId),
    enabled: Boolean(voiceNoteId),
  });
}

export function useUploadVoiceDraftMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (draft: LocalVoiceDraft) => uploadVoiceDraftWithRetry(draft),
    onSuccess: (note) => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.setQueryData(queryKeys.voiceNoteDetail(note.id), note);
    },
  });
}

export function useUpdateVoiceNoteTitleMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => updateVoiceNoteTitle(voiceNoteId, title),
    onSuccess: (note) => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.setQueryData(queryKeys.voiceNoteDetail(voiceNoteId), note);
    },
  });
}

export function useAddVoiceMarkerMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { positionMs: number; label: string }) =>
      addVoiceNoteMarker(voiceNoteId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.invalidateQueries({ queryKey: queryKeys.voiceNoteDetail(voiceNoteId) });
    },
  });
}

export function useUpdateVoiceMarkerMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      markerId: string;
      label?: string;
      positionMs?: number;
    }) =>
      updateVoiceNoteMarker(voiceNoteId, payload.markerId, {
        label: payload.label,
        positionMs: payload.positionMs,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.invalidateQueries({ queryKey: queryKeys.voiceNoteDetail(voiceNoteId) });
    },
  });
}

export function useDeleteVoiceMarkerMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (markerId: string) =>
      deleteVoiceNoteMarker(voiceNoteId, markerId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.invalidateQueries({ queryKey: queryKeys.voiceNoteDetail(voiceNoteId) });
    },
  });
}

export function useDeleteVoiceNoteMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => deleteVoiceNote(voiceNoteId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.removeQueries({ queryKey: queryKeys.voiceNoteDetail(voiceNoteId) });
    },
  });
}

export function useLinkableTasks(
  voiceNoteId: string,
  search?: string,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.voiceNoteLinkableTasks(voiceNoteId, search),
    queryFn: () => listLinkableTasks(voiceNoteId, search),
    enabled: Boolean(voiceNoteId) && enabled,
  });
}

export function useVoiceNoteTaskLinks(voiceNoteId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.voiceNoteTaskLinks(voiceNoteId),
    queryFn: () => getVoiceNoteTaskLinks(voiceNoteId),
    enabled: Boolean(voiceNoteId) && enabled,
  });
}

export function useTaskVoiceNotes(taskId: string) {
  return useQuery({
    queryKey: queryKeys.taskVoiceNotes(taskId),
    queryFn: () => listTaskVoiceNotes(taskId),
    enabled: Boolean(taskId),
  });
}

export function useLinkVoiceNoteToTaskMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { taskId: string; contextNote?: string }) =>
      linkVoiceNoteToTask(voiceNoteId, payload),
    onSuccess: link => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.invalidateQueries({ queryKey: queryKeys.voiceNoteDetail(voiceNoteId) });
      qc.invalidateQueries({
        queryKey: queryKeys.voiceNoteTaskLinks(voiceNoteId),
      });
      qc.invalidateQueries({
        queryKey: queryKeys.taskVoiceNotes(link.taskId),
      });
    },
  });
}

export function useUpdateVoiceNoteTaskContextMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { taskId: string; contextNote: string | null }) =>
      updateVoiceNoteTaskContext(
        voiceNoteId,
        payload.taskId,
        payload.contextNote,
      ),
    onSuccess: link => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.invalidateQueries({ queryKey: queryKeys.voiceNoteDetail(voiceNoteId) });
      qc.invalidateQueries({
        queryKey: queryKeys.voiceNoteTaskLinks(voiceNoteId),
      });
      qc.invalidateQueries({
        queryKey: queryKeys.taskVoiceNotes(link.taskId),
      });
    },
  });
}

export function useUnlinkVoiceNoteFromTaskMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) =>
      unlinkVoiceNoteFromTask(voiceNoteId, taskId),
    onSuccess: (_res, taskId) => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.invalidateQueries({ queryKey: queryKeys.voiceNoteDetail(voiceNoteId) });
      qc.invalidateQueries({
        queryKey: queryKeys.voiceNoteTaskLinks(voiceNoteId),
      });
      qc.invalidateQueries({ queryKey: queryKeys.taskVoiceNotes(taskId) });
    },
  });
}

export function useUpdateVoiceNoteTaskSharingMutation(voiceNoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      taskId: string;
      sharingStatus: 'PRIVATE' | 'SHARED';
    }) =>
      updateVoiceNoteTaskSharing(
        voiceNoteId,
        payload.taskId,
        payload.sharingStatus,
      ),
    onSuccess: link => {
      qc.invalidateQueries({ queryKey: queryKeys.voiceNotesRoot });
      qc.invalidateQueries({ queryKey: queryKeys.voiceNoteDetail(voiceNoteId) });
      qc.invalidateQueries({
        queryKey: queryKeys.voiceNoteTaskLinks(voiceNoteId),
      });
      qc.invalidateQueries({
        queryKey: queryKeys.taskVoiceNotes(link.taskId),
      });
    },
  });
}
