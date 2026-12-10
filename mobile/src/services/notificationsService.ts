import { apiClient } from './apiClient';
import { NotificationRecord } from '../types/domain';
import { formatShortDateTime } from '../utils/taskLifecycle';

export interface NotificationPreferences {
  emailEnabled: boolean;
  pushEnabled: boolean;
  deadlineReminders: boolean;
  buzzerEnabled: boolean;
  chatDirectPushEnabled: boolean;
  chatTaskPushEnabled: boolean;
  chatMuteActiveConversation: boolean;
}

function resolveNotificationGroup(
  createdAt?: string,
  existingGroup?: NotificationRecord['group'],
): NotificationRecord['group'] {
  if (
    existingGroup === 'Today' ||
    existingGroup === 'Yesterday' ||
    existingGroup === 'Earlier'
  ) {
    return existingGroup;
  }
  if (!createdAt) return 'Earlier';
  const dt = new Date(createdAt);
  if (Number.isNaN(dt.getTime())) return 'Earlier';

  const now = new Date();
  const startToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startYesterday = startToday - 86_400_000;
  const t = dt.getTime();
  if (t >= startToday) return 'Today';
  if (t >= startYesterday) return 'Yesterday';
  return 'Earlier';
}

export async function listNotifications(page: number = 1, limit: number = 20) {
  const res = await apiClient.get<{
    success: boolean;
    data: { notifications: NotificationRecord[]; unreadCount: number };
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }>('/notifications', { params: { page, limit } });
  const mapped: NotificationRecord[] = (res.data.data.notifications ?? []).map(n => {
    const meta = (n.metadata ?? {}) as Record<string, unknown>;
    const meetingId =
      n.meetingId ?? (typeof meta.meetingId === 'string' ? meta.meetingId : undefined);
    const taskId =
      n.taskId ?? (typeof meta.taskId === 'string' ? meta.taskId : undefined);
    const teamId =
      n.teamId ?? (typeof meta.teamId === 'string' ? meta.teamId : undefined);
    const assignmentGroupId =
      n.assignmentGroupId ??
      (typeof meta.assignmentGroupId === 'string'
        ? meta.assignmentGroupId
        : undefined);
    return {
      ...n,
      taskId: taskId ?? undefined,
      meetingId: meetingId ?? undefined,
      teamId: teamId ?? undefined,
      assignmentGroupId: assignmentGroupId ?? undefined,
      timestampLabel:
        n.timestampLabel ||
        (n.createdAt ? formatShortDateTime(n.createdAt) : ''),
      group: resolveNotificationGroup(n.createdAt, n.group),
    };
  });
  return {
    notifications: mapped,
    unreadCount: res.data.data.unreadCount,
    meta: res.data.meta,
  };
}

export async function markNotificationRead(notificationId: string) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { notification: NotificationRecord };
  }>(`/notifications/${notificationId}/read`);
  return res.data.data.notification;
}

export async function markAllNotificationsRead() {
  const res = await apiClient.post<{
    success: boolean;
    data: { updatedCount: number };
  }>('/notifications/read-all');
  return res.data.data;
}

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const res = await apiClient.get<{
    success: boolean;
    data: { preferences: NotificationPreferences };
  }>('/settings/notifications');
  return res.data.data.preferences;
}

export async function updateNotificationPreferences(
  input: Partial<NotificationPreferences>,
): Promise<NotificationPreferences> {
  const res = await apiClient.patch<{
    success: boolean;
    data: { preferences: NotificationPreferences };
  }>('/settings/notifications', input);
  return res.data.data.preferences;
}

export async function registerFcmToken(
  fcmToken: string,
  platform: 'ios' | 'android',
): Promise<void> {
  await apiClient.post('/devices/token', { fcmToken, platform });
}

export async function revokeFcmToken(fcmToken: string): Promise<void> {
  await apiClient.delete('/devices/token', { data: { fcmToken } });
}
