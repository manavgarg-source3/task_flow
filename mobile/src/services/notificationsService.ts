import { apiClient } from './apiClient';
import { NotificationRecord } from '../types/domain';

export interface NotificationPreferences {
  emailEnabled: boolean;
  pushEnabled: boolean;
  deadlineReminders: boolean;
  buzzerEnabled: boolean;
  chatDirectPushEnabled: boolean;
  chatTaskPushEnabled: boolean;
  chatMuteActiveConversation: boolean;
}

export async function listNotifications(page: number = 1, limit: number = 20) {
  const res = await apiClient.get<{
    success: boolean;
    data: { notifications: NotificationRecord[]; unreadCount: number };
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }>('/notifications', { params: { page, limit } });
  return {
    notifications: res.data.data.notifications,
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
