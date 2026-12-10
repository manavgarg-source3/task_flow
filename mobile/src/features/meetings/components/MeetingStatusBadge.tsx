import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../../../components';
import { MeetingStatus } from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';

interface Props {
  status: MeetingStatus;
  isInProgress?: boolean;
}

export const MeetingStatusBadge: React.FC<Props> = ({ status, isInProgress }) => {
  if (isInProgress && status === 'SCHEDULED') {
    return (
      <View style={[styles.badge, styles.liveBg]}>
        <AppText variant="micro" style={styles.liveText}>
          In Progress
        </AppText>
      </View>
    );
  }

  if (status === 'COMPLETED') {
    return (
      <View style={[styles.badge, styles.completedBg]}>
        <AppText variant="micro" style={styles.completedText}>
          Completed
        </AppText>
      </View>
    );
  }

  if (status === 'CANCELLED') {
    return (
      <View style={[styles.badge, styles.cancelledBg]}>
        <AppText variant="micro" style={styles.cancelledText}>
          Cancelled
        </AppText>
      </View>
    );
  }

  return (
    <View style={[styles.badge, styles.scheduledBg]}>
      <AppText variant="micro" style={styles.scheduledText}>
        Scheduled
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  scheduledBg: {
    backgroundColor: colors.accentSoft,
    borderColor: '#DEC4B5',
  },
  scheduledText: {
    color: colors.accentPrimary,
    fontWeight: '600',
  },
  liveBg: {
    backgroundColor: '#E7EFE8',
    borderColor: '#B8D0BC',
  },
  liveText: {
    color: colors.success,
    fontWeight: '600',
  },
  completedBg: {
    backgroundColor: '#EBF0E9',
    borderColor: '#C9D6C4',
  },
  completedText: {
    color: colors.accentSage,
    fontWeight: '600',
  },
  cancelledBg: {
    backgroundColor: '#F6E5E2',
    borderColor: '#E4BCB6',
  },
  cancelledText: {
    color: colors.error,
    fontWeight: '600',
  },
});
