import {
  MeetingReminder,
  MeetingReminderStatus,
  MeetingStatus,
  NotificationType,
} from '@prisma/client';
import { prisma } from '../database/prisma';
import { EmailProvider } from '../modules/notifications/email.provider';
import { PushProvider } from '../modules/notifications/fcm.provider';
import { enqueueNotification } from '../modules/notifications/outbox.service';
import {
  formatMeetingDateLabel,
  formatMeetingTimeRangeLabel,
  formatReminderLeadLabel,
} from '../modules/meetings/meetingNotifications.service';
import { logger } from '../utils/logger';
import { computeNextRetryAt, runOutboxCycle } from './outboxWorker';

export interface MeetingReminderWorkerDeps {
  emailProvider?: EmailProvider | null;
  pushProvider?: PushProvider | null;
  batchSize?: number;
  now?: Date;
  dispatchOutbox?: boolean;
}

export interface MeetingReminderCycleResult {
  recoveredLocks: number;
  cleanedUp: number;
  claimed: number;
  sent: number;
  cancelled: number;
  failed: number;
  deadLettered: number;
}

export async function recoverStaleMeetingReminderLocks(
  staleMinutes: number = 2,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - staleMinutes * 60 * 1000);
  const res = await prisma.meetingReminder.updateMany({
    where: {
      status: MeetingReminderStatus.PROCESSING,
      lastAttemptAt: { lt: cutoff },
    },
    data: {
      status: MeetingReminderStatus.FAILED,
      nextRetryAt: now,
      lastError: 'Recovered stale PROCESSING lock',
    },
  });
  return res.count;
}

export async function cleanupObsoleteMeetingReminders(
  now: Date = new Date(),
): Promise<number> {
  const res = await prisma.meetingReminder.updateMany({
    where: {
      status: {
        in: [MeetingReminderStatus.PENDING, MeetingReminderStatus.FAILED],
      },
      OR: [
        { recipient: { isActive: false } },
        {
          meeting: {
            status: {
              in: [MeetingStatus.CANCELLED, MeetingStatus.COMPLETED],
            },
          },
        },
        {
          meeting: {
            endAt: { lte: now },
          },
        },
      ],
    },
    data: {
      status: MeetingReminderStatus.CANCELLED,
      cancelledAt: now,
      lastError: 'Suppressed for cancelled, completed, ended meeting or inactive user',
    },
  });
  return res.count;
}

export async function claimDueMeetingRemindersBatch(
  batchSize: number = 25,
  now: Date = new Date(),
): Promise<MeetingReminder[]> {
  return prisma.$transaction(async tx => {
    const claimed = await tx.$queryRaw<MeetingReminder[]>`
      UPDATE "MeetingReminder"
      SET "status" = 'PROCESSING',
          "lastAttemptAt" = ${now},
          "updatedAt" = ${now}
      WHERE "id" IN (
        SELECT "id"
        FROM "MeetingReminder"
        WHERE (
          ("status" = 'PENDING' AND "reminderAt" <= ${now})
          OR ("status" = 'FAILED' AND COALESCE("nextRetryAt", "reminderAt") <= ${now})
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

export async function processMeetingReminderRecord(
  record: MeetingReminder,
  deps: MeetingReminderWorkerDeps,
): Promise<'SENT' | 'CANCELLED' | 'FAILED' | 'DEAD_LETTER'> {
  const now = deps.now ?? new Date();
  const nextAttempts = record.attempts + 1;

  try {
    const hydrated = await prisma.meetingReminder.findUnique({
      where: { id: record.id },
      include: {
        recipient: {
          select: {
            id: true,
            fullName: true,
            isActive: true,
          },
        },
        meeting: {
          include: {
            createdBy: { select: { id: true, fullName: true } },
            participants: {
              orderBy: { addedAt: 'asc' },
              include: {
                employee: { select: { id: true, fullName: true } },
              },
            },
          },
        },
      },
    });

    if (!hydrated || !hydrated.meeting) {
      return 'CANCELLED';
    }

    const meeting = hydrated.meeting;
    const isOrganizer = meeting.createdById === hydrated.recipientId;
    const isParticipant = meeting.participants.some(
      p => p.employeeId === hydrated.recipientId,
    );
    const isScheduleStale = meeting.scheduleVersion !== record.scheduleVersion;
    const isMeetingEnded = meeting.endAt.getTime() <= now.getTime();

    if (
      !hydrated.recipient.isActive ||
      meeting.status !== MeetingStatus.SCHEDULED ||
      isScheduleStale ||
      isMeetingEnded ||
      (!isOrganizer && !isParticipant)
    ) {
      await prisma.meetingReminder.update({
        where: { id: record.id },
        data: {
          status: MeetingReminderStatus.CANCELLED,
          cancelledAt: now,
          lastError: 'Suppressed reminder for inactive user, stale schedule, ended/cancelled meeting, or removed participant',
        },
      });
      return 'CANCELLED';
    }

    const dateLabel = formatMeetingDateLabel(meeting.startAt, meeting.timeZone);
    const timeRange = formatMeetingTimeRangeLabel(
      meeting.startAt,
      meeting.endAt,
      meeting.timeZone,
    );
    const leadLabel =
      record.reminderType === 'REMINDER_IMMEDIATE'
        ? 'Starting soon'
        : formatReminderLeadLabel(record.offsetMinutes);
    const venue = meeting.location
      ? ` at ${meeting.location}`
      : meeting.externalUrl
      ? ' (Online Link attached)'
      : '';

    const participantNames = meeting.participants.map(p => p.employee.fullName);

    await prisma.$transaction(async tx => {
      await enqueueNotification(tx, {
        userId: hydrated.recipientId,
        meetingId: meeting.id,
        type: NotificationType.MEETING_REMINDER,
        title: `Reminder: ${meeting.title}`,
        body: `Reminder (${leadLabel}): "${meeting.title}" is scheduled for ${dateLabel}, ${timeRange} (IST)${venue}. Open TaskFlow to view meeting details.`,
        dedupKey: `meeting_reminder:${record.idempotencyKey}`,
        targetScreen: 'MeetingDetails',
        sendEmail: true,
        isDeadlineEvent: true,
        meetingEmailPayload: {
          variant: 'REMINDER',
          meetingTitle: meeting.title,
          description: meeting.description,
          dateLabel,
          timeRangeLabel: timeRange,
          timeZone: 'IST',
          location: meeting.location,
          externalUrl: meeting.externalUrl,
          organizerName: meeting.createdBy.fullName,
          participantNames,
          reminderLeadLabel: leadLabel,
        },
      });

      await tx.meetingReminder.update({
        where: { id: record.id },
        data: {
          status: MeetingReminderStatus.SENT,
          attempts: nextAttempts,
          deliveredAt: now,
          lastError: null,
        },
      });
    });

    return 'SENT';
  } catch (err) {
    const errorMessage =
      err instanceof Error
        ? err.message.slice(0, 480)
        : 'Unknown meeting reminder error';
    const isDeadLetter = nextAttempts >= record.maxAttempts;
    const nextStatus = isDeadLetter
      ? MeetingReminderStatus.DEAD_LETTER
      : MeetingReminderStatus.FAILED;

    await prisma.meetingReminder.update({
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
          meetingId: record.meetingId,
          attempts: nextAttempts,
          errorMessage,
        },
        'Meeting reminder moved to DEAD_LETTER after retries exhausted',
      );
    }

    return isDeadLetter ? 'DEAD_LETTER' : 'FAILED';
  }
}

export async function runMeetingReminderCycle(
  deps: MeetingReminderWorkerDeps = {},
): Promise<MeetingReminderCycleResult> {
  const now = deps.now ?? new Date();
  const recoveredLocks = await recoverStaleMeetingReminderLocks(2, now);
  const cleanedUp = await cleanupObsoleteMeetingReminders(now);
  const batch = await claimDueMeetingRemindersBatch(deps.batchSize ?? 25, now);

  let sent = 0;
  let cancelled = 0;
  let failed = 0;
  let deadLettered = 0;

  for (const rec of batch) {
    const outcome = await processMeetingReminderRecord(rec, { ...deps, now });
    if (outcome === 'SENT') sent += 1;
    else if (outcome === 'CANCELLED') cancelled += 1;
    else if (outcome === 'FAILED') failed += 1;
    else if (outcome === 'DEAD_LETTER') deadLettered += 1;
  }

  if (
    sent > 0 &&
    deps.dispatchOutbox !== false &&
    (deps.emailProvider || deps.pushProvider)
  ) {
    await runOutboxCycle({
      emailProvider: deps.emailProvider,
      pushProvider: deps.pushProvider,
      batchSize: Math.max(50, sent * 4),
    });
  }

  if (batch.length > 0 || recoveredLocks > 0 || cleanedUp > 0) {
    logger.info(
      {
        recoveredLocks,
        cleanedUp,
        claimed: batch.length,
        sent,
        cancelled,
        failed,
        deadLettered,
      },
      'Completed meeting reminder worker cycle',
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
