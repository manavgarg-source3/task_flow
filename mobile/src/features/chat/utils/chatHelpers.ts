import { UserRole } from '../../../types/domain';
import {
  ChatConversation,
  ChatMessage,
  MessageDeliverySummary,
  ServerMessageDeliveryState,
  SystemTaskEventMetadata,
  SystemTaskEventType,
} from '../types/chatTypes';

export const CHAT_MESSAGE_MAX_LENGTH = 4000;
export const CHAT_EDIT_WINDOW_MS = 15 * 60 * 1000;
export const DELETED_MESSAGE_PLACEHOLDER = 'This message was deleted';

export const ALLOWED_CHAT_REACTION_EMOJIS = [
  '👍',
  '❤️',
  '😂',
  '🎉',
  '😮',
  '🙏',
  '🔥',
  '👏',
  '✅',
  '👀',
] as const;

export function normalizeOutgoingMessageContent(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const isUnsafeControl =
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127;
    if (!isUnsafeControl) {
      out += raw[i];
    }
  }
  return out.trim();
}

export function validateOutgoingMessageContent(
  raw: string,
): { valid: true; content: string } | { valid: false; reason: string } {
  const normalized = normalizeOutgoingMessageContent(raw);
  if (!normalized) {
    return { valid: false, reason: 'Message cannot be empty' };
  }
  if (normalized.length > CHAT_MESSAGE_MAX_LENGTH) {
    return {
      valid: false,
      reason: `Message must not exceed ${CHAT_MESSAGE_MAX_LENGTH} characters`,
    };
  }
  return { valid: true, content: normalized };
}

/**
 * Deduplicates messages by authoritative server ID and clientMessageId
 * so optimistic SENDING/FAILED rows seamlessly promote to confirmed server messages.
 */
export function mergeChatMessagesChronologically(
  existing: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  const byKey = new Map<string, ChatMessage>();
  const clientKeyToId = new Map<string, string>();

  const insert = (msg: ChatMessage) => {
    const isLocalOptimistic =
      msg.deliveryState === 'SENDING' || msg.deliveryState === 'FAILED';
    if (msg.clientMessageId) {
      const mappedId = clientKeyToId.get(msg.clientMessageId);
      if (mappedId && mappedId !== msg.id) {
        const existingMapped = byKey.get(mappedId);
        // Server message always supersedes local temp optimistic item; keep server row over optimistic replay
        if (!isLocalOptimistic) {
          byKey.delete(mappedId);
        } else if (
          existingMapped &&
          existingMapped.deliveryState !== 'SENDING' &&
          existingMapped.deliveryState !== 'FAILED'
        ) {
          return;
        }
      }
      clientKeyToId.set(msg.clientMessageId, msg.id);
    }
    byKey.set(msg.id, msg);
  };

  for (const msg of existing) {
    insert(msg);
  }
  for (const msg of incoming) {
    insert(msg);
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const diff =
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (diff !== 0) {
      return diff;
    }
    return a.id.localeCompare(b.id);
  });
}

export function buildOptimisticMessage(input: {
  conversationId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  content: string;
  clientMessageId: string;
}): ChatMessage {
  const nowIso = new Date().toISOString();
  const tempId = `local:${input.clientMessageId}`;
  return {
    id: tempId,
    localTempId: tempId,
    conversationId: input.conversationId,
    senderId: input.senderId,
    senderType: 'USER',
    messageType: 'TEXT',
    clientMessageId: input.clientMessageId,
    content: input.content,
    metadata: null,
    replyToMessageId: null,
    sender: {
      id: input.senderId,
      fullName: input.senderName,
      jobTitle: null,
      role: input.senderRole,
    },
    deliveryState: 'SENDING',
    deliverySummary: null,
    editedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function markOptimisticMessageFailed(
  messages: ChatMessage[],
  clientMessageId: string,
): ChatMessage[] {
  return messages.map(m =>
    m.clientMessageId === clientMessageId &&
    (m.deliveryState === 'SENDING' || m.deliveryState === 'FAILED')
      ? { ...m, deliveryState: 'FAILED' }
      : m,
  );
}

export function applyDeliveryUpdatesToMessages(
  messages: ChatMessage[],
  updates: Array<{
    messageId: string;
    deliveryState: ServerMessageDeliveryState;
    deliverySummary: MessageDeliverySummary;
  }>,
): ChatMessage[] {
  if (updates.length === 0) return messages;
  const updateMap = new Map(updates.map(u => [u.messageId, u]));
  return messages.map(msg => {
    const upd = updateMap.get(msg.id);
    if (!upd) return msg;
    return {
      ...msg,
      deliveryState: upd.deliveryState,
      deliverySummary: upd.deliverySummary,
    };
  });
}

export interface ParsedSystemTaskMessage {
  eventType: SystemTaskEventType | null;
  text: string;
  metadata: SystemTaskEventMetadata | null;
}

export function parseSystemTaskMessage(
  message: ChatMessage,
): ParsedSystemTaskMessage | null {
  if (
    message.senderType !== 'SYSTEM' &&
    message.messageType !== 'SYSTEM_EVENT'
  ) {
    return null;
  }
  const meta = message.metadata as Partial<SystemTaskEventMetadata> | null;
  return {
    eventType: meta?.eventType ?? null,
    text: message.content,
    metadata:
      meta && meta.eventType
        ? (meta as SystemTaskEventMetadata)
        : null,
  };
}

export function formatConversationDisplayTitle(
  conversation: ChatConversation,
): string {
  if (conversation.type === 'TASK') {
    return (
      conversation.task?.title ??
      conversation.assignmentGroup?.title ??
      'Task Discussion'
    );
  }
  return conversation.otherParticipant?.fullName ?? 'Direct Conversation';
}

export function formatUnreadBadge(unreadCount: number): string | null {
  if (unreadCount <= 0) {
    return null;
  }
  if (unreadCount > 99) {
    return '99+';
  }
  return String(unreadCount);
}

export function formatChatTypingLabel(
  typingUsers: Array<{ userId: string; fullName: string; role: UserRole }>,
  conversationType: 'DIRECT' | 'TASK' = 'DIRECT',
): string | null {
  if (typingUsers.length === 0) {
    return null;
  }
  if (conversationType === 'DIRECT' && typingUsers.length === 1) {
    return typingUsers[0].role === 'ADMIN'
      ? 'Admin is typing...'
      : 'Employee is typing...';
  }
  if (typingUsers.length === 1) {
    return `${typingUsers[0].fullName} is typing...`;
  }
  if (typingUsers.length === 2) {
    return `${typingUsers[0].fullName} and ${typingUsers[1].fullName} are typing...`;
  }
  return `${typingUsers.length} people are typing...`;
}

export function canEditChatMessage(
  message: ChatMessage,
  currentUserId: string | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!currentUserId) return false;
  if (message.senderType !== 'USER' || message.senderId !== currentUserId) {
    return false;
  }
  if (message.isDeleted || message.deletedAt) {
    return false;
  }
  if (
    message.deliveryState === 'SENDING' ||
    message.deliveryState === 'FAILED'
  ) {
    return false;
  }
  return nowMs - new Date(message.createdAt).getTime() <= CHAT_EDIT_WINDOW_MS;
}

export function canDeleteChatMessage(
  message: ChatMessage,
  currentUserId: string | undefined,
): boolean {
  if (!currentUserId) return false;
  if (message.senderType !== 'USER' || message.senderId !== currentUserId) {
    return false;
  }
  if (message.isDeleted || message.deletedAt) {
    return false;
  }
  return message.deliveryState !== 'SENDING';
}

export function applyMessageEditToList(
  messages: ChatMessage[],
  editedMessage: ChatMessage,
): ChatMessage[] {
  return messages.map(m => {
    if (m.id === editedMessage.id) {
      return editedMessage;
    }
    if (m.replyTo?.id === editedMessage.id) {
      return {
        ...m,
        replyTo: {
          ...m.replyTo,
          isDeleted: Boolean(editedMessage.isDeleted),
          previewText: editedMessage.isDeleted
            ? DELETED_MESSAGE_PLACEHOLDER
            : editedMessage.content.slice(0, 140),
        },
      };
    }
    return m;
  });
}

export function applyMessageDeleteToList(
  messages: ChatMessage[],
  messageId: string,
  deletedAt: string,
  deletedById: string,
): ChatMessage[] {
  return messages.map(m => {
    if (m.id === messageId) {
      return {
        ...m,
        content: DELETED_MESSAGE_PLACEHOLDER,
        isDeleted: true,
        deletedAt,
        deletedById,
      };
    }
    if (m.replyTo?.id === messageId) {
      return {
        ...m,
        replyTo: {
          ...m.replyTo,
          isDeleted: true,
          previewText: DELETED_MESSAGE_PLACEHOLDER,
        },
      };
    }
    return m;
  });
}

export function formatChatPresenceLabel(
  isOnline?: boolean,
  lastSeenAt?: string | null,
): string {
  if (isOnline) {
    return 'Online';
  }
  if (!lastSeenAt) {
    return 'Offline';
  }
  return `Last seen ${new Date(lastSeenAt).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export function formatChatTime(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
}

export function formatConversationTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isSameDay) {
    return formatChatTime(iso);
  }
  const diffDays = Math.floor(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
      86_400_000,
  );
  if (diffDays === 1) {
    return 'Yesterday';
  }
  return date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', day: 'numeric' });
}

export function formatChatDateGroupLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((todayStart - targetStart) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

export type ChatTimelineItem =
  | { kind: 'date'; id: string; label: string }
  | { kind: 'message'; id: string; message: ChatMessage };

export function buildChatTimelineItems(messages: ChatMessage[]): ChatTimelineItem[] {
  const items: ChatTimelineItem[] = [];
  let lastDayKey = '';
  for (const message of messages) {
    const d = new Date(message.createdAt);
    const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (dayKey !== lastDayKey) {
      lastDayKey = dayKey;
      items.push({
        kind: 'date',
        id: `date:${dayKey}`,
        label: formatChatDateGroupLabel(message.createdAt),
      });
    }
    items.push({
      kind: 'message',
      id: message.id,
      message,
    });
  }
  return items;
}

export function copyTextSafely(text: string): boolean {
  try {
    const rn = require('react-native');
    if (rn?.Clipboard && typeof rn.Clipboard.setString === 'function') {
      rn.Clipboard.setString(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const g = globalThis as { navigator?: { clipboard?: { writeText?: (v: string) => Promise<void> } } };
    if (g.navigator?.clipboard?.writeText) {
      g.navigator.clipboard.writeText(text).catch(() => {});
      return true;
    }
  } catch {
    // Ignore clipboard absence
  }
  return false;
}
