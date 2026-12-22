import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  PressableProps,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { colors, radius, spacing, touchTarget } from '../../theme';
import { AppText } from './AppText';

export type AppButtonVariant = 'primary' | 'secondary' | 'destructive' | 'ghost';

export interface AppButtonProps extends Omit<PressableProps, 'style'> {
  label: string;
  variant?: AppButtonVariant;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: React.ReactNode;
  style?: ViewStyle;
}

export const AppButton: React.FC<AppButtonProps> = ({
  label,
  variant = 'primary',
  loading = false,
  disabled = false,
  fullWidth = true,
  leftIcon,
  style,
  accessibilityLabel,
  ...rest
}) => {
  const isDisabled = disabled || loading;

  const textColor =
    variant === 'primary'
      ? 'surface'
      : variant === 'destructive'
        ? 'statusRejectedText'
        : variant === 'ghost'
          ? 'accentPrimary'
          : 'textPrimary';

  const spinnerColor =
    variant === 'primary' ? colors.surface : colors.accentPrimary;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        fullWidth && styles.fullWidth,
        styles[variant],
        pressed && !isDisabled && styles[`${variant}Pressed`],
        isDisabled && styles.disabled,
        style,
      ]}
      {...rest}>
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : (
        <View style={styles.content}>
          {leftIcon ? <View style={styles.iconSlot}>{leftIcon}</View> : null}
          <AppText
            variant="bodyMedium"
            color={textColor}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}>
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  base: {
    minHeight: touchTarget.buttonHeight,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.transparent,
  },
  fullWidth: {
    width: '100%',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSlot: {
    marginRight: spacing.xs,
  },
  primary: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  primaryPressed: {
    backgroundColor: colors.accentPrimaryPressed,
    transform: [{ scale: 0.99 }],
  },
  secondary: {
    backgroundColor: colors.transparent,
    borderColor: colors.border,
  },
  secondaryPressed: {
    backgroundColor: colors.bgSecondary,
  },
  destructive: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
  },
  destructivePressed: {
    opacity: 0.88,
  },
  ghost: {
    backgroundColor: colors.transparent,
    borderColor: colors.transparent,
    minHeight: touchTarget.minHeight,
  },
  ghostPressed: {
    backgroundColor: colors.bgSecondary,
  },
  disabled: {
    opacity: 0.52,
  },
});
