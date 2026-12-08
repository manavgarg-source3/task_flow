import { apiClient } from './apiClient';
import {
  CustomRecurrenceUnit,
  MonthlyRecurrenceRule,
  PersonalOccurrenceStatus,
  PersonalReminderOffsetType,
  PersonalTaskActivityRecord,
  PersonalTaskCategoryRecord,
  PersonalTaskOccurrenceRecord,
  PersonalTaskPriority,
  PersonalTaskRecord,
  PersonalTaskRecurrenceRecord,
  PersonalTaskReminderRecord,
  PersonalTaskStatus,
  PersonalTasksSummary,
  RecurrenceFrequency,
  ReminderOffsetConfig,
  UpcomingPersonalReminderSyncItem,
} from '../types/domain';

export type PersonalTaskViewFilter =
  | 'all'
  | 'today'
  | 'upcoming'
  | 'in_progress'
  | 'completed'
  | 'overdue'
  | 'cancelled';

export type PersonalTaskSortBy = 'dueAt' | 'priority' | 'createdAt';
export type PersonalTaskSortOrder = 'asc' | 'desc';

export interface ListPersonalTasksParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: PersonalTaskStatus;
  view?: PersonalTaskViewFilter;
  categoryId?: string;
  priority?: PersonalTaskPriority;
  dueDate?: string;
  sortBy?: PersonalTaskSortBy;
  sortOrder?: PersonalTaskSortOrder;
}

export interface CreatePersonalTaskPayload {
  title: string;
  description?: string | null;
  categoryId?: string | null;
  priority?: PersonalTaskPriority;
  startAt?: string | null;
  dueAt?: string | null;
  estimatedDurationMinutes?: number | null;
  clientRequestId?: string;
  reminders?: ReminderOffsetConfig[];
}

export interface UpdatePersonalTaskPayload {
  title?: string;
  description?: string | null;
  categoryId?: string | null;
  priority?: PersonalTaskPriority;
  startAt?: string | null;
  dueAt?: string | null;
  estimatedDurationMinutes?: number | null;
  reminders?: ReminderOffsetConfig[];
}

export interface CreateRecurrencePayload {
  frequency: RecurrenceFrequency;
  interval?: number;
  weekdays?: number[];
  dayOfMonth?: number | null;
  monthlyRule?: MonthlyRecurrenceRule;
  customUnit?: CustomRecurrenceUnit | null;
  timeOfDayMinutes: number;
  durationMinutes?: number | null;
  startDate: string;
  endDate?: string | null;
  timezone: string;
  horizonDays?: number;
  defaultReminders?: ReminderOffsetConfig[];
}

export interface UpdateRecurrencePayload extends Partial<CreateRecurrencePayload> {
  scope?: 'ENTIRE_SERIES' | 'THIS_AND_FUTURE';
  effectiveFromOccurrenceId?: string;
  title?: string;
  description?: string | null;
  priority?: PersonalTaskPriority;
}

export type OccurrenceViewFilter =
  | 'all'
  | 'today'
  | 'upcoming'
  | 'missed'
  | 'completed'
  | 'history'
  | 'due_soon';

export interface ListOccurrencesParams {
  page?: number;
  limit?: number;
  view?: OccurrenceViewFilter;
  status?: PersonalOccurrenceStatus;
  taskId?: string;
  from?: string;
  to?: string;
}

export interface RescheduleOccurrencePayload {
  scope?: 'THIS_ONLY' | 'THIS_AND_FUTURE';
  scheduledFor: string;
  dueAt?: string | null;
  title?: string;
  description?: string | null;
  priority?: PersonalTaskPriority;
}

export interface CreatePersonalCategoryPayload {
  name: string;
  color?: string;
  icon?: string;
}

export interface UpdatePersonalCategoryPayload {
  name?: string;
  color?: string;
  icon?: string;
}

export async function getPersonalTasksSummary(): Promise<PersonalTasksSummary> {
  const res = await apiClient.get<{
    success: boolean;
    data: { summary: PersonalTasksSummary };
  }>('/personal-tasks/summary', {
    params: { timezoneOffsetMinutes: new Date().getTimezoneOffset() },
  });
  return res.data.data.summary;
}

export async function listPersonalTasks(
  params: ListPersonalTasksParams = {},
): Promise<{
  tasks: PersonalTaskRecord[];
  meta?: { page: number; limit: number; total: number; hasMore: boolean };
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: { tasks: PersonalTaskRecord[] };
    meta?: { page: number; limit: number; total: number; hasMore: boolean };
  }>('/personal-tasks', {
    params: {
      ...params,
      timezoneOffsetMinutes: new Date().getTimezoneOffset(),
    },
  });
  return {
    tasks: res.data.data.tasks,
    meta: res.data.meta,
  };
}

export async function getPersonalTaskDetails(id: string): Promise<{
  task: PersonalTaskRecord;
  activities: PersonalTaskActivityRecord[];
  occurrences: PersonalTaskOccurrenceRecord[];
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      task: PersonalTaskRecord;
      activities: PersonalTaskActivityRecord[];
      occurrences?: PersonalTaskOccurrenceRecord[];
    };
  }>(`/personal-tasks/${id}`);
  return {
    task: res.data.data.task,
    activities: res.data.data.activities,
    occurrences: res.data.data.occurrences ?? [],
  };
}

export async function createPersonalTask(
  payload: CreatePersonalTaskPayload,
): Promise<PersonalTaskRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { task: PersonalTaskRecord };
  }>('/personal-tasks', payload);
  return res.data.data.task;
}

export async function updatePersonalTask(
  id: string,
  payload: UpdatePersonalTaskPayload,
): Promise<PersonalTaskRecord> {
  const res = await apiClient.patch<{
    success: boolean;
    data: { task: PersonalTaskRecord };
  }>(`/personal-tasks/${id}`, payload);
  return res.data.data.task;
}

export async function startPersonalTask(id: string): Promise<PersonalTaskRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { task: PersonalTaskRecord };
  }>(`/personal-tasks/${id}/start`);
  return res.data.data.task;
}

export async function completePersonalTask(id: string): Promise<PersonalTaskRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { task: PersonalTaskRecord };
  }>(`/personal-tasks/${id}/complete`);
  return res.data.data.task;
}

export async function reopenPersonalTask(id: string): Promise<PersonalTaskRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { task: PersonalTaskRecord };
  }>(`/personal-tasks/${id}/reopen`);
  return res.data.data.task;
}

export async function cancelPersonalTask(id: string): Promise<PersonalTaskRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { task: PersonalTaskRecord };
  }>(`/personal-tasks/${id}/cancel`);
  return res.data.data.task;
}

export async function deletePersonalTask(id: string): Promise<{ deleted: boolean }> {
  const res = await apiClient.delete<{
    success: boolean;
    data: { deleted: boolean };
  }>(`/personal-tasks/${id}`);
  return res.data.data;
}

export async function listPersonalCategories(): Promise<PersonalTaskCategoryRecord[]> {
  const res = await apiClient.get<{
    success: boolean;
    data: { categories: PersonalTaskCategoryRecord[] };
  }>('/personal-tasks/categories');
  return res.data.data.categories;
}

export async function createPersonalCategory(
  payload: CreatePersonalCategoryPayload,
): Promise<PersonalTaskCategoryRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { category: PersonalTaskCategoryRecord };
  }>('/personal-tasks/categories', payload);
  return res.data.data.category;
}

export async function updatePersonalCategory(
  id: string,
  payload: UpdatePersonalCategoryPayload,
): Promise<PersonalTaskCategoryRecord> {
  const res = await apiClient.patch<{
    success: boolean;
    data: { category: PersonalTaskCategoryRecord };
  }>(`/personal-tasks/categories/${id}`, payload);
  return res.data.data.category;
}

export async function deletePersonalCategory(
  id: string,
): Promise<{ deleted: boolean; reassignedToUncategorized: boolean }> {
  const res = await apiClient.delete<{
    success: boolean;
    data: { deleted: boolean; reassignedToUncategorized: boolean };
  }>(`/personal-tasks/categories/${id}`);
  return res.data.data;
}

export async function createPersonalRecurrence(
  taskId: string,
  payload: CreateRecurrencePayload,
): Promise<{ recurrence: PersonalTaskRecurrenceRecord; generatedOccurrences: number }> {
  const res = await apiClient.post<{
    success: boolean;
    data: { recurrence: PersonalTaskRecurrenceRecord; generatedOccurrences: number };
  }>(`/personal-tasks/${taskId}/recurrence`, payload);
  return res.data.data;
}

export async function getPersonalRecurrence(taskId: string): Promise<{
  recurrence: PersonalTaskRecurrenceRecord;
  occurrences: PersonalTaskOccurrenceRecord[];
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      recurrence: PersonalTaskRecurrenceRecord;
      occurrences: PersonalTaskOccurrenceRecord[];
    };
  }>(`/personal-tasks/${taskId}/recurrence`);
  return res.data.data;
}

export async function updatePersonalRecurrence(
  taskId: string,
  payload: UpdateRecurrencePayload,
): Promise<{ recurrence: PersonalTaskRecurrenceRecord; generatedOccurrences: number }> {
  const res = await apiClient.patch<{
    success: boolean;
    data: { recurrence: PersonalTaskRecurrenceRecord; generatedOccurrences: number };
  }>(`/personal-tasks/${taskId}/recurrence`, payload);
  return res.data.data;
}

export async function pausePersonalRecurrence(
  taskId: string,
): Promise<{ recurrence: PersonalTaskRecurrenceRecord }> {
  const res = await apiClient.post<{
    success: boolean;
    data: { recurrence: PersonalTaskRecurrenceRecord };
  }>(`/personal-tasks/${taskId}/recurrence/pause`);
  return res.data.data;
}

export async function resumePersonalRecurrence(
  taskId: string,
): Promise<{ recurrence: PersonalTaskRecurrenceRecord; generatedOccurrences: number }> {
  const res = await apiClient.post<{
    success: boolean;
    data: { recurrence: PersonalTaskRecurrenceRecord; generatedOccurrences: number };
  }>(`/personal-tasks/${taskId}/recurrence/resume`);
  return res.data.data;
}

export async function deletePersonalRecurrence(
  taskId: string,
): Promise<{ stopped: boolean; historicalOccurrencesPreserved: boolean }> {
  const res = await apiClient.delete<{
    success: boolean;
    data: { stopped: boolean; historicalOccurrencesPreserved: boolean };
  }>(`/personal-tasks/${taskId}/recurrence`);
  return res.data.data;
}

export async function listPersonalOccurrences(
  params: ListOccurrencesParams = {},
): Promise<{
  occurrences: PersonalTaskOccurrenceRecord[];
  meta?: { page: number; limit: number; total: number; hasMore: boolean };
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: { occurrences: PersonalTaskOccurrenceRecord[] };
    meta?: { page: number; limit: number; total: number; hasMore: boolean };
  }>('/personal-tasks/occurrences', {
    params: {
      ...params,
      timezoneOffsetMinutes: new Date().getTimezoneOffset(),
    },
  });
  return {
    occurrences: res.data.data.occurrences,
    meta: res.data.meta,
  };
}

export async function getPersonalOccurrenceDetails(occurrenceId: string): Promise<{
  occurrence: PersonalTaskOccurrenceRecord;
  previousOccurrences: PersonalTaskOccurrenceRecord[];
  upcomingOccurrences: PersonalTaskOccurrenceRecord[];
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      occurrence: PersonalTaskOccurrenceRecord;
      previousOccurrences: PersonalTaskOccurrenceRecord[];
      upcomingOccurrences: PersonalTaskOccurrenceRecord[];
    };
  }>(`/personal-tasks/occurrences/${occurrenceId}`);
  return res.data.data;
}

export async function completePersonalOccurrence(
  occurrenceId: string,
  notes?: string | null,
): Promise<PersonalTaskOccurrenceRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { occurrence: PersonalTaskOccurrenceRecord };
  }>(`/personal-tasks/occurrences/${occurrenceId}/complete`, notes ? { notes } : {});
  return res.data.data.occurrence;
}

export async function skipPersonalOccurrence(
  occurrenceId: string,
  notes?: string | null,
): Promise<PersonalTaskOccurrenceRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { occurrence: PersonalTaskOccurrenceRecord };
  }>(`/personal-tasks/occurrences/${occurrenceId}/skip`, notes ? { notes } : {});
  return res.data.data.occurrence;
}

export async function reschedulePersonalOccurrence(
  occurrenceId: string,
  payload: RescheduleOccurrencePayload,
): Promise<PersonalTaskOccurrenceRecord> {
  const res = await apiClient.patch<{
    success: boolean;
    data: { occurrence: PersonalTaskOccurrenceRecord };
  }>(`/personal-tasks/occurrences/${occurrenceId}/reschedule`, payload);
  return res.data.data.occurrence;
}

export async function createOccurrenceReminder(
  occurrenceId: string,
  payload: { offsetType: PersonalReminderOffsetType; customReminderAt?: string | null },
): Promise<PersonalTaskReminderRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { reminder: PersonalTaskReminderRecord };
  }>(`/personal-tasks/occurrences/${occurrenceId}/reminders`, payload);
  return res.data.data.reminder;
}

export async function updatePersonalReminder(
  reminderId: string,
  payload: { offsetType?: PersonalReminderOffsetType; customReminderAt?: string | null },
): Promise<PersonalTaskReminderRecord> {
  const res = await apiClient.patch<{
    success: boolean;
    data: { reminder: PersonalTaskReminderRecord };
  }>(`/personal-tasks/reminders/${reminderId}`, payload);
  return res.data.data.reminder;
}

export async function deletePersonalReminder(
  reminderId: string,
): Promise<{ deleted: boolean; reminderId: string }> {
  const res = await apiClient.delete<{
    success: boolean;
    data: { deleted: boolean; reminderId: string };
  }>(`/personal-tasks/reminders/${reminderId}`);
  return res.data.data;
}

export async function snoozePersonalReminder(
  reminderId: string,
  input: { minutes?: number; snoozeUntil?: string },
): Promise<PersonalTaskReminderRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { reminder: PersonalTaskReminderRecord };
  }>(`/personal-tasks/reminders/${reminderId}/snooze`, input);
  return res.data.data.reminder;
}

export async function dismissPersonalReminder(
  reminderId: string,
): Promise<PersonalTaskReminderRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { reminder: PersonalTaskReminderRecord };
  }>(`/personal-tasks/reminders/${reminderId}/dismiss`);
  return res.data.data.reminder;
}

export async function ackPersonalReminderDelivery(
  reminderId: string,
): Promise<PersonalTaskReminderRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { reminder: PersonalTaskReminderRecord };
  }>(`/personal-tasks/reminders/${reminderId}/ack-delivery`);
  return res.data.data.reminder;
}

export async function listUpcomingPersonalRemindersForSync(
  limit: number = 48,
): Promise<UpcomingPersonalReminderSyncItem[]> {
  const res = await apiClient.get<{
    success: boolean;
    data: { reminders: UpcomingPersonalReminderSyncItem[] };
  }>('/personal-tasks/reminders/upcoming', { params: { limit } });
  return res.data.data.reminders;
}
