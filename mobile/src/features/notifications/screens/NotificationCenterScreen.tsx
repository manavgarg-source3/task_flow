import React, { useEffect, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Bell, Calendar, CheckCheck, ChevronRight } from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import { resolveNotificationNavigation } from '../../../app/navigation/notificationRouting';
import { AppHeader, AppText, EmptyState } from '../../../components';
import {
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
  useNotifications,
} from '../../../services/hooks';
import { syncAppBadgeCount } from '../../../services/nativeNotifications';
import { NotificationRecord } from '../../../types/domain';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fontFamilies, radius, spacing, touchTarget } from '../../../theme';

export interface NotificationCenterScreenProps {
  showBack?: boolean;
}

function getCategoryMeta(type: string): {
  label: string;
  isMeeting: boolean;
  isDanger: boolean;
} {
  switch (type) {
    case 'MEETING_SCHEDULED':
      return { label: 'Meeting Invite', isMeeting: true, isDanger: false };
    case 'MEETING_RESCHEDULED':
      return { label: 'Rescheduled', isMeeting: true, isDanger: false };
    case 'MEETING_CANCELLED':
      return { label: 'Cancelled', isMeeting: true, isDanger: true };
    case 'MEETING_REMINDER':
      return { label: 'Reminder', isMeeting: true, isDanger: false };
    case 'MEETING_INVITATION_UPDATED':
      return { label: 'Meeting Updated', isMeeting: true, isDanger: false };
    case 'MEETING_PARTICIPANT_REMOVED':
      return { label: 'Removed', isMeeting: true, isDanger: true };
    case 'MEETING_SUBMISSION_OPENED':
      return { label: 'Submissions Open', isMeeting: true, isDanger: false };
    case 'MEETING_SUBMISSION_REMINDER':
      return { label: 'Agenda Reminder', isMeeting: true, isDanger: false };
    case 'MEETING_SUBMISSION_CLOSED':
      return { label: 'Submissions Closed', isMeeting: true, isDanger: false };
    case 'MEETING_SUBMISSION_REOPENED':
      return { label: 'Window Reopened', isMeeting: true, isDanger: false };
    case 'MEETING_REPORT_READY':
      return { label: 'Report Ready', isMeeting: true, isDanger: false };
    case 'BUZZER_CALL':
      return { label: 'Office Buzzer', isMeeting: false, isDanger: true };
    case 'TEAM_MEMBER_ADDED':
    case 'TEAM_MEMBER_REMOVED':
    case 'TEAM_LEAD_APPOINTED':
    case 'TEAM_LEAD_CHANGED':
    case 'TEAM_STATUS_CHANGED':
      return { label: 'Team', isMeeting: false, isDanger: false };
    case 'SUBMISSION_REJECTED':
    case 'DEADLINE_MISSED':
    case 'TASK_CANCELLED':
      return { label: 'Alert', isMeeting: false, isDanger: true };
    default:
      return { label: 'Task Update', isMeeting: false, isDanger: false };
  }
}

export const NotificationCenterScreen: React.FC<NotificationCenterScreenProps> = ({
  showBack = false,
}) => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const user = useAppSelector(state => state.auth.user);
  const { data } = useNotifications(1);
  const markReadMutation = useMarkNotificationReadMutation();
  const markAllReadMutation = useMarkAllNotificationsReadMutation();

  const roleNotifications = useMemo(() => data?.notifications ?? [], [data?.notifications]);
  const unreadCount = data?.unreadCount ?? 0;

  useEffect(() => {
    syncAppBadgeCount(unreadCount);
  }, [unreadCount]);

  const grouped = useMemo(() => {
    const groups: Array<{
      label: 'Today' | 'Yesterday' | 'Earlier';
      items: NotificationRecord[];
    }> = [
      { label: 'Today', items: roleNotifications.filter(n => n.group === 'Today') },
      { label: 'Yesterday', items: roleNotifications.filter(n => n.group === 'Yesterday') },
      { label: 'Earlier', items: roleNotifications.filter(n => n.group === 'Earlier') },
    ];
    return groups.filter(g => g.items.length > 0);
  }, [roleNotifications]);

  const handleOpenNotification = (item: NotificationRecord) => {
    markReadMutation.mutate(item.id);
    const meta = (item.metadata ?? {}) as Record<string, unknown>;
    const resolved = resolveNotificationNavigation(
      {
        eventType: item.type,
        taskId:
          item.taskId ??
          (typeof meta.taskId === 'string' ? meta.taskId : undefined),
        meetingId:
          item.meetingId ??
          (typeof meta.meetingId === 'string' ? meta.meetingId : undefined),
        teamId:
          item.teamId ??
          (typeof meta.teamId === 'string' ? meta.teamId : undefined),
        assignmentGroupId:
          item.assignmentGroupId ??
          (typeof meta.assignmentGroupId === 'string'
            ? meta.assignmentGroupId
            : undefined),
        targetScreen:
          typeof meta.targetScreen === 'string' ? meta.targetScreen : undefined,
      },
      {
        isHydrated: true,
        isAuthenticated: true,
        user,
      },
    );

    if (resolved) {
      navigation.navigate(resolved.screen, resolved.params);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Notifications"
        subtitle={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        onBack={showBack ? () => navigation.goBack() : undefined}
        rightAction={
          unreadCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Mark all notifications read"
              onPress={() => markAllReadMutation.mutate()}
              style={styles.markAllBtn}>
              <CheckCheck size={16} color={colors.accentPrimary} strokeWidth={1.75} />
              <AppText variant="micro" color="accentPrimary" style={styles.markAllText}>
                Mark all read
              </AppText>
            </Pressable>
          ) : null
        }
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg },
        ]}>
        {grouped.length === 0 ? (
          <EmptyState
            title="All caught up"
            description="Notifications for meetings, task assignments, submissions, and reminders appear here."
            icon={<Bell size={24} color={colors.textSecondary} strokeWidth={1.75} />}
          />
        ) : (
          grouped.map(section => (
            <View key={section.label} style={styles.section}>
              <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
                {section.label}
              </AppText>
              <View style={styles.list}>
                {section.items.map((item, idx) => {
                  const category = getCategoryMeta(item.type);
                  const hasTarget = Boolean(
                    item.meetingId ||
                      item.taskId ||
                      item.teamId ||
                      item.assignmentGroupId ||
                      item.metadata?.meetingId ||
                      item.metadata?.taskId,
                  );
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      onPress={() => handleOpenNotification(item)}
                      style={({ pressed }) => [
                        styles.row,
                        idx < section.items.length - 1 && styles.rowBorder,
                        pressed && styles.rowPressed,
                      ]}>
                      <View style={styles.dotColumn}>
                        {!item.isRead ? <View style={styles.unreadDot} /> : null}
                      </View>
                      <View style={styles.textColumn}>
                        <View style={styles.categoryRow}>
                          <View
                            style={[
                              styles.categoryPill,
                              category.isDanger
                                ? styles.categoryPillDanger
                                : category.isMeeting
                                ? styles.categoryPillMeeting
                                : styles.categoryPillDefault,
                            ]}>
                            {category.isMeeting ? (
                              <Calendar
                                size={11}
                                color={
                                  category.isDanger
                                    ? colors.error
                                    : colors.accentPrimary
                                }
                                strokeWidth={1.9}
                              />
                            ) : null}
                            <AppText
                              variant="micro"
                              style={
                                category.isDanger
                                  ? styles.categoryTextDanger
                                  : category.isMeeting
                                  ? styles.categoryTextMeeting
                                  : styles.categoryTextDefault
                              }>
                              {category.label}
                            </AppText>
                          </View>
                          <AppText
                            variant="micro"
                            color="textSecondary"
                            style={styles.itemTime}>
                            {item.timestampLabel}
                          </AppText>
                        </View>

                        <View style={styles.titleRow}>
                          <AppText
                            variant="bodyMedium"
                            style={[
                              styles.itemTitle,
                              !item.isRead && styles.itemTitleUnread,
                            ]}
                            numberOfLines={2}>
                            {item.title}
                          </AppText>
                          {hasTarget ? (
                            <ChevronRight
                              size={16}
                              color={colors.textSecondary}
                              strokeWidth={1.75}
                            />
                          ) : null}
                        </View>

                        <AppText
                          variant="caption"
                          color="textSecondary"
                          numberOfLines={3}>
                          {item.body}
                        </AppText>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  markAllBtn: {
    minHeight: touchTarget.minHeight,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
  },
  markAllText: { marginLeft: spacing.xxs },
  section: { marginTop: spacing.lg },
  sectionLabel: { marginBottom: spacing.xs },
  list: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    paddingVertical: spacing.md,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowPressed: {
    backgroundColor: colors.bgSecondary,
  },
  dotColumn: {
    width: 16,
    paddingTop: 7,
    alignItems: 'center',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
  },
  textColumn: {
    flex: 1,
    gap: 4,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  categoryPillMeeting: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.statusInProgressBorder,
  },
  categoryPillDanger: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
  },
  categoryPillDefault: {
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  categoryTextMeeting: {
    color: colors.accentPrimary,
    fontFamily: fontFamilies.semiBold,
  },
  categoryTextDanger: {
    color: colors.error,
    fontFamily: fontFamilies.semiBold,
  },
  categoryTextDefault: {
    color: colors.textSecondary,
    fontFamily: fontFamilies.medium,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  itemTitle: {
    flex: 1,
  },
  itemTitleUnread: {
    fontFamily: fontFamilies.bold,
  },
  itemTime: {
    flexShrink: 0,
  },
});
