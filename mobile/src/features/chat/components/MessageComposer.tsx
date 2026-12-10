import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Pencil, Send, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../../../components';
import { colors, radius, spacing, touchTarget, typography } from '../../../theme';
import { ChatMessage, ChatReplyPreview } from '../types/chatTypes';
import { CHAT_MESSAGE_MAX_LENGTH } from '../utils/chatHelpers';
import { ReplyPreviewBanner } from './ReplyPreviewBanner';

export interface MessageComposerProps {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  replyingTo: ChatReplyPreview | null;
  onCancelReply: () => void;
  editingMessage: ChatMessage | null;
  onCancelEdit: () => void;
  disabled?: boolean;
  isSubmitting?: boolean;
  errorBanner?: string | null;
  placeholder?: string;
}

export const MessageComposer: React.FC<MessageComposerProps> = ({
  value,
  onChangeText,
  onSubmit,
  replyingTo,
  onCancelReply,
  editingMessage,
  onCancelEdit,
  disabled = false,
  isSubmitting = false,
  errorBanner = null,
  placeholder = 'Write a message...',
}) => {
  const insets = useSafeAreaInsets();
  const trimmedLength = value.trim().length;
  const overLimit = value.length > CHAT_MESSAGE_MAX_LENGTH;
  const canSend = !disabled && !isSubmitting && trimmedLength > 0 && !overLimit;

  return (
    <View
      style={[
        styles.wrapper,
        { paddingBottom: Math.max(insets.bottom, spacing.xs + 2) },
      ]}>
      {errorBanner ? (
        <View style={styles.errorBanner}>
          <AppText variant="caption" color="error">
            {errorBanner}
          </AppText>
        </View>
      ) : null}

      {editingMessage ? (
        <View style={styles.editBanner}>
          <View style={styles.editIconRow}>
            <Pencil size={13} color={colors.accentPrimary} strokeWidth={1.75} />
            <AppText
              variant="caption"
              color="accentPrimary"
              numberOfLines={1}
              style={styles.editTitle}>
              Editing message
            </AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel editing"
            hitSlop={8}
            onPress={onCancelEdit}>
            <X size={16} color={colors.textSecondary} strokeWidth={1.75} />
          </Pressable>
        </View>
      ) : replyingTo ? (
        <ReplyPreviewBanner replyTo={replyingTo} onCancel={onCancelReply} />
      ) : null}

      <View style={styles.inputRow}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          selectionColor={colors.accentPrimary}
          multiline
          maxLength={CHAT_MESSAGE_MAX_LENGTH + 100}
          editable={!disabled}
          accessibilityLabel="Message input"
          style={[styles.input, disabled && styles.inputDisabled]}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={editingMessage ? 'Save edited message' : 'Send message'}
          disabled={!canSend}
          onPress={onSubmit}
          style={({ pressed }) => [
            styles.sendButton,
            !canSend && styles.sendButtonDisabled,
            pressed && canSend && styles.sendButtonPressed,
          ]}>
          {isSubmitting ? (
            <ActivityIndicator size="small" color={colors.surface} />
          ) : (
            <Send size={18} color={colors.surface} strokeWidth={2} />
          )}
        </Pressable>
      </View>

      {value.length >= CHAT_MESSAGE_MAX_LENGTH - 300 ? (
        <AppText
          variant="micro"
          color={overLimit ? 'error' : 'textSecondary'}
          align="right"
          style={styles.charCount}>
          {`${value.length} / ${CHAT_MESSAGE_MAX_LENGTH}`}
        </AppText>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs + 2,
  },
  errorBanner: {
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  editBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.accentSoft,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.xs,
  },
  editIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  editTitle: {
    fontWeight: '600',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs + 2,
  },
  input: {
    flex: 1,
    minHeight: touchTarget.minHeight,
    maxHeight: 112,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 3,
    ...typography.body,
    color: colors.textPrimary,
    textAlignVertical: 'center',
  },
  inputDisabled: {
    opacity: 0.6,
  },
  sendButton: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sendButtonPressed: {
    backgroundColor: colors.accentPrimaryPressed,
  },
  charCount: {
    marginTop: spacing.xxs,
  },
});
