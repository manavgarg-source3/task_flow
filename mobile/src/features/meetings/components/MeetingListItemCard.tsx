import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Calendar, Clock, Link2, MapPin, Users } from 'lucide-react-native';
import { AppCard, AppText } from '../../../components';
import { MeetingItem } from '../../../types/domain';
import { colors, spacing } from '../../../theme';
import {
  formatMeetingDate,
  formatMeetingTimeRange,
} from '../utils/meetingDateTime';
import { MeetingStatusBadge } from './MeetingStatusBadge';

interface Props {
  meeting: MeetingItem;
  onPress: () => void;
  compact?: boolean;
}

export const MeetingListItemCard: React.FC<Props> = ({
  meeting,
  onPress,
  compact = false,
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
        <MeetingStatusBadge
          status={meeting.status}
          isInProgress={meeting.isInProgress}
        />
      </View>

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
