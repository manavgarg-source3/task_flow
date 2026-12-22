import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Calendar, ChevronRight, Plus } from 'lucide-react-native';
import { AppCard, AppText } from '../../../components';
import { MeetingItem } from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import { MeetingListItemCard } from './MeetingListItemCard';

interface Props {
  role: 'ADMIN' | 'EMPLOYEE';
  meetings: MeetingItem[];
  isLoading?: boolean;
  timeZone?: string;
  onPressCalendar: () => void;
  onPressHub?: () => void;
  onPressSchedule?: () => void;
  onPressMeeting: (meetingId: string) => void;
}

export const UpcomingMeetingsCard: React.FC<Props> = ({
  role,
  meetings,
  isLoading,
  timeZone,
  onPressCalendar,
  onPressHub,
  onPressSchedule,
  onPressMeeting,
}) => {
  const preview = meetings;

  return (
    <AppCard variant="surface" style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <View style={styles.iconCircle}>
            <Calendar size={18} color={colors.accentPrimary} strokeWidth={1.75} />
          </View>
          <View style={styles.titleTextWrap}>
            <AppText variant="title">Upcoming Meetings</AppText>
            <AppText variant="micro" color="textSecondary" numberOfLines={1}>
              {timeZone ? `Schedule (${timeZone})` : 'Organization schedule'}
            </AppText>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Meeting Calendar"
          onPress={onPressCalendar}
          style={styles.calendarLink}>
          <AppText variant="micro" color="accentPrimary" style={styles.linkText}>
            Calendar
          </AppText>
          <ChevronRight size={14} color={colors.accentPrimary} strokeWidth={2} />
        </Pressable>
      </View>

      {role === 'ADMIN' && onPressSchedule ? (
        <View style={styles.adminActionRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Schedule a new meeting"
            onPress={onPressSchedule}
            style={styles.scheduleShortcut}>
            <Plus size={15} color={colors.surface} strokeWidth={2.2} />
            <AppText variant="caption" style={styles.scheduleShortcutText}>
              Schedule Meeting
            </AppText>
          </Pressable>

          {onPressHub ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Meetings Dashboard"
              onPress={onPressHub}
              style={styles.secondaryShortcut}>
              <AppText variant="caption" color="textPrimary" style={styles.secondaryText}>
                All Meetings
              </AppText>
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View Meeting Calendar"
            onPress={onPressCalendar}
            style={styles.secondaryShortcut}>
            <Calendar size={14} color={colors.textPrimary} strokeWidth={1.75} />
            <AppText variant="caption" color="textPrimary" style={styles.secondaryText}>
              Meeting Calendar
            </AppText>
          </Pressable>
        </View>
      ) : role === 'EMPLOYEE' && onPressHub ? (
        <View style={styles.adminActionRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open My Meetings and Agendas"
            onPress={onPressHub}
            style={styles.scheduleShortcut}>
            <Calendar size={14} color={colors.surface} strokeWidth={2} />
            <AppText variant="caption" style={styles.scheduleShortcutText}>
              Meetings & Agendas
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {isLoading ? (
        <View style={styles.emptyBox}>
          <AppText variant="caption" color="neutral">
            Loading upcoming meetings...
          </AppText>
        </View>
      ) : preview.length === 0 ? (
        <View style={styles.emptyBox}>
          <AppText variant="caption" color="textSecondary">
            {role === 'ADMIN'
              ? 'No upcoming meetings scheduled yet.'
              : 'No upcoming meetings you are invited to.'}
          </AppText>
        </View>
      ) : (
        <ScrollView
          style={styles.listScroll}
          contentContainerStyle={styles.list}
          nestedScrollEnabled
          showsVerticalScrollIndicator
          keyboardShouldPersistTaps="handled">
          {preview.map(item => (
            <MeetingListItemCard
              key={item.id}
              meeting={item}
              compact
              onPress={() => onPressMeeting(item.id)}
            />
          ))}
        </ScrollView>
      )}
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleTextWrap: {
    flex: 1,
  },
  calendarLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  linkText: {
    fontWeight: '600',
  },
  adminActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  scheduleShortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accentPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
  },
  scheduleShortcutText: {
    color: colors.surface,
    fontWeight: '600',
  },
  secondaryShortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.bgSecondary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryText: {
    fontWeight: '600',
  },
  emptyBox: {
    marginTop: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgPrimary,
  },
  listScroll: {
    marginTop: spacing.md,
    maxHeight: 320,
  },
  list: {
    gap: spacing.xs,
  },
});
