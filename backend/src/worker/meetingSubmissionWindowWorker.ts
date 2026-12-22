import {
  MeetingAuditAction,
  MeetingStatus,
  MeetingSubmissionStatus,
} from '@prisma/client';
import { prisma } from '../database/prisma';
import {
  notifyMeetingSubmissionReminderInTx,
} from '../modules/meetings/meetingNotifications.service';
import { closeMeetingSubmissionsInTx } from '../modules/meetings/meetings.service';
import { recordMeetingAuditEventInTx } from '../modules/meetings/meetingSubmissions.service';
import { EmailProvider } from '../modules/notifications/email.provider';
import { PushProvider } from '../modules/notifications/fcm.provider';
import { publishMeetingRealtimeEvent } from '../realtime/meetingEvents';
import { logger } from '../utils/logger';
import { runOutboxCycle } from './outboxWorker';

export interface MeetingSubmissionWindowWorkerDeps {
  emailProvider?: EmailProvider | null;
  pushProvider?: PushProvider | null;
  orgTimezone?: string;
  reminderMinutes?: number;
  batchSize?: number;
  now?: Date;
  dispatchOutbox?: boolean;
}

export interface MeetingSubmissionWindowCycleResult {
  opened: number;
  remindersSent: number;
  closed: number;
}

export async function openDueSubmissionWindows(
  now: Date = new Date(),
  batchSize: number = 50,
): Promise<number> {
  const candidates = await prisma.meeting.findMany({
    where: {
      status: MeetingStatus.SCHEDULED,
      submissionStatus: MeetingSubmissionStatus.NOT_OPEN,
      submissionOpensAt: { lte: now },
      submissionClosesAt: { gt: now },
    },
    orderBy: { submissionOpensAt: 'asc' },
    take: batchSize,
    select: { id: true, organizationId: true, title: true },
  });

  let opened = 0;
  for (const item of candidates) {
    const didOpen = await prisma.$transaction(async tx => {
      const res = await tx.meeting.updateMany({
        where: {
          id: item.id,
          status: MeetingStatus.SCHEDULED,
          submissionStatus: MeetingSubmissionStatus.NOT_OPEN,
          submissionOpensAt: { lte: now },
          submissionClosesAt: { gt: now },
        },
        data: { submissionStatus: MeetingSubmissionStatus.OPEN },
      });
      if (res.count !== 1) return false;

      await recordMeetingAuditEventInTx(tx, {
        organizationId: item.organizationId,
        meetingId: item.id,
        actorId: null,
        action: MeetingAuditAction.SUBMISSIONS_OPENED,
        summary: `Submission window opened automatically for "${item.title}"`,
      });
      return true;
    });

    if (didOpen) {
      opened += 1;
    }
  }

  return opened;
}

export async function sendDueSubmissionReminders(
  reminderMinutes: number = 120,
  now: Date = new Date(),
  defaultTimeZone: string = 'Asia/Kolkata',
  batchSize: number = 50,
): Promise<number> {
  const windowEnd = new Date(now.getTime() + reminderMinutes * 60_000);

  const candidates = await prisma.meeting.findMany({
    where: {
      status: MeetingStatus.SCHEDULED,
      submissionStatus: {
        in: [MeetingSubmissionStatus.NOT_OPEN, MeetingSubmissionStatus.OPEN],
      },
      submissionClosesAt: { gt: now, lte: windowEnd },
      submissionReminderSentAt: null,
      OR: [
        { submissionOpensAt: null },
        { submissionOpensAt: { lte: now } },
      ],
    },
    orderBy: { submissionClosesAt: 'asc' },
    take: batchSize,
    select: { id: true },
  });

  let remindersSent = 0;

  for (const item of candidates) {
    const sent = await prisma.$transaction(async tx => {
      const claimed = await tx.meeting.updateMany({
        where: {
          id: item.id,
          status: MeetingStatus.SCHEDULED,
          submissionStatus: {
            in: [MeetingSubmissionStatus.NOT_OPEN, MeetingSubmissionStatus.OPEN],
          },
          submissionClosesAt: { gt: now, lte: windowEnd },
          submissionReminderSentAt: null,
        },
        data: { submissionReminderSentAt: now },
      });
      if (claimed.count !== 1) return false;

      const meeting = await tx.meeting.findUnique({
        where: { id: item.id },
        include: {
          createdBy: { select: { id: true, fullName: true } },
          participants: {
            include: {
              employee: { select: { id: true, fullName: true } },
            },
          },
        },
      });
      if (!meeting || !meeting.submissionClosesAt) return false;

      const tz = meeting.timeZone || defaultTimeZone;
      await notifyMeetingSubmissionReminderInTx(
        tx,
        {
          id: meeting.id,
          organizationId: meeting.organizationId,
          title: meeting.title,
          description: meeting.description,
          objective: meeting.objective,
          startAt: meeting.startAt,
          endAt: meeting.endAt,
          submissionClosesAt: meeting.submissionClosesAt,
          timeZone: tz,
          location: meeting.location,
          externalUrl: meeting.externalUrl,
          scheduleVersion: meeting.scheduleVersion,
          createdById: meeting.createdById,
          organizerName: meeting.createdBy.fullName,
          participantIds: meeting.participants.map(p => p.employeeId),
          participantNames: meeting.participants.map(p => p.employee.fullName),
        },
        meeting.submissionClosesAt.toISOString(),
      );
      return true;
    });

    if (sent) {
      remindersSent += 1;
    }
  }

  return remindersSent;
}

export async function closeExpiredSubmissionWindows(
  defaultTimeZone: string = 'Asia/Kolkata',
  batchSize: number = 25,
  now: Date = new Date(),
): Promise<number> {
  const expiredMeetings = await prisma.meeting.findMany({
    where: {
      status: MeetingStatus.SCHEDULED,
      submissionStatus: {
        in: [MeetingSubmissionStatus.NOT_OPEN, MeetingSubmissionStatus.OPEN],
      },
      submissionClosesAt: { not: null, lte: now },
    },
    orderBy: { submissionClosesAt: 'asc' },
    take: batchSize,
    select: { id: true },
  });

  let closed = 0;

  for (const candidate of expiredMeetings) {
    const res = await prisma.$transaction(tx =>
      closeMeetingSubmissionsInTx(tx, {
        meetingId: candidate.id,
        closedById: null,
        reason: 'Submission deadline reached',
        isAutomated: true,
        now,
        defaultTimeZone,
      }),
    );

    if (res.closed && res.meeting) {
      closed += 1;
      publishMeetingRealtimeEvent('meeting:submissions_closed', {
        organizationId: res.meeting.organizationId,
        meetingId: res.meeting.id,
        title: res.meeting.title,
        status: res.meeting.status,
        startAt: res.meeting.startAt.toISOString(),
        endAt: res.meeting.endAt.toISOString(),
        actorId: res.meeting.createdById,
        participantUserIds: res.meeting.participants.map(p => p.employeeId),
      });
    }
  }

  return closed;
}

export async function runMeetingSubmissionWindowCycle(
  deps: MeetingSubmissionWindowWorkerDeps = {},
): Promise<MeetingSubmissionWindowCycleResult> {
  const now = deps.now ?? new Date();
  const orgTimezone = deps.orgTimezone ?? 'Asia/Kolkata';
  const batchSize = deps.batchSize ?? 25;
  const reminderMinutes = deps.reminderMinutes ?? 120;

  const opened = await openDueSubmissionWindows(now, batchSize);
  const remindersSent = await sendDueSubmissionReminders(
    reminderMinutes,
    now,
    orgTimezone,
    batchSize,
  );
  const closed = await closeExpiredSubmissionWindows(
    orgTimezone,
    batchSize,
    now,
  );

  if (
    (remindersSent > 0 || closed > 0) &&
    deps.dispatchOutbox !== false &&
    (deps.emailProvider || deps.pushProvider)
  ) {
    await runOutboxCycle({
      emailProvider: deps.emailProvider,
      pushProvider: deps.pushProvider,
      batchSize: Math.max(50, (remindersSent + closed) * 10),
    });
  }

  if (opened > 0 || remindersSent > 0 || closed > 0) {
    logger.info(
      { opened, remindersSent, closed },
      'Completed meeting submission window worker cycle',
    );
  }

  return { opened, remindersSent, closed };
}
