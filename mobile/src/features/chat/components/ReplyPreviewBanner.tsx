import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { X } from 'lucide-react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { ChatReplyPreview } from '../types/chatTypes';
import { DELETED_MESSAGE_PLACEHOLDER } from '../utils/chatHelpers';

export interface ReplyPreviewBannerProps {
  replyTo: ChatReplyPreview;
  onPress?: () => void;
  onCancel?: () => void;
  compact?: boolean;
}

export function ReplyPreviewBanner({
  replyTo,
  onPress,
  onCancel,
  compact = false,
}: ReplyPreviewBannerProps) {
  const previewText = replyTo.isDeleted
    ? DELETED_MESSAGE_PLACEHOLDER
    : replyTo.previewText;

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'none'}
      style={[styles.container, compact && styles.compact]}>
      <View style={styles.accentBar} />
      <View style={styles.body}>
        <AppText variant="caption" color="accentPrimary" numberOfLines={1}>
          {replyTo.senderName}
        </AppText>
        <AppText
          variant="caption"
          color={replyTo.isDeleted ? 'neutral' : 'textSecondary'}
          numberOfLines={2}>
          {previewText}
        </AppText>
      </View>
      {onCancel ? (
        <Pressable
          onPress={onCancel}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Cancel reply"
          style={styles.closeBtn}>
          <X size={16} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.xs,
  },
  compact: {
    paddingVertical: spacing.xxs,
  },
  accentBar: {
    width: 3,
    alignSelf: 'stretch',
    backgroundColor: colors.accentPrimary,
    borderRadius: radius.sm,
    marginRight: spacing.xs,
  },
  body: {
    flex: 1,
  },
  closeBtn: {
    padding: spacing.xxs,
    marginLeft: spacing.xs,
  },
});
