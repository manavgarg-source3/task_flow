import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Copy, CornerUpLeft, Pencil, Trash2, X } from 'lucide-react-native';
import { AppText } from '../../../components';
import { colors, radius, shadows, spacing, touchTarget } from '../../../theme';
import { ChatMessage } from '../types/chatTypes';
import {
  ALLOWED_CHAT_REACTION_EMOJIS,
  canDeleteChatMessage,
  canEditChatMessage,
} from '../utils/chatHelpers';

export interface MessageActionMenuProps {
  visible: boolean;
  message: ChatMessage | null;
  currentUserId?: string;
  onClose: () => void;
  onReply: (message: ChatMessage) => void;
  onEdit: (message: ChatMessage) => void;
  onDelete: (message: ChatMessage) => void;
  onToggleReaction: (
    messageId: string,
    emoji: string,
    currentlyReacted: boolean,
  ) => void;
  onCopy?: (message: ChatMessage) => void;
}

export const MessageActionMenu: React.FC<MessageActionMenuProps> = ({
  visible,
  message,
  currentUserId,
  onClose,
  onReply,
  onEdit,
  onDelete,
  onToggleReaction,
  onCopy,
}) => {
  if (!message) {
    return null;
  }

  const isDeleted = Boolean(message.isDeleted || message.deletedAt);
  const isSystem =
    message.senderType === 'SYSTEM' || message.messageType === 'SYSTEM_EVENT';
  const canEdit = canEditChatMessage(message, currentUserId);
  const canDelete = canDeleteChatMessage(message, currentUserId);
  const reactions = message.reactions ?? [];

  const isUserReacted = (emoji: string): boolean => {
    if (!currentUserId) return false;
    const group = reactions.find(r => r.emoji === emoji);
    return Boolean(group?.users.some(u => u.id === currentUserId));
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.sheetHeader}>
            <AppText variant="bodyMedium" numberOfLines={1} style={styles.preview}>
              {isSystem
                ? 'Task Event'
                : isDeleted
                  ? 'Deleted Message'
                  : message.content}
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close actions"
              hitSlop={8}
              onPress={onClose}>
              <X size={18} color={colors.textSecondary} strokeWidth={1.75} />
            </Pressable>
          </View>

          {!isDeleted && !isSystem ? (
            <View style={styles.emojiStrip}>
              {ALLOWED_CHAT_REACTION_EMOJIS.map(emoji => {
                const reacted = isUserReacted(emoji);
                return (
                  <Pressable
                    key={emoji}
                    accessibilityRole="button"
                    accessibilityLabel={`React with ${emoji}`}
                    onPress={() => {
                      onToggleReaction(message.id, emoji, reacted);
                      onClose();
                    }}
                    style={[
                      styles.emojiCell,
                      reacted && styles.emojiCellActive,
                    ]}>
                    <AppText variant="h2">{emoji}</AppText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View style={styles.actionList}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reply to message"
              onPress={() => {
                onReply(message);
                onClose();
              }}
              style={({ pressed }) => [
                styles.actionRow,
                pressed && styles.actionPressed,
              ]}>
              <CornerUpLeft size={18} color={colors.textPrimary} strokeWidth={1.75} />
              <AppText variant="bodyMedium">Reply</AppText>
            </Pressable>

            {!isDeleted && onCopy ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy message text"
                onPress={() => {
                  onCopy(message);
                  onClose();
                }}
                style={({ pressed }) => [
                  styles.actionRow,
                  pressed && styles.actionPressed,
                ]}>
                <Copy size={18} color={colors.textPrimary} strokeWidth={1.75} />
                <AppText variant="bodyMedium">Copy text</AppText>
              </Pressable>
            ) : null}

            {canEdit ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit message"
                onPress={() => {
                  onEdit(message);
                  onClose();
                }}
                style={({ pressed }) => [
                  styles.actionRow,
                  pressed && styles.actionPressed,
                ]}>
                <Pencil size={18} color={colors.accentPrimary} strokeWidth={1.75} />
                <AppText variant="bodyMedium" color="accentPrimary">
                  Edit
                </AppText>
              </Pressable>
            ) : null}

            {canDelete ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete message"
                onPress={() => {
                  onDelete(message);
                  onClose();
                }}
                style={({ pressed }) => [
                  styles.actionRow,
                  pressed && styles.actionPressed,
                ]}>
                <Trash2 size={18} color={colors.error} strokeWidth={1.75} />
                <AppText variant="bodyMedium" color="error">
                  Delete
                </AppText>
              </Pressable>
            ) : null}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'flex-end',
    padding: spacing.md,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...shadows.sheet,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  preview: {
    flex: 1,
  },
  emojiStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingBottom: spacing.sm,
    marginBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  emojiCell: {
    width: 38,
    height: 38,
    borderRadius: radius.full,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiCellActive: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentPrimary,
  },
  actionList: {
    gap: 2,
  },
  actionRow: {
    minHeight: touchTarget.minHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.sm,
  },
  actionPressed: {
    backgroundColor: colors.bgSecondary,
  },
});
