import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserRole } from '../../../types/domain';
import {
  acknowledgeMessagesDelivered,
  addMessageReaction,
  createOrGetDirectConversation,
  deleteConversationMessage,
  editConversationMessage,
  getBatchConversation,
  getConversationDetails,
  getTaskConversation,
  getUnreadSummary,
  listConversationMessages,
  listConversations,
  listDirectChatContacts,
  markConversationRead,
  removeMessageReaction,
  searchChatMessages,
  sendConversationMessage,
} from '../../../services/chatService';
import {
  getNotificationPreferences,
  NotificationPreferences,
  updateNotificationPreferences,
} from '../../../services/notificationsService';
import { queryKeys } from '../../../services/queryKeys';
import {
  emitChatMessageDelivered,
  emitChatMessageRead,
  emitChatTypingStart,
  emitChatTypingStop,
  getChatPresenceForUser,
  getTypingUsersForConversation,
  joinChatConversation,
  leaveChatConversation,
  subscribeChatPresence,
  subscribeChatTyping,
} from '../realtime/chatRealtimeClient';
import {
  ChatCursorPaginationMeta,
  ChatMessage,
  ChatReplyPreview,
  CreateDirectConversationPayload,
  ListConversationsParams,
  ListMessagesParams,
  SearchMessagesParams,
  SendMessagePayload,
} from '../types/chatTypes';
import {
  applyMessageDeleteToList,
  applyMessageEditToList,
  buildOptimisticMessage,
  formatChatPresenceLabel,
  formatChatTypingLabel,
  markOptimisticMessageFailed,
  mergeChatMessagesChronologically,
} from '../utils/chatHelpers';

export function useConversations(params: ListConversationsParams = {}) {
  return useQuery({
    queryKey: queryKeys.chatConversations(params as Record<string, unknown>),
    queryFn: () => listConversations(params),
  });
}

export function useDirectChatContacts(enabled = true) {
  return useQuery({
    queryKey: queryKeys.chatContacts,
    queryFn: () => listDirectChatContacts(),
    enabled,
  });
}

export function useChatUnreadSummary(enabled = true) {
  return useQuery({
    queryKey: queryKeys.chatUnreadSummary,
    queryFn: () => getUnreadSummary(),
    enabled,
  });
}

export function useConversationDetails(
  conversationId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.chatConversationDetail(conversationId ?? ''),
    queryFn: () => getConversationDetails(conversationId!),
    enabled: Boolean(conversationId) && enabled,
  });
}

export function useTaskConversation(
  taskId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.taskConversation(taskId ?? ''),
    queryFn: () => getTaskConversation(taskId!),
    enabled: Boolean(taskId) && enabled,
  });
}

export function useBatchConversation(
  groupId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.batchConversation(groupId ?? ''),
    queryFn: () => getBatchConversation(groupId!),
    enabled: Boolean(groupId) && enabled,
  });
}

export function useConversationMessages(
  conversationId: string | undefined,
  params: ListMessagesParams = {},
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.chatConversationMessages(
      conversationId ?? '',
      params as Record<string, unknown>,
    ),
    queryFn: () => listConversationMessages(conversationId!, params),
    enabled: Boolean(conversationId) && enabled,
  });
}

export function useMessageContextJump(conversationId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (aroundMessageId: string) =>
      listConversationMessages(conversationId!, { aroundMessageId, limit: 30 }),
    onSuccess: data => {
      if (!conversationId) return;
      qc.setQueryData(
        queryKeys.chatConversationMessages(conversationId, {}),
        data,
      );
    },
  });
}

export function useCreateDirectConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateDirectConversationPayload) =>
      createOrGetDirectConversation(payload),
    onSuccess: conversation => {
      qc.invalidateQueries({ queryKey: queryKeys.chatConversationsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.chatUnreadSummary });
      qc.setQueryData(
        queryKeys.chatConversationDetail(conversation.id),
        conversation,
      );
    },
  });
}

export function useSendMessage(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: SendMessagePayload) =>
      sendConversationMessage(conversationId, payload),
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: queryKeys.chatConversationMessagesRoot(conversationId),
      });
      qc.invalidateQueries({
        queryKey: queryKeys.chatConversationDetail(conversationId),
      });
      qc.invalidateQueries({ queryKey: queryKeys.chatConversationsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.chatUnreadSummary });
    },
  });
}

export function useOptimisticSendMessage(
  conversationId: string,
  sender: { id: string; fullName: string; role: UserRole },
) {
  const qc = useQueryClient();

  const sendMutation = useMutation({
    mutationFn: async (vars: {
      content: string;
      clientMessageId: string;
      replyTo?: ChatReplyPreview | null;
    }) =>
      sendConversationMessage(conversationId, {
        content: vars.content,
        clientMessageId: vars.clientMessageId,
        ...(vars.replyTo?.id ? { replyToMessageId: vars.replyTo.id } : {}),
      }),
    onMutate: vars => {
      const optimistic: ChatMessage = {
        ...buildOptimisticMessage({
          conversationId,
          senderId: sender.id,
          senderName: sender.fullName,
          senderRole: sender.role,
          content: vars.content,
          clientMessageId: vars.clientMessageId,
        }),
        replyToMessageId: vars.replyTo?.id ?? null,
        replyTo: vars.replyTo ?? null,
        reactions: [],
      };

      qc.setQueriesData<{
        messages: ChatMessage[];
        meta: ChatCursorPaginationMeta;
      }>(
        { queryKey: queryKeys.chatConversationMessagesRoot(conversationId) },
        prev =>
          prev
            ? {
                ...prev,
                messages: mergeChatMessagesChronologically(prev.messages, [
                  optimistic,
                ]),
              }
            : {
                messages: [optimistic],
                meta: { limit: 30, hasMore: false, nextCursor: null },
              },
      );
      return { clientMessageId: vars.clientMessageId };
    },
    onSuccess: serverMessage => {
      qc.setQueriesData<{
        messages: ChatMessage[];
        meta: ChatCursorPaginationMeta;
      }>(
        { queryKey: queryKeys.chatConversationMessagesRoot(conversationId) },
        prev =>
          prev
            ? {
                ...prev,
                messages: mergeChatMessagesChronologically(prev.messages, [
                  serverMessage,
                ]),
              }
            : prev,
      );
      qc.invalidateQueries({ queryKey: queryKeys.chatConversationsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.chatUnreadSummary });
    },
    onError: (_err, vars) => {
      qc.setQueriesData<{
        messages: ChatMessage[];
        meta: ChatCursorPaginationMeta;
      }>(
        { queryKey: queryKeys.chatConversationMessagesRoot(conversationId) },
        prev =>
          prev
            ? {
                ...prev,
                messages: markOptimisticMessageFailed(
                  prev.messages,
                  vars.clientMessageId,
                ),
              }
            : prev,
      );
    },
  });

  const sendText = useCallback(
    (
      content: string,
      explicitClientMessageId?: string,
      replyTo?: ChatReplyPreview | null,
    ) => {
      const clientMessageId =
        explicitClientMessageId ??
        `cli_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      return sendMutation.mutateAsync({ content, clientMessageId, replyTo });
    },
    [sendMutation],
  );

  const retryFailedMessage = useCallback(
    (failedMsg: ChatMessage) => {
      const cid =
        failedMsg.clientMessageId ??
        `retry_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return sendMutation.mutateAsync({
        content: failedMsg.content,
        clientMessageId: cid,
        replyTo: failedMsg.replyTo ?? null,
      });
    },
    [sendMutation],
  );

  return {
    ...sendMutation,
    sendText,
    retryFailedMessage,
  };
}

export function useEditMessage(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { messageId: string; content: string }) =>
      editConversationMessage(conversationId, vars.messageId, {
        content: vars.content,
      }),
    onSuccess: editedMessage => {
      qc.setQueriesData<{
        messages: ChatMessage[];
        meta: ChatCursorPaginationMeta;
      }>(
        { queryKey: queryKeys.chatConversationMessagesRoot(conversationId) },
        prev =>
          prev
            ? {
                ...prev,
                messages: applyMessageEditToList(prev.messages, editedMessage),
              }
            : prev,
      );
      qc.invalidateQueries({ queryKey: queryKeys.chatConversationsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.chatUnreadSummary });
    },
  });
}

export function useDeleteMessage(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string) =>
      deleteConversationMessage(conversationId, messageId),
    onSuccess: deletedMessage => {
      qc.setQueriesData<{
        messages: ChatMessage[];
        meta: ChatCursorPaginationMeta;
      }>(
        { queryKey: queryKeys.chatConversationMessagesRoot(conversationId) },
        prev =>
          prev
            ? {
                ...prev,
                messages: applyMessageDeleteToList(
                  prev.messages,
                  deletedMessage.id,
                  deletedMessage.deletedAt ?? new Date().toISOString(),
                  deletedMessage.deletedById ?? deletedMessage.senderId ?? '',
                ),
              }
            : prev,
      );
      qc.invalidateQueries({ queryKey: queryKeys.chatConversationsRoot });
      qc.invalidateQueries({ queryKey: queryKeys.chatUnreadSummary });
    },
  });
}

export function useToggleMessageReaction(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      messageId: string;
      emoji: string;
      reacted: boolean;
    }) =>
      vars.reacted
        ? removeMessageReaction(conversationId, vars.messageId, vars.emoji)
        : addMessageReaction(conversationId, vars.messageId, vars.emoji),
    onSuccess: result => {
      qc.setQueriesData<{
        messages: ChatMessage[];
        meta: ChatCursorPaginationMeta;
      }>(
        { queryKey: queryKeys.chatConversationMessagesRoot(conversationId) },
        prev =>
          prev
            ? {
                ...prev,
                messages: prev.messages.map(m =>
                  m.id === result.messageId
                    ? { ...m, reactions: result.reactions }
                    : m,
                ),
              }
            : prev,
      );
    },
  });
}

export function useChatSearch(params: SearchMessagesParams, enabled = true) {
  const normalizedQ = params.q.trim();
  return useQuery({
    queryKey: queryKeys.chatSearch({
      ...params,
      q: normalizedQ,
    } as Record<string, unknown>),
    queryFn: () => searchChatMessages({ ...params, q: normalizedQ }),
    enabled: enabled && normalizedQ.length >= 2,
  });
}

export function useDebouncedChatSearch(
  conversationId?: string,
  debounceMs = 300,
) {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [cursor, setCursor] = useState<string | undefined>(undefined);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed.length < 2) {
      setDebouncedQuery('');
      setCursor(undefined);
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
      setCursor(undefined);
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [searchInput, debounceMs]);

  const query = useChatSearch(
    { q: debouncedQuery, conversationId, cursor, limit: 20 },
    debouncedQuery.length >= 2,
  );

  return {
    searchInput,
    setSearchInput,
    debouncedQuery,
    setCursor,
    query,
  };
}

export function useReplyDraft() {
  const [replyingTo, setReplyingTo] = useState<ChatReplyPreview | null>(null);

  const startReplyFromMessage = useCallback((message: ChatMessage) => {
    setReplyingTo({
      id: message.id,
      senderId: message.senderId,
      senderName:
        message.senderType === 'SYSTEM'
          ? 'System'
          : message.sender?.fullName ?? 'User',
      senderType: message.senderType,
      messageType: message.messageType,
      isDeleted: Boolean(message.isDeleted),
      previewText: message.content.slice(0, 140),
    });
  }, []);

  const cancelReply = useCallback(() => {
    setReplyingTo(null);
  }, []);

  return {
    replyingTo,
    startReplyFromMessage,
    cancelReply,
  };
}

export function useChatNotificationPreferences() {
  const qc = useQueryClient();
  const prefsQuery = useQuery({
    queryKey: queryKeys.notificationPreferences,
    queryFn: getNotificationPreferences,
  });
  const updateMutation = useMutation({
    mutationFn: (input: Partial<NotificationPreferences>) =>
      updateNotificationPreferences(input),
    onSuccess: updated => {
      qc.setQueryData(queryKeys.notificationPreferences, updated);
    },
  });
  return { prefsQuery, updateMutation };
}

export function useMarkConversationRead(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (upToMessageId?: string) =>
      markConversationRead(conversationId, upToMessageId),
    onSuccess: () => {
      qc.invalidateQueries({
        queryKey: queryKeys.chatConversationDetail(conversationId),
      });
      qc.invalidateQueries({ queryKey: queryKeys.chatUnreadSummary });
      qc.invalidateQueries({ queryKey: queryKeys.chatRoot });
    },
  });
}

export function useAcknowledgeMessagesDelivered(conversationId: string) {
  return useMutation({
    mutationFn: (messageIds: string[]) =>
      acknowledgeMessagesDelivered(conversationId, messageIds),
  });
}

export function useConversationRealtimeSync(
  conversationId: string | undefined,
  currentUserId?: string,
) {
  useEffect(() => {
    if (!conversationId) return;
    joinChatConversation(conversationId);
    return () => {
      leaveChatConversation(conversationId);
    };
  }, [conversationId]);

  const ackDelivered = useCallback(
    (messageIds: string[]) => {
      if (!conversationId || messageIds.length === 0) return;
      emitChatMessageDelivered(conversationId, messageIds);
    },
    [conversationId],
  );

  const markRead = useCallback(
    (upToMessageId?: string) => {
      if (!conversationId) return;
      emitChatMessageRead(conversationId, upToMessageId);
      markConversationRead(conversationId, upToMessageId).catch(() => {});
    },
    [conversationId],
  );

  return { ackDelivered, markRead, currentUserId };
}

export function useChatTyping(
  conversationId: string | undefined,
  conversationType: 'DIRECT' | 'TASK' = 'DIRECT',
) {
  const [typingUsers, setTypingUsers] = useState(() =>
    conversationId ? getTypingUsersForConversation(conversationId) : [],
  );
  const lastEmitAtRef = useRef<number>(0);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!conversationId) {
      setTypingUsers([]);
      return;
    }
    setTypingUsers(getTypingUsersForConversation(conversationId));
    return subscribeChatTyping(() => {
      setTypingUsers(getTypingUsersForConversation(conversationId));
    });
  }, [conversationId]);

  useEffect(() => {
    return () => {
      if (stopTimerRef.current) {
        clearTimeout(stopTimerRef.current);
        stopTimerRef.current = null;
      }
    };
  }, [conversationId]);

  const stopTyping = useCallback(() => {
    if (!conversationId) return;
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    emitChatTypingStop(conversationId);
  }, [conversationId]);

  const notifyTypingActivity = useCallback(() => {
    if (!conversationId) return;
    const now = Date.now();
    if (now - lastEmitAtRef.current >= 1500) {
      lastEmitAtRef.current = now;
      emitChatTypingStart(conversationId);
    }
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
    }
    stopTimerRef.current = setTimeout(() => {
      emitChatTypingStop(conversationId);
    }, 3000);
  }, [conversationId]);

  return {
    typingUsers,
    typingText: formatChatTypingLabel(typingUsers, conversationType),
    notifyTypingActivity,
    stopTyping,
  };
}

export function useChatParticipantPresence(
  userId: string | undefined,
  fallbackIsOnline?: boolean,
  fallbackLastSeenAt?: string | null,
) {
  const [presence, setPresence] = useState(() =>
    userId ? getChatPresenceForUser(userId) : undefined,
  );

  useEffect(() => {
    if (!userId) {
      setPresence(undefined);
      return;
    }
    setPresence(getChatPresenceForUser(userId));
    return subscribeChatPresence(() => {
      setPresence(getChatPresenceForUser(userId));
    });
  }, [userId]);

  const isOnline = presence?.isOnline ?? fallbackIsOnline ?? false;
  const lastSeenAt = presence?.lastSeenAt ?? fallbackLastSeenAt ?? null;
  return {
    isOnline,
    lastSeenAt,
    presenceLabel: formatChatPresenceLabel(isOnline, lastSeenAt),
  };
}
