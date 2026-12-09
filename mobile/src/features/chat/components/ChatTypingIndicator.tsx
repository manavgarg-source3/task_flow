import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';

export interface ChatTypingIndicatorProps {
  label: string | null;
}

export const ChatTypingIndicator: React.FC<ChatTypingIndicatorProps> = ({
  label,
}) => {
  const pulse = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    if (!label) {
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 500,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.35,
          duration: 500,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [label, pulse]);

  if (!label) {
    return null;
  }

  return (
    <View style={styles.wrapper} accessibilityLiveRegion="polite">
      <View style={styles.pill}>
        <Animated.View style={[styles.dot, { opacity: pulse }]} />
        <AppText variant="caption" color="textSecondary" numberOfLines={1}>
          {label}
        </AppText>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xs,
    alignItems: 'flex-start',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs + 2,
    gap: spacing.xs,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
  },
});
