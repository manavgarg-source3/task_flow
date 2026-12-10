import React, { useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { ChatMessage } from '../types/chatTypes';
import {
  buildChatTimelineItems,
  ChatTimelineItem,
} from '../utils/chatHelpers';
import { ChatEmptyState } from './ChatEmptyState';
import { ChatLoadingState } from './ChatLoadingState';
import { MessageBubble } from './MessageBubble';
import { TaskSystemMessage } from './TaskSystemMessage';

export interface MessageListProps {
  messages: ChatMessage[];
  currentUserId?: string;
  showSenderNames?: boolean;
  highlightedMessageId?: string | null;
  unreadMessageIds?: Set<string>;
  isLoading?: boolean;
  hasMoreOlder?: boolean;
  isLoadingOlder?: boolean;
  emptyTitle?: string;
  emptyMessage?: string;
  onLoadOlder?: () => void;
  onOpenActions: (message: ChatMessage) => void;
  onPressReplyPreview?: (replyToMessageId: string) => void;
  onToggleReaction: (
    messageId: string,
    emoji: string,
    currentlyReacted: boolean,
  ) => void;
  onRetryFailed?: (message: ChatMessage) => void;
}

export const MessageList: React.FC<MessageListProps> = ({
  messages,
  currentUserId,
  showSenderNames = false,
  highlightedMessageId = null,
  unreadMessageIds,
  isLoading = false,
  hasMoreOlder = false,
  isLoadingOlder = false,
  emptyTitle = 'No messages yet',
  emptyMessage = 'Send the first message to start this conversation.',
  onLoadOlder,
  onOpenActions,
  onPressReplyPreview,
  onToggleReaction,
  onRetryFailed,
}) => {
  const listRef = useRef<FlatList<ChatTimelineItem> | null>(null);
  const initialScrolledRef = useRef(false);
  const prevCountRef = useRef(0);

  const timelineItems = useMemo(
    () => buildChatTimelineItems(messages),
    [messages],
  );

  useEffect(() => {
    if (!highlightedMessageId || timelineItems.length === 0) {
      return;
    }
    const idx = timelineItems.findIndex(
      item => item.kind === 'message' && item.message.id === highlightedMessageId,
    );
    if (idx >= 0) {
      try {
        listRef.current?.scrollToIndex({
          index: idx,
          animated: true,
          viewPosition: 0.45,
        });
      } catch {
        // Ignore measurement timing before initial layout
      }
    }
  }, [highlightedMessageId, timelineItems]);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (!highlightedMessageId && timelineItems.length > 0) {
        setTimeout(() => {
          listRef.current?.scrollToEnd({ animated: true });
        }, 80);
      }
    });
    return () => {
      sub.remove();
    };
  }, [highlightedMessageId, timelineItems.length]);

  useEffect(() => {
    if (highlightedMessageId || timelineItems.length === 0) {
      prevCountRef.current = messages.length;
      return;
    }
    if (!initialScrolledRef.current || messages.length > prevCountRef.current) {
      const wasInitial = !initialScrolledRef.current;
      initialScrolledRef.current = true;
      prevCountRef.current = messages.length;
      setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: !wasInitial });
      }, 60);
    } else {
      prevCountRef.current = messages.length;
    }
  }, [messages.length, highlightedMessageId, timelineItems.length]);

  if (isLoading && messages.length === 0) {
    return <ChatLoadingState mode="thread" />;
  }

  return (
    <FlatList
      ref={listRef}
      data={timelineItems}
      keyExtractor={item => item.id}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={
        timelineItems.length === 0 ? styles.emptyContainer : styles.content
      }
      onScrollToIndexFailed={() => {}}
      ListHeaderComponent={
        hasMoreOlder && onLoadOlder ? (
          <View style={styles.loadOlderWrap}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Load older messages"
              disabled={isLoadingOlder}
              onPress={onLoadOlder}
              style={styles.loadOlderBtn}>
              {isLoadingOlder ? (
                <ActivityIndicator size="small" color={colors.accentPrimary} />
              ) : (
                <AppText variant="caption" color="accentPrimary">
                  Load older messages
                </AppText>
              )}
            </Pressable>
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        <ChatEmptyState
          variant="conversation"
          title={emptyTitle}
          message={emptyMessage}
        />
      }
      renderItem={({ item }) => {
        if (item.kind === 'date') {
          return (
            <View style={styles.dateSeparator}>
              <View style={styles.datePill}>
                <AppText variant="micro" color="textSecondary">
                  {item.label}
                </AppText>
              </View>
            </View>
          );
        }

        const msg = item.message;
        const isHighlighted = highlightedMessageId === msg.id;
        if (msg.senderType === 'SYSTEM' || msg.messageType === 'SYSTEM_EVENT') {
          return (
            <TaskSystemMessage
              message={msg}
              highlighted={isHighlighted}
              onPressReply={() => onOpenActions(msg)}
            />
          );
        }

        return (
          <MessageBubble
            message={msg}
            currentUserId={currentUserId}
            showSenderName={showSenderNames}
            highlighted={isHighlighted}
            isUnread={Boolean(unreadMessageIds?.has(msg.id))}
            onOpenActions={onOpenActions}
            onPressReplyPreview={onPressReplyPreview}
            onToggleReaction={onToggleReaction}
            onRetryFailed={onRetryFailed}
          />
        );
      }}
    />
  );
};

const styles = StyleSheet.create({
  content: {
    paddingVertical: spacing.sm,
    paddingBottom: spacing.md,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  loadOlderWrap: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  loadOlderBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  dateSeparator: {
    alignItems: 'center',
    marginVertical: spacing.sm,
  },
  datePill: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
  },
});
