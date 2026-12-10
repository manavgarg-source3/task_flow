import {
  MeetingReminderStatus,
  MeetingReminderType,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { AppEnv, parseMeetingReminderOffsetsMinutes } from '../../config/env';
import { MeetingEmailVariant } from '../notifications/email.templates';
import { enqueueNotification } from '../notifications/outbox.service';

const APP_TIME_ZONE = 'Asia/Kolkata';
const APP_TIME_ZONE_LABEL = 'IST';

export interface MeetingNotificationSnapshot {
  id: string;
  organizationId: string;
  title: string;
  description: string | null;
  startAt: Date;
  endAt: Date;
  timeZone: string;
  location: string | null;
  externalUrl: string | null;
  scheduleVersion: number;
  createdById: string;
  organizerName: string;
  participantIds: string[];
  participantNames: string[];
  cancellationReason?: string | null;
}

export interface ComputedReminderSpec {
  reminderType: MeetingReminderType;
  offsetMinutes: number;
  reminderAt: Date;
}

export function formatMeetingDateLabel(date: Date, _timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: APP_TIME_ZONE,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatMeetingTimeRangeLabel(
  startAt: Date,
  endAt: Date,
  _timeZone: string,
): string {
  const fmt = (d: Date) => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: APP_TIME_ZONE,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(d);
    } catch {
      return d.toISOString().slice(11, 16);
    }
  };
  return `${fmt(startAt)} - ${fmt(endAt)}`;
}

export function formatReminderLeadLabel(offsetMinutes: number): string {
  if (offsetMinutes >= 1440 && offsetMinutes % 1440 === 0) {
    const days = offsetMinutes / 1440;
    return days === 1 ? '24 hours before' : `${days} days before`;
  }
  if (offsetMinutes >= 60 && offsetMinutes % 60 === 0) {
    const hours = offsetMinutes / 60;
    return hours === 1 ? '1 hour before' : `${hours} hours before`;
  }
  return `${offsetMinutes} minute${offsetMinutes === 1 ? '' : 's'} before`;
}

export function mapOffsetToReminderType(offsetMinutes: number): MeetingReminderType {
  if (offsetMinutes === 1440) return MeetingReminderType.REMINDER_24H;
  if (offsetMinutes === 30) return MeetingReminderType.REMINDER_30M;
  return MeetingReminderType.CUSTOM;
}

/**
 * Computes valid upcoming reminders using configured lead-time offsets (default 24h & 30m).
 * - Already started or ended meetings get 0 reminders.
 * - Meetings scheduled < 24h before start skip the past 24h reminder and schedule valid future ones.
 * - Meetings scheduled < smallest offset (e.g. < 30m before start) receive a single immediate reminder.
 */
export function computeMeetingReminderSpecs(params: {
  startAt: Date;
  now?: Date;
  offsetsMinutes?: number[];
}): ComputedReminderSpec[] {
  const now = params.now ?? new Date();
  const diffMs = params.startAt.getTime() - now.getTime();
  if (diffMs <= 0) {
    return [];
  }

  const offsets =
    params.offsetsMinutes && params.offsetsMinutes.length > 0
      ? Array.from(new Set(params.offsetsMinutes)).sort((a, b) => b - a)
      : [1440, 30];

  const specs: ComputedReminderSpec[] = [];
  for (const offsetMinutes of offsets) {
    const reminderMs = params.startAt.getTime() - offsetMinutes * 60_000;
    if (reminderMs > now.getTime()) {
      specs.push({
        reminderType: mapOffsetToReminderType(offsetMinutes),
        offsetMinutes,
        reminderAt: new Date(reminderMs),
      });
    }
  }

  if (specs.length === 0) {
    const minsUntilStart = Math.max(1, Math.round(diffMs / 60_000));
    specs.push({
      reminderType: MeetingReminderType.REMINDER_IMMEDIATE,
      offsetMinutes: minsUntilStart,
      reminderAt: now,
    });
  }

  return specs;
}

export async function cancelMeetingRemindersInTx(
  tx: Prisma.TransactionClient,
  params: {
    meetingId: string;
    recipientIds?: string[];
    reason: string;
    now?: Date;
  },
): Promise<number> {
  const now = params.now ?? new Date();
  const result = await tx.meetingReminder.updateMany({
    where: {
      meetingId: params.meetingId,
      status: {
        in: [
          MeetingReminderStatus.PENDING,
          MeetingReminderStatus.FAILED,
          MeetingReminderStatus.PROCESSING,
        ],
      },
      ...(params.recipientIds && params.recipientIds.length > 0
        ? { recipientId: { in: params.recipientIds } }
        : {}),
    },
    data: {
      status: MeetingReminderStatus.CANCELLED,
      cancelledAt: now,
      lastError: params.reason,
    },
  });
  return result.count;
}

export async function scheduleMeetingRemindersInTx(
  tx: Prisma.TransactionClient,
  params: {
    meetingId: string;
    organizationId: string;
    startAt: Date;
    scheduleVersion: number;
    recipientIds: string[];
    env: Pick<
      AppEnv,
      'MEETING_REMINDER_OFFSETS_MINUTES' | 'MEETING_REMINDER_MAX_ATTEMPTS'
    >;
    now?: Date;
  },
): Promise<number> {
  const now = params.now ?? new Date();
  const offsetsMinutes = parseMeetingReminderOffsetsMinutes(
    params.env.MEETING_REMINDER_OFFSETS_MINUTES,
  );
  const specs = computeMeetingReminderSpecs({
    startAt: params.startAt,
    now,
    offsetsMinutes,
  });
  if (specs.length === 0) {
    return 0;
  }

  const uniqueRecipientIds = Array.from(new Set(params.recipientIds));
  if (uniqueRecipientIds.length === 0) {
    return 0;
  }

  const rows: Prisma.MeetingReminderCreateManyInput[] = [];
  for (const recipientId of uniqueRecipientIds) {
    for (const spec of specs) {
      rows.push({
        organizationId: params.organizationId,
        meetingId: params.meetingId,
        recipientId,
        scheduleVersion: params.scheduleVersion,
        reminderType: spec.reminderType,
        offsetMinutes: spec.offsetMinutes,
        reminderAt: spec.reminderAt,
        nextRetryAt: spec.reminderAt,
        maxAttempts: params.env.MEETING_REMINDER_MAX_ATTEMPTS,
        idempotencyKey: `${params.meetingId}:v${params.scheduleVersion}:${recipientId}:${spec.reminderType}:${spec.offsetMinutes}`,
      });
    }
  }

  const res = await tx.meetingReminder.createMany({
    data: rows,
    skipDuplicates: true,
  });
  return res.count;
}

function buildMeetingEmailPayload(
  snapshot: MeetingNotificationSnapshot,
  variant: MeetingEmailVariant,
  extra?: {
    previousStartAt?: Date;
    previousEndAt?: Date;
    reminderLeadLabel?: string;
  },
): Record<string, unknown> {
  const dateLabel = formatMeetingDateLabel(snapshot.startAt, snapshot.timeZone);
  const timeRangeLabel = formatMeetingTimeRangeLabel(
    snapshot.startAt,
    snapshot.endAt,
    snapshot.timeZone,
  );

  return {
    variant,
    meetingTitle: snapshot.title,
    description: snapshot.description,
    dateLabel,
    timeRangeLabel,
    timeZone: APP_TIME_ZONE_LABEL,
    location: snapshot.location,
    externalUrl: snapshot.externalUrl,
    organizerName: snapshot.organizerName,
    participantNames: snapshot.participantNames,
    ...(snapshot.cancellationReason
      ? { cancellationReason: snapshot.cancellationReason }
      : {}),
    ...(extra?.previousStartAt && extra?.previousEndAt
      ? {
          previousDateLabel: formatMeetingDateLabel(
            extra.previousStartAt,
            snapshot.timeZone,
          ),
          previousTimeRangeLabel: formatMeetingTimeRangeLabel(
            extra.previousStartAt,
            extra.previousEndAt,
            snapshot.timeZone,
          ),
        }
      : {}),
    ...(extra?.reminderLeadLabel
      ? { reminderLeadLabel: extra.reminderLeadLabel }
      : {}),
  };
}

function buildVenueSuffix(snapshot: MeetingNotificationSnapshot): string {
  if (snapshot.location) return ` at ${snapshot.location}`;
  if (snapshot.externalUrl) return ' (Online Link attached)';
  return '';
}

export async function notifyMeetingCreatedInTx(
  tx: Prisma.TransactionClient,
  snapshot: MeetingNotificationSnapshot,
): Promise<void> {
  const dateLabel = formatMeetingDateLabel(snapshot.startAt, snapshot.timeZone);
  const timeRange = formatMeetingTimeRangeLabel(
    snapshot.startAt,
    snapshot.endAt,
    snapshot.timeZone,
  );
  const venue = buildVenueSuffix(snapshot);

  const uniqueEmployees = Array.from(
    new Set(snapshot.participantIds.filter(id => id !== snapshot.createdById)),
  );

  for (const empId of uniqueEmployees) {
    await enqueueNotification(tx, {
      userId: empId,
      meetingId: snapshot.id,
      type: NotificationType.MEETING_SCHEDULED,
      title: `Meeting Invitation: ${snapshot.title}`,
      body: `Scheduled for ${dateLabel}, ${timeRange} (IST)${venue}. Open TaskFlow to view details.`,
      dedupKey: `meeting_created:${snapshot.id}:v${snapshot.scheduleVersion}`,
      targetScreen: 'MeetingDetails',
      sendEmail: true,
      meetingEmailPayload: buildMeetingEmailPayload(snapshot, 'INVITATION'),
    });
  }

  // Organizer confirmation (avoid duplicate push/email if Admin somehow appears in participantIds)
  await enqueueNotification(tx, {
    userId: snapshot.createdById,
    meetingId: snapshot.id,
    type: NotificationType.MEETING_SCHEDULED,
    title: `Meeting Scheduled: ${snapshot.title}`,
    body: `Confirmed for ${dateLabel}, ${timeRange} (IST) with ${snapshot.participantIds.length} participant(s).`,
    dedupKey: `meeting_created_admin:${snapshot.id}:v${snapshot.scheduleVersion}`,
    targetScreen: 'MeetingDetails',
    sendEmail: true,
    meetingEmailPayload: buildMeetingEmailPayload(
      snapshot,
      'ADMIN_CONFIRMATION',
    ),
  });
}

export async function notifyMeetingRescheduledInTx(
  tx: Prisma.TransactionClient,
  snapshot: MeetingNotificationSnapshot,
  params: {
    previousStartAt: Date;
    previousEndAt: Date;
    recipientIds: string[];
  },
): Promise<void> {
  const newDateLabel = formatMeetingDateLabel(snapshot.startAt, snapshot.timeZone);
  const newTimeRange = formatMeetingTimeRangeLabel(
    snapshot.startAt,
    snapshot.endAt,
    snapshot.timeZone,
  );
  const prevDateLabel = formatMeetingDateLabel(
    params.previousStartAt,
    snapshot.timeZone,
  );
  const prevTimeRange = formatMeetingTimeRangeLabel(
    params.previousStartAt,
    params.previousEndAt,
    snapshot.timeZone,
  );
  const venue = buildVenueSuffix(snapshot);

  const uniqueRecipients = Array.from(new Set(params.recipientIds));
  for (const userId of uniqueRecipients) {
    await enqueueNotification(tx, {
      userId,
      meetingId: snapshot.id,
      type: NotificationType.MEETING_RESCHEDULED,
      title: `Meeting Rescheduled: ${snapshot.title}`,
      body: `Moved from ${prevDateLabel} ${prevTimeRange} to ${newDateLabel}, ${newTimeRange} (IST)${venue}.`,
      dedupKey: `meeting_rescheduled:${snapshot.id}:v${snapshot.scheduleVersion}`,
      targetScreen: 'MeetingDetails',
      sendEmail: true,
      meetingEmailPayload: buildMeetingEmailPayload(snapshot, 'RESCHEDULED', {
        previousStartAt: params.previousStartAt,
        previousEndAt: params.previousEndAt,
      }),
    });
  }
}

export async function notifyMeetingUpdatedDetailsInTx(
  tx: Prisma.TransactionClient,
  snapshot: MeetingNotificationSnapshot,
  recipientIds: string[],
  revisionTag: string,
): Promise<void> {
  const dateLabel = formatMeetingDateLabel(snapshot.startAt, snapshot.timeZone);
  const timeRange = formatMeetingTimeRangeLabel(
    snapshot.startAt,
    snapshot.endAt,
    snapshot.timeZone,
  );
  const venue = buildVenueSuffix(snapshot);

  for (const userId of Array.from(new Set(recipientIds))) {
    await enqueueNotification(tx, {
      userId,
      meetingId: snapshot.id,
      type: NotificationType.MEETING_INVITATION_UPDATED,
      title: `Meeting Updated: ${snapshot.title}`,
      body: `Details updated for ${dateLabel}, ${timeRange} (IST)${venue}.`,
      dedupKey: `meeting_details_updated:${snapshot.id}:${revisionTag}`,
      targetScreen: 'MeetingDetails',
      sendEmail: true,
      meetingEmailPayload: buildMeetingEmailPayload(snapshot, 'INVITATION'),
    });
  }
}

export async function notifyMeetingParticipantsAddedInTx(
  tx: Prisma.TransactionClient,
  snapshot: MeetingNotificationSnapshot,
  addedEmployeeIds: string[],
  revisionTag: string,
): Promise<void> {
  const dateLabel = formatMeetingDateLabel(snapshot.startAt, snapshot.timeZone);
  const timeRange = formatMeetingTimeRangeLabel(
    snapshot.startAt,
    snapshot.endAt,
    snapshot.timeZone,
  );
  const venue = buildVenueSuffix(snapshot);

  for (const empId of Array.from(new Set(addedEmployeeIds))) {
    await enqueueNotification(tx, {
      userId: empId,
      meetingId: snapshot.id,
      type: NotificationType.MEETING_SCHEDULED,
      title: `Meeting Invitation: ${snapshot.title}`,
      body: `You were added to this meeting on ${dateLabel}, ${timeRange} (IST)${venue}.`,
      dedupKey: `meeting_participant_added:${snapshot.id}:${revisionTag}`,
      targetScreen: 'MeetingDetails',
      sendEmail: true,
      meetingEmailPayload: buildMeetingEmailPayload(snapshot, 'INVITATION'),
    });
  }
}

export async function notifyMeetingParticipantsRemovedInTx(
  tx: Prisma.TransactionClient,
  snapshot: MeetingNotificationSnapshot,
  removedEmployeeIds: string[],
  revisionTag: string,
): Promise<void> {
  const dateLabel = formatMeetingDateLabel(snapshot.startAt, snapshot.timeZone);
  const timeRange = formatMeetingTimeRangeLabel(
    snapshot.startAt,
    snapshot.endAt,
    snapshot.timeZone,
  );

  for (const empId of Array.from(new Set(removedEmployeeIds))) {
    await enqueueNotification(tx, {
      userId: empId,
      meetingId: snapshot.id,
      type: NotificationType.MEETING_PARTICIPANT_REMOVED,
      title: `Removed from Meeting: ${snapshot.title}`,
      body: `You were removed from "${snapshot.title}" (${dateLabel}, ${timeRange} IST).`,
      dedupKey: `meeting_participant_removed:${snapshot.id}:${revisionTag}`,
      targetScreen: 'MeetingDetails',
      sendEmail: true,
      meetingEmailPayload: buildMeetingEmailPayload(
        snapshot,
        'PARTICIPANT_REMOVED',
      ),
    });
  }
}

export async function notifyMeetingCancelledInTx(
  tx: Prisma.TransactionClient,
  snapshot: MeetingNotificationSnapshot,
  actorId: string,
): Promise<void> {
  const dateLabel = formatMeetingDateLabel(snapshot.startAt, snapshot.timeZone);
  const timeRange = formatMeetingTimeRangeLabel(
    snapshot.startAt,
    snapshot.endAt,
    snapshot.timeZone,
  );
  const reasonSuffix = snapshot.cancellationReason
    ? ` Reason: ${snapshot.cancellationReason}`
    : '';

  const allRecipients = Array.from(
    new Set([snapshot.createdById, actorId, ...snapshot.participantIds]),
  );

  for (const userId of allRecipients) {
    await enqueueNotification(tx, {
      userId,
      meetingId: snapshot.id,
      type: NotificationType.MEETING_CANCELLED,
      title: `Meeting Cancelled: ${snapshot.title}`,
      body: `Cancelled for ${dateLabel}, ${timeRange} (IST).${reasonSuffix}`,
      dedupKey: `meeting_cancelled:${snapshot.id}:v${snapshot.scheduleVersion}`,
      targetScreen: 'MeetingDetails',
      sendEmail: true,
      meetingEmailPayload: buildMeetingEmailPayload(snapshot, 'CANCELLED'),
    });
  }
}
