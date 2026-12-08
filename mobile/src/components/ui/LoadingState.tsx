import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radius, spacing } from '../../theme';

export interface LoadingStateProps {
  rows?: number;
  style?: ViewStyle;
}

export const LoadingState: React.FC<LoadingStateProps> = ({ rows = 3, style }) => {
  return (
    <View style={[styles.container, style]} accessibilityLabel="Loading content">
      {Array.from({ length: rows }).map((_, index) => (
        <View key={index} style={styles.skeletonCard}>
          <View style={styles.topRow}>
            <View style={styles.pillPlaceholder} />
            <View style={styles.dotPlaceholder} />
          </View>
          <View style={styles.titleLine} />
          <View style={styles.subtitleLine} />
          <View style={styles.divider} />
          <View style={styles.bottomRow}>
            <View style={styles.metaPlaceholder} />
            <View style={styles.metaPlaceholder} />
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  pillPlaceholder: {
    width: 84,
    height: 22,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
  },
  dotPlaceholder: {
    width: 56,
    height: 18,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
  },
  titleLine: {
    width: '78%',
    height: 18,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
    marginBottom: spacing.xs,
  },
  subtitleLine: {
    width: '54%',
    height: 14,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
    marginBottom: spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metaPlaceholder: {
    width: 96,
    height: 14,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
  },
});
