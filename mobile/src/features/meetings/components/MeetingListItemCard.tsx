import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Calendar,
  Clock,
  Link2,
  MapPin,
  MessageSquarePlus,
  Users,
} from 'lucide-react-native';
import { AppCard, AppText } from '../../../components';
import { MeetingItem } from '../../../types/domain';
import { colors, spacing } from '../../../theme';
import {
  formatMeetingDate,
  formatMeetingDateTime,
  formatMeetingTimeRange,
  formatSubmissionCountdown,
} from '../utils/meetingDateTime';
import {
  MeetingStatusBadge,
  MeetingSubmissionStatusBadge,
} from './MeetingStatusBadge';

interface Props {
  meeting: MeetingItem;
  onPress: () => void;
  compact?: boolean;
  showSubmissionMeta?: boolean;
}

export const MeetingListItemCard: React.FC<Props> = ({
  meeting,
  onPress,
  compact = false,
  showSubmissionMeta = true,
}) => {
  const previewNames = meeting.participants
    .slice(0, 2)
    .map(p => p.employee.fullName)
    .join(', ');
  const extraCount = Math.max(0, meeting.participantCount - 2);
  const participantSummary =
    meeting.participantCount === 0
      ? 'No participants'
      : extraCount > 0
      ? `${previewNames} +${extraCount}`
      : previewNames;

  const isOpenDiscussion =
    meeting.status === 'SCHEDULED' && meeting.submissionStatus === 'OPEN';
  const countdownText = isOpenDiscussion
    ? formatSubmissionCountdown(meeting.submissionClosesAt)
    : null;
  const hasSubmissionWindow = Boolean(meeting.submissionClosesAt);

  return (
    <AppCard
      variant="surface"
      onPress={onPress}
      accessibilityLabel={`Meeting ${meeting.title}`}
      style={compact ? styles.compactCard : styles.card}>
      <View style={styles.topRow}>
        <AppText
          variant={compact ? 'bodyMedium' : 'title'}
          numberOfLines={2}
          style={styles.title}>
          {meeting.title}
        </AppText>
        <View style={styles.badgesCol}>
          <MeetingStatusBadge
            status={meeting.status}
            isInProgress={meeting.isInProgress}
          />
        </View>
      </View>

      {showSubmissionMeta &&
      hasSubmissionWindow &&
      meeting.submissionStatus &&
      meeting.status !== 'CANCELLED' ? (
        <View style={styles.subBadgeRow}>
          <MeetingSubmissionStatusBadge status={meeting.submissionStatus} />
          {countdownText ? (
            <AppText variant="micro" color="success" style={styles.countdown}>
              {countdownText}
            </AppText>
          ) : null}
        </View>
      ) : null}

      <View style={styles.metaList}>
        <View style={styles.metaRow}>
          <Calendar size={14} color={colors.textSecondary} strokeWidth={1.75} />
          <AppText variant="caption" color="textSecondary" numberOfLines={1}>
            {formatMeetingDate(meeting.startAt, meeting.timeZone)}
          </AppText>
        </View>

        <View style={styles.metaRow}>
          <Clock size={14} color={colors.accentPrimary} strokeWidth={1.75} />
          <AppText variant="caption" color="textPrimary" numberOfLines={1}>
            {formatMeetingTimeRange(meeting.startAt, meeting.endAt, meeting.timeZone)} (IST)
          </AppText>
        </View>

        <View style={styles.metaRow}>
          <Users size={14} color={colors.textSecondary} strokeWidth={1.75} />
          <AppText
            variant="caption"
            color="textSecondary"
            numberOfLines={1}
            style={styles.flexText}>
            {participantSummary} ({meeting.participantCount})
          </AppText>
        </View>

        {!compact && meeting.submissionClosesAt ? (
          <View style={styles.metaRow}>
            <MessageSquarePlus
              size={14}
              color={isOpenDiscussion ? colors.success : colors.textSecondary}
              strokeWidth={1.75}
            />
            <AppText
              variant="micro"
              color={isOpenDiscussion ? 'success' : 'textSecondary'}
              numberOfLines={1}
              style={styles.flexText}>
              Submissions close: {formatMeetingDateTime(meeting.submissionClosesAt, meeting.timeZone)}
            </AppText>
          </View>
        ) : null}

        {!compact && meeting.location ? (
          <View style={styles.metaRow}>
            <MapPin size={14} color={colors.textSecondary} strokeWidth={1.75} />
            <AppText
              variant="caption"
              color="textSecondary"
              numberOfLines={1}
              style={styles.flexText}>
              {meeting.location}
            </AppText>
          </View>
        ) : null}

        {!compact && meeting.externalUrl ? (
          <View style={styles.metaRow}>
            <Link2 size={14} color={colors.accentSage} strokeWidth={1.75} />
            <AppText
              variant="micro"
              color="accentSage"
              numberOfLines={1}
              style={styles.flexText}>
              External meeting link attached
            </AppText>
          </View>
        ) : null}
      </View>
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.sm,
  },
  compactCard: {
    padding: spacing.md,
    marginBottom: spacing.xs,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  badgesCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  subBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  countdown: {
    fontWeight: '600',
  },
  title: {
    flex: 1,
    color: colors.textPrimary,
  },
  metaList: {
    marginTop: spacing.xs,
    gap: 5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  flexText: {
    flex: 1,
  },
});
