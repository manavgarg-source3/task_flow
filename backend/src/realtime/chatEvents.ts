import crypto from 'crypto';
import { UserRole } from '@prisma/client';

export type ChatServerEventName =
  | 'chat:message:new'
  | 'chat:message:edited'
  | 'chat:message:deleted'
  | 'chat:message:reaction_updated'
  | 'chat:message:delivery_updated'
  | 'chat:message:read_updated'
  | 'chat:conversation:unread_updated'
  | 'chat:typing:updated'
  | 'chat:presence:updated'
  | 'chat:conversation:updated'
  | 'chat:sync:required';

export type ChatClientEventName =
  | 'chat:conversation:join'
  | 'chat:conversation:leave'
  | 'chat:message:delivered'
  | 'chat:message:read'
  | 'chat:typing:start'
  | 'chat:typing:stop';

export type MessageDeliveryState = 'SENT' | 'DELIVERED' | 'READ';

export interface MessageDeliverySummary {
  state: MessageDeliveryState;
  totalRecipients: number;
  deliveredCount: number;
  readCount: number;
  deliveredAt: string | null;
  readAt: string | null;
}

export type SystemTaskEventType =
  | 'TASK_ASSIGNED'
  | 'TASK_REASSIGNED'
  | 'DEADLINE_CHANGED'
  | 'PRIORITY_CHANGED'
  | 'TASK_SUBMITTED'
  | 'TASK_APPROVED'
  | 'TASK_REJECTED'
  | 'TASK_CANCELLED';

export interface SystemTaskEventMetadata {
  eventType: SystemTaskEventType;
  taskId: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  previousValue?: string | null;
  newValue?: string | null;
  submissionId?: string | null;
  version?: number | null;
  targetUserId?: string | null;
  targetUserName?: string | null;
}

export interface ChatReplyPreviewDto {
  id: string;
  senderId: string | null;
  senderName: string;
  senderType: 'USER' | 'SYSTEM';
  messageType: 'TEXT' | 'SYSTEM_EVENT';
  isDeleted: boolean;
  previewText: string;
}

export interface ChatReactionUserDto {
  id: string;
  fullName: string;
}

export interface ChatMessageReactionGroup {
  emoji: string;
  count: number;
  users: ChatReactionUserDto[];
}

export interface ChatRealtimeMessageDto {
  id: string;
  conversationId: string;
  senderId: string | null;
  senderType: 'USER' | 'SYSTEM';
  messageType: 'TEXT' | 'SYSTEM_EVENT';
  clientMessageId: string | null;
  content: string;
  metadata: SystemTaskEventMetadata | Record<string, unknown> | null;
  replyToMessageId: string | null;
  replyTo: ChatReplyPreviewDto | null;
  reactions: ChatMessageReactionGroup[];
  sender: {
    id: string;
    fullName: string;
    jobTitle: string | null;
    role: UserRole;
  } | null;
  deliveryState: MessageDeliveryState | null;
  deliverySummary: MessageDeliverySummary | null;
  isDeleted: boolean;
  deletedAt: string | null;
  deletedById: string | null;
  editedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageNewPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  message: ChatRealtimeMessageDto;
}

export interface ChatDeliveryUpdateItem {
  messageId: string;
  deliveryState: MessageDeliveryState;
  deliverySummary: MessageDeliverySummary;
}

export interface ChatMessageDeliveryUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  recipientId: string;
  updates: ChatDeliveryUpdateItem[];
}

export interface ChatMessageReadUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  readerId: string;
  lastReadAt: string;
  updatedMessageIds: string[];
}

export interface ChatUnreadUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  unreadCount: number;
  totalUnreadCount: number;
}

export interface ChatTypingUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  userId: string;
  fullName: string;
  role: UserRole;
  isTyping: boolean;
  expiresAt: string | null;
}

export interface ChatPresenceUpdatedPayload {
  eventId: string;
  timestamp: string;
  userId: string;
  isOnline: boolean;
  lastSeenAt: string | null;
}

export interface ChatConversationUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  conversation: Record<string, unknown>;
}

export interface ChatSyncRequiredPayload {
  eventId: string;
  timestamp: string;
  reason: string;
}

export interface ChatRealtimeTransport {
  emitMessageCreated: (input: {
    conversationId: string;
    participantUserIds: string[];
    message: ChatRealtimeMessageDto;
  }) => void;
  emitMessageEdited: (input: {
    conversationId: string;
    participantUserIds: string[];
    message: ChatRealtimeMessageDto;
  }) => void;
  emitMessageDeleted: (input: {
    conversationId: string;
    participantUserIds: string[];
    messageId: string;
    deletedAt: string;
    deletedById: string;
  }) => void;
  emitMessageReactionUpdated: (input: {
    conversationId: string;
    participantUserIds: string[];
    messageId: string;
    reactions: ChatMessageReactionGroup[];
  }) => void;
  emitDeliveryUpdated: (input: {
    conversationId: string;
    recipientId: string;
    updates: ChatDeliveryUpdateItem[];
  }) => void;
  emitReadUpdated: (input: {
    conversationId: string;
    readerId: string;
    lastReadAt: string;
    updatedMessageIds: string[];
  }) => void;
  emitUnreadUpdated: (input: {
    userId: string;
    conversationId: string;
    unreadCount: number;
    totalUnreadCount: number;
  }) => void;
  emitConversationUpdated: (input: {
    participantUserIds: string[];
    conversationId: string;
    conversation: Record<string, unknown>;
  }) => void;
  revokeConversationParticipants?: (input: {
    conversationId: string;
    userIds: string[];
  }) => void;
  isUserActivelyViewingConversation: (
    userId: string,
    conversationId: string,
  ) => boolean;
}

export interface ChatNotificationDispatchPlan {
  recipientId: string;
  shouldDispatchPush: boolean;
  suppressReason?: 'SENDER' | 'ACTIVE_CONVERSATION_VIEW' | 'SYSTEM_EVENT';
}

let activeChatTransport: ChatRealtimeTransport | null = null;

export function getConversationRoom(conversationId: string): string {
  return `conversation:${conversationId}`;
}

export function registerChatRealtimeTransport(
  transport: ChatRealtimeTransport | null,
): void {
  activeChatTransport = transport;
}

export function getChatRealtimeTransport(): ChatRealtimeTransport | null {
  return activeChatTransport;
}

export function publishChatMessageCreated(input: {
  conversationId: string;
  participantUserIds: string[];
  message: ChatRealtimeMessageDto;
}): void {
  activeChatTransport?.emitMessageCreated(input);
}

export function publishChatMessageEdited(input: {
  conversationId: string;
  participantUserIds: string[];
  message: ChatRealtimeMessageDto;
}): void {
  activeChatTransport?.emitMessageEdited(input);
}

export function publishChatMessageDeleted(input: {
  conversationId: string;
  participantUserIds: string[];
  messageId: string;
  deletedAt: string;
  deletedById: string;
}): void {
  activeChatTransport?.emitMessageDeleted(input);
}

export function publishChatMessageReactionUpdated(input: {
  conversationId: string;
  participantUserIds: string[];
  messageId: string;
  reactions: ChatMessageReactionGroup[];
}): void {
  activeChatTransport?.emitMessageReactionUpdated(input);
}

export function isUserActivelyViewingChatConversation(
  userId: string,
  conversationId: string,
): boolean {
  return (
    activeChatTransport?.isUserActivelyViewingConversation(
      userId,
      conversationId,
    ) ?? false
  );
}

export function publishChatDeliveryUpdated(input: {
  conversationId: string;
  recipientId: string;
  updates: ChatDeliveryUpdateItem[];
}): void {
  if (input.updates.length === 0) return;
  activeChatTransport?.emitDeliveryUpdated(input);
}

export function publishChatReadUpdated(input: {
  conversationId: string;
  readerId: string;
  lastReadAt: string;
  updatedMessageIds: string[];
}): void {
  activeChatTransport?.emitReadUpdated(input);
}

export function publishChatUnreadUpdated(input: {
  userId: string;
  conversationId: string;
  unreadCount: number;
  totalUnreadCount: number;
}): void {
  activeChatTransport?.emitUnreadUpdated(input);
}

export function publishChatConversationUpdated(input: {
  participantUserIds: string[];
  conversationId: string;
  conversation: Record<string, unknown>;
}): void {
  activeChatTransport?.emitConversationUpdated(input);
}

export function publishRevokeConversationParticipants(input: {
  conversationId: string;
  userIds: string[];
}): void {
  if (input.userIds.length === 0) return;
  activeChatTransport?.revokeConversationParticipants?.(input);
}

/**
 * Phase 3 Push Notification Hook Preparation:
 * Evaluates per-recipient push eligibility without leaking message body
 * or generating duplicate push notifications when actively viewing the thread.
 */
export function evaluateChatPushEligibility(input: {
  conversationId: string;
  senderId: string | null;
  messageType: 'TEXT' | 'SYSTEM_EVENT';
  recipientIds: string[];
}): ChatNotificationDispatchPlan[] {
  return input.recipientIds.map(recipientId => {
    if (input.senderId && recipientId === input.senderId) {
      return {
        recipientId,
        shouldDispatchPush: false,
        suppressReason: 'SENDER',
      };
    }

    if (input.messageType === 'SYSTEM_EVENT') {
      return {
        recipientId,
        shouldDispatchPush: false,
        suppressReason: 'SYSTEM_EVENT',
      };
    }

    const isViewing =
      activeChatTransport?.isUserActivelyViewingConversation(
        recipientId,
        input.conversationId,
      ) ?? false;

    if (isViewing) {
      return {
        recipientId,
        shouldDispatchPush: false,
        suppressReason: 'ACTIVE_CONVERSATION_VIEW',
      };
    }

    return {
      recipientId,
      shouldDispatchPush: true,
    };
  });
}

export function makeChatEventMeta() {
  return {
    eventId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  };
}
