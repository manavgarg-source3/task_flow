import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { AlertCircle } from 'lucide-react-native';
import { colors, radius, spacing } from '../../theme';
import { AppButton } from './AppButton';
import { AppText } from './AppText';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  style?: ViewStyle;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Unable to load data',
  message,
  onRetry,
  retryLabel = 'Try Again',
  style,
}) => {
  return (
    <View style={[styles.container, style]} accessibilityRole="alert">
      <View style={styles.iconCircle}>
        <AlertCircle size={24} color={colors.error} strokeWidth={1.75} />
      </View>
      <AppText variant="title" align="center" style={styles.title}>
        {title}
      </AppText>
      <AppText
        variant="body"
        color="textSecondary"
        align="center"
        style={styles.message}>
        {message}
      </AppText>
      {onRetry ? (
        <AppButton
          label={retryLabel}
          variant="secondary"
          fullWidth={false}
          onPress={onRetry}
          style={styles.retryButton}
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
    backgroundColor: colors.statusRejectedBg,
    borderWidth: 1,
    borderColor: colors.statusRejectedBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  title: {
    marginBottom: spacing.xs,
  },
  message: {
    maxWidth: 280,
  },
  retryButton: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
  },
});
