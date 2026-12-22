import { apiClient } from './apiClient';
import {
  MeetingAttachmentRef,
  MeetingCalendarResponse,
  MeetingConflictCheckResult,
  MeetingConsolidatedReport,
  MeetingItem,
  MeetingStatus,
  MeetingSubmissionItem,
  MeetingSubmissionReviewStatus,
  MeetingSubmissionStatus,
  MeetingSubmissionSummary,
  MeetingSubmissionType,
} from '../types/domain';

export type MeetingListView = 'upcoming' | 'past' | 'all' | 'date' | 'range';
export type MyMeetingsFilter =
  | 'upcoming'
  | 'open'
  | 'open_for_discussion'
  | 'closed'
  | 'closed_submissions'
  | 'past'
  | 'all';

export interface MeetingsMeta {
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  timeZone?: string;
}

export interface ListMeetingsParams {
  view?: MeetingListView;
  status?: MeetingStatus | 'ALL';
  submissionStatus?: MeetingSubmissionStatus | 'ALL';
  departmentId?: string;
  date?: string;
  from?: string;
  to?: string;
  search?: string;
  participantId?: string;
  page?: number;
  limit?: number;
}

export interface ListMyMeetingsParams {
  filter?: MyMeetingsFilter;
  search?: string;
  page?: number;
  limit?: number;
}

export interface MeetingCalendarParams {
  mode?: 'month' | 'week';
  year?: number;
  month?: number;
  weekStart?: string;
  selectedDate?: string;
  status?: MeetingStatus | 'ALL';
}

export interface CreateMeetingPayload {
  title: string;
  description?: string | null;
  objective?: string | null;
  departmentId?: string | null;
  startAt: string;
  endAt: string;
  submissionOpensAt?: string | null;
  submissionClosesAt?: string | null;
  timeZone?: string;
  location?: string | null;
  externalUrl?: string | null;
  meetingLink?: string | null;
  participantIds?: string[];
  teamIds?: string[];
  clientRequestId?: string;
  status?: 'DRAFT' | 'SCHEDULED';
  isDraft?: boolean;
}

export interface UpdateMeetingPayload {
  title?: string;
  description?: string | null;
  objective?: string | null;
  departmentId?: string | null;
  startAt?: string;
  endAt?: string;
  submissionOpensAt?: string | null;
  submissionClosesAt?: string | null;
  timeZone?: string;
  location?: string | null;
  externalUrl?: string | null;
  meetingLink?: string | null;
  participantIds?: string[];
  teamIds?: string[];
}

export interface CheckMeetingConflictsPayload {
  startAt: string;
  endAt: string;
  participantIds?: string[];
  teamIds?: string[];
  excludeMeetingId?: string;
}

export interface ListMeetingSubmissionsParams {
  employeeId?: string;
  submissionType?: MeetingSubmissionType | 'ALL';
  reviewStatus?: MeetingSubmissionReviewStatus | 'ALL';
  search?: string;
  page?: number;
  limit?: number;
}

export interface MeetingReportParams extends ListMeetingSubmissionsParams {
  format?: 'json' | 'csv';
}

export interface CreateMeetingSubmissionPayload {
  submissionType: MeetingSubmissionType;
  title: string;
  description: string;
  category?: string | null;
  attachments?: Array<{ url: string; label?: string | null }>;
  clientRequestId?: string;
}

export interface UpdateMeetingSubmissionPayload {
  submissionType?: MeetingSubmissionType;
  title?: string;
  description?: string;
  category?: string | null;
  attachments?: Array<{ url: string; label?: string | null }> | null;
}

export interface ReviewMeetingSubmissionPayload {
  reviewStatus: MeetingSubmissionReviewStatus;
  remarks?: string | null;
}

export async function checkAdminMeetingConflicts(
  payload: CheckMeetingConflictsPayload,
) {
  const res = await apiClient.post<{
    success: boolean;
    data: MeetingConflictCheckResult;
  }>('/admin/meetings/conflicts', payload);
  return res.data.data;
}

export async function listAdminMeetings(params: ListMeetingsParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: { meetings: MeetingItem[] };
    meta?: MeetingsMeta;
  }>('/admin/meetings', { params });
  return {
    meetings: res.data.data.meetings,
    meta: res.data.meta,
  };
}

export async function listEmployeeMeetings(params: ListMeetingsParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: { meetings: MeetingItem[] };
    meta?: MeetingsMeta;
  }>('/employee/meetings', { params });
  return {
    meetings: res.data.data.meetings,
    meta: res.data.meta,
  };
}

export async function listMyMeetings(params: ListMyMeetingsParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: { meetings: MeetingItem[] };
    meta?: MeetingsMeta;
  }>('/meetings/my', { params });
  return {
    meetings: res.data.data.meetings,
    meta: res.data.meta,
  };
}

export async function getMyMeetingDetails(meetingId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      meeting: MeetingItem;
      submissionWindow: {
        opensAt: string | null;
        closesAt: string | null;
        status: MeetingSubmissionStatus;
      };
      mySubmissions: MeetingSubmissionItem[];
    };
  }>(`/meetings/my/${meetingId}`);
  return res.data.data;
}

export async function getMeetingCalendar(params: MeetingCalendarParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: MeetingCalendarResponse;
  }>('/meetings/calendar', { params });
  return res.data.data;
}

export async function getMeetingDetails(meetingId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      meeting: MeetingItem;
      submissionSummary?: MeetingSubmissionSummary;
      mySubmissions?: MeetingSubmissionItem[];
    };
  }>(`/meetings/${meetingId}`);
  return res.data.data;
}

export async function createAdminMeeting(payload: CreateMeetingPayload) {
  const res = await apiClient.post<{
    success: boolean;
    data: { meeting: MeetingItem; conflicts: MeetingConflictCheckResult };
  }>('/admin/meetings', payload);
  return res.data.data;
}

export async function createDraftMeeting(payload: CreateMeetingPayload) {
  const res = await apiClient.post<{
    success: boolean;
    data: { meeting: MeetingItem; conflicts: MeetingConflictCheckResult };
  }>('/meetings', payload);
  return res.data.data;
}

export async function updateAdminMeeting(
  meetingId: string,
  payload: UpdateMeetingPayload,
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { meeting: MeetingItem; conflicts: MeetingConflictCheckResult };
  }>(`/meetings/${meetingId}`, payload);
  return res.data.data;
}

export async function publishAdminMeeting(meetingId: string) {
  const res = await apiClient.post<{
    success: boolean;
    data: { meeting: MeetingItem; conflicts: MeetingConflictCheckResult };
  }>(`/meetings/${meetingId}/publish`);
  return res.data.data;
}

export async function updateAdminMeetingParticipants(
  meetingId: string,
  payload: { participantIds?: string[]; teamIds?: string[] },
) {
  const res = await apiClient.put<{
    success: boolean;
    data: { meeting: MeetingItem; conflicts: MeetingConflictCheckResult };
  }>(`/admin/meetings/${meetingId}/participants`, payload);
  return res.data.data;
}

export async function cancelAdminMeeting(meetingId: string, reason?: string | null) {
  const res = await apiClient.post<{
    success: boolean;
    data: { meeting: MeetingItem };
  }>(`/meetings/${meetingId}/cancel`, { reason: reason ?? null });
  return res.data.data;
}

export async function completeAdminMeeting(meetingId: string) {
  const res = await apiClient.post<{
    success: boolean;
    data: { meeting: MeetingItem };
  }>(`/meetings/${meetingId}/complete`);
  return res.data.data;
}

export async function closeMeetingSubmissionsEarly(
  meetingId: string,
  reason?: string | null,
) {
  const res = await apiClient.post<{
    success: boolean;
    data: { meeting: MeetingItem };
  }>(`/meetings/${meetingId}/close-submissions`, {
    confirm: true,
    ...(reason ? { reason } : {}),
  });
  return res.data.data;
}

export async function reopenMeetingSubmissions(
  meetingId: string,
  payload: { reason: string; submissionClosesAt: string },
) {
  const res = await apiClient.post<{
    success: boolean;
    data: { meeting: MeetingItem };
  }>(`/meetings/${meetingId}/reopen-submissions`, payload);
  return res.data.data;
}

export async function listAdminMeetingSubmissions(
  meetingId: string,
  params: ListMeetingSubmissionsParams = {},
) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      submissionStatus: MeetingSubmissionStatus;
      submissions: MeetingSubmissionItem[];
    };
    meta?: MeetingsMeta;
  }>(`/meetings/${meetingId}/submissions`, { params });
  return {
    submissionStatus: res.data.data.submissionStatus,
    submissions: res.data.data.submissions,
    meta: res.data.meta,
  };
}

export async function reviewMeetingSubmission(
  meetingId: string,
  submissionId: string,
  payload: ReviewMeetingSubmissionPayload,
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { submission: MeetingSubmissionItem };
  }>(`/meetings/${meetingId}/submissions/${submissionId}/review`, payload);
  return res.data.data;
}

export async function getAdminMeetingReport(
  meetingId: string,
  params: Omit<MeetingReportParams, 'format'> = {},
) {
  const res = await apiClient.get<{
    success: boolean;
    data: MeetingConsolidatedReport;
    meta?: MeetingsMeta;
  }>(`/meetings/${meetingId}/report`, {
    params: { ...params, format: 'json' },
  });
  return {
    report: res.data.data,
    meta: res.data.meta,
  };
}

export async function exportAdminMeetingReportCsv(
  meetingId: string,
  params: Omit<MeetingReportParams, 'format'> = {},
): Promise<string> {
  const res = await apiClient.get<string>(`/meetings/${meetingId}/report`, {
    params: { ...params, format: 'csv' },
    responseType: 'text',
  });
  return res.data;
}

export async function listMyMeetingSubmissions(meetingId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      submissionStatus: MeetingSubmissionStatus;
      submissions: MeetingSubmissionItem[];
    };
  }>(`/meetings/${meetingId}/my-submissions`);
  return res.data.data;
}

export async function createMyMeetingSubmission(
  meetingId: string,
  payload: CreateMeetingSubmissionPayload,
) {
  const res = await apiClient.post<{
    success: boolean;
    data: { submission: MeetingSubmissionItem };
  }>(`/meetings/${meetingId}/submissions`, payload);
  return res.data.data;
}

export async function updateMyMeetingSubmission(
  meetingId: string,
  submissionId: string,
  payload: UpdateMeetingSubmissionPayload,
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { submission: MeetingSubmissionItem };
  }>(`/meetings/${meetingId}/submissions/${submissionId}`, payload);
  return res.data.data;
}

export async function deleteMyMeetingSubmission(
  meetingId: string,
  submissionId: string,
) {
  const res = await apiClient.delete<{
    success: boolean;
    data: { deleted: boolean; id: string };
  }>(`/meetings/${meetingId}/submissions/${submissionId}`);
  return res.data.data;
}

export type { MeetingAttachmentRef };
