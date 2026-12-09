import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MessageSquareOff, MessageSquareText, Search } from 'lucide-react-native';
import { AppButton, AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';

export interface ChatEmptyStateProps {
  variant: 'inbox' | 'filtered' | 'search' | 'conversation' | 'revoked';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const ChatEmptyState: React.FC<ChatEmptyStateProps> = ({
  variant,
  title,
  message,
  actionLabel,
  onAction,
}) => {
  const Icon =
    variant === 'revoked'
      ? MessageSquareOff
      : variant === 'search'
        ? Search
        : MessageSquareText;

  const iconColor =
    variant === 'revoked' ? colors.error : colors.accentPrimary;

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.iconCircle,
          variant === 'revoked' ? styles.iconCircleRevoked : undefined,
        ]}>
        <Icon size={22} color={iconColor} strokeWidth={1.75} />
      </View>
      <AppText variant="h2" align="center" style={styles.title}>
        {title}
      </AppText>
      <AppText variant="body" color="textSecondary" align="center" style={styles.message}>
        {message}
      </AppText>
      {actionLabel && onAction ? (
        <AppButton
          label={actionLabel}
          variant="secondary"
          onPress={onAction}
          style={styles.button}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  iconCircleRevoked: {
    backgroundColor: colors.statusRejectedBg,
  },
  title: {
    marginBottom: spacing.xs,
  },
  message: {
    maxWidth: 300,
    marginBottom: spacing.lg,
  },
  button: {
    minWidth: 168,
  },
});
