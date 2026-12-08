import type { TimestampTrigger } from '@notifee/react-native';
import { UpcomingPersonalReminderSyncItem } from '../types/domain';
import {
  ackPersonalReminderDelivery,
  dismissPersonalReminder,
  listUpcomingPersonalRemindersForSync,
  snoozePersonalReminder,
} from './personalTasksService';
import type { PushPayloadData } from './nativeNotifications';

export const PERSONAL_REMINDER_CHANNEL_ID = 'personal_task_reminders';

export const PERSONAL_REMINDER_ID_PREFIX = 'personal_rem_';
export const MAX_LOCAL_TRIGGER_LIMIT = 48;

interface NotifeeMod {
  default?: any;
  AndroidImportance?: { DEFAULT?: number; HIGH?: number; LOW?: number };
  AndroidVisibility?: { PRIVATE?: number };
  TriggerType?: { TIMESTAMP?: number };
  cancelTriggerNotification?: (id: string) => Promise<void>;
  cancelNotification?: (id: string) => Promise<void>;
  getTriggerNotificationIds?: () => Promise<string[]>;
  getDisplayedNotifications?: () => Promise<Array<{ id?: string }>>;
  createTriggerNotification?: (
    notification: Record<string, unknown>,
    trigger: TimestampTrigger,
  ) => Promise<string>;
}

function getNotifeeRuntime(): {
  api: any;
  importanceDefault: number;
  visibilityPrivate: number;
  triggerTypeTimestamp: number;
} | null {
  try {
    // Lazy require avoids crashing Jest suites that import authService/hooks without mocking Notifee native bridges
    const mod = require('@notifee/react-native') as NotifeeMod;
    const api = mod?.default ?? mod;
    if (!api) return null;
    return {
      api,
      importanceDefault: mod?.AndroidImportance?.DEFAULT ?? 3,
      visibilityPrivate: mod?.AndroidVisibility?.PRIVATE ?? 0,
      triggerTypeTimestamp: mod?.TriggerType?.TIMESTAMP ?? 0,
    };
  } catch {
    return null;
  }
}

export function buildPersonalReminderNotificationId(reminderId: string): string {
  return `${PERSONAL_REMINDER_ID_PREFIX}${reminderId}`;
}

export async function cancelPersonalReminderTrigger(
  reminderId: string,
): Promise<void> {
  const id = buildPersonalReminderNotificationId(reminderId);
  const rt = getNotifeeRuntime();
  if (!rt) return;
  try {
    if (typeof rt.api.cancelTriggerNotification === 'function') {
      await rt.api.cancelTriggerNotification(id);
    }
    if (typeof rt.api.cancelNotification === 'function') {
      await rt.api.cancelNotification(id);
    }
  } catch {
    // Safe fallback if native module is unavailable in unit tests
  }
}

export async function cancelAllPersonalReminderTriggers(): Promise<void> {
  const rt = getNotifeeRuntime();
  if (!rt) return;
  try {
    if (typeof rt.api.getTriggerNotificationIds === 'function') {
      const ids: string[] = await rt.api.getTriggerNotificationIds();
      const personalIds = ids.filter(id =>
        id.startsWith(PERSONAL_REMINDER_ID_PREFIX),
      );
      await Promise.all(
        personalIds.map(id =>
          typeof rt.api.cancelTriggerNotification === 'function'
            ? rt.api.cancelTriggerNotification(id).catch(() => {})
            : Promise.resolve(),
        ),
      );
    }
    if (typeof rt.api.getDisplayedNotifications === 'function') {
      const displayed: Array<{ id?: string }> =
        await rt.api.getDisplayedNotifications();
      await Promise.all(
        displayed
          .filter(d => d.id?.startsWith(PERSONAL_REMINDER_ID_PREFIX))
          .map(d =>
            d.id && typeof rt.api.cancelNotification === 'function'
              ? rt.api.cancelNotification(d.id).catch(() => {})
              : Promise.resolve(),
          ),
      );
    }
  } catch {
    // Ignore errors in headless/mock test environments
  }
}

export async function scheduleLocalReminderTrigger(
  item: UpcomingPersonalReminderSyncItem,
  nowMs: number = Date.now(),
): Promise<boolean> {
  const rt = getNotifeeRuntime();
  if (!rt || typeof rt.api.createTriggerNotification !== 'function') {
    return false;
  }

  const triggerMs = new Date(item.effectiveReminderAt).getTime();
  if (!Number.isFinite(triggerMs) || triggerMs <= nowMs + 2000) {
    return false;
  }

  try {
    const { ensureAndroidNotificationChannels } = require('./nativeNotifications') as {
      ensureAndroidNotificationChannels: () => Promise<void>;
    };
    await ensureAndroidNotificationChannels();
  } catch {
    if (typeof rt.api.createChannel === 'function') {
      await rt.api
        .createChannel({
          id: PERSONAL_REMINDER_CHANNEL_ID,
          name: 'Personal Task Reminders',
          importance: rt.importanceDefault,
          visibility: rt.visibilityPrivate,
          sound: 'default',
          vibration: true,
          bypassDnd: false,
        })
        .catch(() => {});
    }
  }

  const dueDateLabel = new Date(item.scheduledFor).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  const trigger: TimestampTrigger = {
    type: rt.triggerTypeTimestamp as TimestampTrigger['type'],
    timestamp: triggerMs,
  };

  await rt.api.createTriggerNotification(
    {
      id: buildPersonalReminderNotificationId(item.id),
      title: item.taskTitle,
      subtitle: 'Personal Task Reminder',
      body: `Scheduled for ${dueDateLabel}`,
      data: {
        type: 'PERSONAL_TASK_REMINDER',
        eventType: 'PERSONAL_TASK_REMINDER',
        reminderId: item.id,
        occurrenceId: item.occurrenceId,
        taskId: item.taskId,
        targetScreen: 'PersonalOccurrenceDetails',
        scheduledFor: item.scheduledFor,
      },
      android: {
        channelId: PERSONAL_REMINDER_CHANNEL_ID,
        importance: rt.importanceDefault,
        visibility: rt.visibilityPrivate,
        pressAction: { id: 'default', launchActivity: 'default' },
        actions: [
          { title: 'Snooze 15m', pressAction: { id: 'snooze_15m' } },
          { title: 'Dismiss', pressAction: { id: 'dismiss_reminder' } },
        ],
      },
      ios: {
        categoryId: 'PERSONAL_TASK_REMINDER',
      },
    },
    trigger,
  );

  return true;
}

let inFlightReconcile: Promise<{ scheduled: number; cancelled: number }> | null =
  null;

export async function reconcilePersonalReminderTriggers(
  providedReminders?: UpcomingPersonalReminderSyncItem[],
): Promise<{ scheduled: number; cancelled: number }> {
  if (inFlightReconcile && !providedReminders) {
    return inFlightReconcile;
  }

  const run = async () => {
    try {
      const rt = getNotifeeRuntime();
      if (!rt) {
        return { scheduled: 0, cancelled: 0 };
      }

      const reminders =
        providedReminders ??
        (await listUpcomingPersonalRemindersForSync(MAX_LOCAL_TRIGGER_LIMIT));

      const nowMs = Date.now();
      const activeItems = reminders
        .filter(r => {
          const ms = new Date(r.effectiveReminderAt).getTime();
          return (
            (r.status === 'PENDING' || r.status === 'SNOOZED') &&
            Number.isFinite(ms) &&
            ms > nowMs + 2000
          );
        })
        .slice(0, MAX_LOCAL_TRIGGER_LIMIT);

      const desiredIds = new Set(
        activeItems.map(r => buildPersonalReminderNotificationId(r.id)),
      );

      let cancelled = 0;
      if (typeof rt.api.getTriggerNotificationIds === 'function') {
        const existingIds: string[] = await rt.api.getTriggerNotificationIds();
        for (const existingId of existingIds) {
          if (
            existingId.startsWith(PERSONAL_REMINDER_ID_PREFIX) &&
            !desiredIds.has(existingId)
          ) {
            if (typeof rt.api.cancelTriggerNotification === 'function') {
              await rt.api.cancelTriggerNotification(existingId).catch(() => {});
            }
            cancelled += 1;
          }
        }
      }

      let scheduled = 0;
      for (const item of activeItems) {
        const ok = await scheduleLocalReminderTrigger(item, nowMs).catch(
          () => false,
        );
        if (ok) {
          scheduled += 1;
        }
      }

      return { scheduled, cancelled };
    } catch {
      return { scheduled: 0, cancelled: 0 };
    } finally {
      inFlightReconcile = null;
    }
  };

  if (providedReminders) {
    return run();
  }

  inFlightReconcile = run();
  return inFlightReconcile;
}

export async function handlePersonalReminderActionEvent(
  actionId: string | undefined,
  data?: PushPayloadData,
): Promise<boolean> {
  const reminderId = data?.reminderId;
  if (!reminderId) {
    return false;
  }

  if (actionId === 'snooze_15m') {
    await snoozePersonalReminder(reminderId, { minutes: 15 }).catch(() => {});
    await cancelPersonalReminderTrigger(reminderId);
    await reconcilePersonalReminderTriggers();
    return true;
  }

  if (actionId === 'dismiss_reminder') {
    await dismissPersonalReminder(reminderId).catch(() => {});
    await cancelPersonalReminderTrigger(reminderId);
    return true;
  }

  return false;
}

export async function handlePersonalReminderDeliveredEvent(
  data?: PushPayloadData,
): Promise<void> {
  if (
    data?.eventType === 'PERSONAL_TASK_REMINDER' &&
    typeof data.reminderId === 'string' &&
    data.reminderId
  ) {
    await ackPersonalReminderDelivery(data.reminderId).catch(() => {});
  }
}
