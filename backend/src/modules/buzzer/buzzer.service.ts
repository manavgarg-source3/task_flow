import crypto from 'crypto';
import { BuzzerPace, BuzzerStatus, OutboxChannel, Prisma, UserRole } from '@prisma/client';
import { AppEnv } from '../../config/env';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';

const buzzerInclude = {
  sender: {
    select: {
      id: true,
      fullName: true,
      jobTitle: true,
    },
  },
  recipient: {
    select: {
      id: true,
      fullName: true,
      jobTitle: true,
      isActive: true,
    },
  },
  outboxEvents: {
    where: { channel: OutboxChannel.FCM },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    select: {
      status: true,
      sentAt: true,
      lastError: true,
    },
  },
} satisfies Prisma.BuzzerCallInclude;

type BuzzerWithRelations = Prisma.BuzzerCallGetPayload<{
  include: typeof buzzerInclude;
}>;

function serializeBuzzerCall(record: BuzzerWithRelations) {
  const latestOutbox = record.outboxEvents[0] ?? null;
  const pushSentAt = record.pushSentAt ?? null;
  return {
    id: record.id,
    senderId: record.senderId,
    recipientId: record.recipientId,
    sender: record.sender,
    recipient: record.recipient,
    message: record.message ?? null,
    pace: record.pace,
    status: record.status,
    pushDispatched: pushSentAt !== null,
    pushSentAt: pushSentAt ? pushSentAt.toISOString() : null,
    outboxStatus: latestOutbox?.status ?? null,
    failureReason: record.failureReason ?? latestOutbox?.lastError ?? null,
    createdAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt.toISOString(),
    acknowledgedAt: record.acknowledgedAt ? record.acknowledgedAt.toISOString() : null,
    cancelledAt: record.cancelledAt ? record.cancelledAt.toISOString() : null,
  };
}

export async function expireStaleBuzzerCalls(now: Date = new Date()): Promise<number> {
  const result = await prisma.buzzerCall.updateMany({
    where: {
      status: BuzzerStatus.PENDING,
      expiresAt: { lte: now },
    },
    data: {
      status: BuzzerStatus.EXPIRED,
    },
  });
  return result.count;
}

export async function createBuzzerCall(
  senderId: string,
  input: {
    recipientId: string;
    message?: string;
    pace?: BuzzerPace;
    clientRequestId?: string;
  },
  env: Pick<AppEnv, 'BUZZER_EXPIRY_SECONDS'>,
) {
  if (input.clientRequestId) {
    const existing = await prisma.buzzerCall.findUnique({
      where: { clientRequestId: input.clientRequestId },
      include: buzzerInclude,
    });
    if (existing) {
      if (existing.senderId !== senderId) {
        throw new AppError(409, 'CONFLICT', 'Duplicate clientRequestId');
      }
      return serializeBuzzerCall(existing);
    }
  }

  if (input.recipientId === senderId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Cannot send a buzzer call to yourself');
  }

  const now = new Date();
  await expireStaleBuzzerCalls(now);

  const [sender, recipient] = await Promise.all([
    prisma.user.findUnique({
      where: { id: senderId },
      select: { id: true, fullName: true, role: true, isActive: true },
    }),
    prisma.user.findUnique({
      where: { id: input.recipientId },
      select: {
        id: true,
        fullName: true,
        role: true,
        isActive: true,
        notificationPref: {
          select: {
            pushEnabled: true,
            buzzerEnabled: true,
          },
        },
      },
    }),
  ]);

  if (!sender || !sender.isActive) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid sender account');
  }

  if (!recipient) {
    throw new AppError(404, 'NOT_FOUND', 'Recipient employee not found');
  }

  if (recipient.role !== UserRole.EMPLOYEE) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Buzzer calls can only be sent to Employee accounts',
    );
  }

  if (!recipient.isActive) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      'Cannot call a deactivated employee',
    );
  }

  const normalizedMessage = input.message?.trim() ? input.message.trim() : null;
  const pace = input.pace ?? BuzzerPace.NORMAL;
  const expiresAt = new Date(now.getTime() + env.BUZZER_EXPIRY_SECONDS * 1000);
  const prefs = recipient.notificationPref ?? {
    pushEnabled: true,
    buzzerEnabled: true,
  };
  const shouldEnqueuePush = prefs.pushEnabled && prefs.buzzerEnabled;

  const created = await prisma.$transaction(async tx => {
    const buzzerCall = await tx.buzzerCall.create({
      data: {
        senderId,
        recipientId: recipient.id,
        message: normalizedMessage,
        pace,
        status: BuzzerStatus.PENDING,
        clientRequestId: input.clientRequestId ?? null,
        expiresAt,
        failureReason: shouldEnqueuePush
          ? null
          : 'Recipient has disabled buzzer or push notifications',
      },
    });

    await tx.taskActivity.create({
      data: {
        actorId: senderId,
        targetUserId: recipient.id,
        type: 'BUZZER_SENT',
        summary: `Sent office buzzer call to ${recipient.fullName}`,
        metadata: {
          buzzerCallId: buzzerCall.id,
          expiresAt: expiresAt.toISOString(),
        },
      },
    });

    if (shouldEnqueuePush) {
      await tx.notificationOutbox.create({
        data: {
          idempotencyKey: crypto
            .createHash('sha256')
            .update(`BUZZER_CALL:${buzzerCall.id}:${recipient.id}:FCM`)
            .digest('hex'),
          userId: recipient.id,
          buzzerCallId: buzzerCall.id,
          channel: OutboxChannel.FCM,
          eventType: 'BUZZER_CALL',
          status: 'PENDING',
          payload: {
            title: 'Boss is calling you',
            // Keep lock-screen body non-sensitive (message & full details load inside authenticated screen)
            body: 'Your manager is calling you. Open TaskFlow to respond.',
            channelId: 'office_buzzer_v2',
            sound: 'office_buzzer',
            ttlSeconds: env.BUZZER_EXPIRY_SECONDS,
            expiresAtIso: expiresAt.toISOString(),
            data: {
              type: 'BUZZER_CALL',
              eventType: 'BUZZER_CALL',
              buzzerId: buzzerCall.id,
              senderName: sender.fullName,
              pace,
              targetScreen: 'BuzzerCall',
              createdAt: buzzerCall.createdAt.toISOString(),
              expiresAt: expiresAt.toISOString(),
            },
          },
        },
      });
    }

    return tx.buzzerCall.findUniqueOrThrow({
      where: { id: buzzerCall.id },
      include: buzzerInclude,
    });
  });

  return serializeBuzzerCall(created);
}

export async function listSentBuzzerCalls(
  senderId: string,
  params: { page: number; limit: number; status?: BuzzerStatus },
) {
  await expireStaleBuzzerCalls();

  const where: Prisma.BuzzerCallWhereInput = {
    senderId,
    ...(params.status ? { status: params.status } : {}),
  };
  const skip = (params.page - 1) * params.limit;

  const [total, items] = await Promise.all([
    prisma.buzzerCall.count({ where }),
    prisma.buzzerCall.findMany({
      where,
      include: buzzerInclude,
      orderBy: { createdAt: 'desc' },
      skip,
      take: params.limit,
    }),
  ]);

  return {
    items: items.map(serializeBuzzerCall),
    meta: {
      page: params.page,
      limit: params.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function listReceivedBuzzerCalls(
  recipientId: string,
  params: { page: number; limit: number; status?: BuzzerStatus },
) {
  await expireStaleBuzzerCalls();

  const where: Prisma.BuzzerCallWhereInput = {
    recipientId,
    ...(params.status ? { status: params.status } : {}),
  };
  const skip = (params.page - 1) * params.limit;

  const [total, items] = await Promise.all([
    prisma.buzzerCall.count({ where }),
    prisma.buzzerCall.findMany({
      where,
      include: buzzerInclude,
      orderBy: { createdAt: 'desc' },
      skip,
      take: params.limit,
    }),
  ]);

  return {
    items: items.map(serializeBuzzerCall),
    meta: {
      page: params.page,
      limit: params.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function getBuzzerCallById(
  buzzerId: string,
  auth: { userId: string; role: UserRole },
) {
  await expireStaleBuzzerCalls();

  const record = await prisma.buzzerCall.findUnique({
    where: { id: buzzerId },
    include: buzzerInclude,
  });

  if (!record) {
    throw new AppError(404, 'NOT_FOUND', 'Buzzer call not found');
  }

  const canView =
    auth.role === UserRole.ADMIN ||
    record.senderId === auth.userId ||
    record.recipientId === auth.userId;

  if (!canView) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this buzzer call');
  }

  return serializeBuzzerCall(record);
}

export async function acknowledgeBuzzerCall(
  buzzerId: string,
  recipientId: string,
) {
  const now = new Date();
  await expireStaleBuzzerCalls(now);

  const result = await prisma.$transaction(async tx => {
    const existing = await tx.buzzerCall.findUnique({
      where: { id: buzzerId },
      include: buzzerInclude,
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Buzzer call not found');
    }

    if (existing.recipientId !== recipientId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the designated employee can acknowledge this buzzer call',
      );
    }

    if (existing.status === BuzzerStatus.ACKNOWLEDGED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Buzzer call has already been acknowledged',
      );
    }

    if (existing.status === BuzzerStatus.EXPIRED || existing.expiresAt <= now) {
      if (existing.status === BuzzerStatus.PENDING) {
        await tx.buzzerCall.updateMany({
          where: { id: buzzerId, status: BuzzerStatus.PENDING },
          data: { status: BuzzerStatus.EXPIRED },
        });
      }
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Cannot acknowledge an expired buzzer call',
      );
    }

    if (existing.status === BuzzerStatus.CANCELLED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Cannot acknowledge a cancelled buzzer call',
      );
    }

    if (existing.status === BuzzerStatus.FAILED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Cannot acknowledge a failed buzzer call',
      );
    }

    const updated = await tx.buzzerCall.updateMany({
      where: {
        id: buzzerId,
        recipientId,
        status: BuzzerStatus.PENDING,
        expiresAt: { gt: now },
      },
      data: {
        status: BuzzerStatus.ACKNOWLEDGED,
        acknowledgedAt: now,
      },
    });

    if (updated.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Buzzer call is no longer pending acknowledgement',
      );
    }

    await tx.taskActivity.create({
      data: {
        actorId: recipientId,
        targetUserId: existing.senderId,
        type: 'BUZZER_ACKNOWLEDGED',
        summary: `${existing.recipient.fullName} acknowledged office buzzer ("I'm Coming")`,
        metadata: {
          buzzerCallId: existing.id,
          acknowledgedAt: now.toISOString(),
        },
      },
    });

    return tx.buzzerCall.findUniqueOrThrow({
      where: { id: buzzerId },
      include: buzzerInclude,
    });
  });

  return serializeBuzzerCall(result);
}

export async function cancelBuzzerCall(
  buzzerId: string,
  auth: { userId: string; role: UserRole },
) {
  const now = new Date();
  await expireStaleBuzzerCalls(now);

  const result = await prisma.$transaction(async tx => {
    const existing = await tx.buzzerCall.findUnique({
      where: { id: buzzerId },
      include: buzzerInclude,
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Buzzer call not found');
    }

    const canCancel = auth.role === UserRole.ADMIN || existing.senderId === auth.userId;
    if (!canCancel) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the sender or an administrator can cancel this buzzer call',
      );
    }

    if (existing.status !== BuzzerStatus.PENDING) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot cancel a buzzer call in ${existing.status} state`,
      );
    }

    const updated = await tx.buzzerCall.updateMany({
      where: {
        id: buzzerId,
        status: BuzzerStatus.PENDING,
        expiresAt: { gt: now },
      },
      data: {
        status: BuzzerStatus.CANCELLED,
        cancelledAt: now,
      },
    });

    if (updated.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Buzzer call is no longer pending',
      );
    }

    await tx.taskActivity.create({
      data: {
        actorId: auth.userId,
        targetUserId: existing.recipientId,
        type: 'BUZZER_CANCELLED',
        summary: `Cancelled office buzzer call to ${existing.recipient.fullName}`,
        metadata: {
          buzzerCallId: existing.id,
          cancelledAt: now.toISOString(),
        },
      },
    });

    return tx.buzzerCall.findUniqueOrThrow({
      where: { id: buzzerId },
      include: buzzerInclude,
    });
  });

  return serializeBuzzerCall(result);
}
