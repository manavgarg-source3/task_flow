import { apiClient } from './apiClient';
import {
  AdminAssignmentGroupDetailResponse,
  AssignmentTargetType,
  EmployeeAssignmentGroupDetailResponse,
  TaskAssignmentGroupSummary,
  TaskExecutionMode,
  TaskPriority,
  TaskRecord,
  TaskStatus,
} from '../types/domain';
import { formatShortDateTime } from '../utils/taskLifecycle';

function normalizeTaskRecord(raw: any): TaskRecord {
  const deadlineIso = raw.deadlineIso ?? raw.submissionDeadline ?? new Date().toISOString();
  const startDateIso = raw.startDateIso ?? raw.startDate ?? new Date().toISOString();
  return {
    ...raw,
    startDateIso,
    deadlineIso,
    assignedAtLabel:
      raw.assignedAtLabel ?? (raw.createdAt ? formatShortDateTime(raw.createdAt) : 'Recently'),
    referenceLinks: Array.isArray(raw.referenceLinks) ? raw.referenceLinks : [],
    revisionCount: raw.revisionCount ?? 0,
    submissions: Array.isArray(raw.submissions)
      ? raw.submissions.map((s: any) => ({
          ...s,
          taskId: s.taskId ?? raw.id,
          submittedById: s.submittedById ?? s.submittedBy?.id ?? '',
          submittedByName: s.submittedByName ?? s.submittedBy?.fullName ?? 'Employee',
          submittedAtIso: s.submittedAtIso ?? s.submittedAt ?? '',
          submittedAtLabel:
            s.submittedAtLabel ?? (s.submittedAt ? formatShortDateTime(s.submittedAt) : ''),
          reviewedByName: s.reviewedByName ?? s.reviewedBy?.fullName,
          reviewedAtLabel:
            s.reviewedAtLabel ?? (s.reviewedAt ? formatShortDateTime(s.reviewedAt) : undefined),
          links: Array.isArray(s.links) ? s.links : [],
        }))
      : [],
    activities: Array.isArray(raw.activities)
      ? raw.activities.map((a: any) => ({
          ...a,
          taskId: a.taskId ?? raw.id,
          taskTitle: a.taskTitle ?? raw.title ?? '',
          actorId: a.actorId ?? a.actor?.id ?? '',
          actorName: a.actorName ?? a.actor?.fullName ?? 'System',
          actorRole: a.actorRole ?? a.actor?.role ?? 'ADMIN',
          timestampLabel:
            a.timestampLabel ?? (a.createdAt ? formatShortDateTime(a.createdAt) : ''),
          createdAtIso: a.createdAtIso ?? a.createdAt ?? '',
        }))
      : [],
  };
}

export interface ListTasksParams {
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface CreateTaskPayload {
  title: string;
  description: string;
  instructions?: string;
  priority: TaskPriority;
  targetType?: AssignmentTargetType;
  executionMode?: TaskExecutionMode;
  teamId?: string;
  assigneeId?: string;
  assigneeIds?: string[];
  taskLeadId?: string | null;
  teamLeadId?: string | null;
  startDate: string;
  submissionDeadline: string;
  referenceLinks: Array<{ url: string; label?: string }>;
  clientRequestId?: string;
}

export interface CreateTaskResponse {
  task: TaskRecord;
  assignmentGroup?: TaskAssignmentGroupSummary;
  createdTaskIds?: string[];
}

export interface ManageAssignmentsPayload {
  addEmployeeIds?: string[];
  removeEmployeeIds?: string[];
  teamLeadId?: string | null;
}

export interface SubmitWorkPayload {
  completionDescription: string;
  progressRemarks?: string;
  links: Array<{ url: string; label?: string }>;
  clientRequestId?: string;
}

export async function getAdminDashboard() {
  const res = await apiClient.get<{
    success: boolean;
    data: Record<string, unknown>;
  }>('/admin/dashboard');
  return res.data.data;
}

export async function listAdminTasks(params: ListTasksParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: { tasks: TaskRecord[] };
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }>('/admin/tasks', { params });
  return { tasks: res.data.data.tasks.map(normalizeTaskRecord), meta: res.data.meta };
}

export async function getAdminTaskDetails(taskId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: { task: TaskRecord };
  }>(`/admin/tasks/${taskId}`);
  return normalizeTaskRecord(res.data.data.task);
}

export async function createAdminTask(payload: CreateTaskPayload) {
  const res = await apiClient.post<{
    success: boolean;
    data: {
      task: TaskRecord;
      assignmentGroup?: TaskAssignmentGroupSummary;
      createdTaskIds?: string[];
    };
  }>('/admin/tasks', payload);
  return normalizeTaskRecord(res.data.data.task);
}

export async function listAdminAssignmentGroups(
  params: { teamId?: string; executionMode?: 'COLLABORATIVE' | 'INDIVIDUAL'; page?: number; limit?: number } = {},
) {
  const res = await apiClient.get<{
    success: boolean;
    data: { assignmentGroups: TaskAssignmentGroupSummary[] };
    meta?: { page: number; limit: number; total: number; hasMore: boolean };
  }>('/admin/assignment-groups', { params });
  return {
    assignmentGroups: res.data.data.assignmentGroups,
    meta: res.data.meta,
  };
}

export async function getAdminAssignmentGroupDetails(groupId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: AdminAssignmentGroupDetailResponse;
  }>(`/admin/assignment-groups/${groupId}`);
  return res.data.data;
}

export async function cancelAssignmentGroup(groupId: string, reason?: string) {
  const res = await apiClient.post<{
    success: boolean;
    data: AdminAssignmentGroupDetailResponse;
  }>(`/admin/assignment-groups/${groupId}/cancel`, { reason });
  return res.data.data;
}

export async function removeAssignmentGroupParticipant(
  groupId: string,
  employeeId: string,
  reason?: string,
) {
  const res = await apiClient.delete<{
    success: boolean;
    data: AdminAssignmentGroupDetailResponse;
  }>(`/admin/assignment-groups/${groupId}/participants/${employeeId}`, {
    ...(reason ? { data: { reason } } : {}),
  });
  return res.data.data;
}

export async function getEmployeeAssignmentGroupDetails(groupId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: EmployeeAssignmentGroupDetailResponse;
  }>(`/employee/assignment-groups/${groupId}`);
  return res.data.data;
}

export async function updateAdminTask(
  taskId: string,
  payload: Partial<CreateTaskPayload>,
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { task: TaskRecord };
  }>(`/admin/tasks/${taskId}`, payload);
  return normalizeTaskRecord(res.data.data.task);
}

export async function changeTaskDeadline(taskId: string, submissionDeadline: string) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { task: TaskRecord };
  }>(`/admin/tasks/${taskId}/deadline`, { submissionDeadline });
  return normalizeTaskRecord(res.data.data.task);
}

export async function reassignTask(taskId: string, assigneeId: string) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { task: TaskRecord };
  }>(`/admin/tasks/${taskId}/reassign`, { assigneeId });
  return normalizeTaskRecord(res.data.data.task);
}

export async function cancelTask(taskId: string, reason?: string) {
  const res = await apiClient.post<{
    success: boolean;
    data: { task: TaskRecord };
  }>(`/admin/tasks/${taskId}/cancel`, { reason });
  return normalizeTaskRecord(res.data.data.task);
}

export async function manageTaskAssignments(
  taskId: string,
  payload: ManageAssignmentsPayload,
) {
  const res = await apiClient.post<{
    success: boolean;
    data: { task: TaskRecord };
  }>(`/admin/tasks/${taskId}/assignments`, payload);
  return normalizeTaskRecord(res.data.data.task);
}

export async function approveTaskSubmission(
  taskId: string,
  closingNote?: string,
  target?: { assignmentId?: string; submissionId?: string },
) {
  const res = await apiClient.post<{
    success: boolean;
    data: { taskId: string; status: 'APPROVED' };
  }>(`/admin/tasks/${taskId}/approve`, { closingNote, ...target });
  return res.data.data;
}

export async function rejectTaskSubmission(
  taskId: string,
  feedback: string,
  target?: { assignmentId?: string; submissionId?: string },
) {
  const res = await apiClient.post<{
    success: boolean;
    data: { taskId: string; status: 'REJECTED' };
  }>(`/admin/tasks/${taskId}/reject`, { feedback, ...target });
  return res.data.data;
}

export async function getAdminActivity(page: number = 1, limit: number = 20) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      activities?: Array<{
        id: string;
        type?: string;
        summary?: string;
        createdAt?: string;
        actorName?: string;
        taskId?: string;
        taskTitle?: string;
        status?: TaskStatus;
        timestampLabel?: string;
        actor?: { id?: string; fullName?: string; role?: string } | null;
        task?: { id?: string; title?: string; status?: TaskStatus } | null;
      }>;
      items?: Array<Record<string, unknown>>;
    };
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }>('/admin/activity', { params: { page, limit } });

  const rawItems = res.data.data?.activities ?? res.data.data?.items ?? [];
  const items = rawItems.map((raw: any) => ({
    ...raw,
    actorName: raw.actorName ?? raw.actor?.fullName ?? 'System',
    taskId: raw.taskId ?? raw.task?.id,
    taskTitle: raw.taskTitle ?? raw.task?.title,
    status: raw.status ?? raw.task?.status,
    timestampLabel:
      raw.timestampLabel ??
      (raw.createdAt ? formatShortDateTime(raw.createdAt) : ''),
  }));

  return { items, meta: res.data.meta };
}

export async function getEmployeeDashboard() {
  const res = await apiClient.get<{
    success: boolean;
    data: Record<string, unknown>;
  }>('/employee/dashboard');
  return res.data.data;
}

export async function listEmployeeTasks(params: ListTasksParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: { tasks: TaskRecord[] };
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }>('/employee/tasks', { params });
  return { tasks: res.data.data.tasks.map(normalizeTaskRecord), meta: res.data.meta };
}

export async function getEmployeeTaskDetails(taskId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: { task: TaskRecord };
  }>(`/employee/tasks/${taskId}`);
  return normalizeTaskRecord(res.data.data.task);
}

export async function startEmployeeTask(taskId: string) {
  const res = await apiClient.post<{
    success: boolean;
    data: {
      task?: TaskRecord;
      taskId?: string;
      assignmentId?: string;
      status?: TaskStatus;
      startedAt?: string;
      assignment?: unknown;
    };
  }>(`/employee/tasks/${taskId}/start`);
  if (res.data.data?.task) {
    return normalizeTaskRecord(res.data.data.task);
  }
  return res.data.data;
}

export async function updateEmployeeProgress(
  taskId: string,
  progressPercent: number,
  note?: string,
) {
  const res = await apiClient.post<{
    success: boolean;
    data: {
      task?: TaskRecord;
      taskId?: string;
      status?: TaskStatus;
      progressPercent?: number | null;
      activityId?: string;
    };
  }>(`/employee/tasks/${taskId}/progress`, {
    progressPercent,
    remark: (note ?? '').trim(),
  });
  if (res.data.data?.task) {
    return normalizeTaskRecord(res.data.data.task);
  }
  return res.data.data;
}

export async function submitEmployeeWork(taskId: string, payload: SubmitWorkPayload) {
  const res = await apiClient.post<{
    success: boolean;
    data: { taskId: string; status: 'SUBMITTED' };
  }>(`/employee/tasks/${taskId}/submit`, payload);
  return res.data.data;
}

export async function listEmployeeSubmissions(page: number = 1, limit: number = 20) {
  const res = await apiClient.get<{
    success: boolean;
    data: { submissions: unknown[] };
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }>('/employee/submissions', { params: { page, limit } });
  return res.data.data;
}
