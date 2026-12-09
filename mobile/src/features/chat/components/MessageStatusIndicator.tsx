import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AlertCircle, Check, CheckCheck, Clock } from 'lucide-react-native';
import { AppText } from '../../../components';
import { colors, spacing } from '../../../theme';
import { MessageDeliveryState } from '../types/chatTypes';

export interface MessageStatusIndicatorProps {
  state?: MessageDeliveryState | null;
}

export const MessageStatusIndicator: React.FC<MessageStatusIndicatorProps> = ({
  state,
}) => {
  if (!state) {
    return null;
  }

  switch (state) {
    case 'SENDING':
      return (
        <View
          style={styles.row}
          accessibilityLabel="Sending message">
          <Clock size={12} color={colors.textSecondary} strokeWidth={1.75} />
        </View>
      );
    case 'SENT':
      return (
        <View
          style={styles.row}
          accessibilityLabel="Sent">
          <Check size={13} color={colors.textSecondary} strokeWidth={1.75} />
        </View>
      );
    case 'DELIVERED':
      return (
        <View
          style={styles.row}
          accessibilityLabel="Delivered">
          <CheckCheck size={13} color={colors.textSecondary} strokeWidth={1.75} />
        </View>
      );
    case 'READ':
      return (
        <View
          style={styles.row}
          accessibilityLabel="Read">
          <CheckCheck size={13} color={colors.accentSage} strokeWidth={2} />
        </View>
      );
    case 'FAILED':
      return (
        <View
          style={styles.row}
          accessibilityLabel="Failed to send">
          <AlertCircle size={12} color={colors.error} strokeWidth={1.75} />
          <AppText variant="micro" color="error" style={styles.failedLabel}>
            Failed
          </AppText>
        </View>
      );
    default:
      return null;
  }
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: spacing.xxs,
  },
  failedLabel: {
    marginLeft: 3,
  },
});
