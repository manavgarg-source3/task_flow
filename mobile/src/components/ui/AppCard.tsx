import React from 'react';
import { Pressable, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radius, shadows, spacing } from '../../theme';

export interface AppCardProps {
  children: React.ReactNode;
  onPress?: () => void;
  variant?: 'surface' | 'sand';
  elevated?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}

export const AppCard: React.FC<AppCardProps> = ({
  children,
  onPress,
  variant = 'surface',
  elevated = false,
  style,
  accessibilityLabel,
}) => {
  const cardStyles = [
    styles.base,
    variant === 'sand' ? styles.sand : styles.surface,
    elevated && shadows.card,
    style,
  ];

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => [
          ...cardStyles,
          pressed && (variant === 'sand' ? styles.sandPressed : styles.pressed),
        ]}>
        {children}
      </Pressable>
    );
  }

  return <View style={cardStyles}>{children}</View>;
};

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  surface: {
    backgroundColor: colors.surface,
  },
  sand: {
    backgroundColor: colors.bgSecondary,
  },
  pressed: {
    backgroundColor: colors.bgSecondary,
  },
  sandPressed: {
    backgroundColor: colors.sandPressed,
  },
});
