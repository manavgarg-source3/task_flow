import { QueryClient } from '@tanstack/react-query';
import { Socket } from 'socket.io-client';
import { queryClient as defaultQueryClient } from '../../../app/providers/AppProviders';
import { UserRole } from '../../../types/domain';
import {
  getUnreadSummary,
  listConversationMessages,
  listConversations,
} from '../../../services/chatService';
import { queryKeys } from '../../../services/queryKeys';
import {
  getSocketInstance,
  registerSocketExtensionHooks,
} from '../../../services/socketClient';
import {
  ChatConversation,
  ChatCursorPaginationMeta,
  ChatMessage,
  ChatMessageDeletedPayload,
  ChatMessageDeliveryUpdatedPayload,
  ChatMessageEditedPayload,
  ChatMessageNewPayload,
  ChatMessageReactionUpdatedPayload,
  ChatMessageReadUpdatedPayload,
  ChatPresenceUpdatedPayload,
  ChatTypingUpdatedPayload,
  ChatUnreadSummary,
  ChatUnreadUpdatedPayload,
} from '../types/chatTypes';
import {
  applyDeliveryUpdatesToMessages,
  applyMessageDeleteToList,
  applyMessageEditToList,
  mergeChatMessagesChronologically,
} from '../utils/chatHelpers';

const MAX_SEEN_CHAT_EVENT_IDS = 300;
const TYPING_EXPIRY_SWEEP_MS = 1000;

export interface ChatTypingActorState {
  userId: string;
  fullName: string;
  role: UserRole;
  expiresAtMs: number;
}

export interface ChatPresenceState {
  userId: string;
  isOnline: boolean;
  lastSeenAt: string | null;
}

let activeUserId: string | null = null;
const joinedConversations = new Set<string>();
const seenChatEventIds: string[] = [];
const seenChatEventSet = new Set<string>();
const typingByConversation = new Map<string, Map<string, ChatTypingActorState>>();
const presenceByUser = new Map<string, ChatPresenceState>();
const typingListeners = new Set<() => void>();
const presenceListeners = new Set<() => void>();
let typingSweepTimer: ReturnType<typeof setInterval> | null = null;

export function setActiveChatUserId(userId: string | null): void {
  activeUserId = userId;
}

function recordChatEventIfNew(eventId?: string): boolean {
  if (!eventId) return true;
  if (seenChatEventSet.has(eventId)) {
    return false;
  }
  seenChatEventSet.add(eventId);
  seenChatEventIds.push(eventId);
  if (seenChatEventIds.length > MAX_SEEN_CHAT_EVENT_IDS) {
    const oldest = seenChatEventIds.shift();
    if (oldest) {
      seenChatEventSet.delete(oldest);
    }
  }
  return true;
}

function notifyTypingListeners(): void {
  for (const l of typingListeners) l();
}

function notifyPresenceListeners(): void {
  for (const l of presenceListeners) l();
}

function ensureTypingSweepTimer(): void {
  if (typingSweepTimer) return;
  typingSweepTimer = setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [convId, actorMap] of Array.from(typingByConversation.entries())) {
      for (const [uid, state] of Array.from(actorMap.entries())) {
        if (state.expiresAtMs <= now) {
          actorMap.delete(uid);
          changed = true;
        }
      }
      if (actorMap.size === 0) {
        typingByConversation.delete(convId);
      }
    }
    if (typingByConversation.size === 0 && typingSweepTimer) {
      clearInterval(typingSweepTimer);
      typingSweepTimer = null;
    }
    if (changed) {
      notifyTypingListeners();
    }
  }, TYPING_EXPIRY_SWEEP_MS);
  if (typeof (typingSweepTimer as unknown as { unref?: () => void }).unref === 'function') {
    (typingSweepTimer as unknown as { unref: () => void }).unref();
  }
}

export function getTypingUsersForConversation(
  conversationId: string,
): ChatTypingActorState[] {
  const actorMap = typingByConversation.get(conversationId);
  if (!actorMap) return [];
  const now = Date.now();
  return Array.from(actorMap.values()).filter(
    actor => actor.expiresAtMs > now && actor.userId !== activeUserId,
  );
}

export function subscribeChatTyping(listener: () => void): () => void {
  typingListeners.add(listener);
  return () => {
    typingListeners.delete(listener);
  };
}

export function getChatPresenceForUser(
  userId: string,
): ChatPresenceState | undefined {
  return presenceByUser.get(userId);
}

export function isViewingChatConversation(conversationId?: string): boolean {
  if (!conversationId) return false;
  return joinedConversations.has(conversationId);
}

export function subscribeChatPresence(listener: () => void): () => void {
  presenceListeners.add(listener);
  return () => {
    presenceListeners.delete(listener);
  };
}

export function resetChatRealtimeState(): void {
  joinedConversations.clear();
  seenChatEventIds.length = 0;
  seenChatEventSet.clear();
  typingByConversation.clear();
  presenceByUser.clear();
  activeUserId = null;
  if (typingSweepTimer) {
    clearInterval(typingSweepTimer);
    typingSweepTimer = null;
  }
  notifyTypingListeners();
  notifyPresenceListeners();
}

export function applyChatMessageNewToCache(
  client: QueryClient,
  payload: ChatMessageNewPayload,
  currentUserId?: string | null,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }

  // Merge new message into all cached message query pages for this conversation
  client.setQueriesData<{
    messages: ChatMessage[];
    meta: ChatCursorPaginationMeta;
  }>(
    { queryKey: queryKeys.chatConversationMessagesRoot(payload.conversationId) },
    prev => {
      if (!prev) return prev;
      return {
        ...prev,
        messages: mergeChatMessagesChronologically(prev.messages, [
          payload.message,
        ]),
      };
    },
  );

  // Update conversation preview in cached inbox lists only (never invalidate open threads)
  client.setQueriesData<{
    conversations: ChatConversation[];
    meta: ChatCursorPaginationMeta;
  }>({ queryKey: queryKeys.chatConversationsRoot }, prev => {
    if (!prev || !Array.isArray(prev.conversations)) return prev;
    return {
      ...prev,
      conversations: prev.conversations.map(c =>
        c.id === payload.conversationId
          ? {
              ...c,
              lastMessageAt: payload.message.createdAt,
              lastMessage: {
                id: payload.message.id,
                content: payload.message.content,
                senderId: payload.message.senderId,
                senderType: payload.message.senderType,
                messageType: payload.message.messageType,
                senderName:
                  payload.message.senderType === 'SYSTEM'
                    ? 'System'
                    : payload.message.sender?.fullName ?? 'User',
                createdAt: payload.message.createdAt,
              },
            }
          : c,
      ),
    };
  });

  // Acknowledge delivery immediately when a message arrives from another participant
  const effectiveUserId = currentUserId ?? activeUserId;
  if (
    payload.message.senderType === 'USER' &&
    payload.message.senderId &&
    effectiveUserId &&
    payload.message.senderId !== effectiveUserId
  ) {
    emitChatMessageDelivered(payload.conversationId, [payload.message.id]);
  }

  return true;
}

export function applyChatMessageEditedToCache(
  client: QueryClient,
  payload: ChatMessageEditedPayload,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }
  client.setQueriesData<{
    messages: ChatMessage[];
    meta: ChatCursorPaginationMeta;
  }>(
    { queryKey: queryKeys.chatConversationMessagesRoot(payload.conversationId) },
    prev =>
      prev
        ? {
            ...prev,
            messages: applyMessageEditToList(prev.messages, payload.message),
          }
        : prev,
  );
  return true;
}

export function applyChatMessageDeletedToCache(
  client: QueryClient,
  payload: ChatMessageDeletedPayload,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }
  client.setQueriesData<{
    messages: ChatMessage[];
    meta: ChatCursorPaginationMeta;
  }>(
    { queryKey: queryKeys.chatConversationMessagesRoot(payload.conversationId) },
    prev =>
      prev
        ? {
            ...prev,
            messages: applyMessageDeleteToList(
              prev.messages,
              payload.messageId,
              payload.deletedAt,
              payload.deletedById,
            ),
          }
        : prev,
  );
  return true;
}

export function applyChatMessageReactionUpdatedToCache(
  client: QueryClient,
  payload: ChatMessageReactionUpdatedPayload,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }
  client.setQueriesData<{
    messages: ChatMessage[];
    meta: ChatCursorPaginationMeta;
  }>(
    { queryKey: queryKeys.chatConversationMessagesRoot(payload.conversationId) },
    prev =>
      prev
        ? {
            ...prev,
            messages: prev.messages.map(m =>
              m.id === payload.messageId
                ? { ...m, reactions: payload.reactions }
                : m,
            ),
          }
        : prev,
  );
  return true;
}

export function applyChatDeliveryUpdatedToCache(
  client: QueryClient,
  payload: ChatMessageDeliveryUpdatedPayload,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }

  client.setQueriesData<{
    messages: ChatMessage[];
    meta: ChatCursorPaginationMeta;
  }>(
    { queryKey: queryKeys.chatConversationMessagesRoot(payload.conversationId) },
    prev => {
      if (!prev) return prev;
      return {
        ...prev,
        messages: applyDeliveryUpdatesToMessages(prev.messages, payload.updates),
      };
    },
  );
  return true;
}

export function applyChatReadUpdatedToCache(
  client: QueryClient,
  payload: ChatMessageReadUpdatedPayload,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }

  client.setQueryData<ChatConversation>(
    queryKeys.chatConversationDetail(payload.conversationId),
    prev => {
      if (!prev) return prev;
      return {
        ...prev,
        lastReadAt:
          payload.readerId === activeUserId ? payload.lastReadAt : prev.lastReadAt,
        participants: prev.participants.map(p =>
          p.id === payload.readerId ? { ...p, lastReadAt: payload.lastReadAt } : p,
        ),
      };
    },
  );
  return true;
}

export function applyChatUnreadUpdatedToCache(
  client: QueryClient,
  payload: ChatUnreadUpdatedPayload,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }

  client.setQueryData<ChatUnreadSummary>(queryKeys.chatUnreadSummary, prev => ({
    totalUnreadCount: payload.totalUnreadCount,
    unreadConversationCount: prev?.unreadConversationCount ?? (payload.totalUnreadCount > 0 ? 1 : 0),
    byConversation: {
      ...(prev?.byConversation ?? {}),
      [payload.conversationId]: payload.unreadCount,
    },
  }));

  client.setQueriesData<{
    conversations: ChatConversation[];
    meta: ChatCursorPaginationMeta;
  }>({ queryKey: queryKeys.chatConversationsRoot }, prev => {
    if (!prev || !Array.isArray(prev.conversations)) return prev;
    return {
      ...prev,
      conversations: prev.conversations.map(c =>
        c.id === payload.conversationId
          ? { ...c, unreadCount: payload.unreadCount }
          : c,
      ),
    };
  });

  return true;
}

export function applyChatTypingUpdated(
  payload: ChatTypingUpdatedPayload,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }

  if (payload.isTyping) {
    let map = typingByConversation.get(payload.conversationId);
    if (!map) {
      map = new Map();
      typingByConversation.set(payload.conversationId, map);
    }
    const expiresAtMs = payload.expiresAt
      ? Date.parse(payload.expiresAt) || Date.now() + 6000
      : Date.now() + 6000;
    map.set(payload.userId, {
      userId: payload.userId,
      fullName: payload.fullName,
      role: payload.role,
      expiresAtMs,
    });
    ensureTypingSweepTimer();
  } else {
    typingByConversation.get(payload.conversationId)?.delete(payload.userId);
    if (typingByConversation.get(payload.conversationId)?.size === 0) {
      typingByConversation.delete(payload.conversationId);
    }
  }

  notifyTypingListeners();
  return true;
}

export function applyChatPresenceUpdated(
  client: QueryClient,
  payload: ChatPresenceUpdatedPayload,
): boolean {
  if (!recordChatEventIfNew(payload.eventId)) {
    return false;
  }

  presenceByUser.set(payload.userId, {
    userId: payload.userId,
    isOnline: payload.isOnline,
    lastSeenAt: payload.lastSeenAt,
  });

  client.setQueriesData<{
    conversations: ChatConversation[];
    meta: ChatCursorPaginationMeta;
  }>({ queryKey: queryKeys.chatRoot }, prev => {
    if (!prev || !Array.isArray(prev.conversations)) return prev;
    return {
      ...prev,
      conversations: prev.conversations.map(c => ({
        ...c,
        otherParticipant:
          c.otherParticipant?.id === payload.userId
            ? {
                ...c.otherParticipant,
                isOnline: payload.isOnline,
                lastSeenAt: payload.lastSeenAt,
              }
            : c.otherParticipant,
        participants: c.participants.map(p =>
          p.id === payload.userId
            ? { ...p, isOnline: payload.isOnline, lastSeenAt: payload.lastSeenAt }
            : p,
        ),
      })),
    };
  });

  notifyPresenceListeners();
  return true;
}

export function joinChatConversation(conversationId: string): void {
  joinedConversations.add(conversationId);
  const socket = getSocketInstance();
  if (socket?.connected) {
    socket.emit('chat:conversation:join', { conversationId });
  }
}

export function leaveChatConversation(conversationId: string): void {
  joinedConversations.delete(conversationId);
  typingByConversation.delete(conversationId);
  notifyTypingListeners();
  const socket = getSocketInstance();
  if (socket?.connected) {
    socket.emit('chat:typing:stop', { conversationId });
    socket.emit('chat:conversation:leave', { conversationId });
  }
}

export function emitChatMessageDelivered(
  conversationId: string,
  messageIds: string[],
): void {
  if (messageIds.length === 0) return;
  const socket = getSocketInstance();
  if (socket?.connected) {
    socket.emit('chat:message:delivered', { conversationId, messageIds });
  }
}

export function emitChatMessageRead(
  conversationId: string,
  upToMessageId?: string,
): void {
  const socket = getSocketInstance();
  if (socket?.connected) {
    socket.emit('chat:message:read', {
      conversationId,
      ...(upToMessageId ? { upToMessageId } : {}),
    });
  }
}

export function emitChatTypingStart(conversationId: string): void {
  const socket = getSocketInstance();
  if (socket?.connected) {
    socket.emit('chat:typing:start', { conversationId });
  }
}

export function emitChatTypingStop(conversationId: string): void {
  const socket = getSocketInstance();
  if (socket?.connected) {
    socket.emit('chat:typing:stop', { conversationId });
  }
}

export async function reconcileChatAfterReconnect(
  client: QueryClient = defaultQueryClient,
): Promise<void> {
  const socket = getSocketInstance();
  for (const convId of joinedConversations) {
    if (socket?.connected) {
      socket.emit('chat:conversation:join', { conversationId: convId });
    }
  }

  try {
    const [summary, inbox] = await Promise.all([
      getUnreadSummary(),
      listConversations({ limit: 20 }),
    ]);
    client.setQueryData(queryKeys.chatUnreadSummary, summary);
    client.setQueryData(queryKeys.chatConversations({ limit: 20 }), inbox);
  } catch {
    client.invalidateQueries({ queryKey: queryKeys.chatConversationsRoot });
    client.invalidateQueries({ queryKey: queryKeys.chatUnreadSummary });
  }

  for (const convId of joinedConversations) {
    const queries = client.getQueriesData<{
      messages: ChatMessage[];
      meta: ChatCursorPaginationMeta;
    }>({ queryKey: queryKeys.chatConversationMessagesRoot(convId) });

    let latestServerMsg: ChatMessage | null = null;
    for (const [, data] of queries) {
      if (!data?.messages) continue;
      for (const msg of data.messages) {
        if (msg.deliveryState === 'SENDING' || msg.deliveryState === 'FAILED') {
          continue;
        }
        if (
          !latestServerMsg ||
          Date.parse(msg.createdAt) > Date.parse(latestServerMsg.createdAt)
        ) {
          latestServerMsg = msg;
        }
      }
    }

    if (!latestServerMsg) {
      client.invalidateQueries({
        queryKey: queryKeys.chatConversationMessagesRoot(convId),
      });
      continue;
    }

    try {
      const after = `${latestServerMsg.createdAt}|${latestServerMsg.id}`;
      const missed = await listConversationMessages(convId, {
        after,
        limit: 100,
      });
      if (missed.messages.length > 0) {
        client.setQueriesData<{
          messages: ChatMessage[];
          meta: ChatCursorPaginationMeta;
        }>({ queryKey: queryKeys.chatConversationMessagesRoot(convId) }, prev =>
          prev
            ? {
                ...prev,
                messages: mergeChatMessagesChronologically(
                  prev.messages,
                  missed.messages,
                ),
              }
            : prev,
        );
        const ackIds = missed.messages
          .filter(
            m =>
              m.senderType === 'USER' &&
              m.senderId &&
              activeUserId &&
              m.senderId !== activeUserId,
          )
          .map(m => m.id);
        if (ackIds.length > 0) {
          emitChatMessageDelivered(convId, ackIds);
        }
      }
    } catch {
      client.invalidateQueries({
        queryKey: queryKeys.chatConversationMessagesRoot(convId),
      });
    }
  }
}

export function attachChatListenersToSocket(
  socket: Socket,
  client: QueryClient,
): void {
  const events = [
    'chat:message:new',
    'chat:message:edited',
    'chat:message:deleted',
    'chat:message:reaction_updated',
    'chat:message:delivery_updated',
    'chat:message:read_updated',
    'chat:conversation:unread_updated',
    'chat:typing:updated',
    'chat:presence:updated',
    'chat:conversation:updated',
    'chat:sync:required',
  ] as const;

  for (const evt of events) {
    socket.off(evt);
  }

  socket.on('chat:message:new', (payload: ChatMessageNewPayload) => {
    applyChatMessageNewToCache(client, payload);
  });
  socket.on('chat:message:edited', (payload: ChatMessageEditedPayload) => {
    applyChatMessageEditedToCache(client, payload);
  });
  socket.on('chat:message:deleted', (payload: ChatMessageDeletedPayload) => {
    applyChatMessageDeletedToCache(client, payload);
  });
  socket.on(
    'chat:message:reaction_updated',
    (payload: ChatMessageReactionUpdatedPayload) => {
      applyChatMessageReactionUpdatedToCache(client, payload);
    },
  );
  socket.on(
    'chat:message:delivery_updated',
    (payload: ChatMessageDeliveryUpdatedPayload) => {
      applyChatDeliveryUpdatedToCache(client, payload);
    },
  );
  socket.on(
    'chat:message:read_updated',
    (payload: ChatMessageReadUpdatedPayload) => {
      applyChatReadUpdatedToCache(client, payload);
    },
  );
  socket.on(
    'chat:conversation:unread_updated',
    (payload: ChatUnreadUpdatedPayload) => {
      applyChatUnreadUpdatedToCache(client, payload);
    },
  );
  socket.on('chat:typing:updated', (payload: ChatTypingUpdatedPayload) => {
    applyChatTypingUpdated(payload);
  });
  socket.on(
    'chat:presence:updated',
    (payload: ChatPresenceUpdatedPayload) => {
      applyChatPresenceUpdated(client, payload);
    },
  );
  socket.on('chat:conversation:updated', () => {
    client.invalidateQueries({ queryKey: queryKeys.chatConversationsRoot });
    client.invalidateQueries({ queryKey: queryKeys.chatUnreadSummary });
  });
  socket.on('chat:sync:required', () => {
    reconcileChatAfterReconnect(client).catch(() => {});
  });
}

let chatHooksRegistered = false;
export function ensureChatSocketHooksRegistered(): void {
  if (chatHooksRegistered) return;
  chatHooksRegistered = true;
  registerSocketExtensionHooks({
    onAttachListeners: attachChatListenersToSocket,
    onConnectOrReconnect: (_socket, client) => {
      reconcileChatAfterReconnect(client).catch(() => {});
    },
    onCleanup: () => {
      resetChatRealtimeState();
    },
  });
}

ensureChatSocketHooksRegistered();
