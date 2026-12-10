import notifee from '@notifee/react-native';
import {
  AuthorizationStatus,
  getInitialNotification,
  getMessaging,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
  getToken,
  requestPermission,
} from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';
import { notifyNotificationPermissionChanged } from './nativeNotifications';
import { registerFcmToken, revokeFcmToken } from './notificationsService';

let currentRegisteredToken: string | null = null;

export async function requestNotificationPermission(): Promise<boolean> {
  try {
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      notifyNotificationPermissionChanged();
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    }

    const authStatus = await requestPermission(getMessaging());
    notifyNotificationPermissionChanged();
    return (
      authStatus === AuthorizationStatus.AUTHORIZED ||
      authStatus === AuthorizationStatus.PROVISIONAL
    );
  } catch {
    return false;
  }
}

export async function registerDeviceForPush(): Promise<string | null> {
  try {
    const hasPermission = await requestNotificationPermission();
    if (!hasPermission) {
      return null;
    }

    const token = await getToken(getMessaging());
    if (!token) {
      return null;
    }

    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    await registerFcmToken(token, platform);
    currentRegisteredToken = token;
    return token;
  } catch {
    return null;
  }
}

export async function unregisterDeviceForPush(): Promise<void> {
  try {
    const token = currentRegisteredToken ?? (await getToken(getMessaging()));
    if (token) {
      await revokeFcmToken(token);
    }
  } catch {
    // Ignore revocation errors during logout
  } finally {
    currentRegisteredToken = null;
  }
}

export function subscribeToFcmTokenRefresh(): () => void {
  try {
    return onTokenRefresh(getMessaging(), async (newToken: string) => {
      try {
        const platform = Platform.OS === 'ios' ? 'ios' : 'android';
        await registerFcmToken(newToken, platform);
        currentRegisteredToken = newToken;
      } catch {
        // Will retry on next login/app launch
      }
    });
  } catch {
    return () => {};
  }
}

export interface NotificationTapPayload {
  conversationId?: string;
  messageId?: string;
  replyToMessageId?: string;
  conversationType?: string;
  taskId?: string;
  meetingId?: string;
  teamId?: string;
  assignmentGroupId?: string;
  occurrenceId?: string;
  reminderId?: string;
  buzzerId?: string;
  eventType?: string;
  targetScreen?: string;
  senderName?: string;
  createdAt?: string;
  expiresAt?: string;
}

export type NotificationTapHandler = (data: NotificationTapPayload) => void;

export function extractTapPayload(
  rawData?: Record<string, unknown>,
): NotificationTapPayload | null {
  if (!rawData) {
    return null;
  }
  const conversationId =
    typeof rawData.conversationId === 'string'
      ? rawData.conversationId
      : undefined;
  const messageId =
    typeof rawData.messageId === 'string' ? rawData.messageId : undefined;
  const replyToMessageId =
    typeof rawData.replyToMessageId === 'string'
      ? rawData.replyToMessageId
      : undefined;
  const conversationType =
    typeof rawData.conversationType === 'string'
      ? rawData.conversationType
      : undefined;
  const taskId = typeof rawData.taskId === 'string' ? rawData.taskId : undefined;
  const meetingId = typeof rawData.meetingId === 'string' ? rawData.meetingId : undefined;
  const teamId = typeof rawData.teamId === 'string' ? rawData.teamId : undefined;
  const assignmentGroupId =
    typeof rawData.assignmentGroupId === 'string'
      ? rawData.assignmentGroupId
      : undefined;
  const occurrenceId =
    typeof rawData.occurrenceId === 'string' ? rawData.occurrenceId : undefined;
  const reminderId =
    typeof rawData.reminderId === 'string' ? rawData.reminderId : undefined;
  const buzzerId =
    typeof rawData.buzzerId === 'string' ? rawData.buzzerId : undefined;
  const targetScreen =
    typeof rawData.targetScreen === 'string' ? rawData.targetScreen : undefined;
  const eventType =
    typeof (rawData.eventType ?? rawData.type) === 'string'
      ? String(rawData.eventType ?? rawData.type)
      : undefined;

  if (
    !conversationId &&
    !taskId &&
    !meetingId &&
    !teamId &&
    !assignmentGroupId &&
    !occurrenceId &&
    !buzzerId &&
    !targetScreen
  ) {
    return null;
  }

  return {
    conversationId,
    messageId,
    replyToMessageId,
    conversationType,
    taskId,
    meetingId,
    teamId,
    assignmentGroupId,
    occurrenceId,
    reminderId,
    buzzerId,
    eventType,
    targetScreen,
    senderName:
      typeof rawData.senderName === 'string' ? rawData.senderName : undefined,
    createdAt:
      typeof rawData.createdAt === 'string' ? rawData.createdAt : undefined,
    expiresAt:
      typeof rawData.expiresAt === 'string' ? rawData.expiresAt : undefined,
  };
}

export function subscribeToNotificationTaps(
  onTap: NotificationTapHandler,
): () => void {
  const handleRemoteMessage = (
    remoteMessage: { data?: Record<string, unknown> } | null,
  ) => {
    const payload = extractTapPayload(remoteMessage?.data);
    if (payload) {
      onTap(payload);
    }
  };

  try {
    getInitialNotification(getMessaging())
      .then(handleRemoteMessage)
      .catch(() => {});
  } catch {
    // Ignore when messaging app is unavailable
  }

  if (typeof notifee.getInitialNotification === 'function') {
    notifee
      .getInitialNotification()
      .then(initial => {
        const payload = extractTapPayload(
          initial?.notification?.data as Record<string, unknown> | undefined,
        );
        if (payload) {
          onTap(payload);
        }
      })
      .catch(() => {});
  }

  try {
    return onNotificationOpenedApp(getMessaging(), handleRemoteMessage);
  } catch {
    return () => {};
  }
}

export function subscribeToForegroundMessages(
  onIncoming: (message: {
    title?: string;
    body?: string;
    data?: Record<string, unknown>;
  }) => void,
): () => void {
  try {
    return onMessage(getMessaging(), remoteMessage => {
      onIncoming({
        title: remoteMessage.notification?.title,
        body: remoteMessage.notification?.body,
        data: remoteMessage.data as Record<string, unknown> | undefined,
      });
    });
  } catch {
    return () => {};
  }
}
