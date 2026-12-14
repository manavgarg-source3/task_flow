import { apiClient } from './apiClient';
import {
  TaskVoiceNoteItem,
  VoiceNoteAuditEventItem,
  VoiceNoteItem,
  VoiceNoteLinkableTask,
  VoiceNoteLinkFilter,
  VoiceNoteMarkerItem,
  VoiceNoteTaskLinkItem,
  VoiceNoteUploadStatus,
  VoicePlaybackDescriptor,
  VoiceUploadDescriptor,
} from '../types/domain';

export interface ListVoiceNotesParams {
  search?: string;
  fromDate?: string;
  toDate?: string;
  uploadStatus?: VoiceNoteUploadStatus | 'ALL';
  linkFilter?: VoiceNoteLinkFilter;
  page?: number;
  limit?: number;
}

export interface CreateVoiceNotePayload {
  title: string;
  mimeType: string;
  originalFilename?: string;
  durationMs?: number;
  recordingStartedAt: string;
  recordingEndedAt?: string;
  clientRequestId?: string;
  markers?: Array<{
    positionMs: number;
    label: string;
  }>;
}

export interface CompleteVoiceNotePayload {
  durationMs?: number;
  recordingEndedAt?: string;
  title?: string;
  markers?: Array<{
    positionMs: number;
    label: string;
  }>;
}

export async function createVoiceNoteMetadata(
  payload: CreateVoiceNotePayload,
): Promise<{
  voiceNote: VoiceNoteItem;
  upload: VoiceUploadDescriptor;
}> {
  const res = await apiClient.post<{
    success: boolean;
    data: {
      voiceNote: VoiceNoteItem;
      upload: VoiceUploadDescriptor;
    };
  }>('/voice-notes', payload);
  return res.data.data;
}

export async function listVoiceNotes(params: ListVoiceNotesParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: { voiceNotes: VoiceNoteItem[] };
    meta?: {
      page: number;
      limit: number;
      total: number;
      hasMore: boolean;
    };
  }>('/voice-notes', { params });
  return {
    voiceNotes: res.data.data.voiceNotes,
    meta: res.data.meta,
  };
}

export async function getVoiceNoteDetails(voiceNoteId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: { voiceNote: VoiceNoteItem };
  }>(`/voice-notes/${voiceNoteId}`);
  return res.data.data.voiceNote;
}

export async function updateVoiceNoteTitle(
  voiceNoteId: string,
  title: string,
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { voiceNote: VoiceNoteItem };
  }>(`/voice-notes/${voiceNoteId}`, { title });
  return res.data.data.voiceNote;
}

export async function initiateVoiceNoteUpload(voiceNoteId: string) {
  const res = await apiClient.post<{
    success: boolean;
    data: {
      voiceNote: VoiceNoteItem;
      upload: VoiceUploadDescriptor;
    };
  }>(`/voice-notes/${voiceNoteId}/upload/initiate`);
  return res.data.data;
}

export async function completeVoiceNoteUpload(
  voiceNoteId: string,
  payload: CompleteVoiceNotePayload = {},
) {
  const res = await apiClient.post<{
    success: boolean;
    data: { voiceNote: VoiceNoteItem };
  }>(`/voice-notes/${voiceNoteId}/complete`, payload);
  return res.data.data.voiceNote;
}

export async function getVoiceNotePlaybackUrl(
  voiceNoteId: string,
): Promise<VoicePlaybackDescriptor> {
  const res = await apiClient.get<{
    success: boolean;
    data: VoicePlaybackDescriptor;
  }>(`/voice-notes/${voiceNoteId}/playback-url`);
  return res.data.data;
}

export async function addVoiceNoteMarker(
  voiceNoteId: string,
  payload: { positionMs: number; label: string },
): Promise<VoiceNoteMarkerItem> {
  const res = await apiClient.post<{
    success: boolean;
    data: { marker: VoiceNoteMarkerItem };
  }>(`/voice-notes/${voiceNoteId}/markers`, payload);
  return res.data.data.marker;
}

export async function updateVoiceNoteMarker(
  voiceNoteId: string,
  markerId: string,
  payload: { label?: string; positionMs?: number },
): Promise<VoiceNoteMarkerItem> {
  const res = await apiClient.patch<{
    success: boolean;
    data: { marker: VoiceNoteMarkerItem };
  }>(`/voice-notes/${voiceNoteId}/markers/${markerId}`, payload);
  return res.data.data.marker;
}

export async function deleteVoiceNoteMarker(
  voiceNoteId: string,
  markerId: string,
) {
  const res = await apiClient.delete<{
    success: boolean;
    data: { deletedMarkerId: string };
  }>(`/voice-notes/${voiceNoteId}/markers/${markerId}`);
  return res.data.data;
}

export async function deleteVoiceNote(voiceNoteId: string) {
  const res = await apiClient.delete<{
    success: boolean;
    data: { deletedVoiceNoteId: string; deletedAt: string };
  }>(`/voice-notes/${voiceNoteId}`);
  return res.data.data;
}

// Prompt 2: Task Linking, Controlled Sharing & Task Integration

export async function listLinkableTasks(voiceNoteId: string, search?: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: { tasks: VoiceNoteLinkableTask[] };
  }>(`/voice-notes/${voiceNoteId}/linkable-tasks`, {
    params: search?.trim() ? { search: search.trim() } : undefined,
  });
  return res.data.data.tasks;
}

export async function getVoiceNoteTaskLinks(voiceNoteId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      links: VoiceNoteTaskLinkItem[];
      auditEvents: VoiceNoteAuditEventItem[];
    };
  }>(`/voice-notes/${voiceNoteId}/tasks`);
  return res.data.data;
}

export async function linkVoiceNoteToTask(
  voiceNoteId: string,
  payload: { taskId: string; contextNote?: string },
) {
  const res = await apiClient.post<{
    success: boolean;
    data: { link: VoiceNoteTaskLinkItem };
  }>(`/voice-notes/${voiceNoteId}/tasks`, payload);
  return res.data.data.link;
}

export async function updateVoiceNoteTaskContext(
  voiceNoteId: string,
  taskId: string,
  contextNote: string | null,
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { link: VoiceNoteTaskLinkItem };
  }>(`/voice-notes/${voiceNoteId}/tasks/${taskId}`, { contextNote });
  return res.data.data.link;
}

export async function unlinkVoiceNoteFromTask(
  voiceNoteId: string,
  taskId: string,
) {
  const res = await apiClient.delete<{
    success: boolean;
    data: { unlinkedTaskId: string; voiceNoteId: string; unlinkedAt: string };
  }>(`/voice-notes/${voiceNoteId}/tasks/${taskId}`);
  return res.data.data;
}

export async function updateVoiceNoteTaskSharing(
  voiceNoteId: string,
  taskId: string,
  sharingStatus: 'PRIVATE' | 'SHARED',
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { link: VoiceNoteTaskLinkItem };
  }>(`/voice-notes/${voiceNoteId}/tasks/${taskId}/sharing`, { sharingStatus });
  return res.data.data.link;
}

export async function listTaskVoiceNotes(taskId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: { voiceNotes: TaskVoiceNoteItem[] };
  }>(`/tasks/${taskId}/voice-notes`);
  return res.data.data.voiceNotes;
}
