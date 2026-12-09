import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CornerDownRight, MoreHorizontal, RotateCcw } from 'lucide-react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { ChatMessage } from '../types/chatTypes';
import {
  DELETED_MESSAGE_PLACEHOLDER,
  formatChatTime,
} from '../utils/chatHelpers';
import { MessageStatusIndicator } from './MessageStatusIndicator';
import { ReactionBar } from './ReactionBar';

export interface MessageBubbleProps {
  message: ChatMessage;
  currentUserId?: string;
  showSenderName?: boolean;
  highlighted?: boolean;
  isUnread?: boolean;
  onOpenActions: (message: ChatMessage) => void;
  onPressReplyPreview?: (replyToMessageId: string) => void;
  onToggleReaction: (
    messageId: string,
    emoji: string,
    currentlyReacted: boolean,
  ) => void;
  onRetryFailed?: (message: ChatMessage) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = React.memo(
  ({
    message,
    currentUserId,
    showSenderName = false,
    highlighted = false,
    isUnread = false,
    onOpenActions,
    onPressReplyPreview,
    onToggleReaction,
    onRetryFailed,
  }) => {
    const isOwn = Boolean(currentUserId && message.senderId === currentUserId);
    const isDeleted = Boolean(message.isDeleted || message.deletedAt);
    const isSendingOrFailed =
      message.deliveryState === 'SENDING' || message.deliveryState === 'FAILED';
    const reactions = message.reactions ?? [];

    return (
      <View
        style={[
          styles.row,
          isOwn ? styles.rowOwn : styles.rowOther,
          highlighted && styles.rowHighlighted,
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${isOwn ? 'You' : message.sender?.fullName ?? 'Participant'}: ${isDeleted ? DELETED_MESSAGE_PLACEHOLDER : message.content}. Long press for actions`}
          onLongPress={() => onOpenActions(message)}
          delayLongPress={250}
          style={[
            styles.bubble,
            isOwn ? styles.bubbleOwn : styles.bubbleOther,
            isDeleted && styles.bubbleDeleted,
            highlighted && styles.bubbleHighlighted,
          ]}>
          {showSenderName && !isOwn && message.sender ? (
            <AppText
              variant="micro"
              color="accentPrimary"
              style={styles.senderName}
              numberOfLines={1}>
              {message.sender.fullName}
              {message.sender.role === 'ADMIN' ? ' · Admin' : ''}
            </AppText>
          ) : null}

          {message.replyTo ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Reply to ${message.replyTo.senderName}: ${message.replyTo.previewText}`}
              onPress={() => onPressReplyPreview?.(message.replyTo!.id)}
              style={styles.replyQuote}>
              <CornerDownRight
                size={12}
                color={colors.accentPrimary}
                strokeWidth={1.75}
              />
              <View style={styles.replyQuoteText}>
                <AppText variant="micro" color="accentPrimary" numberOfLines={1}>
                  {message.replyTo.senderName}
                </AppText>
                <AppText variant="micro" color="textSecondary" numberOfLines={1}>
                  {message.replyTo.isDeleted
                    ? DELETED_MESSAGE_PLACEHOLDER
                    : message.replyTo.previewText}
                </AppText>
              </View>
            </Pressable>
          ) : null}

          <AppText
            variant="body"
            color={isDeleted ? 'textSecondary' : 'textPrimary'}
            style={[
              isDeleted ? styles.deletedText : undefined,
              !isDeleted && isUnread ? styles.unreadText : undefined,
            ]}>
            {isDeleted ? DELETED_MESSAGE_PLACEHOLDER : message.content}
          </AppText>

          <View style={styles.metaRow}>
            {message.editedAt && !isDeleted ? (
              <AppText variant="micro" color="textSecondary" style={styles.editedTag}>
                Edited
              </AppText>
            ) : null}
            <AppText variant="micro" color="textSecondary">
              {formatChatTime(message.createdAt)}
            </AppText>
            {isOwn && !isDeleted ? (
              <MessageStatusIndicator state={message.deliveryState} />
            ) : null}
            {!isDeleted ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Message actions"
                hitSlop={8}
                onPress={() => onOpenActions(message)}
                style={styles.actionsButton}>
                <MoreHorizontal
                  size={14}
                  color={colors.textSecondary}
                  strokeWidth={1.75}
                />
              </Pressable>
            ) : null}
          </View>

          {!isDeleted && !isSendingOrFailed && reactions.length > 0 ? (
            <ReactionBar
              reactions={reactions}
              currentUserId={currentUserId}
              onToggleReaction={(emoji, reacted) =>
                onToggleReaction(message.id, emoji, reacted)
              }
            />
          ) : null}
        </Pressable>

        {message.deliveryState === 'FAILED' && onRetryFailed ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry failed message"
            onPress={() => onRetryFailed(message)}
            style={styles.retryRow}>
            <RotateCcw size={12} color={colors.error} strokeWidth={1.75} />
            <AppText variant="micro" color="error">
              Not sent · Tap to retry
            </AppText>
          </Pressable>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: spacing.md,
    marginVertical: spacing.xxs + 1,
  },
  rowOwn: {
    alignItems: 'flex-end',
  },
  rowOther: {
    alignItems: 'flex-start',
  },
  rowHighlighted: {
    backgroundColor: colors.accentSoft,
    paddingVertical: spacing.xxs,
  },
  bubble: {
    maxWidth: '84%',
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: spacing.xs + 3,
  },
  bubbleOwn: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.statusInProgressBorder,
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
  },
  bubbleDeleted: {
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  bubbleHighlighted: {
    borderColor: colors.accentPrimary,
    borderWidth: 1.5,
  },
  senderName: {
    marginBottom: 2,
    fontWeight: '600',
  },
  replyQuote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.bgPrimary,
    borderLeftWidth: 2,
    borderLeftColor: colors.accentPrimary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: spacing.xxs + 2,
    marginBottom: spacing.xs,
    gap: spacing.xs,
  },
  replyQuoteText: {
    flexShrink: 1,
  },
  deletedText: {
    fontStyle: 'italic',
  },
  unreadText: {
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: spacing.xxs + 2,
    gap: spacing.xxs,
  },
  editedTag: {
    marginRight: 2,
  },
  actionsButton: {
    marginLeft: 2,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  retryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 4,
  },
});
