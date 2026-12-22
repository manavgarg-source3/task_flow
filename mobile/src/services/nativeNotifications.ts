import notifee, {
  AndroidImportance,
  AndroidVisibility,
  EventType,
} from '@notifee/react-native';
import { Linking, PermissionsAndroid, Platform } from 'react-native';

export const NOTIFICATION_CHANNELS = {
  TASK_ASSIGNMENTS: 'task_assignments',
  DEADLINE_REMINDERS: 'deadline_reminders',
  OVERDUE_TASKS: 'overdue_tasks',
  SUBMISSION_UPDATES: 'submission_updates',
  GENERAL_UPDATES: 'general_updates',
  OFFICE_BUZZER: 'office_buzzer_v2',
  PERSONAL_REMINDERS: 'personal_task_reminders',
  CHAT_MESSAGES: 'chat_messages',
  MEETING_UPDATES: 'meeting_updates',
} as const;

export function resolveChannelId(eventType?: string): string {
  switch (eventType) {
    case 'CHAT_DIRECT_MESSAGE':
    case 'CHAT_TASK_MESSAGE':
    case 'CHAT_MESSAGE_REPLY':
      return NOTIFICATION_CHANNELS.CHAT_MESSAGES;
    case 'MEETING_SCHEDULED':
    case 'MEETING_RESCHEDULED':
    case 'MEETING_CANCELLED':
    case 'MEETING_REMINDER':
    case 'MEETING_INVITATION_UPDATED':
    case 'MEETING_PARTICIPANT_REMOVED':
    case 'MEETING_SUBMISSION_OPENED':
    case 'MEETING_SUBMISSION_REMINDER':
    case 'MEETING_SUBMISSION_CLOSED':
    case 'MEETING_SUBMISSION_REOPENED':
    case 'MEETING_REPORT_READY':
      return NOTIFICATION_CHANNELS.MEETING_UPDATES;
    case 'PERSONAL_TASK_REMINDER':
      return NOTIFICATION_CHANNELS.PERSONAL_REMINDERS;
    case 'BUZZER_CALL':
      return NOTIFICATION_CHANNELS.OFFICE_BUZZER;
    case 'TASK_ASSIGNED':
    case 'TASK_REASSIGNED':
      return NOTIFICATION_CHANNELS.TASK_ASSIGNMENTS;
    case 'DEADLINE_APPROACHING':
      return NOTIFICATION_CHANNELS.DEADLINE_REMINDERS;
    case 'TASK_OVERDUE':
      return NOTIFICATION_CHANNELS.OVERDUE_TASKS;
    case 'WORK_SUBMITTED':
    case 'WORK_RESUBMITTED':
    case 'SUBMISSION_APPROVED':
    case 'SUBMISSION_REJECTED':
      return NOTIFICATION_CHANNELS.SUBMISSION_UPDATES;
    default:
      return NOTIFICATION_CHANNELS.GENERAL_UPDATES;
  }
}

export async function ensureAndroidNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  if (typeof notifee.deleteChannel === 'function') {
    await notifee.deleteChannel('office_buzzer').catch(() => {});
  }
  await Promise.all([
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.OFFICE_BUZZER,
      name: 'Office Buzzer Calls',
      description: 'Immediate alerts when your manager calls you to their office',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PRIVATE,
      sound: 'office_buzzer',
      vibration: true,
      bypassDnd: false,
    }),
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.TASK_ASSIGNMENTS,
      name: 'Task Assignments',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PRIVATE,
      sound: 'default',
    }),
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.DEADLINE_REMINDERS,
      name: 'Deadline Reminders',
      importance: AndroidImportance.DEFAULT,
      visibility: AndroidVisibility.PRIVATE,
      sound: 'default',
    }),
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.OVERDUE_TASKS,
      name: 'Overdue Tasks',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PRIVATE,
      sound: 'default',
    }),
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.SUBMISSION_UPDATES,
      name: 'Submission Updates',
      importance: AndroidImportance.DEFAULT,
      visibility: AndroidVisibility.PRIVATE,
      sound: 'default',
    }),
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.GENERAL_UPDATES,
      name: 'General Updates',
      importance: AndroidImportance.LOW,
      visibility: AndroidVisibility.PRIVATE,
    }),
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.PERSONAL_REMINDERS,
      name: 'Personal Task Reminders',
      description: 'Reminders for your private personal tasks and recurring schedules',
      importance: AndroidImportance.DEFAULT,
      visibility: AndroidVisibility.PRIVATE,
      sound: 'default',
      vibration: true,
      bypassDnd: false,
    }),
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.CHAT_MESSAGES,
      name: 'Chat Messages',
      description: 'Direct conversations, replies, and task discussions',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PRIVATE,
      sound: 'default',
      vibration: true,
      bypassDnd: false,
    }),
    notifee.createChannel({
      id: NOTIFICATION_CHANNELS.MEETING_UPDATES,
      name: 'Meeting Invitations & Reminders',
      description: 'Scheduled meetings, reschedules, cancellations, and reminders',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PRIVATE,
      sound: 'default',
      vibration: true,
      bypassDnd: false,
    }),
  ]);
}

export interface PushPayloadData {
  notificationId?: string;
  type?: string;
  eventType?: string;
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
  senderName?: string;
  targetScreen?: string;
  scheduledFor?: string;
  createdAt?: string;
  expiresAt?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateBuzzerPushPayload(
  rawData?: Record<string, unknown>,
  nowMs: number = Date.now(),
): {
  valid: boolean;
  expired: boolean;
  buzzerId?: string;
  senderName?: string;
  createdAt?: string;
  expiresAt?: string;
} {
  if (!rawData) {
    return { valid: false, expired: false };
  }
  const eventType = String(rawData.eventType ?? rawData.type ?? '');
  const buzzerId =
    typeof rawData.buzzerId === 'string' ? rawData.buzzerId.trim() : '';
  if (eventType !== 'BUZZER_CALL' || !UUID_REGEX.test(buzzerId)) {
    return { valid: false, expired: false };
  }

  const expiresAt =
    typeof rawData.expiresAt === 'string' ? rawData.expiresAt : undefined;
  if (expiresAt) {
    const expiryMs = new Date(expiresAt).getTime();
    if (!Number.isFinite(expiryMs) || expiryMs <= nowMs) {
      return { valid: false, expired: true, buzzerId, expiresAt };
    }
  }

  return {
    valid: true,
    expired: false,
    buzzerId,
    senderName:
      typeof rawData.senderName === 'string' ? rawData.senderName : undefined,
    createdAt:
      typeof rawData.createdAt === 'string' ? rawData.createdAt : undefined,
    expiresAt,
  };
}

export async function displayForegroundNotification(input: {
  title?: string;
  body?: string;
  data?: PushPayloadData;
}): Promise<void> {
  const data = input.data ?? {};
  const eventType = data.eventType ?? data.type;

  if (eventType === 'BUZZER_CALL') {
    const validation = validateBuzzerPushPayload(data as Record<string, unknown>);
    if (!validation.valid) {
      // Never display invalid or expired buzzer notifications
      return;
    }

    await ensureAndroidNotificationChannels();
    await notifee.displayNotification({
      id: `buzzer_${validation.buzzerId}`,
      title: input.title ?? 'Boss is calling you',
      // Keep lock-screen / tray preview free of private details or tokens
      body: input.body ?? 'Your manager is calling you. Open TaskFlow to respond.',
      data: {
        type: 'BUZZER_CALL',
        eventType: 'BUZZER_CALL',
        buzzerId: validation.buzzerId!,
        targetScreen: 'BuzzerCall',
        ...(validation.senderName ? { senderName: validation.senderName } : {}),
        ...(validation.createdAt ? { createdAt: validation.createdAt } : {}),
        ...(validation.expiresAt ? { expiresAt: validation.expiresAt } : {}),
      },
      android: {
        channelId: NOTIFICATION_CHANNELS.OFFICE_BUZZER,
        sound: 'office_buzzer',
        importance: AndroidImportance.HIGH,
        visibility: AndroidVisibility.PRIVATE,
        pressAction: { id: 'default', launchActivity: 'default' },
      },
      ios: {
        sound: 'office_buzzer.wav',
        categoryId: 'BUZZER_CALL',
        foregroundPresentationOptions: {
          banner: true,
          list: true,
          sound: true,
          badge: true,
        },
      },
    });
    return;
  }

  const title = input.title ?? 'TaskFlow';
  const body = input.body ?? '';
  const channelId = resolveChannelId(eventType);

  if (eventType === 'PERSONAL_TASK_REMINDER' && data.reminderId) {
    await ensureAndroidNotificationChannels();
    await notifee.displayNotification({
      id: `personal_rem_${data.reminderId}`,
      title,
      body,
      subtitle: 'Personal Task Reminder',
      data: data as Record<string, string>,
      android: {
        channelId: NOTIFICATION_CHANNELS.PERSONAL_REMINDERS,
        importance: AndroidImportance.DEFAULT,
        visibility: AndroidVisibility.PRIVATE,
        pressAction: { id: 'default', launchActivity: 'default' },
        actions: [
          { title: 'Snooze 15m', pressAction: { id: 'snooze_15m' } },
          { title: 'Dismiss', pressAction: { id: 'dismiss_reminder' } },
        ],
      },
      ios: {
        categoryId: 'PERSONAL_TASK_REMINDER',
        foregroundPresentationOptions: {
          banner: true,
          list: true,
          sound: true,
          badge: true,
        },
      },
    });
    return;
  }

  await notifee.displayNotification({
    id: data.notificationId,
    title,
    body,
    data: data as Record<string, string>,
    android: {
      channelId,
      pressAction: { id: 'default' },
    },
    ios: {
      foregroundPresentationOptions: {
        banner: true,
        list: true,
        sound: true,
        badge: true,
      },
    },
  });
}

export async function cancelBuzzerNotification(buzzerId: string): Promise<void> {
  try {
    await notifee.cancelNotification(`buzzer_${buzzerId}`);
  } catch {
    // Ignore cancellation failures on unsupported platforms or mocks
  }
}

const permissionListeners = new Set<() => void>();

export function notifyNotificationPermissionChanged(): void {
  permissionListeners.forEach(listener => {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  });
}

export function subscribeToNotificationPermissionChanges(
  listener: () => void,
): () => void {
  permissionListeners.add(listener);
  return () => {
    permissionListeners.delete(listener);
  };
}

export async function checkNotificationPermissionStatus(): Promise<
  'granted' | 'denied'
> {
  try {
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      const granted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      if (!granted) {
        return 'denied';
      }
    }
    if (typeof notifee.getNotificationSettings === 'function') {
      const settings = await notifee.getNotificationSettings();
      // AuthorizationStatus: NOT_DETERMINED = -1, DENIED = 0, AUTHORIZED = 1, PROVISIONAL = 2
      if (settings.authorizationStatus === 0) {
        return 'denied';
      }
    }
    return 'granted';
  } catch {
    return 'granted';
  }
}

export async function openAppNotificationSettings(): Promise<void> {
  try {
    if (Platform.OS === 'android' && typeof notifee.openNotificationSettings === 'function') {
      await notifee.openNotificationSettings(NOTIFICATION_CHANNELS.OFFICE_BUZZER);
      return;
    }
    await Linking.openSettings();
  } catch {
    // Ignore if unsupported in test environment
  }
}

export async function syncAppBadgeCount(unreadCount: number): Promise<void> {
  try {
    await notifee.setBadgeCount(Math.max(0, unreadCount));
  } catch {
    // Ignore badge errors on unsupported launchers
  }
}

export function subscribeToNotifeeForegroundEvents(
  onTap: (data: PushPayloadData) => void,
  onAction?: (actionId: string, data: PushPayloadData) => void,
): () => void {
  return notifee.onForegroundEvent(({ type, detail }) => {
    const data = detail.notification?.data as PushPayloadData | undefined;
    if (type === EventType.PRESS && data) {
      onTap(data);
    } else if (type === EventType.ACTION_PRESS && data && onAction) {
      onAction(detail.pressAction?.id ?? '', data);
    }
  });
}
