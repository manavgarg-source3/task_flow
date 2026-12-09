import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius, spacing } from '../../../theme';

export interface ChatLoadingStateProps {
  mode?: 'inbox' | 'thread';
}

export const ChatLoadingState: React.FC<ChatLoadingStateProps> = ({
  mode = 'inbox',
}) => {
  if (mode === 'thread') {
    return (
      <View style={styles.threadContainer} accessibilityLabel="Loading messages">
        <View style={[styles.bubbleSkeleton, styles.bubbleLeft, styles.short]} />
        <View style={[styles.bubbleSkeleton, styles.bubbleRight, styles.medium]} />
        <View style={[styles.bubbleSkeleton, styles.bubbleLeft, styles.long]} />
        <View style={[styles.bubbleSkeleton, styles.bubbleRight, styles.short]} />
      </View>
    );
  }

  return (
    <View style={styles.inboxContainer} accessibilityLabel="Loading conversations">
      {[0, 1, 2, 3].map(idx => (
        <View key={idx} style={styles.inboxRow}>
          <View style={styles.avatarSkeleton} />
          <View style={styles.linesCol}>
            <View style={[styles.lineSkeleton, styles.lineWide]} />
            <View style={[styles.lineSkeleton, styles.lineNarrow]} />
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  inboxContainer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  inboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  avatarSkeleton: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    marginRight: spacing.sm,
  },
  linesCol: {
    flex: 1,
    gap: spacing.xs,
  },
  lineSkeleton: {
    height: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
  },
  lineWide: {
    width: '65%',
  },
  lineNarrow: {
    width: '85%',
    height: 10,
  },
  threadContainer: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  bubbleSkeleton: {
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bubbleLeft: {
    alignSelf: 'flex-start',
  },
  bubbleRight: {
    alignSelf: 'flex-end',
    backgroundColor: colors.accentSoft,
  },
  short: {
    width: '48%',
  },
  medium: {
    width: '68%',
  },
  long: {
    width: '78%',
  },
});
