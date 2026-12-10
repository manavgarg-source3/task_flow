import { apiClient } from './apiClient';
import {
  MeetingCalendarResponse,
  MeetingConflictCheckResult,
  MeetingItem,
  MeetingStatus,
} from '../types/domain';

export type MeetingListView = 'upcoming' | 'past' | 'all' | 'date' | 'range';

export interface ListMeetingsParams {
  view?: MeetingListView;
  status?: MeetingStatus | 'ALL';
  date?: string;
  from?: string;
  to?: string;
  search?: string;
  participantId?: string;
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
  startAt: string;
  endAt: string;
  timeZone?: string;
  location?: string | null;
  externalUrl?: string | null;
  participantIds?: string[];
  teamIds?: string[];
  clientRequestId?: string;
}

export interface UpdateMeetingPayload {
  title?: string;
  description?: string | null;
  startAt?: string;
  endAt?: string;
  timeZone?: string;
  location?: string | null;
  externalUrl?: string | null;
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
    meta?: {
      page: number;
      limit: number;
      total: number;
      hasMore: boolean;
      timeZone?: string;
    };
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
    meta?: {
      page: number;
      limit: number;
      total: number;
      hasMore: boolean;
      timeZone?: string;
    };
  }>('/employee/meetings', { params });
  return {
    meetings: res.data.data.meetings,
    meta: res.data.meta,
  };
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
    data: { meeting: MeetingItem };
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

export async function updateAdminMeeting(
  meetingId: string,
  payload: UpdateMeetingPayload,
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { meeting: MeetingItem; conflicts: MeetingConflictCheckResult };
  }>(`/admin/meetings/${meetingId}`, payload);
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
  }>(`/admin/meetings/${meetingId}/cancel`, { reason: reason ?? null });
  return res.data.data;
}

export async function completeAdminMeeting(meetingId: string) {
  const res = await apiClient.post<{
    success: boolean;
    data: { meeting: MeetingItem };
  }>(`/admin/meetings/${meetingId}/complete`);
  return res.data.data;
}
