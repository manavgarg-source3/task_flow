import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Clock } from 'lucide-react-native';
import { colors, radius, spacing } from '../../theme';
import { SubmissionVersion } from '../../types/domain';
import { AppCard } from './AppCard';
import { AppText } from './AppText';
import { LinkCard } from './LinkCard';

export interface SubmissionVersionCardProps {
  submission: SubmissionVersion;
  isLatest?: boolean;
}

const DECISION_STYLE = {
  PENDING: {
    label: 'Awaiting Review',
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
};

export const SubmissionVersionCard: React.FC<SubmissionVersionCardProps> = ({
  submission,
  isLatest = false,
}) => {
  const badge = DECISION_STYLE[submission.decision];

  return (
    <AppCard variant="surface" style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.versionBlock}>
          <AppText variant="bodyMedium">
            Version {submission.version}
            {isLatest ? ' · Latest' : ''}
          </AppText>
          <AppText variant="micro" color="textSecondary">
            {submission.submittedAtLabel}
          </AppText>
        </View>

        <View
          style={[
            styles.decisionPill,
            { backgroundColor: badge.bg, borderColor: badge.border },
          ]}>
          <AppText variant="micro" style={{ color: badge.text }}>
            {badge.label}
          </AppText>
        </View>
      </View>

      {submission.isLateSubmission ? (
        <View style={styles.lateTag}>
          <Clock size={12} color={colors.warning} strokeWidth={1.75} />
          <AppText variant="micro" color="warning" style={styles.lateText}>
            Submitted after deadline
          </AppText>
        </View>
      ) : null}

      <AppText variant="body" style={styles.description}>
        {submission.completionDescription}
      </AppText>

      {submission.progressRemarks ? (
        <AppText variant="caption" color="textSecondary" style={styles.remarks}>
          Remarks: {submission.progressRemarks}
        </AppText>
      ) : null}

      {submission.links.length > 0 ? (
        <View style={styles.linksStack}>
          {submission.links.map(link => (
            <LinkCard key={link.id} link={link} allowLocalhostHttpInDev={__DEV__} />
          ))}
        </View>
      ) : (
        <AppText variant="caption" color="textSecondary" style={styles.noLinks}>
          No external links attached — completion description only.
        </AppText>
      )}

      {submission.adminFeedback ? (
        <View
          style={[
            styles.feedbackBox,
            submission.decision === 'REJECTED'
              ? styles.feedbackRejected
              : styles.feedbackApproved,
          ]}>
          <AppText variant="micro" color="textSecondary" style={styles.feedbackTitle}>
            {submission.reviewedByName
              ? `Feedback from ${submission.reviewedByName}`
              : 'Admin Feedback'}
            {submission.reviewedAtLabel ? ` · ${submission.reviewedAtLabel}` : ''}
          </AppText>
          <AppText variant="body">{submission.adminFeedback}</AppText>
        </View>
      ) : null}
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  versionBlock: {
    flex: 1,
    marginRight: spacing.xs,
  },
  decisionPill: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  lateTag: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  lateText: {
    marginLeft: 4,
  },
  description: {
    marginTop: spacing.xxs,
  },
  remarks: {
    fontStyle: 'italic',
  },
  linksStack: {
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  noLinks: {
    marginTop: spacing.xxs,
  },
  feedbackBox: {
    marginTop: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  feedbackRejected: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
  },
  feedbackApproved: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  feedbackTitle: {
    marginBottom: 2,
  },
});
