import {
  PersonalOccurrenceStatus,
  PersonalReminderStatus,
  PersonalTaskReminder,
} from '@prisma/client';
import { prisma } from '../database/prisma';
import { PushProvider } from '../modules/notifications/fcm.provider';
import { logger } from '../utils/logger';
import { computeNextRetryAt } from './outboxWorker';

export interface PersonalReminderWorkerDeps {
  pushProvider?: PushProvider | null;
  batchSize?: number;
  now?: Date;
}

export interface PersonalReminderCycleResult {
  recoveredLocks: number;
  cleanedUp: number;
  claimed: number;
  sent: number;
  cancelled: number;
  failed: number;
  deadLettered: number;
}

export async function recoverStalePersonalReminderLocks(
  staleMinutes: number = 2,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - staleMinutes * 60 * 1000);
  const res = await prisma.personalTaskReminder.updateMany({
    where: {
      status: PersonalReminderStatus.PROCESSING,
      lastAttemptAt: { lt: cutoff },
    },
    data: {
      status: PersonalReminderStatus.FAILED,
      nextRetryAt: now,
      lastError: 'Recovered stale PROCESSING lock',
    },
  });
  return res.count;
}

export async function cleanupObsoletePersonalReminders(): Promise<number> {
  const res = await prisma.personalTaskReminder.updateMany({
    where: {
      status: {
        in: [
          PersonalReminderStatus.PENDING,
          PersonalReminderStatus.SNOOZED,
          PersonalReminderStatus.FAILED,
        ],
      },
      OR: [
        { owner: { isActive: false } },
        {
          occurrence: {
            status: {
              in: [
                PersonalOccurrenceStatus.COMPLETED,
                PersonalOccurrenceStatus.SKIPPED,
                PersonalOccurrenceStatus.CANCELLED,
              ],
            },
          },
        },
        { occurrence: { recurrence: { isActive: false } } },
      ],
    },
    data: {
      status: PersonalReminderStatus.CANCELLED,
      lastError: 'Suppressed for completed/skipped/cancelled occurrence or paused series',
    },
  });
  return res.count;
}

export async function claimDuePersonalRemindersBatch(
  batchSize: number = 25,
  now: Date = new Date(),
): Promise<PersonalTaskReminder[]> {
  return prisma.$transaction(async tx => {
    const claimed = await tx.$queryRaw<PersonalTaskReminder[]>`
      UPDATE "PersonalTaskReminder"
      SET "status" = 'PROCESSING',
          "lastAttemptAt" = ${now},
          "updatedAt" = ${now}
      WHERE "id" IN (
        SELECT "id"
        FROM "PersonalTaskReminder"
        WHERE (
          ("status" = 'PENDING' AND "reminderAt" <= ${now})
          OR ("status" = 'SNOOZED' AND COALESCE("snoozedUntil", "reminderAt") <= ${now})
          OR ("status" = 'FAILED' AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= ${now}))
        )
        ORDER BY "reminderAt" ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *;
    `;
    return claimed;
  });
}

export async function processPersonalReminderRecord(
  record: PersonalTaskReminder,
  deps: PersonalReminderWorkerDeps,
): Promise<'SENT' | 'CANCELLED' | 'FAILED' | 'DEAD_LETTER'> {
  const now = deps.now ?? new Date();
  const nextAttempts = record.attempts + 1;

  try {
    const hydrated = await prisma.personalTaskReminder.findUnique({
      where: { id: record.id },
      include: {
        owner: {
          select: {
            id: true,
            isActive: true,
            notificationPref: {
              select: { pushEnabled: true },
            },
          },
        },
        occurrence: {
          select: {
            id: true,
            personalTaskId: true,
            status: true,
            scheduledFor: true,
            dueAt: true,
            titleOverride: true,
            recurrence: { select: { isActive: true } },
            personalTask: { select: { title: true, status: true } },
          },
        },
      },
    });

    if (!hydrated) {
      return 'CANCELLED';
    }

    const occ = hydrated.occurrence;
    const isTaskCancelled = occ.personalTask.status === 'CANCELLED';
    const isOccInactive =
      occ.status === PersonalOccurrenceStatus.COMPLETED ||
      occ.status === PersonalOccurrenceStatus.SKIPPED ||
      occ.status === PersonalOccurrenceStatus.CANCELLED;
    const isSeriesPaused = occ.recurrence ? !occ.recurrence.isActive : false;

    if (!hydrated.owner.isActive || isTaskCancelled || isOccInactive || isSeriesPaused) {
      await prisma.personalTaskReminder.update({
        where: { id: record.id },
        data: {
          status: PersonalReminderStatus.CANCELLED,
          lastError: 'Suppressed push for inactive user or closed occurrence',
        },
      });
      return 'CANCELLED';
    }

    const pushEnabled = hydrated.owner.notificationPref?.pushEnabled ?? true;
    const deviceTokens = pushEnabled
      ? await prisma.deviceToken.findMany({
          where: { userId: record.ownerId },
          select: { fcmToken: true },
        })
      : [];

    if (pushEnabled && deviceTokens.length > 0) {
      if (!deps.pushProvider) {
        throw new Error('FCM push provider is not configured');
      }

      const taskTitle = occ.titleOverride ?? occ.personalTask.title;
      // Only include non-sensitive title + timing metadata; never expose description/notes in push metadata
      const result = await deps.pushProvider.sendPush({
        tokens: deviceTokens.map(d => d.fcmToken),
        title: `Personal Reminder: ${taskTitle}`,
        body: `Scheduled for ${occ.scheduledFor.toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
        })}`,
        dataOnlyAndroid: true,
        data: {
          type: 'PERSONAL_TASK_REMINDER',
          eventType: 'PERSONAL_TASK_REMINDER',
          reminderId: record.id,
          occurrenceId: occ.id,
          taskId: occ.personalTaskId,
          targetScreen: 'PersonalOccurrenceDetails',
          scheduledFor: occ.scheduledFor.toISOString(),
        },
        android: {
          channelId: 'personal_task_reminders',
          sound: 'default',
          priority: 'normal',
          visibility: 'private',
          ttlSeconds: 3600,
        },
        apns: {
          sound: 'default',
          category: 'PERSONAL_TASK_REMINDER',
        },
      });

      if (result.invalidTokens.length > 0) {
        await prisma.deviceToken.deleteMany({
          where: { fcmToken: { in: result.invalidTokens } },
        });
      }

      if (result.successCount === 0 && result.transientErrors.length > 0) {
        throw new Error(result.transientErrors.join('; '));
      }
    }

    await prisma.personalTaskReminder.update({
      where: { id: record.id },
      data: {
        status: PersonalReminderStatus.SENT,
        attempts: nextAttempts,
        deliveredAt: now,
        lastError: null,
      },
    });
    return 'SENT';
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message.slice(0, 480) : 'Unknown reminder delivery error';
    const isDeadLetter = nextAttempts >= record.maxAttempts;
    const nextStatus = isDeadLetter
      ? PersonalReminderStatus.DEAD_LETTER
      : PersonalReminderStatus.FAILED;

    await prisma.personalTaskReminder.update({
      where: { id: record.id },
      data: {
        status: nextStatus,
        attempts: nextAttempts,
        lastError: errorMessage,
        nextRetryAt: isDeadLetter ? now : computeNextRetryAt(nextAttempts, now),
      },
    });

    if (isDeadLetter) {
      logger.error(
        {
          reminderId: record.id,
          occurrenceId: record.occurrenceId,
          attempts: nextAttempts,
          errorMessage,
        },
        'Personal task reminder moved to DEAD_LETTER after retries exhausted',
      );
    }
    return isDeadLetter ? 'DEAD_LETTER' : 'FAILED';
  }
}

export async function runPersonalReminderCycle(
  deps: PersonalReminderWorkerDeps = {},
): Promise<PersonalReminderCycleResult> {
  const now = deps.now ?? new Date();
  const recoveredLocks = await recoverStalePersonalReminderLocks(2, now);
  const cleanedUp = await cleanupObsoletePersonalReminders();
  const batch = await claimDuePersonalRemindersBatch(deps.batchSize ?? 25, now);

  let sent = 0;
  let cancelled = 0;
  let failed = 0;
  let deadLettered = 0;

  for (const rec of batch) {
    const outcome = await processPersonalReminderRecord(rec, { ...deps, now });
    if (outcome === 'SENT') sent += 1;
    else if (outcome === 'CANCELLED') cancelled += 1;
    else if (outcome === 'FAILED') failed += 1;
    else if (outcome === 'DEAD_LETTER') deadLettered += 1;
  }

  if (batch.length > 0 || recoveredLocks > 0 || cleanedUp > 0) {
    logger.info(
      { recoveredLocks, cleanedUp, claimed: batch.length, sent, cancelled, failed, deadLettered },
      'Completed personal reminder worker cycle',
    );
  }

  return {
    recoveredLocks,
    cleanedUp,
    claimed: batch.length,
    sent,
    cancelled,
    failed,
    deadLettered,
  };
}
