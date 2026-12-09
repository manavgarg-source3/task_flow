import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { formatChatPresenceLabel } from '../utils/chatHelpers';

export interface ChatPresenceIndicatorProps {
  isOnline?: boolean;
  lastSeenAt?: string | null;
  labelPrefix?: string;
}

export const ChatPresenceIndicator: React.FC<ChatPresenceIndicatorProps> = ({
  isOnline = false,
  lastSeenAt,
  labelPrefix,
}) => {
  const statusLabel = formatChatPresenceLabel(isOnline, lastSeenAt);
  const fullLabel = labelPrefix ? `${labelPrefix} · ${statusLabel}` : statusLabel;

  return (
    <View
      style={styles.row}
      accessibilityLabel={`Chat status: ${fullLabel}`}>
      <View
        style={[
          styles.dot,
          isOnline ? styles.dotOnline : styles.dotOffline,
        ]}
      />
      <AppText variant="caption" color="textSecondary" numberOfLines={1}>
        {fullLabel}
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: radius.full,
    marginRight: spacing.xxs + 2,
  },
  dotOnline: {
    backgroundColor: colors.success,
  },
  dotOffline: {
    backgroundColor: colors.neutral,
  },
});
