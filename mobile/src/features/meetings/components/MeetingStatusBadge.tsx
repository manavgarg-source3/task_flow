import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../../../components';
import {
  MeetingStatus,
  MeetingSubmissionReviewStatus,
  MeetingSubmissionStatus,
  MeetingSubmissionType,
} from '../../../types/domain';
import { colors, fontFamilies, radius, spacing } from '../../../theme';

interface Props {
  status: MeetingStatus;
  isInProgress?: boolean;
}

export const MeetingStatusBadge: React.FC<Props> = ({ status, isInProgress }) => {
  if (status === 'DRAFT') {
    return (
      <View style={[styles.badge, styles.draftBg]}>
        <AppText variant="micro" style={styles.draftText}>
          Draft
        </AppText>
      </View>
    );
  }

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

export const MeetingSubmissionStatusBadge: React.FC<{
  status?: MeetingSubmissionStatus;
}> = ({ status }) => {
  if (!status) return null;
  if (status === 'OPEN') {
    return (
      <View style={[styles.badge, styles.liveBg]}>
        <AppText variant="micro" style={styles.liveText}>
          Open for Discussion
        </AppText>
      </View>
    );
  }
  if (status === 'CLOSED') {
    return (
      <View style={[styles.badge, styles.draftBg]}>
        <AppText variant="micro" style={styles.draftText}>
          Submissions Closed
        </AppText>
      </View>
    );
  }
  return (
    <View style={[styles.badge, styles.notOpenBg]}>
      <AppText variant="micro" style={styles.notOpenText}>
        Not Open
      </AppText>
    </View>
  );
};

export const SubmissionTypeBadge: React.FC<{
  type: MeetingSubmissionType;
}> = ({ type }) => {
  const label =
    type === 'AGENDA'
      ? 'Agenda Item'
      : type === 'SUGGESTION'
      ? 'Suggestion'
      : 'Discussion Point';
  const bgStyle =
    type === 'AGENDA'
      ? styles.scheduledBg
      : type === 'SUGGESTION'
      ? styles.completedBg
      : styles.warnBg;
  const textStyle =
    type === 'AGENDA'
      ? styles.scheduledText
      : type === 'SUGGESTION'
      ? styles.completedText
      : styles.warnText;

  return (
    <View style={[styles.badge, bgStyle]}>
      <AppText variant="micro" style={textStyle}>
        {label}
      </AppText>
    </View>
  );
};

export const SubmissionReviewStatusBadge: React.FC<{
  status: MeetingSubmissionReviewStatus;
}> = ({ status }) => {
  if (status === 'SHORTLISTED') {
    return (
      <View style={[styles.badge, styles.liveBg]}>
        <AppText variant="micro" style={styles.liveText}>
          Shortlisted
        </AppText>
      </View>
    );
  }
  if (status === 'UNDER_REVIEW') {
    return (
      <View style={[styles.badge, styles.warnBg]}>
        <AppText variant="micro" style={styles.warnText}>
          Under Review
        </AppText>
      </View>
    );
  }
  if (status === 'NOT_SELECTED') {
    return (
      <View style={[styles.badge, styles.cancelledBg]}>
        <AppText variant="micro" style={styles.cancelledText}>
          Not Selected
        </AppText>
      </View>
    );
  }
  return (
    <View style={[styles.badge, styles.draftBg]}>
      <AppText variant="micro" style={styles.draftText}>
        Submitted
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
  draftBg: {
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  draftText: {
    color: colors.textSecondary,
    fontFamily: fontFamilies.semiBold,
  },
  notOpenBg: {
    backgroundColor: colors.bgPrimary,
    borderColor: colors.border,
  },
  notOpenText: {
    color: colors.neutral,
    fontFamily: fontFamilies.semiBold,
  },
  scheduledBg: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.statusInProgressBorder,
  },
  scheduledText: {
    color: colors.accentPrimary,
    fontFamily: fontFamilies.semiBold,
  },
  liveBg: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  liveText: {
    color: colors.success,
    fontFamily: fontFamilies.semiBold,
  },
  warnBg: {
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
  },
  warnText: {
    color: colors.statusBreakText,
    fontFamily: fontFamilies.semiBold,
  },
  completedBg: {
    backgroundColor: colors.statusSubmittedBg,
    borderColor: colors.statusSubmittedBorder,
  },
  completedText: {
    color: colors.accentSage,
    fontFamily: fontFamilies.semiBold,
  },
  cancelledBg: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
  },
  cancelledText: {
    color: colors.error,
    fontFamily: fontFamilies.semiBold,
  },
});
