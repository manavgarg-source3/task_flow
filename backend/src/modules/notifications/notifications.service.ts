import crypto from 'crypto';
import { OutboxChannel, Prisma } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import { hashPassword, validatePasswordPolicy } from '../../utils/password';

export async function listUserNotifications(
  userId: string,
  page: number,
  limit: number,
) {
  const where = { userId, type: { not: 'BUZZER_CALL' as const } };
  const skip = (page - 1) * limit;

  const [total, unreadCount, items] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { ...where, isRead: false } }),
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      select: {
        id: true,
        taskId: true,
        meetingId: true,
        teamId: true,
        assignmentGroupId: true,
        type: true,
        title: true,
        body: true,
        isRead: true,
        readAt: true,
        metadata: true,
        createdAt: true,
      },
    }),
  ]);

  return {
    items,
    unreadCount,
    meta: {
      page,
      limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
) {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
    select: { id: true, isRead: true, readAt: true },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Notification not found');
  }

  if (existing.isRead) {
    return existing;
  }

  return prisma.notification.update({
    where: { id: notificationId },
    data: { isRead: true, readAt: new Date() },
    select: { id: true, isRead: true, readAt: true },
  });
}

export async function markAllNotificationsRead(userId: string): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return result.count;
}

const PREFERENCE_SELECT = {
  pushEnabled: true,
  emailEnabled: true,
  deadlineReminders: true,
  buzzerEnabled: true,
  chatDirectPushEnabled: true,
  chatTaskPushEnabled: true,
  chatMuteActiveConversation: true,
  updatedAt: true,
} as const;

export async function getNotificationPreferences(userId: string) {
  return prisma.notificationPreference.upsert({
    where: { userId },
    update: {},
    create: {
      userId,
      pushEnabled: true,
      emailEnabled: true,
      deadlineReminders: true,
      buzzerEnabled: true,
      chatDirectPushEnabled: true,
      chatTaskPushEnabled: true,
      chatMuteActiveConversation: true,
    },
    select: PREFERENCE_SELECT,
  });
}

export async function updateNotificationPreferences(
  userId: string,
  input: {
    pushEnabled?: boolean;
    emailEnabled?: boolean;
    deadlineReminders?: boolean;
    buzzerEnabled?: boolean;
    chatDirectPushEnabled?: boolean;
    chatTaskPushEnabled?: boolean;
    chatMuteActiveConversation?: boolean;
  },
) {
  return prisma.notificationPreference.upsert({
    where: { userId },
    update: {
      ...(input.pushEnabled !== undefined ? { pushEnabled: input.pushEnabled } : {}),
      ...(input.emailEnabled !== undefined
        ? { emailEnabled: input.emailEnabled }
        : {}),
      ...(input.deadlineReminders !== undefined
        ? { deadlineReminders: input.deadlineReminders }
        : {}),
      ...(input.buzzerEnabled !== undefined
        ? { buzzerEnabled: input.buzzerEnabled }
        : {}),
      ...(input.chatDirectPushEnabled !== undefined
        ? { chatDirectPushEnabled: input.chatDirectPushEnabled }
        : {}),
      ...(input.chatTaskPushEnabled !== undefined
        ? { chatTaskPushEnabled: input.chatTaskPushEnabled }
        : {}),
      ...(input.chatMuteActiveConversation !== undefined
        ? { chatMuteActiveConversation: input.chatMuteActiveConversation }
        : {}),
    },
    create: {
      userId,
      pushEnabled: input.pushEnabled ?? true,
      emailEnabled: input.emailEnabled ?? true,
      deadlineReminders: input.deadlineReminders ?? true,
      buzzerEnabled: input.buzzerEnabled ?? true,
      chatDirectPushEnabled: input.chatDirectPushEnabled ?? true,
      chatTaskPushEnabled: input.chatTaskPushEnabled ?? true,
      chatMuteActiveConversation: input.chatMuteActiveConversation ?? true,
    },
    select: PREFERENCE_SELECT,
  });
}

export async function registerDeviceToken(
  userId: string,
  input: { fcmToken: string; platform: 'ios' | 'android' },
) {
  const now = new Date();
  return prisma.deviceToken.upsert({
    where: { fcmToken: input.fcmToken },
    update: {
      userId,
      platform: input.platform,
      lastSeenAt: now,
    },
    create: {
      userId,
      fcmToken: input.fcmToken,
      platform: input.platform,
      lastSeenAt: now,
    },
    select: {
      id: true,
      platform: true,
      lastSeenAt: true,
    },
  });
}

export async function revokeDeviceToken(
  userId: string,
  fcmToken: string,
): Promise<boolean> {
  const result = await prisma.deviceToken.deleteMany({
    where: { userId, fcmToken },
  });
  return result.count > 0;
}

export function hashInvitationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function createEmployeeInvitationOutbox(
  tx: Prisma.TransactionClient,
  params: { userId: string; email: string; fullName: string; initialPassword?: string },
): Promise<void> {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashInvitationToken(rawToken);
  const expiresHours = 72;
  const expiresAt = new Date(Date.now() + expiresHours * 60 * 60 * 1000);

  await tx.employeeInvitationToken.create({
    data: {
      userId: params.userId,
      tokenHash,
      expiresAt,
    },
  });

  await tx.notificationOutbox.create({
    data: {
      idempotencyKey: `EMPLOYEE_INVITATION:${params.userId}:${tokenHash.slice(0, 16)}:RESEND`,
      userId: params.userId,
      channel: OutboxChannel.RESEND,
      eventType: 'TASK_ASSIGNED', // Metadata templateType distinguishes invitation email
      status: 'PENDING',
      payload: {
        templateType: 'EMPLOYEE_INVITATION',
        to: params.email,
        fullName: params.fullName,
        invitationToken: rawToken,
        ...(params.initialPassword ? { initialPassword: params.initialPassword } : {}),
        expiresHours,
      },
    },
  });
}

export async function acceptEmployeeInvitation(input: {
  token: string;
  newPassword: string;
}): Promise<{ activated: boolean }> {
  const policy = validatePasswordPolicy(input.newPassword);
  if (!policy.valid) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Password does not meet policy requirements',
      policy.issues.map(issue => ({ field: 'newPassword', issue })),
    );
  }

  const tokenHash = hashInvitationToken(input.token);
  const now = new Date();
  const passwordHash = await hashPassword(input.newPassword);

  await prisma.$transaction(async tx => {
    const invite = await tx.employeeInvitationToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, isActive: true } } },
    });

    if (!invite || invite.usedAt !== null || invite.expiresAt <= now) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid or expired invitation token');
    }

    if (!invite.user.isActive) {
      throw new AppError(403, 'ACCOUNT_DEACTIVATED', 'Account is deactivated');
    }

    const consumed = await tx.employeeInvitationToken.updateMany({
      where: { id: invite.id, usedAt: null },
      data: { usedAt: now },
    });
    if (consumed.count !== 1) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invitation token already used');
    }

    await tx.user.update({
      where: { id: invite.userId },
      data: {
        passwordHash,
        mustChangePassword: false,
      },
    });
  });

  return { activated: true };
}
