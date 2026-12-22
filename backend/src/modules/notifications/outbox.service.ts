import crypto from 'crypto';
import { NotificationType, OutboxChannel, Prisma } from '@prisma/client';

export interface EnqueueNotificationInput {
  userId: string;
  taskId?: string;
  teamId?: string;
  assignmentGroupId?: string;
  meetingId?: string;
  type: NotificationType;
  title: string;
  body: string;
  dedupKey: string;
  taskTitle?: string;
  teamLeadName?: string;
  teamMembers?: string[];
  targetScreen?: 'TaskDetails' | 'SubmissionReview' | 'MeetingDetails' | 'MeetingReport';
  sendEmail?: boolean;
  isDeadlineEvent?: boolean;
  meetingEmailPayload?: Record<string, unknown>;
}

const EMAIL_ELIGIBLE_TYPES = new Set<NotificationType>([
  'TASK_ASSIGNED',
  'TASK_CANCELLED',
  'SUBMISSION_APPROVED',
  'SUBMISSION_REJECTED',
  'WORK_SUBMITTED',
  'WORK_RESUBMITTED',
  'DEADLINE_APPROACHING',
  'DEADLINE_MISSED',
  'MEETING_SCHEDULED',
  'MEETING_RESCHEDULED',
  'MEETING_CANCELLED',
  'MEETING_REMINDER',
  'MEETING_INVITATION_UPDATED',
  'MEETING_PARTICIPANT_REMOVED',
  'MEETING_SUBMISSION_OPENED',
  'MEETING_SUBMISSION_REMINDER',
  'MEETING_SUBMISSION_CLOSED',
  'MEETING_SUBMISSION_REOPENED',
  'MEETING_REPORT_READY',
]);

export async function enqueueNotification(
  tx: Prisma.TransactionClient,
  input: EnqueueNotificationInput,
): Promise<{ notificationId: string }> {
  const user = await tx.user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      fullName: true,
      email: true,
      isActive: true,
      notificationPref: {
        select: {
          pushEnabled: true,
          emailEnabled: true,
          deadlineReminders: true,
        },
      },
    },
  });

  if (!user) {
    throw new Error(`Cannot enqueue notification: user ${input.userId} not found`);
  }

  // Always persist In-App notification regardless of external channel preferences
  const notification = await tx.notification.create({
    data: {
      userId: input.userId,
      taskId: input.taskId ?? null,
      teamId: input.teamId ?? null,
      assignmentGroupId: input.assignmentGroupId ?? null,
      meetingId: input.meetingId ?? null,
      type: input.type,
      title: input.title,
      body: input.body,
      metadata: {
        ...(input.taskId ? { taskId: input.taskId } : {}),
        ...(input.teamId ? { teamId: input.teamId } : {}),
        ...(input.assignmentGroupId
          ? { assignmentGroupId: input.assignmentGroupId }
          : {}),
        ...(input.meetingId ? { meetingId: input.meetingId } : {}),
        ...(input.targetScreen ? { targetScreen: input.targetScreen } : {}),
      },
    },
    select: { id: true },
  });

  if (!user.isActive) {
    return { notificationId: notification.id };
  }

  const prefs = user.notificationPref ?? {
    pushEnabled: true,
    emailEnabled: true,
    deadlineReminders: true,
  };

  if (input.isDeadlineEvent && !prefs.deadlineReminders) {
    return { notificationId: notification.id };
  }

  const outboxRows: Prisma.NotificationOutboxCreateManyInput[] = [];

  if (prefs.pushEnabled) {
    outboxRows.push({
      idempotencyKey: crypto
        .createHash('sha256')
        .update(`${input.dedupKey}:${input.userId}:FCM`)
        .digest('hex'),
      userId: input.userId,
      taskId: input.taskId ?? null,
      meetingId: input.meetingId ?? null,
      notificationId: notification.id,
      channel: OutboxChannel.FCM,
      eventType: input.type,
      status: 'PENDING',
      payload: {
        title: input.title,
        body: input.body,
        data: {
          type: input.type,
          eventType: input.type,
          ...(input.taskId ? { taskId: input.taskId } : {}),
          ...(input.teamId ? { teamId: input.teamId } : {}),
          ...(input.assignmentGroupId
            ? { assignmentGroupId: input.assignmentGroupId }
            : {}),
          ...(input.meetingId ? { meetingId: input.meetingId } : {}),
          ...(input.targetScreen ? { targetScreen: input.targetScreen } : {}),
        },
      },
    });
  }

  const shouldSendEmail =
    prefs.emailEnabled &&
    (input.sendEmail ?? EMAIL_ELIGIBLE_TYPES.has(input.type));

  if (shouldSendEmail) {
    outboxRows.push({
      idempotencyKey: crypto
        .createHash('sha256')
        .update(`${input.dedupKey}:${input.userId}:RESEND`)
        .digest('hex'),
      userId: input.userId,
      taskId: input.taskId ?? null,
      meetingId: input.meetingId ?? null,
      notificationId: notification.id,
      channel: OutboxChannel.RESEND,
      eventType: input.type,
      status: 'PENDING',
      payload: input.meetingEmailPayload
        ? {
            ...input.meetingEmailPayload,
            to: user.email,
            recipientName: user.fullName,
            templateType: 'MEETING_EMAIL',
          }
        : {
            to: user.email,
            title: input.title,
            body: input.body,
            ...(input.taskTitle ? { taskTitle: input.taskTitle } : {}),
            ...(input.teamLeadName ? { teamLeadName: input.teamLeadName } : {}),
            ...(input.teamMembers && input.teamMembers.length > 0
              ? { teamMembers: input.teamMembers }
              : {}),
          },
    });
  }

  if (outboxRows.length > 0) {
    await tx.notificationOutbox.createMany({
      data: outboxRows,
      skipDuplicates: true,
    });
  }

  return { notificationId: notification.id };
}

export async function enqueueAdminNotifications(
  tx: Prisma.TransactionClient,
  input: Omit<EnqueueNotificationInput, 'userId'>,
): Promise<void> {
  const admins = await tx.user.findMany({
    where: { role: 'ADMIN', isActive: true },
    select: { id: true },
  });

  for (const admin of admins) {
    await enqueueNotification(tx, {
      ...input,
      userId: admin.id,
    });
  }
}
