import crypto from 'crypto';
import {
  ConversationType,
  NotificationType,
  OutboxChannel,
  Prisma,
  UserRole,
} from '@prisma/client';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { AuthContext } from '../../types/express';
import {
  ChatDeliveryUpdateItem,
  ChatMessageReactionGroup,
  ChatRealtimeMessageDto,
  ChatReplyPreviewDto,
  MessageDeliverySummary,
  SystemTaskEventMetadata,
  evaluateChatPushEligibility,
  isUserActivelyViewingChatConversation,
  publishChatConversationUpdated,
  publishChatDeliveryUpdated,
  publishChatMessageCreated,
  publishChatMessageDeleted,
  publishChatMessageEdited,
  publishChatMessageReactionUpdated,
  publishChatReadUpdated,
  publishChatUnreadUpdated,
  publishRevokeConversationParticipants,
} from '../../realtime/chatEvents';
import {
  CreateDirectConversationInput,
  EditMessageInput,
  ListConversationsQuery,
  ListMessagesQuery,
  SearchMessagesQuery,
  SendMessageInput,
} from './chat.schema';

export const DELETED_MESSAGE_PLACEHOLDER = 'This message was deleted';
export const CHAT_EDIT_WINDOW_MS = 15 * 60 * 1000;

const MESSAGE_WITH_REPLY_INCLUDE = {
  sender: { select: { id: true, fullName: true, jobTitle: true, role: true } },
  replyToMessage: {
    select: {
      id: true,
      senderId: true,
      senderType: true,
      messageType: true,
      content: true,
      deletedAt: true,
      sender: { select: { fullName: true } },
    },
  },
} as const;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildDirectPairKey(userA: string, userB: string): string {
  const [first, second] = [userA, userB].sort();
  return `${first}:${second}`;
}

export function encodeChatCursor(ts: Date, id: string): string {
  return `${ts.toISOString()}|${id}`;
}

export function decodeChatCursor(cursor: string): { ts: Date; id: string } {
  const parts = cursor.split('|');
  if (parts.length !== 2) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid pagination cursor');
  }
  const [iso, id] = parts;
  const ts = new Date(iso);
  if (Number.isNaN(ts.getTime()) || !UUID_REGEX.test(id)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid pagination cursor');
  }
  return { ts, id };
}

const SAFE_PARTICIPANT_SELECT = {
  id: true,
  fullName: true,
  jobTitle: true,
  role: true,
  isActive: true,
  chatPresence: {
    select: {
      isOnline: true,
      lastSeenAt: true,
    },
  },
} as const;

function mapSafeParticipant<
  T extends {
    id: string;
    fullName: string;
    jobTitle: string | null;
    role: UserRole;
    isActive: boolean;
    chatPresence?: { isOnline: boolean; lastSeenAt: Date | null } | null;
  },
>(user: T) {
  return {
    id: user.id,
    fullName: user.fullName,
    jobTitle: user.jobTitle,
    role: user.role,
    isActive: user.isActive,
    isOnline: user.chatPresence?.isOnline ?? false,
    lastSeenAt: user.chatPresence?.lastSeenAt
      ? user.chatPresence.lastSeenAt.toISOString()
      : null,
  };
}

function summarizeReceipts(
  rows: Array<{ deliveredAt: Date | null; readAt: Date | null }>,
): MessageDeliverySummary {
  const totalRecipients = rows.length;
  let deliveredCount = 0;
  let readCount = 0;
  let earliestDeliveredMs: number | null = null;
  let earliestReadMs: number | null = null;

  for (const r of rows) {
    if (r.deliveredAt) {
      deliveredCount += 1;
      const ms = r.deliveredAt.getTime();
      if (earliestDeliveredMs === null || ms < earliestDeliveredMs) {
        earliestDeliveredMs = ms;
      }
    }
    if (r.readAt) {
      readCount += 1;
      const ms = r.readAt.getTime();
      if (earliestReadMs === null || ms < earliestReadMs) {
        earliestReadMs = ms;
      }
    }
  }

  const state =
    readCount > 0 ? 'READ' : deliveredCount > 0 ? 'DELIVERED' : 'SENT';

  return {
    state,
    totalRecipients,
    deliveredCount,
    readCount,
    deliveredAt:
      earliestDeliveredMs !== null
        ? new Date(earliestDeliveredMs).toISOString()
        : null,
    readAt:
      earliestReadMs !== null ? new Date(earliestReadMs).toISOString() : null,
  };
}

async function fetchReceiptSummariesMap(
  messageIds: string[],
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<Map<string, MessageDeliverySummary>> {
  const result = new Map<string, MessageDeliverySummary>();
  if (messageIds.length === 0) {
    return result;
  }

  const rows = await db.messageReceipt.findMany({
    where: { messageId: { in: messageIds } },
    select: { messageId: true, deliveredAt: true, readAt: true },
  });

  const grouped = new Map<
    string,
    Array<{ deliveredAt: Date | null; readAt: Date | null }>
  >();
  for (const row of rows) {
    const bucket = grouped.get(row.messageId) ?? [];
    bucket.push({ deliveredAt: row.deliveredAt, readAt: row.readAt });
    grouped.set(row.messageId, bucket);
  }

  for (const msgId of messageIds) {
    result.set(msgId, summarizeReceipts(grouped.get(msgId) ?? []));
  }
  return result;
}

async function fetchReactionsMap(
  messageIds: string[],
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<Map<string, ChatMessageReactionGroup[]>> {
  const result = new Map<string, ChatMessageReactionGroup[]>();
  if (messageIds.length === 0) {
    return result;
  }

  const rows = await db.messageReaction.findMany({
    where: { messageId: { in: messageIds } },
    include: {
      user: { select: { id: true, fullName: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const byMsg = new Map<
    string,
    Map<string, Array<{ id: string; fullName: string }>>
  >();

  for (const row of rows) {
    let emojiMap = byMsg.get(row.messageId);
    if (!emojiMap) {
      emojiMap = new Map();
      byMsg.set(row.messageId, emojiMap);
    }
    const users = emojiMap.get(row.emoji) ?? [];
    users.push({ id: row.user.id, fullName: row.user.fullName });
    emojiMap.set(row.emoji, users);
  }

  for (const msgId of messageIds) {
    const emojiMap = byMsg.get(msgId);
    if (!emojiMap) {
      result.set(msgId, []);
      continue;
    }
    const groups: ChatMessageReactionGroup[] = [];
    for (const [emoji, users] of emojiMap.entries()) {
      groups.push({ emoji, count: users.length, users });
    }
    result.set(msgId, groups);
  }

  return result;
}

function buildReplyPreviewDto(
  replyTo?: {
    id: string;
    senderId: string | null;
    senderType: 'USER' | 'SYSTEM';
    messageType: 'TEXT' | 'SYSTEM_EVENT';
    content: string;
    deletedAt: Date | null;
    sender?: { fullName: string } | null;
  } | null,
): ChatReplyPreviewDto | null {
  if (!replyTo) {
    return null;
  }
  const isDeleted = Boolean(replyTo.deletedAt);
  return {
    id: replyTo.id,
    senderId: replyTo.senderId,
    senderName:
      replyTo.senderType === 'SYSTEM'
        ? 'System'
        : replyTo.sender?.fullName ?? 'User',
    senderType: replyTo.senderType,
    messageType: replyTo.messageType,
    isDeleted,
    previewText: isDeleted
      ? DELETED_MESSAGE_PLACEHOLDER
      : replyTo.content.slice(0, 140),
  };
}

function toChatMessageDto(
  m: {
    id: string;
    conversationId: string;
    senderId: string | null;
    senderType: 'USER' | 'SYSTEM';
    messageType: 'TEXT' | 'SYSTEM_EVENT';
    clientMessageId: string | null;
    content: string;
    metadata: Prisma.JsonValue | null;
    replyToMessageId: string | null;
    replyToMessage?: {
      id: string;
      senderId: string | null;
      senderType: 'USER' | 'SYSTEM';
      messageType: 'TEXT' | 'SYSTEM_EVENT';
      content: string;
      deletedAt: Date | null;
      sender?: { fullName: string } | null;
    } | null;
    sender: {
      id: string;
      fullName: string;
      jobTitle: string | null;
      role: UserRole;
    } | null;
    editedAt: Date | null;
    deletedAt: Date | null;
    deletedById: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  deliverySummary: MessageDeliverySummary | null,
  reactions: ChatMessageReactionGroup[] = [],
): ChatRealtimeMessageDto {
  const isSystem = m.senderType === 'SYSTEM';
  const isDeleted = Boolean(m.deletedAt);
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderId: m.senderId,
    senderType: m.senderType,
    messageType: m.messageType,
    clientMessageId: m.clientMessageId,
    content: isDeleted ? DELETED_MESSAGE_PLACEHOLDER : m.content,
    metadata: (m.metadata as Record<string, unknown> | null) ?? null,
    replyToMessageId: m.replyToMessageId,
    replyTo: buildReplyPreviewDto(m.replyToMessage),
    reactions,
    sender: isSystem
      ? null
      : m.sender
        ? {
            id: m.sender.id,
            fullName: m.sender.fullName,
            jobTitle: m.sender.jobTitle,
            role: m.sender.role,
          }
        : null,
    deliveryState: isSystem ? null : deliverySummary?.state ?? 'SENT',
    deliverySummary: isSystem ? null : deliverySummary,
    isDeleted,
    deletedAt: m.deletedAt ? m.deletedAt.toISOString() : null,
    deletedById: m.deletedById,
    editedAt: m.editedAt ? m.editedAt.toISOString() : null,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

/**
 * Ensures canonical TASK conversation exists and synchronizes active participants.
 * Safe to invoke inside task creation, single-assignee reassignment, or assignment updates.
 */
export async function syncTaskConversationParticipantsInTx(
  tx: Prisma.TransactionClient,
  taskId: string,
  options: { deactivateUserIds?: string[]; reactivateUserIds?: string[] } = {},
) {
  const task = await tx.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      createdById: true,
      assigneeId: true,
      createdBy: { select: { organizationId: true } },
      assignments: {
        where: { isActive: true },
        select: { employeeId: true },
      },
    },
  });

  if (!task) {
    return null;
  }

  // Ensure canonical TASK conversation row without race-condition failures
  await tx.$executeRaw`
    INSERT INTO "Conversation" (
      "id",
      "organizationId",
      "type",
      "taskId",
      "directPairKey",
      "createdById",
      "createdAt",
      "updatedAt"
    )
    VALUES (
      ${crypto.randomUUID()}::uuid,
      ${task.createdBy.organizationId}::uuid,
      'TASK'::"ConversationType",
      ${task.id}::uuid,
      NULL,
      ${task.createdById}::uuid,
      NOW(),
      NOW()
    )
    ON CONFLICT ("taskId") DO NOTHING
  `;

  const conversation = await tx.conversation.findUniqueOrThrow({
    where: { taskId: task.id },
    select: {
      id: true,
      participants: {
        where: { isActive: false },
        select: { userId: true },
      },
    },
  });

  const deactivateSet = new Set(options.deactivateUserIds ?? []);
  const reactivateSet = new Set(options.reactivateUserIds ?? []);
  // Ensure task creator & current assignee remain active unless explicitly excluded
  deactivateSet.delete(task.createdById);
  deactivateSet.delete(task.assigneeId);

  const previouslyRevokedSet = new Set(
    conversation.participants
      .map(p => p.userId)
      .filter(
        userId =>
          userId !== task.createdById &&
          userId !== task.assigneeId &&
          !reactivateSet.has(userId),
      ),
  );

  const activeUserIds = Array.from(
    new Set([
      task.createdById,
      task.assigneeId,
      ...Array.from(reactivateSet),
      ...task.assignments
        .map(a => a.employeeId)
        .filter(
          empId => !deactivateSet.has(empId) && !previouslyRevokedSet.has(empId),
        ),
    ]),
  );

  if (deactivateSet.size > 0) {
    await tx.conversationParticipant.updateMany({
      where: {
        conversationId: conversation.id,
        userId: { in: Array.from(deactivateSet) },
        isActive: true,
      },
      data: { isActive: false },
    });
  }

  for (const userId of activeUserIds) {
    await tx.$executeRaw`
      INSERT INTO "ConversationParticipant" (
        "id",
        "conversationId",
        "userId",
        "joinedAt",
        "isActive",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()}::uuid,
        ${conversation.id}::uuid,
        ${userId}::uuid,
        NOW(),
        true,
        NOW(),
        NOW()
      )
      ON CONFLICT ("conversationId", "userId")
      DO UPDATE SET "isActive" = true, "updatedAt" = NOW()
    `;
  }

  return conversation.id;
}

/**
 * Ensures canonical TASK conversation exists for an Individual-mode assignment batch
 * and syncs active participants strictly from the immutable snapshot rows (never current Team roster).
 */
export async function syncBatchConversationParticipantsInTx(
  tx: Prisma.TransactionClient,
  assignmentGroupId: string,
  options: { deactivateUserIds?: string[]; reactivateUserIds?: string[] } = {},
) {
  const group = await tx.taskAssignmentGroup.findUnique({
    where: { id: assignmentGroupId },
    select: {
      id: true,
      organizationId: true,
      createdById: true,
      snapshots: {
        where: { isActiveParticipant: true },
        select: { employeeId: true },
      },
    },
  });

  if (!group) {
    return null;
  }

  await tx.$executeRaw`
    INSERT INTO "Conversation" (
      "id",
      "organizationId",
      "type",
      "taskId",
      "assignmentGroupId",
      "directPairKey",
      "createdById",
      "createdAt",
      "updatedAt"
    )
    VALUES (
      ${crypto.randomUUID()}::uuid,
      ${group.organizationId}::uuid,
      'TASK'::"ConversationType",
      NULL,
      ${group.id}::uuid,
      NULL,
      ${group.createdById}::uuid,
      NOW(),
      NOW()
    )
    ON CONFLICT ("assignmentGroupId") DO NOTHING
  `;

  const conversation = await tx.conversation.findUniqueOrThrow({
    where: { assignmentGroupId: group.id },
    select: {
      id: true,
      participants: {
        where: { isActive: false },
        select: { userId: true },
      },
    },
  });

  const deactivateSet = new Set(options.deactivateUserIds ?? []);
  const reactivateSet = new Set(options.reactivateUserIds ?? []);
  deactivateSet.delete(group.createdById);

  const previouslyRevokedSet = new Set(
    conversation.participants
      .map(p => p.userId)
      .filter(userId => userId !== group.createdById && !reactivateSet.has(userId)),
  );

  const activeUserIds = Array.from(
    new Set([
      group.createdById,
      ...Array.from(reactivateSet),
      ...group.snapshots
        .map(s => s.employeeId)
        .filter(
          empId => !deactivateSet.has(empId) && !previouslyRevokedSet.has(empId),
        ),
    ]),
  );

  if (deactivateSet.size > 0) {
    await tx.conversationParticipant.updateMany({
      where: {
        conversationId: conversation.id,
        userId: { in: Array.from(deactivateSet) },
        isActive: true,
      },
      data: { isActive: false },
    });
  }

  for (const userId of activeUserIds) {
    await tx.$executeRaw`
      INSERT INTO "ConversationParticipant" (
        "id",
        "conversationId",
        "userId",
        "joinedAt",
        "isActive",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()}::uuid,
        ${conversation.id}::uuid,
        ${userId}::uuid,
        NOW(),
        true,
        NOW(),
        NOW()
      )
      ON CONFLICT ("conversationId", "userId")
      DO UPDATE SET "isActive" = true, "updatedAt" = NOW()
    `;
  }

  return conversation.id;
}

async function formatConversationDto(
  conversationId: string,
  viewerUserId: string,
  lastMessageRow?: {
    id: string;
    content: string;
    senderId: string | null;
    senderType: 'USER' | 'SYSTEM';
    messageType: 'TEXT' | 'SYSTEM_EVENT';
    createdAt: Date;
    sender?: { id: string; fullName: string; role: UserRole } | null;
  } | null,
  precomputedUnread?: number,
) {
  const conv = await prisma.conversation.findUniqueOrThrow({
    where: { id: conversationId },
    include: {
      participants: {
        where: { isActive: true },
        include: {
          user: { select: SAFE_PARTICIPANT_SELECT },
        },
        orderBy: { joinedAt: 'asc' },
      },
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          submissionDeadline: true,
          executionMode: true,
          sourceTeamId: true,
          sourceTeamName: true,
          assignmentGroupId: true,
          assignee: { select: SAFE_PARTICIPANT_SELECT },
        },
      },
      assignmentGroup: {
        select: {
          id: true,
          title: true,
          executionMode: true,
          sourceTeamId: true,
          sourceTeamName: true,
          priority: true,
          submissionDeadline: true,
          cancelledAt: true,
          taskLead: { select: SAFE_PARTICIPANT_SELECT },
          _count: {
            select: {
              snapshots: { where: { isActiveParticipant: true } },
              tasks: true,
            },
          },
        },
      },
    },
  });

  const viewerMembership = conv.participants.find(p => p.userId === viewerUserId);
  let unreadCount = precomputedUnread;
  if (unreadCount === undefined) {
    unreadCount = await prisma.message.count({
      where: {
        conversationId: conv.id,
        deletedAt: null,
        OR: [{ senderId: null }, { senderId: { not: viewerUserId } }],
        ...(viewerMembership?.lastReadAt
          ? { createdAt: { gt: viewerMembership.lastReadAt } }
          : {}),
      },
    });
  }

  let latestMessage = lastMessageRow;
  if (latestMessage === undefined) {
    latestMessage = await prisma.message.findFirst({
      where: { conversationId: conv.id, deletedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        content: true,
        senderId: true,
        senderType: true,
        messageType: true,
        createdAt: true,
        sender: { select: { id: true, fullName: true, role: true } },
      },
    });
  }

  const otherParticipantRaw =
    conv.type === 'DIRECT'
      ? conv.participants.find(p => p.userId !== viewerUserId)?.user ?? null
      : null;
  const otherParticipant = otherParticipantRaw
    ? mapSafeParticipant(otherParticipantRaw)
    : null;

  return {
    id: conv.id,
    type: conv.type,
    taskId: conv.taskId,
    assignmentGroupId: conv.assignmentGroupId,
    lastMessageAt: conv.lastMessageAt ? conv.lastMessageAt.toISOString() : null,
    lastReadAt: viewerMembership?.lastReadAt
      ? viewerMembership.lastReadAt.toISOString()
      : null,
    unreadCount,
    otherParticipant,
    participants: conv.participants.map(p => ({
      ...mapSafeParticipant(p.user),
      joinedAt: p.joinedAt.toISOString(),
      lastReadAt: p.lastReadAt ? p.lastReadAt.toISOString() : null,
    })),
    task: conv.task
      ? {
          id: conv.task.id,
          title: conv.task.title,
          status: conv.task.status,
          priority: conv.task.priority,
          submissionDeadline: conv.task.submissionDeadline.toISOString(),
          executionMode: conv.task.executionMode,
          sourceTeamId: conv.task.sourceTeamId,
          sourceTeamName: conv.task.sourceTeamName,
          assignmentGroupId: conv.task.assignmentGroupId,
          assignee: conv.task.assignee
            ? mapSafeParticipant(conv.task.assignee)
            : null,
        }
      : null,
    assignmentGroup: conv.assignmentGroup
      ? {
          id: conv.assignmentGroup.id,
          title: conv.assignmentGroup.title,
          executionMode: conv.assignmentGroup.executionMode,
          sourceTeamId: conv.assignmentGroup.sourceTeamId,
          sourceTeamName: conv.assignmentGroup.sourceTeamName,
          priority: conv.assignmentGroup.priority,
          submissionDeadline: conv.assignmentGroup.submissionDeadline.toISOString(),
          cancelledAt: conv.assignmentGroup.cancelledAt
            ? conv.assignmentGroup.cancelledAt.toISOString()
            : null,
          taskLead: conv.assignmentGroup.taskLead
            ? mapSafeParticipant(conv.assignmentGroup.taskLead)
            : null,
          participantCount: conv.assignmentGroup._count.snapshots,
          tasksCount: conv.assignmentGroup._count.tasks,
        }
      : null,
    lastMessage: latestMessage
      ? {
          id: latestMessage.id,
          content: latestMessage.content,
          senderId: latestMessage.senderId,
          senderType: latestMessage.senderType,
          messageType: latestMessage.messageType,
          senderName:
            latestMessage.senderType === 'SYSTEM'
              ? 'System'
              : latestMessage.sender?.fullName ?? 'User',
          createdAt: latestMessage.createdAt.toISOString(),
        }
      : null,
    createdAt: conv.createdAt.toISOString(),
    updatedAt: conv.updatedAt.toISOString(),
  };
}

export async function listDirectChatContacts(auth: AuthContext) {
  const targetRole: UserRole = auth.role === 'ADMIN' ? 'EMPLOYEE' : 'ADMIN';
  const users = await prisma.user.findMany({
    where: {
      organizationId: auth.organizationId,
      role: targetRole,
      isActive: true,
      id: { not: auth.userId },
    },
    orderBy: { fullName: 'asc' },
    select: SAFE_PARTICIPANT_SELECT,
  });

  return {
    contacts: users.map(mapSafeParticipant),
  };
}

export async function createOrGetDirectConversation(
  auth: AuthContext,
  input: CreateDirectConversationInput,
) {
  const targetUserId = (input.employeeId ?? input.adminId ?? input.recipientId)!;

  if (targetUserId === auth.userId) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Cannot open a direct conversation with yourself',
    );
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      role: true,
      isActive: true,
      organizationId: true,
      fullName: true,
    },
  });

  if (!targetUser || targetUser.organizationId !== auth.organizationId) {
    throw new AppError(404, 'NOT_FOUND', 'Target user not found');
  }

  if (auth.role === 'EMPLOYEE' && targetUser.role !== 'ADMIN') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Employees can only start direct conversations with an organization administrator',
    );
  }

  if (auth.role === 'ADMIN' && targetUser.role !== 'EMPLOYEE') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Direct conversations must be between an administrator and an employee',
    );
  }

  const pairKey = buildDirectPairKey(auth.userId, targetUser.id);
  const existing = await prisma.conversation.findUnique({
    where: { directPairKey: pairKey },
    select: { id: true },
  });

  if (existing) {
    // Ensure both participant records remain active cleanly
    await prisma.$transaction(async tx => {
      for (const uid of [auth.userId, targetUser.id]) {
        await tx.$executeRaw`
          INSERT INTO "ConversationParticipant" (
            "id", "conversationId", "userId", "joinedAt", "isActive", "createdAt", "updatedAt"
          )
          VALUES (${crypto.randomUUID()}::uuid, ${existing.id}::uuid, ${uid}::uuid, NOW(), true, NOW(), NOW())
          ON CONFLICT ("conversationId", "userId") DO UPDATE SET "isActive" = true, "updatedAt" = NOW()
        `;
      }
    });

    return {
      created: false,
      conversation: await formatConversationDto(existing.id, auth.userId),
    };
  }

  if (!targetUser.isActive) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Cannot start a new conversation with a deactivated user',
    );
  }

  const createdId = await prisma.$transaction(async tx => {
    const candidateId = crypto.randomUUID();
    const inserted = await tx.$executeRaw`
      INSERT INTO "Conversation" (
        "id",
        "organizationId",
        "type",
        "taskId",
        "directPairKey",
        "createdById",
        "createdAt",
        "updatedAt"
      )
      VALUES (
        ${candidateId}::uuid,
        ${auth.organizationId}::uuid,
        'DIRECT'::"ConversationType",
        NULL,
        ${pairKey},
        ${auth.userId}::uuid,
        NOW(),
        NOW()
      )
      ON CONFLICT ("directPairKey") DO NOTHING
    `;

    const convRow = await tx.conversation.findUniqueOrThrow({
      where: { directPairKey: pairKey },
      select: { id: true },
    });

    for (const uid of [auth.userId, targetUser.id]) {
      await tx.$executeRaw`
        INSERT INTO "ConversationParticipant" (
          "id", "conversationId", "userId", "joinedAt", "isActive", "createdAt", "updatedAt"
        )
        VALUES (${crypto.randomUUID()}::uuid, ${convRow.id}::uuid, ${uid}::uuid, NOW(), true, NOW(), NOW())
        ON CONFLICT ("conversationId", "userId") DO UPDATE SET "isActive" = true, "updatedAt" = NOW()
      `;
    }

    return { id: convRow.id, wasInserted: inserted > 0 };
  });

  logger.info(
    {
      event: createdId.wasInserted ? 'DIRECT_CONVERSATION_CREATED' : 'DIRECT_CONVERSATION_REUSED',
      conversationId: createdId.id,
      actorId: auth.userId,
    },
    'Direct conversation resolved',
  );

  return {
    created: createdId.wasInserted,
    conversation: await formatConversationDto(createdId.id, auth.userId),
  };
}

export async function getOrCreateTaskConversation(
  auth: AuthContext,
  taskId: string,
) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      assigneeId: true,
      createdById: true,
      createdBy: { select: { organizationId: true } },
      assignments: {
        where: { isActive: true },
        select: { employeeId: true },
      },
      conversation: {
        select: {
          id: true,
          participants: {
            where: { userId: auth.userId },
            select: { isActive: true },
          },
        },
      },
    },
  });

  if (!task || task.createdBy.organizationId !== auth.organizationId) {
    throw new AppError(404, 'NOT_FOUND', 'Task not found');
  }

  if (auth.role === 'EMPLOYEE') {
    const existingMembership = task.conversation?.participants[0];
    if (existingMembership && !existingMembership.isActive) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You no longer have access to this task discussion',
      );
    }

    const isAssigned =
      task.assigneeId === auth.userId ||
      task.assignments.some(a => a.employeeId === auth.userId);
    if (!isAssigned) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to access this task discussion',
      );
    }
  }

  const existed = Boolean(task.conversation);
  const conversationId = await prisma.$transaction(async tx => {
    const convId = await syncTaskConversationParticipantsInTx(tx, task.id);
    if (!convId) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found');
    }
    if (auth.role === 'ADMIN') {
      await tx.$executeRaw`
        INSERT INTO "ConversationParticipant" (
          "id", "conversationId", "userId", "joinedAt", "isActive", "createdAt", "updatedAt"
        )
        VALUES (${crypto.randomUUID()}::uuid, ${convId}::uuid, ${auth.userId}::uuid, NOW(), true, NOW(), NOW())
        ON CONFLICT ("conversationId", "userId") DO UPDATE SET "isActive" = true, "updatedAt" = NOW()
      `;
    }
    return convId;
  });

  return {
    created: !existed,
    conversation: await formatConversationDto(conversationId, auth.userId),
  };
}

export async function getOrCreateBatchConversation(
  auth: AuthContext,
  assignmentGroupId: string,
) {
  const group = await prisma.taskAssignmentGroup.findUnique({
    where: { id: assignmentGroupId },
    select: {
      id: true,
      organizationId: true,
      snapshots: {
        where: { employeeId: auth.userId, isActiveParticipant: true },
        select: { id: true },
      },
      conversation: {
        select: {
          id: true,
          participants: {
            where: { userId: auth.userId },
            select: { isActive: true },
          },
        },
      },
    },
  });

  if (!group || group.organizationId !== auth.organizationId) {
    throw new AppError(404, 'NOT_FOUND', 'Assignment batch not found');
  }

  if (auth.role === 'EMPLOYEE') {
    const existingMembership = group.conversation?.participants[0];
    if (existingMembership && !existingMembership.isActive) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You no longer have access to this team task discussion',
      );
    }
    if (group.snapshots.length === 0) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to access this team task discussion',
      );
    }
  }

  const existed = Boolean(group.conversation);
  const conversationId = await prisma.$transaction(async tx => {
    const convId = await syncBatchConversationParticipantsInTx(tx, group.id);
    if (!convId) {
      throw new AppError(404, 'NOT_FOUND', 'Assignment batch not found');
    }
    if (auth.role === 'ADMIN') {
      await tx.$executeRaw`
        INSERT INTO "ConversationParticipant" (
          "id", "conversationId", "userId", "joinedAt", "isActive", "createdAt", "updatedAt"
        )
        VALUES (${crypto.randomUUID()}::uuid, ${convId}::uuid, ${auth.userId}::uuid, NOW(), true, NOW(), NOW())
        ON CONFLICT ("conversationId", "userId") DO UPDATE SET "isActive" = true, "updatedAt" = NOW()
      `;
    }
    return convId;
  });

  return {
    created: !existed,
    conversation: await formatConversationDto(conversationId, auth.userId),
  };
}

async function authorizeConversationAccess(
  conversationId: string,
  auth: AuthContext,
) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      id: true,
      type: true,
      taskId: true,
      assignmentGroupId: true,
      organizationId: true,
      participants: {
        where: { userId: auth.userId },
        select: { id: true, isActive: true, lastReadAt: true },
      },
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
            where: { employeeId: auth.userId, isActiveParticipant: true },
            select: { id: true },
          },
        },
      },
    },
  });

  if (!conv || conv.organizationId !== auth.organizationId) {
    throw new AppError(404, 'NOT_FOUND', 'Conversation not found');
  }

  const membership = conv.participants[0];

  if (conv.type === 'DIRECT') {
    if (!membership || !membership.isActive) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to access this conversation',
      );
    }
    return conv;
  }

  // TASK conversation authorization
  if (auth.role === 'ADMIN') {
    if (!membership) {
      await prisma.$executeRaw`
        INSERT INTO "ConversationParticipant" (
          "id", "conversationId", "userId", "joinedAt", "isActive", "createdAt", "updatedAt"
        )
        VALUES (${crypto.randomUUID()}::uuid, ${conv.id}::uuid, ${auth.userId}::uuid, NOW(), true, NOW(), NOW())
        ON CONFLICT ("conversationId", "userId") DO UPDATE SET "isActive" = true, "updatedAt" = NOW()
      `;
    }
    return conv;
  }

  const stillAssigned =
    (conv.task !== null &&
      (conv.task.assigneeId === auth.userId ||
        conv.task.assignments.some(a => a.employeeId === auth.userId))) ||
    (conv.assignmentGroup !== null &&
      conv.assignmentGroup.snapshots.length > 0);

  if (!membership || !membership.isActive || !stillAssigned) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to access this task discussion',
    );
  }

  return conv;
}

export async function canUserSubscribeToConversation(
  conversationId: string,
  auth: AuthContext,
): Promise<boolean> {
  try {
    await authorizeConversationAccess(conversationId, auth);
    return true;
  } catch {
    return false;
  }
}

export async function getChatCoParticipantIds(
  userId: string,
  organizationId: string,
): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ userId: string }>>`
    SELECT DISTINCT cp2."userId"
    FROM "ConversationParticipant" cp1
    INNER JOIN "Conversation" c ON c."id" = cp1."conversationId"
    INNER JOIN "ConversationParticipant" cp2
      ON cp2."conversationId" = c."id"
     AND cp2."isActive" = true
     AND cp2."userId" <> ${userId}::uuid
    WHERE cp1."userId" = ${userId}::uuid
      AND cp1."isActive" = true
      AND c."organizationId" = ${organizationId}::uuid
      AND c."archivedAt" IS NULL
  `;
  return rows.map(r => r.userId);
}

export async function getUserUnreadSummary(auth: AuthContext) {
  const rows = await prisma.$queryRaw<
    Array<{ conversationId: string; unreadCount: number }>
  >`
    SELECT c."id" AS "conversationId", COUNT(m."id")::int AS "unreadCount"
    FROM "ConversationParticipant" cp
    INNER JOIN "Conversation" c
      ON c."id" = cp."conversationId"
     AND c."organizationId" = ${auth.organizationId}::uuid
     AND c."archivedAt" IS NULL
    LEFT JOIN "Message" m
      ON m."conversationId" = c."id"
     AND m."deletedAt" IS NULL
     AND (m."senderId" IS NULL OR m."senderId" <> ${auth.userId}::uuid)
     AND (cp."lastReadAt" IS NULL OR m."createdAt" > cp."lastReadAt")
    WHERE cp."userId" = ${auth.userId}::uuid
      AND cp."isActive" = true
    GROUP BY c."id"
  `;

  let totalUnreadCount = 0;
  let unreadConversationCount = 0;
  const byConversation: Record<string, number> = {};
  for (const row of rows) {
    byConversation[row.conversationId] = row.unreadCount;
    totalUnreadCount += row.unreadCount;
    if (row.unreadCount > 0) {
      unreadConversationCount += 1;
    }
  }

  return {
    totalUnreadCount,
    unreadConversationCount,
    byConversation,
  };
}

async function emitUnreadUpdateForParticipantIds(
  conversationId: string,
  organizationId: string,
  userIds: string[],
) {
  await Promise.all(
    userIds.map(async uid => {
      const summary = await getUserUnreadSummary({
        userId: uid,
        role: 'EMPLOYEE',
        organizationId,
        mustChangePassword: false,
      });
      publishChatUnreadUpdated({
        userId: uid,
        conversationId,
        unreadCount: summary.byConversation[conversationId] ?? 0,
        totalUnreadCount: summary.totalUnreadCount,
      });
    }),
  );
}

export async function listUserConversations(
  auth: AuthContext,
  query: ListConversationsQuery,
) {
  const decodedCursor = query.cursor ? decodeChatCursor(query.cursor) : null;

  const baseAndFilters: Prisma.ConversationWhereInput[] = [
    { organizationId: auth.organizationId },
    { archivedAt: null },
    {
      participants: {
        some: {
          userId: auth.userId,
          isActive: true,
        },
      },
    },
  ];

  if (query.type) {
    baseAndFilters.push({ type: query.type as ConversationType });
  }

  if (query.unreadOnly) {
    const unreadSummary = await getUserUnreadSummary(auth);
    const unreadIds = Object.entries(unreadSummary.byConversation)
      .filter(([, count]) => count > 0)
      .map(([id]) => id);
    if (unreadIds.length === 0) {
      return {
        items: [],
        meta: {
          limit: query.limit,
          hasMore: false,
          nextCursor: null,
        },
      };
    }
    baseAndFilters.push({ id: { in: unreadIds } });
  }

  if (query.search) {
    baseAndFilters.push({
      OR: [
        {
          participants: {
            some: {
              userId: { not: auth.userId },
              isActive: true,
              user: { fullName: { contains: query.search, mode: 'insensitive' } },
            },
          },
        },
        {
          task: {
            title: { contains: query.search, mode: 'insensitive' },
          },
        },
        {
          assignmentGroup: {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { sourceTeamName: { contains: query.search, mode: 'insensitive' } },
            ],
          },
        },
      ],
    });
  }

  if (decodedCursor) {
    baseAndFilters.push({
      OR: [
        { updatedAt: { lt: decodedCursor.ts } },
        {
          AND: [
            { updatedAt: decodedCursor.ts },
            { id: { lt: decodedCursor.id } },
          ],
        },
      ],
    });
  }

  const rows = await prisma.conversation.findMany({
    where: { AND: baseAndFilters },
    orderBy: [
      { lastMessageAt: { sort: 'desc', nulls: 'last' } },
      { updatedAt: 'desc' },
      { id: 'desc' },
    ],
    take: query.limit + 1,
    select: {
      id: true,
      updatedAt: true,
    },
  });

  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
  const convIds = pageRows.map(r => r.id);

  if (convIds.length === 0) {
    return {
      items: [],
      meta: {
        limit: query.limit,
        hasMore: false,
        nextCursor: null,
      },
    };
  }

  // Batch unread counts and latest message previews in two single queries (avoiding N+1)
  const [unreadRows, latestRows] = await Promise.all([
    prisma.$queryRaw<Array<{ conversationId: string; unreadCount: number }>>`
      SELECT m."conversationId", COUNT(*)::int AS "unreadCount"
      FROM "Message" m
      INNER JOIN "ConversationParticipant" cp
        ON cp."conversationId" = m."conversationId"
       AND cp."userId" = ${auth.userId}::uuid
      WHERE m."conversationId" = ANY(${convIds}::uuid[])
        AND m."deletedAt" IS NULL
        AND (m."senderId" IS NULL OR m."senderId" <> ${auth.userId}::uuid)
        AND (cp."lastReadAt" IS NULL OR m."createdAt" > cp."lastReadAt")
      GROUP BY m."conversationId"
    `,
    prisma.$queryRaw<
      Array<{
        conversationId: string;
        id: string;
        content: string;
        senderId: string | null;
        senderType: 'USER' | 'SYSTEM';
        messageType: 'TEXT' | 'SYSTEM_EVENT';
        createdAt: Date;
        senderFullName: string | null;
        senderRole: UserRole | null;
      }>
    >`
      SELECT DISTINCT ON (m."conversationId")
        m."conversationId",
        m."id",
        m."content",
        m."senderId",
        m."senderType",
        m."messageType",
        m."createdAt",
        u."fullName" AS "senderFullName",
        u."role" AS "senderRole"
      FROM "Message" m
      LEFT JOIN "User" u ON u."id" = m."senderId"
      WHERE m."conversationId" = ANY(${convIds}::uuid[])
        AND m."deletedAt" IS NULL
      ORDER BY m."conversationId", m."createdAt" DESC, m."id" DESC
    `,
  ]);

  const unreadMap = new Map(unreadRows.map(r => [r.conversationId, r.unreadCount]));
  const latestMap = new Map(
    latestRows.map(r => [
      r.conversationId,
      {
        id: r.id,
        content: r.content,
        senderId: r.senderId,
        senderType: r.senderType,
        messageType: r.messageType,
        createdAt: r.createdAt,
        sender:
          r.senderId && r.senderFullName && r.senderRole
            ? { id: r.senderId, fullName: r.senderFullName, role: r.senderRole }
            : null,
      },
    ]),
  );

  const items = await Promise.all(
    pageRows.map(row =>
      formatConversationDto(
        row.id,
        auth.userId,
        latestMap.get(row.id) ?? null,
        unreadMap.get(row.id) ?? 0,
      ),
    ),
  );

  const lastRow = pageRows[pageRows.length - 1];
  return {
    items,
    meta: {
      limit: query.limit,
      hasMore,
      nextCursor:
        hasMore && lastRow
          ? encodeChatCursor(lastRow.updatedAt, lastRow.id)
          : null,
    },
  };
}

export async function getConversationDetails(
  conversationId: string,
  auth: AuthContext,
) {
  await authorizeConversationAccess(conversationId, auth);
  return {
    conversation: await formatConversationDto(conversationId, auth.userId),
  };
}

export async function listConversationMessages(
  conversationId: string,
  auth: AuthContext,
  query: ListMessagesQuery,
) {
  await authorizeConversationAccess(conversationId, auth);

  const paramCount = [query.cursor, query.after, query.aroundMessageId].filter(
    Boolean,
  ).length;
  if (paramCount > 1) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Specify at most one of cursor, after, or aroundMessageId',
    );
  }

  let orderedRows;
  let hasMore = false;
  let nextCursor: string | null = null;

  if (query.aroundMessageId) {
    const anchor = await prisma.message.findFirst({
      where: { id: query.aroundMessageId, conversationId },
      select: { id: true, createdAt: true },
    });
    if (!anchor) {
      throw new AppError(404, 'NOT_FOUND', 'Target message not found in conversation');
    }

    const beforeTake = Math.max(1, Math.floor(query.limit / 2));
    const afterTake = Math.max(1, query.limit - beforeTake);

    const [olderDesc, newerAsc] = await Promise.all([
      prisma.message.findMany({
        where: {
          conversationId,
          OR: [
            { createdAt: { lt: anchor.createdAt } },
            {
              AND: [
                { createdAt: anchor.createdAt },
                { id: { lte: anchor.id } },
              ],
            },
          ],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: beforeTake + 1,
        include: MESSAGE_WITH_REPLY_INCLUDE,
      }),
      prisma.message.findMany({
        where: {
          conversationId,
          OR: [
            { createdAt: { gt: anchor.createdAt } },
            {
              AND: [
                { createdAt: anchor.createdAt },
                { id: { gt: anchor.id } },
              ],
            },
          ],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: afterTake,
        include: MESSAGE_WITH_REPLY_INCLUDE,
      }),
    ]);

    hasMore = olderDesc.length > beforeTake;
    const olderSlice = hasMore ? olderDesc.slice(0, beforeTake) : olderDesc;
    const oldestRow = olderSlice[olderSlice.length - 1];
    nextCursor =
      hasMore && oldestRow
        ? encodeChatCursor(oldestRow.createdAt, oldestRow.id)
        : null;
    orderedRows = [...olderSlice.slice().reverse(), ...newerAsc];
  } else {
    const decodedCursor = query.cursor ? decodeChatCursor(query.cursor) : null;
    const decodedAfter = query.after ? decodeChatCursor(query.after) : null;

    const where: Prisma.MessageWhereInput = {
      conversationId,
      ...(decodedCursor
        ? {
            OR: [
              { createdAt: { lt: decodedCursor.ts } },
              {
                AND: [
                  { createdAt: decodedCursor.ts },
                  { id: { lt: decodedCursor.id } },
                ],
              },
            ],
          }
        : {}),
      ...(decodedAfter
        ? {
            OR: [
              { createdAt: { gt: decodedAfter.ts } },
              {
                AND: [
                  { createdAt: decodedAfter.ts },
                  { id: { gt: decodedAfter.id } },
                ],
              },
            ],
          }
        : {}),
    };

    const isForwardSync = Boolean(decodedAfter);
    const rows = await prisma.message.findMany({
      where,
      orderBy: isForwardSync
        ? [{ createdAt: 'asc' }, { id: 'asc' }]
        : [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: MESSAGE_WITH_REPLY_INCLUDE,
    });

    hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    orderedRows = isForwardSync ? sliced : sliced.slice().reverse();
    const boundaryRow = sliced[sliced.length - 1];
    nextCursor =
      hasMore && boundaryRow
        ? encodeChatCursor(boundaryRow.createdAt, boundaryRow.id)
        : null;
  }

  const allMessageIds = orderedRows.map(m => m.id);
  const userMessageIds = orderedRows
    .filter(m => m.senderType === 'USER')
    .map(m => m.id);

  const [summaries, reactionsMap] = await Promise.all([
    fetchReceiptSummariesMap(userMessageIds),
    fetchReactionsMap(allMessageIds),
  ]);

  const chronological = orderedRows.map(m =>
    toChatMessageDto(
      m,
      m.senderType === 'USER'
        ? summaries.get(m.id) ?? summarizeReceipts([])
        : null,
      reactionsMap.get(m.id) ?? [],
    ),
  );

  return {
    messages: chronological,
    meta: {
      limit: query.limit,
      hasMore,
      nextCursor,
    },
  };
}

export async function sendConversationMessage(
  conversationId: string,
  auth: AuthContext,
  input: SendMessageInput,
) {
  await authorizeConversationAccess(conversationId, auth);

  if (input.clientMessageId) {
    const existing = await prisma.message.findUnique({
      where: {
        conversationId_clientMessageId: {
          conversationId,
          clientMessageId: input.clientMessageId,
        },
      },
      include: MESSAGE_WITH_REPLY_INCLUDE,
    });
    if (existing) {
      const [summaries, reactionsMap] = await Promise.all([
        existing.senderType === 'USER'
          ? fetchReceiptSummariesMap([existing.id])
          : Promise.resolve(new Map<string, MessageDeliverySummary>()),
        fetchReactionsMap([existing.id]),
      ]);
      return {
        created: false,
        message: toChatMessageDto(
          existing,
          existing.senderType === 'USER'
            ? summaries.get(existing.id) ?? summarizeReceipts([])
            : null,
          reactionsMap.get(existing.id) ?? [],
        ),
      };
    }
  }

  const now = new Date();
  const txResult = await prisma.$transaction(async tx => {
    let replyTarget: { id: string; senderId: string | null } | null = null;
    if (input.replyToMessageId) {
      replyTarget = await tx.message.findFirst({
        where: {
          id: input.replyToMessageId,
          conversationId,
        },
        select: { id: true, senderId: true },
      });
      if (!replyTarget) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Reply target must belong to the same conversation',
        );
      }
    }

    const msg = await tx.message.create({
      data: {
        conversationId,
        senderId: auth.userId,
        senderType: 'USER',
        messageType: 'TEXT',
        clientMessageId: input.clientMessageId ?? null,
        replyToMessageId: input.replyToMessageId ?? null,
        content: input.content,
        createdAt: now,
      },
      include: MESSAGE_WITH_REPLY_INCLUDE,
    });

    const conv = await tx.conversation.findUniqueOrThrow({
      where: { id: conversationId },
      select: {
        id: true,
        type: true,
        taskId: true,
        assignmentGroupId: true,
        task: { select: { title: true, sourceTeamName: true } },
        assignmentGroup: { select: { title: true, sourceTeamName: true } },
      },
    });

    const activeParticipants = await tx.conversationParticipant.findMany({
      where: { conversationId, isActive: true },
      select: {
        userId: true,
        user: {
          select: {
            isActive: true,
            notificationPref: {
              select: {
                pushEnabled: true,
                chatDirectPushEnabled: true,
                chatTaskPushEnabled: true,
                chatMuteActiveConversation: true,
              },
            },
          },
        },
      },
    });

    const participantUserIds = activeParticipants.map(p => p.userId);
    const recipients = activeParticipants.filter(p => p.userId !== auth.userId);
    const recipientIds = recipients.map(p => p.userId);

    if (recipientIds.length > 0) {
      await tx.messageReceipt.createMany({
        data: recipientIds.map(recipientId => ({
          messageId: msg.id,
          recipientId,
        })),
        skipDuplicates: true,
      });

      const senderDisplayName = msg.sender?.fullName ?? 'Someone';
      const contentPreview =
        input.content.length > 140
          ? `${input.content.slice(0, 137)}...`
          : input.content;

      const outboxRows: Prisma.NotificationOutboxCreateManyInput[] = [];
      for (const rec of recipients) {
        if (!rec.user.isActive) {
          continue;
        }
        const prefs = rec.user.notificationPref ?? {
          pushEnabled: true,
          chatDirectPushEnabled: true,
          chatTaskPushEnabled: true,
          chatMuteActiveConversation: true,
        };
        const categoryEnabled =
          conv.type === 'DIRECT'
            ? prefs.chatDirectPushEnabled
            : prefs.chatTaskPushEnabled;
        if (!prefs.pushEnabled || !categoryEnabled) {
          continue;
        }
        if (
          prefs.chatMuteActiveConversation &&
          isUserActivelyViewingChatConversation(rec.userId, conversationId)
        ) {
          continue;
        }

        const isReplyToRecipient =
          Boolean(replyTarget) && replyTarget?.senderId === rec.userId;
        const eventType: NotificationType = isReplyToRecipient
          ? 'CHAT_MESSAGE_REPLY'
          : conv.type === 'TASK'
            ? 'CHAT_TASK_MESSAGE'
            : 'CHAT_DIRECT_MESSAGE';

        const title =
          conv.type === 'TASK'
            ? conv.task?.title ??
              conv.assignmentGroup?.title ??
              'Task Discussion'
            : senderDisplayName;
        const body = isReplyToRecipient
          ? conv.type === 'TASK'
            ? `${senderDisplayName} replied: ${contentPreview}`
            : `Replied: ${contentPreview}`
          : conv.type === 'TASK'
            ? `${senderDisplayName}: ${contentPreview}`
            : contentPreview;

        outboxRows.push({
          idempotencyKey: crypto
            .createHash('sha256')
            .update(`chat-push:${msg.id}:${rec.userId}`)
            .digest('hex'),
          userId: rec.userId,
          taskId: conv.taskId ?? null,
          conversationId,
          messageId: msg.id,
          channel: OutboxChannel.FCM,
          eventType,
          status: 'PENDING',
          payload: {
            title,
            body,
            channelId: 'chat_messages',
            data: {
              type: eventType,
              eventType,
              conversationId,
              messageId: msg.id,
              conversationType: conv.type,
              ...(conv.taskId ? { taskId: conv.taskId } : {}),
              ...(conv.assignmentGroupId
                ? { assignmentGroupId: conv.assignmentGroupId }
                : {}),
              ...(input.replyToMessageId
                ? { replyToMessageId: input.replyToMessageId }
                : {}),
              targetScreen: 'ChatThread',
            },
          },
        });
      }

      if (outboxRows.length > 0) {
        await tx.notificationOutbox.createMany({
          data: outboxRows,
          skipDuplicates: true,
        });
      }
    }

    await tx.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: now },
    });

    await tx.conversationParticipant.updateMany({
      where: { conversationId, userId: auth.userId },
      data: { lastReadAt: now },
    });

    const summaries = await fetchReceiptSummariesMap([msg.id], tx);
    return {
      msg,
      participantUserIds,
      recipientIds,
      deliverySummary: summaries.get(msg.id) ?? summarizeReceipts([]),
    };
  });

  const messageDto = toChatMessageDto(txResult.msg, txResult.deliverySummary, []);

  // Never log message content in application logs
  logger.info(
    {
      event: 'CHAT_MESSAGE_SENT',
      conversationId,
      messageId: messageDto.id,
      senderId: auth.userId,
      contentLength: input.content.length,
    },
    'Chat message persisted',
  );

  publishChatMessageCreated({
    conversationId,
    participantUserIds: txResult.participantUserIds,
    message: messageDto,
  });

  evaluateChatPushEligibility({
    conversationId,
    senderId: auth.userId,
    messageType: 'TEXT',
    recipientIds: txResult.recipientIds,
  });

  await emitUnreadUpdateForParticipantIds(
    conversationId,
    auth.organizationId,
    txResult.recipientIds,
  );

  const convSummary = await formatConversationDto(conversationId, auth.userId);
  publishChatConversationUpdated({
    participantUserIds: txResult.participantUserIds,
    conversationId,
    conversation: convSummary as unknown as Record<string, unknown>,
  });

  return {
    created: true,
    message: messageDto,
  };
}

export async function editConversationMessage(
  conversationId: string,
  messageId: string,
  auth: AuthContext,
  input: EditMessageInput,
) {
  await authorizeConversationAccess(conversationId, auth);
  const now = new Date();

  const txResult = await prisma.$transaction(async tx => {
    const existing = await tx.message.findFirst({
      where: { id: messageId, conversationId },
      select: {
        id: true,
        senderId: true,
        senderType: true,
        content: true,
        deletedAt: true,
        createdAt: true,
      },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Message not found');
    }
    if (existing.senderType === 'SYSTEM') {
      throw new AppError(403, 'FORBIDDEN', 'System messages cannot be edited');
    }
    if (existing.senderId !== auth.userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You can only edit your own messages',
      );
    }
    if (existing.deletedAt) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Deleted messages cannot be edited',
      );
    }
    if (now.getTime() - existing.createdAt.getTime() > CHAT_EDIT_WINDOW_MS) {
      throw new AppError(
        409,
        'EDIT_WINDOW_EXPIRED',
        'Messages can only be edited within 15 minutes of sending',
      );
    }

    await tx.messageEditHistory.create({
      data: {
        messageId: existing.id,
        previousContent: existing.content,
        editedById: auth.userId,
        editedAt: now,
      },
    });

    const updated = await tx.message.update({
      where: { id: existing.id },
      data: {
        content: input.content,
        editedAt: now,
      },
      include: MESSAGE_WITH_REPLY_INCLUDE,
    });

    const activeParticipants = await tx.conversationParticipant.findMany({
      where: { conversationId, isActive: true },
      select: { userId: true },
    });

    const [summaries, reactionsMap] = await Promise.all([
      fetchReceiptSummariesMap([updated.id], tx),
      fetchReactionsMap([updated.id], tx),
    ]);

    return {
      updated,
      participantUserIds: activeParticipants.map(p => p.userId),
      deliverySummary: summaries.get(updated.id) ?? summarizeReceipts([]),
      reactions: reactionsMap.get(updated.id) ?? [],
    };
  });

  const dto = toChatMessageDto(
    txResult.updated,
    txResult.deliverySummary,
    txResult.reactions,
  );

  logger.info(
    {
      event: 'CHAT_MESSAGE_EDITED',
      conversationId,
      messageId: dto.id,
      editorId: auth.userId,
      contentLength: input.content.length,
    },
    'Chat message edited',
  );

  publishChatMessageEdited({
    conversationId,
    participantUserIds: txResult.participantUserIds,
    message: dto,
  });

  const convSummary = await formatConversationDto(conversationId, auth.userId);
  publishChatConversationUpdated({
    participantUserIds: txResult.participantUserIds,
    conversationId,
    conversation: convSummary as unknown as Record<string, unknown>,
  });

  return { message: dto };
}

export async function deleteConversationMessage(
  conversationId: string,
  messageId: string,
  auth: AuthContext,
) {
  await authorizeConversationAccess(conversationId, auth);
  const now = new Date();

  const txResult = await prisma.$transaction(async tx => {
    const existing = await tx.message.findFirst({
      where: { id: messageId, conversationId },
      select: {
        id: true,
        senderId: true,
        senderType: true,
        content: true,
        deletedAt: true,
      },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Message not found');
    }
    if (existing.senderType === 'SYSTEM') {
      throw new AppError(403, 'FORBIDDEN', 'System messages cannot be deleted');
    }
    if (existing.senderId !== auth.userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You can only delete your own messages',
      );
    }
    if (existing.deletedAt) {
      throw new AppError(409, 'CONFLICT', 'Message has already been deleted');
    }

    // Preserve pre-delete content in audit history while scrubbing Message.content
    await tx.messageEditHistory.create({
      data: {
        messageId: existing.id,
        previousContent: existing.content,
        editedById: auth.userId,
        editedAt: now,
      },
    });

    const deleted = await tx.message.update({
      where: { id: existing.id },
      data: {
        content: DELETED_MESSAGE_PLACEHOLDER,
        deletedAt: now,
        deletedById: auth.userId,
      },
      include: MESSAGE_WITH_REPLY_INCLUDE,
    });

    const activeParticipants = await tx.conversationParticipant.findMany({
      where: { conversationId, isActive: true },
      select: { userId: true },
    });

    const [summaries, reactionsMap] = await Promise.all([
      fetchReceiptSummariesMap([deleted.id], tx),
      fetchReactionsMap([deleted.id], tx),
    ]);

    return {
      deleted,
      participantUserIds: activeParticipants.map(p => p.userId),
      deliverySummary: summaries.get(deleted.id) ?? summarizeReceipts([]),
      reactions: reactionsMap.get(deleted.id) ?? [],
    };
  });

  const dto = toChatMessageDto(
    txResult.deleted,
    txResult.deliverySummary,
    txResult.reactions,
  );

  logger.info(
    {
      event: 'CHAT_MESSAGE_DELETED',
      conversationId,
      messageId: dto.id,
      deletedById: auth.userId,
    },
    'Chat message soft-deleted',
  );

  publishChatMessageDeleted({
    conversationId,
    participantUserIds: txResult.participantUserIds,
    messageId: dto.id,
    deletedAt: now.toISOString(),
    deletedById: auth.userId,
  });

  const convSummary = await formatConversationDto(conversationId, auth.userId);
  publishChatConversationUpdated({
    participantUserIds: txResult.participantUserIds,
    conversationId,
    conversation: convSummary as unknown as Record<string, unknown>,
  });

  return { message: dto };
}

async function getReactionTargetAndParticipants(
  conversationId: string,
  messageId: string,
) {
  const [msg, participants] = await Promise.all([
    prisma.message.findFirst({
      where: { id: messageId, conversationId },
      select: { id: true, senderType: true, deletedAt: true },
    }),
    prisma.conversationParticipant.findMany({
      where: { conversationId, isActive: true },
      select: { userId: true },
    }),
  ]);
  if (!msg) {
    throw new AppError(404, 'NOT_FOUND', 'Message not found');
  }
  if (msg.senderType === 'SYSTEM') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Reactions are only supported on user messages',
    );
  }
  if (msg.deletedAt) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      'Cannot react to a deleted message',
    );
  }
  return participants.map(p => p.userId);
}

export async function addMessageReaction(
  conversationId: string,
  messageId: string,
  auth: AuthContext,
  emoji: string,
) {
  await authorizeConversationAccess(conversationId, auth);
  const participantUserIds = await getReactionTargetAndParticipants(
    conversationId,
    messageId,
  );

  await prisma.$executeRaw`
    INSERT INTO "MessageReaction" ("id", "messageId", "userId", "emoji", "createdAt", "updatedAt")
    VALUES (${crypto.randomUUID()}::uuid, ${messageId}::uuid, ${auth.userId}::uuid, ${emoji}, NOW(), NOW())
    ON CONFLICT ("messageId", "userId", "emoji") DO NOTHING
  `;

  const reactions = (await fetchReactionsMap([messageId])).get(messageId) ?? [];

  publishChatMessageReactionUpdated({
    conversationId,
    participantUserIds,
    messageId,
    reactions,
  });

  return { messageId, reactions };
}

export async function removeMessageReaction(
  conversationId: string,
  messageId: string,
  auth: AuthContext,
  emoji: string,
) {
  await authorizeConversationAccess(conversationId, auth);
  const participantUserIds = await getReactionTargetAndParticipants(
    conversationId,
    messageId,
  );

  await prisma.messageReaction.deleteMany({
    where: {
      messageId,
      userId: auth.userId,
      emoji,
    },
  });

  const reactions = (await fetchReactionsMap([messageId])).get(messageId) ?? [];

  publishChatMessageReactionUpdated({
    conversationId,
    participantUserIds,
    messageId,
    reactions,
  });

  return { messageId, reactions };
}

export async function searchChatMessages(
  auth: AuthContext,
  query: SearchMessagesQuery,
) {
  if (query.conversationId) {
    await authorizeConversationAccess(query.conversationId, auth);
  }

  const decodedCursor = query.cursor ? decodeChatCursor(query.cursor) : null;

  const taskAccessFilter: Prisma.ConversationWhereInput =
    auth.role === 'ADMIN'
      ? {}
      : {
          OR: [
            { type: 'DIRECT' },
            {
              type: 'TASK',
              task: {
                OR: [
                  { assigneeId: auth.userId },
                  {
                    assignments: {
                      some: { employeeId: auth.userId, isActive: true },
                    },
                  },
                ],
              },
            },
          ],
        };

  const where: Prisma.MessageWhereInput = {
    deletedAt: null,
    content: { contains: query.q, mode: 'insensitive' },
    ...(query.conversationId ? { conversationId: query.conversationId } : {}),
    conversation: {
      organizationId: auth.organizationId,
      archivedAt: null,
      participants: {
        some: {
          userId: auth.userId,
          isActive: true,
        },
      },
      ...taskAccessFilter,
    },
    ...(decodedCursor
      ? {
          OR: [
            { createdAt: { lt: decodedCursor.ts } },
            {
              AND: [
                { createdAt: decodedCursor.ts },
                { id: { lt: decodedCursor.id } },
              ],
            },
          ],
        }
      : {}),
  };

  const rows = await prisma.message.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    include: {
      ...MESSAGE_WITH_REPLY_INCLUDE,
      conversation: {
        select: {
          id: true,
          type: true,
          taskId: true,
          task: { select: { title: true } },
          participants: {
            where: { isActive: true, userId: { not: auth.userId } },
            select: { user: { select: { id: true, fullName: true } } },
          },
        },
      },
    },
  });

  const hasMore = rows.length > query.limit;
  const sliced = hasMore ? rows.slice(0, query.limit) : rows;
  const lastRow = sliced[sliced.length - 1];

  const results = sliced.map(row => ({
    id: row.id,
    conversationId: row.conversationId,
    conversationType: row.conversation.type,
    taskId: row.conversation.taskId,
    conversationTitle:
      row.conversation.type === 'TASK'
        ? row.conversation.task?.title ?? 'Task Discussion'
        : row.conversation.participants[0]?.user.fullName ?? 'Direct Chat',
    sender:
      row.senderType === 'SYSTEM'
        ? null
        : row.sender
          ? {
              id: row.sender.id,
              fullName: row.sender.fullName,
              jobTitle: row.sender.jobTitle,
              role: row.sender.role,
            }
          : null,
    senderType: row.senderType,
    messageType: row.messageType,
    preview: row.content.slice(0, 180),
    replyTo: buildReplyPreviewDto(row.replyToMessage),
    createdAt: row.createdAt.toISOString(),
  }));

  return {
    results,
    meta: {
      limit: query.limit,
      hasMore,
      nextCursor:
        hasMore && lastRow
          ? encodeChatCursor(lastRow.createdAt, lastRow.id)
          : null,
    },
  };
}

export async function acknowledgeMessagesDelivered(
  conversationId: string,
  auth: AuthContext,
  messageIds: string[],
) {
  await authorizeConversationAccess(conversationId, auth);
  const now = new Date();
  const uniqueMessageIds = Array.from(new Set(messageIds));

  const updatedRows = await prisma.$queryRaw<Array<{ messageId: string }>>`
    UPDATE "MessageReceipt" mr
    SET
      "deliveredAt" = COALESCE(mr."deliveredAt", ${now}),
      "updatedAt" = ${now}
    FROM "Message" m
    WHERE mr."messageId" = m."id"
      AND m."conversationId" = ${conversationId}::uuid
      AND m."deletedAt" IS NULL
      AND mr."messageId" = ANY(${uniqueMessageIds}::uuid[])
      AND mr."recipientId" = ${auth.userId}::uuid
      AND mr."deliveredAt" IS NULL
    RETURNING mr."messageId"
  `;

  const updatedMessageIds = updatedRows.map(r => r.messageId);
  if (updatedMessageIds.length === 0) {
    return {
      conversationId,
      recipientId: auth.userId,
      updatedMessageIds: [],
      updates: [] as ChatDeliveryUpdateItem[],
    };
  }

  const summaries = await fetchReceiptSummariesMap(updatedMessageIds);
  const updates: ChatDeliveryUpdateItem[] = updatedMessageIds.map(msgId => {
    const summary = summaries.get(msgId) ?? summarizeReceipts([]);
    return {
      messageId: msgId,
      deliveryState: summary.state,
      deliverySummary: summary,
    };
  });

  publishChatDeliveryUpdated({
    conversationId,
    recipientId: auth.userId,
    updates,
  });

  return {
    conversationId,
    recipientId: auth.userId,
    updatedMessageIds,
    updates,
  };
}

export async function markConversationRead(
  conversationId: string,
  auth: AuthContext,
  upToMessageId?: string,
) {
  await authorizeConversationAccess(conversationId, auth);
  const now = new Date();
  let targetReadAt = now;

  if (upToMessageId) {
    const targetMsg = await prisma.message.findFirst({
      where: { id: upToMessageId, conversationId, deletedAt: null },
      select: { createdAt: true },
    });
    if (!targetMsg) {
      throw new AppError(404, 'NOT_FOUND', 'Target message not found in conversation');
    }
    targetReadAt = targetMsg.createdAt;
  }

  const txResult = await prisma.$transaction(async tx => {
    const existingParticipant = await tx.conversationParticipant.findUnique({
      where: {
        conversationId_userId: { conversationId, userId: auth.userId },
      },
      select: { lastReadAt: true },
    });

    const effectiveLastReadAt =
      existingParticipant?.lastReadAt &&
      existingParticipant.lastReadAt.getTime() > targetReadAt.getTime()
        ? existingParticipant.lastReadAt
        : targetReadAt;

    await tx.conversationParticipant.updateMany({
      where: {
        conversationId,
        userId: auth.userId,
        isActive: true,
      },
      data: { lastReadAt: effectiveLastReadAt },
    });

    const newlyReadRows = await tx.$queryRaw<Array<{ messageId: string }>>`
      UPDATE "MessageReceipt" mr
      SET
        "deliveredAt" = COALESCE(mr."deliveredAt", ${now}),
        "readAt" = COALESCE(mr."readAt", ${now}),
        "updatedAt" = ${now}
      FROM "Message" m
      WHERE mr."messageId" = m."id"
        AND m."conversationId" = ${conversationId}::uuid
        AND m."deletedAt" IS NULL
        AND m."createdAt" <= ${effectiveLastReadAt}
        AND mr."recipientId" = ${auth.userId}::uuid
        AND mr."readAt" IS NULL
      RETURNING mr."messageId"
    `;

    const updatedMessageIds = newlyReadRows.map(r => r.messageId);
    const summaries = await fetchReceiptSummariesMap(updatedMessageIds, tx);

    return {
      effectiveLastReadAt,
      updatedMessageIds,
      summaries,
    };
  });

  if (txResult.updatedMessageIds.length > 0) {
    const updates: ChatDeliveryUpdateItem[] = txResult.updatedMessageIds.map(
      msgId => {
        const summary = txResult.summaries.get(msgId) ?? summarizeReceipts([]);
        return {
          messageId: msgId,
          deliveryState: summary.state,
          deliverySummary: summary,
        };
      },
    );
    publishChatDeliveryUpdated({
      conversationId,
      recipientId: auth.userId,
      updates,
    });
  }

  publishChatReadUpdated({
    conversationId,
    readerId: auth.userId,
    lastReadAt: txResult.effectiveLastReadAt.toISOString(),
    updatedMessageIds: txResult.updatedMessageIds,
  });

  await emitUnreadUpdateForParticipantIds(
    conversationId,
    auth.organizationId,
    [auth.userId],
  );

  return {
    conversationId,
    userId: auth.userId,
    lastReadAt: txResult.effectiveLastReadAt.toISOString(),
    updatedMessageIds: txResult.updatedMessageIds,
  };
}

export interface PersistedTaskSystemEvent {
  conversationId: string;
  organizationId: string;
  participantUserIds: string[];
  revokedUserIds?: string[];
  message: ChatRealtimeMessageDto;
}

export async function createTaskSystemMessageInTx(
  tx: Prisma.TransactionClient,
  input: {
    taskId?: string;
    assignmentGroupId?: string;
    dedupKey: string;
    content: string;
    metadata: SystemTaskEventMetadata;
    deactivateUserIds?: string[];
    reactivateUserIds?: string[];
  },
): Promise<PersistedTaskSystemEvent | null> {
  const conversationId = input.taskId
    ? await syncTaskConversationParticipantsInTx(tx, input.taskId, {
        deactivateUserIds: input.deactivateUserIds,
        reactivateUserIds: input.reactivateUserIds,
      })
    : input.assignmentGroupId
      ? await syncBatchConversationParticipantsInTx(tx, input.assignmentGroupId, {
          deactivateUserIds: input.deactivateUserIds,
          reactivateUserIds: input.reactivateUserIds,
        })
      : null;
  if (!conversationId) {
    return null;
  }

  const safeDedupKey =
    input.dedupKey.length <= 64
      ? input.dedupKey
      : `sys:${crypto.createHash('sha256').update(input.dedupKey).digest('hex').slice(0, 56)}`;

  const existing = await tx.message.findUnique({
    where: {
      conversationId_clientMessageId: {
        conversationId,
        clientMessageId: safeDedupKey,
      },
    },
    select: { id: true },
  });
  if (existing) {
    return null;
  }

  const now = new Date();
  const created = await tx.message.create({
    data: {
      conversationId,
      senderId: null,
      senderType: 'SYSTEM',
      messageType: 'SYSTEM_EVENT',
      clientMessageId: safeDedupKey,
      content: input.content,
      metadata: input.metadata as unknown as Prisma.InputJsonValue,
      createdAt: now,
    },
    include: {
      sender: { select: { id: true, fullName: true, jobTitle: true, role: true } },
    },
  });

  await tx.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: now },
  });

  const conv = await tx.conversation.findUniqueOrThrow({
    where: { id: conversationId },
    select: {
      organizationId: true,
      participants: {
        where: { isActive: true },
        select: { userId: true },
      },
    },
  });

  const participantUserIds = conv.participants.map(p => p.userId);
  return {
    conversationId,
    organizationId: conv.organizationId,
    participantUserIds,
    revokedUserIds: input.deactivateUserIds ?? [],
    message: toChatMessageDto(created, null),
  };
}

export async function publishPersistedTaskSystemMessages(
  events: Array<PersistedTaskSystemEvent | null | undefined>,
): Promise<void> {
  for (const evt of events) {
    if (!evt) continue;
    if (evt.revokedUserIds && evt.revokedUserIds.length > 0) {
      publishRevokeConversationParticipants({
        conversationId: evt.conversationId,
        userIds: evt.revokedUserIds,
      });
    }
    publishChatMessageCreated({
      conversationId: evt.conversationId,
      participantUserIds: evt.participantUserIds,
      message: evt.message,
    });
    await emitUnreadUpdateForParticipantIds(
      evt.conversationId,
      evt.organizationId,
      evt.participantUserIds,
    );
  }
}
