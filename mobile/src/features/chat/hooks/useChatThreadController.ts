import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiClientError } from '../../../services/apiClient';
import { listConversationMessages } from '../../../services/chatService';
import { useSocketConnectionState } from '../../../services/socketClient';
import { UserRole } from '../../../types/domain';
import { ChatMessage } from '../types/chatTypes';
import {
  copyTextSafely,
  mergeChatMessagesChronologically,
  validateOutgoingMessageContent,
} from '../utils/chatHelpers';
import {
  useChatTyping,
  useConversationDetails,
  useConversationMessages,
  useConversationRealtimeSync,
  useDeleteMessage,
  useEditMessage,
  useMessageContextJump,
  useOptimisticSendMessage,
  useReplyDraft,
  useToggleMessageReaction,
} from './useChatQueries';

export interface UseChatThreadControllerParams {
  conversationId: string | undefined;
  conversationType: 'DIRECT' | 'TASK';
  currentUser?: { id: string; fullName: string; role: UserRole } | null;
  initialHighlightMessageId?: string;
}

export function useChatThreadController({
  conversationId,
  conversationType,
  currentUser,
  initialHighlightMessageId,
}: UseChatThreadControllerParams) {
  const socketState = useSocketConnectionState();
  const detailsQuery = useConversationDetails(
    conversationId,
    Boolean(conversationId),
  );

  const msgQueryParams = useMemo(
    () =>
      initialHighlightMessageId
        ? { aroundMessageId: initialHighlightMessageId, limit: 30 }
        : { limit: 30 },
    [initialHighlightMessageId],
  );

  const messagesQuery = useConversationMessages(
    conversationId,
    msgQueryParams,
    Boolean(conversationId && detailsQuery.isSuccess),
  );

  const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [hasMoreOlderOverride, setHasMoreOlderOverride] = useState<boolean | null>(
    null,
  );
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  const [composerText, setComposerText] = useState('');
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [confirmDeleteMessage, setConfirmDeleteMessage] =
    useState<ChatMessage | null>(null);
  const [actionMenuMessage, setActionMenuMessage] =
    useState<ChatMessage | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<
    string | null
  >(initialHighlightMessageId ?? null);
  const [initialLastReadAt, setInitialLastReadAt] = useState<string | null | undefined>(
    undefined,
  );
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastMarkedReadIdRef = useRef<string | null>(null);
  const ackedDeliveredIdsRef = useRef<Set<string>>(new Set());

  const { ackDelivered, markRead } = useConversationRealtimeSync(conversationId);
  const typing = useChatTyping(conversationId, conversationType);
  const replyDraft = useReplyDraft();

  const sender = useMemo(
    () => ({
      id: currentUser?.id ?? '',
      fullName: currentUser?.fullName ?? 'You',
      role: (currentUser?.role ?? 'EMPLOYEE') as UserRole,
    }),
    [currentUser?.id, currentUser?.fullName, currentUser?.role],
  );

  const optimisticSend = useOptimisticSendMessage(
    conversationId ?? '',
    sender,
  );
  const editMutation = useEditMessage(conversationId ?? '');
  const deleteMutation = useDeleteMessage(conversationId ?? '');
  const reactionMutation = useToggleMessageReaction(conversationId ?? '');
  const contextJumpMutation = useMessageContextJump(conversationId);

  // Reset local pagination when conversation switches
  useEffect(() => {
    setOlderMessages([]);
    setOlderCursor(null);
    setHasMoreOlderOverride(null);
    setEditingMessage(null);
    setConfirmDeleteMessage(null);
    setActionMenuMessage(null);
    setComposerError(null);
    setHighlightedMessageId(initialHighlightMessageId ?? null);
    setInitialLastReadAt(undefined);
    lastMarkedReadIdRef.current = null;
    ackedDeliveredIdsRef.current.clear();
  }, [conversationId, initialHighlightMessageId]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const flashHighlightMessage = useCallback((messageId: string) => {
    setHighlightedMessageId(messageId);
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedMessageId(null);
    }, 2800);
  }, []);

  const messages = useMemo(
    () =>
      mergeChatMessagesChronologically(
        olderMessages,
        messagesQuery.data?.messages ?? [],
      ),
    [olderMessages, messagesQuery.data?.messages],
  );

  // Snapshot initial lastReadAt once on conversation open before markRead advances it
  useEffect(() => {
    if (detailsQuery.data && initialLastReadAt === undefined) {
      setInitialLastReadAt(detailsQuery.data.lastReadAt ?? null);
    }
  }, [detailsQuery.data, initialLastReadAt]);

  const unreadMessageIds = useMemo(() => {
    const ids = new Set<string>();
    if (initialLastReadAt === undefined) {
      return ids;
    }
    const cutoffMs = initialLastReadAt ? Date.parse(initialLastReadAt) : 0;
    for (const m of messages) {
      if (
        m.senderType === 'USER' &&
        m.senderId &&
        m.senderId !== currentUser?.id &&
        !m.isDeleted &&
        !m.deletedAt &&
        Date.parse(m.createdAt) > cutoffMs
      ) {
        ids.add(m.id);
      }
    }
    return ids;
  }, [messages, initialLastReadAt, currentUser?.id]);

  // Mark conversation read when opened and deliver unacked incoming messages once per message
  useEffect(() => {
    if (!conversationId || !detailsQuery.isSuccess || !messagesQuery.isSuccess) {
      return;
    }
    const incomingIds = messages
      .filter(
        m =>
          m.senderType === 'USER' &&
          m.senderId &&
          m.senderId !== currentUser?.id &&
          m.deliveryState === 'SENT' &&
          !ackedDeliveredIdsRef.current.has(m.id),
      )
      .map(m => m.id);
    if (incomingIds.length > 0) {
      for (const id of incomingIds) {
        ackedDeliveredIdsRef.current.add(id);
      }
      ackDelivered(incomingIds);
    }
    const latest = messages[messages.length - 1];
    if (latest && latest.id !== lastMarkedReadIdRef.current) {
      lastMarkedReadIdRef.current = latest.id;
      markRead(latest.id);
    }
  }, [
    conversationId,
    detailsQuery.isSuccess,
    messagesQuery.isSuccess,
    currentUser?.id,
    ackDelivered,
    markRead,
    messages,
  ]);

  const hasMoreOlder =
    hasMoreOlderOverride ?? Boolean(messagesQuery.data?.meta.hasMore);

  const handleLoadOlder = useCallback(async () => {
    const cursor = olderCursor ?? messagesQuery.data?.meta.nextCursor;
    if (!conversationId || !cursor || isLoadingOlder) {
      return;
    }
    setIsLoadingOlder(true);
    try {
      const page = await listConversationMessages(conversationId, {
        cursor,
        limit: 30,
      });
      setOlderMessages(prev =>
        mergeChatMessagesChronologically(page.messages, prev),
      );
      setOlderCursor(page.meta.nextCursor);
      setHasMoreOlderOverride(page.meta.hasMore);
    } catch {
      setComposerError('Unable to load older messages right now.');
    } finally {
      setIsLoadingOlder(false);
    }
  }, [
    conversationId,
    olderCursor,
    messagesQuery.data?.meta.nextCursor,
    isLoadingOlder,
  ]);

  const handleChangeComposerText = useCallback(
    (text: string) => {
      setComposerText(text);
      if (composerError) {
        setComposerError(null);
      }
      if (!editingMessage && text.trim().length > 0) {
        typing.notifyTypingActivity();
      }
    },
    [composerError, editingMessage, typing],
  );

  const handleSubmitMessage = useCallback(async () => {
    if (!conversationId) return;
    const validation = validateOutgoingMessageContent(composerText);
    if (!validation.valid) {
      setComposerError(validation.reason);
      return;
    }

    setComposerError(null);
    typing.stopTyping();

    if (editingMessage) {
      try {
        await editMutation.mutateAsync({
          messageId: editingMessage.id,
          content: validation.content,
        });
        setEditingMessage(null);
        setComposerText('');
      } catch (err) {
        const apiErr = err as ApiClientError;
        if (apiErr?.code === 'EDIT_WINDOW_EXPIRED') {
          setComposerError('Edit window (15 min) has expired for this message.');
          setEditingMessage(null);
        } else {
          setComposerError(
            apiErr?.message ?? 'Could not save edit. Please try again.',
          );
        }
      }
      return;
    }

    const activeReply = replyDraft.replyingTo;
    setComposerText('');
    replyDraft.cancelReply();
    try {
      await optimisticSend.sendText(validation.content, undefined, activeReply);
    } catch (err) {
      const apiErr = err as ApiClientError;
      if (apiErr?.status === 403) {
        setComposerError('You no longer have permission to message here.');
      } else {
        setComposerError(
          apiErr?.message ?? 'Message failed to send. Tap retry below the bubble.',
        );
      }
    }
  }, [
    conversationId,
    composerText,
    editingMessage,
    editMutation,
    optimisticSend,
    replyDraft,
    typing,
  ]);

  const handleStartEdit = useCallback(
    (msg: ChatMessage) => {
      replyDraft.cancelReply();
      setEditingMessage(msg);
      setComposerText(msg.content);
      setComposerError(null);
    },
    [replyDraft],
  );

  const handleCancelEdit = useCallback(() => {
    setEditingMessage(null);
    setComposerText('');
    setComposerError(null);
  }, []);

  const handleStartReply = useCallback(
    (msg: ChatMessage) => {
      setEditingMessage(null);
      replyDraft.startReplyFromMessage(msg);
      setComposerError(null);
    },
    [replyDraft],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!confirmDeleteMessage) return;
    const targetId = confirmDeleteMessage.id;
    setConfirmDeleteMessage(null);
    try {
      await deleteMutation.mutateAsync(targetId);
      setOlderMessages(prev =>
        prev.map(m =>
          m.id === targetId
            ? { ...m, isDeleted: true, content: 'This message was deleted' }
            : m,
        ),
      );
    } catch (err) {
      const apiErr = err as ApiClientError;
      setComposerError(apiErr?.message ?? 'Unable to delete this message.');
    }
  }, [confirmDeleteMessage, deleteMutation]);

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string, currentlyReacted: boolean) => {
      reactionMutation
        .mutateAsync({ messageId, emoji, reacted: currentlyReacted })
        .catch(() => {
          setComposerError('Unable to update reaction.');
        });
    },
    [reactionMutation],
  );

  const handleJumpToMessage = useCallback(
    async (targetMessageId: string) => {
      const alreadyLoaded = messages.some(m => m.id === targetMessageId);
      if (alreadyLoaded) {
        flashHighlightMessage(targetMessageId);
        return;
      }
      if (!conversationId) return;
      try {
        const contextPage = await contextJumpMutation.mutateAsync(targetMessageId);
        setOlderMessages(prev =>
          mergeChatMessagesChronologically(prev, contextPage.messages),
        );
        flashHighlightMessage(targetMessageId);
      } catch {
        setComposerError('Original message could not be loaded.');
      }
    },
    [conversationId, contextJumpMutation, flashHighlightMessage, messages],
  );

  const handleCopyMessage = useCallback((msg: ChatMessage) => {
    copyTextSafely(msg.content);
  }, []);

  const handleRetryFailed = useCallback(
    (msg: ChatMessage) => {
      setComposerError(null);
      optimisticSend.retryFailedMessage(msg).catch(() => {
        setComposerError('Retry failed. Check your connection and try again.');
      });
    },
    [optimisticSend],
  );

  const authError = detailsQuery.error as ApiClientError | null;
  const isAccessRevoked =
    authError?.status === 403 ||
    authError?.status === 404 ||
    authError?.code === 'FORBIDDEN' ||
    authError?.code === 'NOT_FOUND';

  return {
    socketState,
    detailsQuery,
    messagesQuery,
    conversation: detailsQuery.data,
    messages,
    hasMoreOlder,
    isLoadingOlder,
    handleLoadOlder,
    composerText,
    handleChangeComposerText,
    handleSubmitMessage,
    editingMessage,
    handleStartEdit,
    handleCancelEdit,
    replyingTo: replyDraft.replyingTo,
    handleStartReply,
    cancelReply: replyDraft.cancelReply,
    actionMenuMessage,
    setActionMenuMessage,
    confirmDeleteMessage,
    setConfirmDeleteMessage,
    handleConfirmDelete,
    handleToggleReaction,
    handleJumpToMessage,
    handleCopyMessage,
    handleRetryFailed,
    highlightedMessageId,
    unreadMessageIds,
    typingLabel: typing.typingText,
    composerError,
    isSubmitting: optimisticSend.isPending || editMutation.isPending,
    isDeleting: deleteMutation.isPending,
    isAccessRevoked,
  };
}
