import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius, spacing } from '../../theme';
import { TaskStatus } from '../../types/domain';
import { AppText } from './AppText';

export interface StatusPillProps {
  status: TaskStatus;
}

const STATUS_CONFIG: Record<
  TaskStatus,
  { label: string; bg: string; border: string; text: string }
> = {
  NOT_STARTED: {
    label: 'Not Started',
    bg: colors.statusNotStartedBg,
    border: colors.statusNotStartedBorder,
    text: colors.statusNotStartedText,
  },
  IN_PROGRESS: {
    label: 'In Progress',
    bg: colors.statusInProgressBg,
    border: colors.statusInProgressBorder,
    text: colors.statusInProgressText,
  },
  SUBMITTED: {
    label: 'Submitted',
    bg: colors.statusSubmittedBg,
    border: colors.statusSubmittedBorder,
    text: colors.statusSubmittedText,
  },
  APPROVED: {
    label: 'Approved',
    bg: colors.statusApprovedBg,
    border: colors.statusApprovedBorder,
    text: colors.statusApprovedText,
  },
  REJECTED: {
    label: 'Rejected',
    bg: colors.statusRejectedBg,
    border: colors.statusRejectedBorder,
    text: colors.statusRejectedText,
  },
  CANCELLED: {
    label: 'Cancelled',
    bg: colors.statusCancelledBg,
    border: colors.statusCancelledBorder,
    text: colors.statusCancelledText,
  },
};

export const StatusPill: React.FC<StatusPillProps> = ({ status }) => {
  const cfg = STATUS_CONFIG[status];

  return (
    <View
      accessibilityLabel={`Status: ${cfg.label}`}
      style={[
        styles.pill,
        { backgroundColor: cfg.bg, borderColor: cfg.border },
      ]}>
      <AppText variant="micro" style={{ color: cfg.text }}>
        {cfg.label}
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    minHeight: 24,
    paddingVertical: 2,
    paddingHorizontal: spacing.xs + 2,
    borderRadius: radius.full,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
});
