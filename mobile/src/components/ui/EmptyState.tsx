import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { Inbox } from 'lucide-react-native';
import { colors, radius, spacing } from '../../theme';
import { AppButton } from './AppButton';
import { AppText } from './AppText';

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  style?: ViewStyle;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  icon,
  actionLabel,
  onAction,
  style,
}) => {
  return (
    <View style={[styles.container, style]} accessibilityRole="text">
      <View style={styles.iconCircle}>
        {icon ?? <Inbox size={24} color={colors.textSecondary} strokeWidth={1.75} />}
      </View>
      <AppText variant="title" align="center" style={styles.title}>
        {title}
      </AppText>
      {description ? (
        <AppText
          variant="body"
          color="textSecondary"
          align="center"
          style={styles.description}>
          {description}
        </AppText>
      ) : null}
      {actionLabel && onAction ? (
        <AppButton
          label={actionLabel}
          variant="secondary"
          fullWidth={false}
          onPress={onAction}
          style={styles.actionButton}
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
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  title: {
    marginBottom: spacing.xs,
  },
  description: {
    maxWidth: 280,
  },
  actionButton: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
  },
});
