import { NotificationOutbox, OutboxChannel } from '@prisma/client';
import { prisma } from '../database/prisma';
import { EmailProvider } from '../modules/notifications/email.provider';
import {
  renderEmployeeInvitationEmail,
  renderMeetingEmail,
  renderNotificationEmail,
  MeetingEmailTemplateInput,
} from '../modules/notifications/email.templates';
import { PushProvider } from '../modules/notifications/fcm.provider';
import { isUserActivelyViewingChatConversation } from '../realtime/chatEvents';
import { logger } from '../utils/logger';

const BACKOFF_SECONDS = [30, 120, 600, 1800, 7200];

export function computeNextRetryAt(attempts: number, now: Date = new Date()): Date {
  const idx = Math.min(Math.max(0, attempts - 1), BACKOFF_SECONDS.length - 1);
  return new Date(now.getTime() + BACKOFF_SECONDS[idx] * 1000);
}

export interface OutboxProcessorDeps {
  emailProvider?: EmailProvider | null;
  pushProvider?: PushProvider | null;
  batchSize?: number;
}

export async function recoverStaleProcessingLocks(
  staleMinutes: number = 2,
): Promise<number> {
  const cutoff = new Date(Date.now() - staleMinutes * 60 * 1000);
  const res = await prisma.notificationOutbox.updateMany({
    where: {
      status: 'PROCESSING',
      lastAttemptAt: { lt: cutoff },
    },
    data: {
      status: 'FAILED',
      nextRetryAt: new Date(),
      lastError: 'Recovered stale PROCESSING lock',
    },
  });
  return res.count;
}

export async function claimPendingOutboxBatch(
  batchSize: number = 25,
): Promise<NotificationOutbox[]> {
  return prisma.$transaction(async tx => {
    const claimed = await tx.$queryRaw<NotificationOutbox[]>`
      UPDATE "NotificationOutbox"
      SET "status" = 'PROCESSING',
          "lastAttemptAt" = NOW(),
          "updatedAt" = NOW()
      WHERE "id" IN (
        SELECT "id"
        FROM "NotificationOutbox"
        WHERE "status" IN ('PENDING', 'FAILED')
          AND "nextRetryAt" <= NOW()
        ORDER BY "createdAt" ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *;
    `;
    return claimed;
  });
}

export async function processOutboxRecord(
  record: NotificationOutbox,
  deps: OutboxProcessorDeps,
): Promise<'SENT' | 'FAILED' | 'DEAD_LETTER'> {
  const now = new Date();
  const nextAttempts = record.attempts + 1;

  try {
    if (record.channel === OutboxChannel.RESEND) {
      if (!deps.emailProvider) {
        throw new Error('Email provider is not configured');
      }
      const payload = record.payload as Record<string, unknown>;
      const to = String(payload.to ?? '');
      if (!to) {
        throw new Error('Missing recipient email in outbox payload');
      }

      if (payload.templateType === 'EMPLOYEE_INVITATION') {
        const rendered = renderEmployeeInvitationEmail({
          fullName: String(payload.fullName ?? 'Team Member'),
          email: to,
          initialPassword: payload.initialPassword ? String(payload.initialPassword) : undefined,
          invitationToken: String(payload.invitationToken ?? ''),
          expiresHours: Number(payload.expiresHours ?? 72),
        });
        await deps.emailProvider.sendEmail({
          to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          idempotencyKey: record.idempotencyKey,
        });
      } else if (payload.templateType === 'MONTHLY_REPORT') {
        await deps.emailProvider.sendEmail({
          to,
          subject: String(payload.subject ?? 'Your TaskFlow Monthly Report'),
          html: String(payload.html ?? ''),
          text: String(payload.text ?? ''),
          idempotencyKey: record.idempotencyKey,
          suppressCc: payload.suppressCc !== false,
        });
      } else if (payload.templateType === 'MEETING_EMAIL') {
        const rendered = renderMeetingEmail({
          variant: String(payload.variant ?? 'INVITATION') as MeetingEmailTemplateInput['variant'],
          recipientName: String(payload.recipientName ?? 'Team Member'),
          meetingTitle: String(payload.meetingTitle ?? payload.title ?? 'Meeting'),
          description: payload.description ? String(payload.description) : null,
          objective: payload.objective ? String(payload.objective) : null,
          dateLabel: String(payload.dateLabel ?? ''),
          timeRangeLabel: String(payload.timeRangeLabel ?? ''),
          timeZone: String(payload.timeZone ?? 'UTC'),
          previousDateLabel: payload.previousDateLabel
            ? String(payload.previousDateLabel)
            : null,
          previousTimeRangeLabel: payload.previousTimeRangeLabel
            ? String(payload.previousTimeRangeLabel)
            : null,
          location: payload.location ? String(payload.location) : null,
          externalUrl: payload.externalUrl ? String(payload.externalUrl) : null,
          organizerName: payload.organizerName ? String(payload.organizerName) : null,
          participantNames: Array.isArray(payload.participantNames)
            ? payload.participantNames.map(String)
            : [],
          cancellationReason: payload.cancellationReason
            ? String(payload.cancellationReason)
            : null,
          reminderLeadLabel: payload.reminderLeadLabel
            ? String(payload.reminderLeadLabel)
            : null,
          submissionDeadlineLabel: payload.submissionDeadlineLabel
            ? String(payload.submissionDeadlineLabel)
            : null,
          reopenReason: payload.reopenReason ? String(payload.reopenReason) : null,
          reportSummary:
            payload.reportSummary && typeof payload.reportSummary === 'object'
              ? (payload.reportSummary as MeetingEmailTemplateInput['reportSummary'])
              : null,
        });
        await deps.emailProvider.sendEmail({
          to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          idempotencyKey: record.idempotencyKey,
          suppressCc: true,
        });
      } else {
        const rendered = renderNotificationEmail({
          title: String(payload.title ?? 'TaskFlow Update'),
          body: String(payload.body ?? ''),
          taskTitle: payload.taskTitle ? String(payload.taskTitle) : undefined,
          teamLeadName: payload.teamLeadName ? String(payload.teamLeadName) : undefined,
          teamMembers: Array.isArray(payload.teamMembers)
            ? payload.teamMembers.map(String)
            : undefined,
        });
        await deps.emailProvider.sendEmail({
          to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          idempotencyKey: record.idempotencyKey,
        });
      }
    } else if (record.channel === OutboxChannel.FCM) {
      const payload = record.payload as Record<string, unknown>;
      let remainingTtlSeconds: number | undefined;
      let expirationUnixSeconds: number | undefined;

      if (record.buzzerCallId) {
        const buzzerCall = await prisma.buzzerCall.findUnique({
          where: { id: record.buzzerCallId },
          select: { id: true, status: true, expiresAt: true },
        });
        if (!buzzerCall || buzzerCall.status !== 'PENDING' || buzzerCall.expiresAt <= now) {
          if (buzzerCall && buzzerCall.status === 'PENDING' && buzzerCall.expiresAt <= now) {
            await prisma.buzzerCall.updateMany({
              where: { id: buzzerCall.id, status: 'PENDING' },
              data: { status: 'EXPIRED' },
            });
          }
          await prisma.notificationOutbox.update({
            where: { id: record.id },
            data: {
              status: 'SENT',
              attempts: nextAttempts,
              sentAt: now,
              lastError: 'Suppressed push for non-pending or expired buzzer call',
            },
          });
          return 'SENT';
        }
        remainingTtlSeconds = Math.max(
          1,
          Math.ceil((buzzerCall.expiresAt.getTime() - now.getTime()) / 1000),
        );
        expirationUnixSeconds = Math.floor(buzzerCall.expiresAt.getTime() / 1000);
      }

      if (!deps.pushProvider) {
        throw new Error('FCM push provider is not configured');
      }

      const isChatMessage = Boolean(record.conversationId && record.messageId);
      if (isChatMessage && record.conversationId && record.messageId) {
        const [recipient, msg, participant, prefs] = await Promise.all([
          prisma.user.findUnique({
            where: { id: record.userId },
            select: { isActive: true, role: true },
          }),
          prisma.message.findUnique({
            where: { id: record.messageId },
            select: {
              id: true,
              conversationId: true,
              deletedAt: true,
              conversation: {
                select: {
                  type: true,
                  task: {
                    select: {
                      assigneeId: true,
                      assignments: {
                        where: { isActive: true },
                        select: { employeeId: true },
                      },
                    },
                  },
                  assignmentGroup: {
                    select: {
                      snapshots: {
                        where: { isActiveParticipant: true },
                        select: { employeeId: true },
                      },
                    },
                  },
                },
              },
            },
          }),
          prisma.conversationParticipant.findUnique({
            where: {
              conversationId_userId: {
                conversationId: record.conversationId,
                userId: record.userId,
              },
            },
            select: { isActive: true },
          }),
          prisma.notificationPreference.findUnique({
            where: { userId: record.userId },
            select: {
              pushEnabled: true,
              chatDirectPushEnabled: true,
              chatTaskPushEnabled: true,
              chatMuteActiveConversation: true,
            },
          }),
        ]);

        const effectivePrefs = prefs ?? {
          pushEnabled: true,
          chatDirectPushEnabled: true,
          chatTaskPushEnabled: true,
          chatMuteActiveConversation: true,
        };

        const hasTaskAccess =
          msg?.conversation.type !== 'TASK' ||
          recipient?.role === 'ADMIN' ||
          (msg.conversation.task !== null &&
            (msg.conversation.task.assigneeId === record.userId ||
              msg.conversation.task.assignments.some(
                a => a.employeeId === record.userId,
              ))) ||
          (msg.conversation.assignmentGroup !== null &&
            msg.conversation.assignmentGroup.snapshots.some(
              s => s.employeeId === record.userId,
            ));

        const categoryEnabled =
          msg?.conversation.type === 'DIRECT'
            ? effectivePrefs.chatDirectPushEnabled
            : effectivePrefs.chatTaskPushEnabled;

        const suppressedByViewing =
          effectivePrefs.chatMuteActiveConversation &&
          isUserActivelyViewingChatConversation(
            record.userId,
            record.conversationId,
          );

        let suppressReason: string | null = null;
        if (!recipient?.isActive || !participant?.isActive || !hasTaskAccess) {
          suppressReason = 'Suppressed chat push: inactive or revoked participant';
        } else if (!msg || msg.conversationId !== record.conversationId || msg.deletedAt) {
          suppressReason = 'Suppressed chat push: message no longer active';
        } else if (!effectivePrefs.pushEnabled || !categoryEnabled) {
          suppressReason = 'Suppressed chat push: disabled by user preferences';
        } else if (suppressedByViewing) {
          suppressReason = 'Suppressed chat push: recipient actively viewing conversation';
        }

        if (suppressReason) {
          await prisma.notificationOutbox.update({
            where: { id: record.id },
            data: {
              status: 'SENT',
              attempts: nextAttempts,
              sentAt: now,
              lastError: suppressReason,
            },
          });
          return 'SENT';
        }
      }

      const isMeetingUpdate = Boolean(record.meetingId);
      if (isMeetingUpdate && record.meetingId) {
        const [recipient, meeting] = await Promise.all([
          prisma.user.findUnique({
            where: { id: record.userId },
            select: { isActive: true },
          }),
          prisma.meeting.findUnique({
            where: { id: record.meetingId },
            select: {
              id: true,
              status: true,
              createdById: true,
              participants: {
                where: { employeeId: record.userId },
                select: { employeeId: true },
              },
            },
          }),
        ]);

        const isRemovalOrCancel =
          record.eventType === 'MEETING_CANCELLED' ||
          record.eventType === 'MEETING_PARTICIPANT_REMOVED' ||
          record.eventType === 'MEETING_SUBMISSION_CLOSED' ||
          record.eventType === 'MEETING_REPORT_READY';
        const hasMeetingMembership =
          meeting !== null &&
          (meeting.createdById === record.userId ||
            meeting.participants.length > 0);

        let meetingSuppressReason: string | null = null;
        if (!recipient?.isActive) {
          meetingSuppressReason = 'Suppressed meeting push: recipient inactive';
        } else if (!meeting) {
          meetingSuppressReason = 'Suppressed meeting push: meeting missing';
        } else if (
          !isRemovalOrCancel &&
          (meeting.status !== 'SCHEDULED' || !hasMeetingMembership)
        ) {
          meetingSuppressReason =
            'Suppressed meeting push: meeting no longer scheduled or access revoked';
        }

        if (meetingSuppressReason) {
          await prisma.notificationOutbox.update({
            where: { id: record.id },
            data: {
              status: 'SENT',
              attempts: nextAttempts,
              sentAt: now,
              lastError: meetingSuppressReason,
            },
          });
          return 'SENT';
        }
      }

      const deviceTokens = await prisma.deviceToken.findMany({
        where: { userId: record.userId },
        select: { fcmToken: true },
      });

      if (deviceTokens.length > 0) {
        const isBuzzer = record.eventType === 'BUZZER_CALL';
        const result = await deps.pushProvider.sendPush({
          tokens: deviceTokens.map(d => d.fcmToken),
          title: String(payload.title ?? 'TaskFlow'),
          body: String(payload.body ?? ''),
          data: (payload.data as Record<string, string>) ?? undefined,
          ...(isBuzzer
            ? {
                dataOnlyAndroid: true,
                android: {
                  channelId: String(payload.channelId ?? 'office_buzzer_v2'),
                  sound: String(payload.sound ?? 'office_buzzer'),
                  priority: 'high',
                  visibility: 'private',
                  ttlSeconds: remainingTtlSeconds ?? Number(payload.ttlSeconds ?? 120),
                },
                apns: {
                  sound: 'office_buzzer.wav',
                  category: 'BUZZER_CALL',
                  ...(expirationUnixSeconds !== undefined
                    ? { expirationUnixSeconds }
                    : {}),
                },
              }
            : isChatMessage
              ? {
                  android: {
                    channelId: 'chat_messages',
                    priority: 'high',
                    visibility: 'private',
                  },
                  apns: {
                    sound: 'default',
                  },
                }
              : isMeetingUpdate
                ? {
                    android: {
                      channelId: 'meeting_updates',
                      priority: 'high',
                      visibility: 'private',
                    },
                    apns: {
                      sound: 'default',
                    },
                  }
                : {}),
        });

        if (result.invalidTokens.length > 0) {
          await prisma.deviceToken.deleteMany({
            where: { fcmToken: { in: result.invalidTokens } },
          });
        }

        if (result.successCount > 0 && record.buzzerCallId) {
          await prisma.buzzerCall.updateMany({
            where: { id: record.buzzerCallId, pushSentAt: null },
            data: { pushSentAt: now, failureReason: null },
          });
        }

        if (result.successCount === 0 && result.transientErrors.length > 0) {
          throw new Error(result.transientErrors.join('; '));
        }

        if (result.successCount === 0 && result.invalidTokens.length > 0 && record.buzzerCallId) {
          await prisma.buzzerCall.updateMany({
            where: { id: record.buzzerCallId, status: 'PENDING' },
            data: {
              status: 'FAILED',
              failureReason: 'No valid registered device tokens for recipient',
            },
          });
        }
      } else if (record.buzzerCallId) {
        await prisma.buzzerCall.updateMany({
          where: { id: record.buzzerCallId, status: 'PENDING' },
          data: {
            failureReason: 'Recipient has no registered device push tokens',
          },
        });
      }
    }

    await prisma.notificationOutbox.update({
      where: { id: record.id },
      data: {
        status: 'SENT',
        attempts: nextAttempts,
        sentAt: now,
        lastError: null,
      },
    });

    if (record.monthlyReportDeliveryId) {
      await prisma.monthlyReportDelivery.updateMany({
        where: { id: record.monthlyReportDeliveryId },
        data: {
          status: 'SENT',
          sentAt: now,
          lastError: null,
          failedAt: null,
        },
      });
    }
    return 'SENT';
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message.slice(0, 500) : 'Unknown delivery error';
    const isDeadLetter = nextAttempts >= record.maxAttempts;
    const nextStatus = isDeadLetter ? 'DEAD_LETTER' : 'FAILED';

    await prisma.notificationOutbox.update({
      where: { id: record.id },
      data: {
        status: nextStatus,
        attempts: nextAttempts,
        lastError: errorMessage,
        nextRetryAt: isDeadLetter ? now : computeNextRetryAt(nextAttempts, now),
      },
    });

    if (record.buzzerCallId) {
      await prisma.buzzerCall.updateMany({
        where: { id: record.buzzerCallId, status: 'PENDING' },
        data: isDeadLetter
          ? { status: 'FAILED', failureReason: errorMessage }
          : { failureReason: errorMessage },
      });
    }

    if (record.monthlyReportDeliveryId) {
      await prisma.monthlyReportDelivery.updateMany({
        where: { id: record.monthlyReportDeliveryId },
        data: {
          status: isDeadLetter ? 'DEAD_LETTER' : 'FAILED',
          lastError: errorMessage,
          ...(isDeadLetter ? { failedAt: now } : {}),
        },
      });
    }

    logger.warn(
      {
        outboxId: record.id,
        channel: record.channel,
        attempts: nextAttempts,
        status: nextStatus,
        error: errorMessage,
      },
      'Outbox delivery attempt failed',
    );

    return nextStatus;
  }
}

export async function runOutboxCycle(deps: OutboxProcessorDeps): Promise<number> {
  await recoverStaleProcessingLocks();
  const batch = await claimPendingOutboxBatch(deps.batchSize ?? 25);
  for (const record of batch) {
    await processOutboxRecord(record, deps);
  }
  return batch.length;
}
