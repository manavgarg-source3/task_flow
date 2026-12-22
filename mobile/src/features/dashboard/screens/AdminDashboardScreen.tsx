import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  BarChart3,
  Bell,
  BellRing,
  MessageSquare,
  Mic,
  Plus,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppSelector } from '../../../app/store';
import { AppCard, AppText, Avatar, StatusPill } from '../../../components';
import { AdminAvailabilitySummaryCard } from '../../availability/components/AdminAvailabilitySummaryCard';
import { UpcomingMeetingsCard } from '../../meetings/components/UpcomingMeetingsCard';
import { useChatUnreadSummary } from '../../chat/hooks/useChatQueries';
import { formatUnreadBadge } from '../../chat/utils/chatHelpers';
import { PersonalProductivityCard } from '../../personal/components/PersonalProductivityCard';
import { recoverInterruptedDrafts } from '../../voiceNotes/engine/VoiceAudioEngine';
import {
  useAdminActivity,
  useAdminDashboard,
  useAdminEmployees,
  useAdminMeetings,
  useAdminTasks,
  useNotifications,
  useVoiceNotes,
} from '../../../services/hooks';
import {
  colors,
  fontFamilies,
  radius,
  spacing,
  touchTarget,
} from '../../../theme';
import { computeIsOverdue } from '../../../utils/taskLifecycle';

export const AdminDashboardScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const user = useAppSelector(state => state.auth.user);
  const { data: dashData } = useAdminDashboard();
  const { data: empData } = useAdminEmployees({ limit: 100 });
  const { data: taskData } = useAdminTasks({ limit: 100 });
  const { data: meetingsData, isLoading: meetingsLoading } = useAdminMeetings({
    view: 'upcoming',
    limit: 5,
  });
  const { data: activityData } = useAdminActivity(1);
  const { data: notifData } = useNotifications(1);
  const { data: chatUnreadData } = useChatUnreadSummary();
  const { data: voiceNotesData } = useVoiceNotes({ page: 1, limit: 1 });
  const [pendingVoiceDraftsCount, setPendingVoiceDraftsCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      recoverInterruptedDrafts(user?.id)
        .then(list => setPendingVoiceDraftsCount(list.length))
        .catch(() => setPendingVoiceDraftsCount(0));
    }, [user?.id]),
  );

  const chatUnreadBadge = formatUnreadBadge(chatUnreadData?.totalUnreadCount ?? 0);

  const metrics = useMemo(() => {
    const tasks = taskData?.tasks ?? [];
    const employees = empData?.employees ?? [];
    const activeTasks = tasks.filter(t => t.status !== 'CANCELLED');
    const rawDash = dashData as
      | { metrics?: Record<string, number> }
      | Record<string, number>
      | undefined;
    const summary =
      rawDash && typeof rawDash === 'object' && 'metrics' in rawDash
        ? (rawDash.metrics as Record<string, number> | undefined)
        : (rawDash as Record<string, number> | undefined);
    return {
      totalEmployees: summary?.totalEmployees ?? employees.length,
      totalTasks: summary?.totalTasks ?? activeTasks.length,
      completed:
        summary?.completed ?? tasks.filter(t => t.status === 'APPROVED').length,
      inProgress:
        summary?.inProgress ??
        tasks.filter(t => t.status === 'IN_PROGRESS').length,
      notStarted:
        summary?.notStarted ??
        tasks.filter(t => t.status === 'NOT_STARTED').length,
      awaitingApproval:
        summary?.awaitingApproval ??
        tasks.filter(t => t.status === 'SUBMITTED').length,
      overdue:
        summary?.overdue ?? tasks.filter(t => computeIsOverdue(t)).length,
    };
  }, [dashData, empData?.employees, taskData?.tasks]);

  const unreadAdminCount = notifData?.unreadCount ?? 0;
  const recentActivities = useMemo(
    () =>
      (
        (activityData?.items ?? []) as Array<{
          id: string;
          taskId?: string;
          taskTitle?: string;
          actorName?: string;
          summary?: string;
          timestampLabel?: string;
          status?: import('../../../types/domain').TaskStatus;
        }>
      ).slice(0, 3),
    [activityData?.items],
  );

  const voiceCount = voiceNotesData?.meta?.total ?? 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: Math.max(insets.top, spacing.md) + spacing.xs,
          paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg,
        },
      ]}>
      {/* 1. Compact Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerIdentity}>
          <Avatar name={user?.fullName ?? 'Admin'} size={40} tone="terracotta" />
          <View style={styles.headerText}>
            <AppText variant="micro" color="accentPrimary" numberOfLines={1}>
              CAD · Computer Application Division
            </AppText>
            <AppText variant="h1" numberOfLines={1}>
              {user?.fullName ?? 'Admin'}
            </AppText>
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              chatUnreadBadge
                ? `Messages, ${chatUnreadBadge} unread`
                : 'Messages'
            }
            onPress={() => navigation.navigate('ChatInbox')}
            style={styles.iconButton}>
            <MessageSquare
              size={19}
              color={colors.textPrimary}
              strokeWidth={1.75}
            />
            {chatUnreadBadge ? (
              <View style={styles.chatUnreadPill}>
                <AppText variant="micro" style={styles.chatUnreadText}>
                  {chatUnreadBadge}
                </AppText>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            onPress={() => navigation.navigate('NotificationCenter')}
            style={styles.iconButton}>
            <Bell size={19} color={colors.textPrimary} strokeWidth={1.75} />
            {unreadAdminCount > 0 ? <View style={styles.unreadBadge} /> : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New Task"
            onPress={() => navigation.navigate('CreateTask')}
            style={styles.primaryIconButton}>
            <Plus size={20} color={colors.surface} strokeWidth={2} />
          </Pressable>
        </View>
      </View>

      {/* 2. Priority Overview */}
      <View style={styles.attentionRow}>
        <AppCard
          variant="surface"
          elevated
          onPress={() =>
            navigation.navigate('Tasks', { initialFilter: 'SUBMITTED' })
          }
          accessibilityLabel="View submissions awaiting approval"
          style={styles.attentionPrimary}>
          <AppText variant="micro" color="accentPrimary">
            Needs Review
          </AppText>
          <AppText variant="h1" tabularNums style={styles.attentionValue}>
            {metrics.awaitingApproval}
          </AppText>
          <AppText variant="caption" color="textSecondary" numberOfLines={1}>
            Awaiting approval
          </AppText>
        </AppCard>

        <AppCard
          variant="sand"
          onPress={() =>
            navigation.navigate('Tasks', { initialFilter: 'OVERDUE' })
          }
          accessibilityLabel="View overdue tasks"
          style={styles.attentionSecondary}>
          <AppText variant="micro" color="error">
            Overdue
          </AppText>
          <AppText
            variant="h1"
            color="error"
            tabularNums
            style={styles.attentionValue}>
            {metrics.overdue}
          </AppText>
          <AppText variant="caption" color="textSecondary" numberOfLines={1}>
            Needs follow-up
          </AppText>
        </AppCard>
      </View>

      {/* 3. Compact Quick Actions */}
      <View style={styles.quickActionsBar}>
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('CreateTask')}
          style={({ pressed }) => [
            styles.quickActionPill,
            styles.quickActionPrimary,
            pressed && styles.quickActionPrimaryPressed,
          ]}>
          <Plus size={15} color={colors.surface} strokeWidth={2} />
          <AppText variant="caption" color="surface" numberOfLines={1}>
            Assign Task
          </AppText>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('CallEmployee')}
          style={({ pressed }) => [
            styles.quickActionPill,
            pressed && styles.quickActionPillPressed,
          ]}>
          <BellRing size={15} color={colors.accentPrimary} strokeWidth={1.75} />
          <AppText variant="caption" color="textPrimary" numberOfLines={1}>
            Call Employee
          </AppText>
        </Pressable>
      </View>

      {/* 4. Team Availability Summary */}
      <AdminAvailabilitySummaryCard
        onPressViewAll={() => navigation.navigate('AdminAvailability')}
      />

      {/* 5. Upcoming Meetings Preview */}
      <UpcomingMeetingsCard
        role="ADMIN"
        meetings={meetingsData?.meetings ?? []}
        isLoading={meetingsLoading}
        timeZone={meetingsData?.meta?.timeZone}
        onPressCalendar={() => navigation.navigate('MeetingCalendar')}
        onPressHub={() => navigation.navigate('AdminMeetings')}
        onPressSchedule={() => navigation.navigate('ScheduleMeeting')}
        onPressMeeting={meetingId =>
          navigation.navigate('MeetingDetails', { meetingId })
        }
      />

      {/* 6. Organization Work Snapshot */}
      <View style={styles.sectionHeader}>
        <AppText variant="h2">Organization Snapshot</AppText>
        <Pressable
          onPress={() => navigation.navigate('Tasks', { initialFilter: 'ALL' })}>
          <AppText variant="caption" color="accentPrimary">
            All tasks
          </AppText>
        </Pressable>
      </View>

      <View style={styles.ledgerContainer}>
        <View style={styles.ledgerRow}>
          <Pressable
            style={styles.ledgerCell}
            onPress={() => navigation.navigate('Employees')}>
            <AppText variant="h2" tabularNums>
              {metrics.totalEmployees}
            </AppText>
            <AppText variant="micro" color="textSecondary" numberOfLines={1}>
              Employees
            </AppText>
          </Pressable>
          <View style={styles.ledgerDividerVertical} />
          <Pressable
            style={styles.ledgerCell}
            onPress={() =>
              navigation.navigate('Tasks', { initialFilter: 'ALL' })
            }>
            <AppText variant="h2" tabularNums>
              {metrics.totalTasks}
            </AppText>
            <AppText variant="micro" color="textSecondary" numberOfLines={1}>
              Assigned
            </AppText>
          </Pressable>
          <View style={styles.ledgerDividerVertical} />
          <Pressable
            style={styles.ledgerCell}
            onPress={() =>
              navigation.navigate('Tasks', { initialFilter: 'IN_PROGRESS' })
            }>
            <AppText variant="h2" color="accentPrimary" tabularNums>
              {metrics.inProgress}
            </AppText>
            <AppText variant="micro" color="textSecondary" numberOfLines={1}>
              In Progress
            </AppText>
          </Pressable>
          <View style={styles.ledgerDividerVertical} />
          <Pressable
            style={styles.ledgerCell}
            onPress={() =>
              navigation.navigate('Tasks', { initialFilter: 'APPROVED' })
            }>
            <AppText variant="h2" color="success" tabularNums>
              {metrics.completed}
            </AppText>
            <AppText variant="micro" color="textSecondary" numberOfLines={1}>
              Completed
            </AppText>
          </Pressable>
        </View>
        {metrics.notStarted > 0 ? (
          <Pressable
            style={styles.notStartedStrip}
            onPress={() =>
              navigation.navigate('Tasks', { initialFilter: 'NOT_STARTED' })
            }>
            <AppText variant="micro" color="textSecondary">
              Not started: {metrics.notStarted}
            </AppText>
            <AppText variant="micro" color="accentPrimary">
              View queue
            </AppText>
          </Pressable>
        ) : null}
      </View>

      {/* 7. Compact Tools Row: Voice Notes & Org Analytics */}
      <View style={styles.sectionHeader}>
        <AppText variant="h2">Tools & Reports</AppText>
      </View>
      <View style={styles.toolsGrid}>
        <AppCard
          variant="surface"
          onPress={() => navigation.navigate('VoiceNotesLibrary')}
          accessibilityLabel="Open Voice Notes Library"
          style={styles.toolCard}>
          <View style={styles.toolIcon}>
            <Mic size={18} color={colors.accentPrimary} strokeWidth={1.75} />
          </View>
          <AppText variant="bodyMedium" numberOfLines={1}>
            Voice Notes
          </AppText>
          <AppText variant="micro" color="textSecondary" numberOfLines={2}>
            {voiceCount} saved
            {pendingVoiceDraftsCount > 0
              ? ` · ${pendingVoiceDraftsCount} unsynced`
              : ''}
          </AppText>
        </AppCard>

        <AppCard
          variant="sand"
          onPress={() => navigation.navigate('AdminOrgAnalytics')}
          accessibilityLabel="Open Organization Analytics and Monthly Reports"
          style={styles.toolCard}>
          <View style={styles.toolIcon}>
            <BarChart3
              size={18}
              color={colors.accentPrimary}
              strokeWidth={1.75}
            />
          </View>
          <AppText variant="bodyMedium" numberOfLines={1}>
            Org Analytics
          </AppText>
          <AppText variant="micro" color="textSecondary" numberOfLines={2}>
            Workload, trends & monthly reports
          </AppText>
        </AppCard>
      </View>

      {/* 8. Private Personal Productivity */}
      <PersonalProductivityCard
        onOpenOverview={() => navigation.navigate('PersonalProductivity')}
        onQuickAdd={() => navigation.navigate('PersonalTaskForm')}
        onOpenMyDay={() => navigation.navigate('MyDay')}
      />

      {/* 9. Recent Activity */}
      <View style={styles.sectionHeader}>
        <AppText variant="h2">Recent Activity</AppText>
        <Pressable onPress={() => navigation.navigate('Activity')}>
          <AppText variant="caption" color="accentPrimary">
            See all
          </AppText>
        </Pressable>
      </View>

      <View style={styles.timeline}>
        {recentActivities.length === 0 ? (
          <AppText
            variant="caption"
            color="textSecondary"
            style={styles.emptyTimeline}>
            No recent activity yet.
          </AppText>
        ) : (
          recentActivities.map((item, idx) => (
            <Pressable
              key={item.id}
              onPress={() => {
                if (item.taskId) {
                  navigation.navigate('AdminTaskDetails', {
                    taskId: item.taskId,
                  });
                }
              }}
              style={({ pressed }) => [
                styles.timelineRow,
                idx < recentActivities.length - 1 && styles.timelineBorder,
                pressed && item.taskId ? styles.timelinePressed : null,
              ]}>
              <View style={styles.timelineContent}>
                <AppText variant="body">
                  <AppText variant="bodyMedium">{item.actorName}</AppText>{' '}
                  <AppText variant="body" color="textSecondary">
                    {item.summary}
                  </AppText>
                  {item.taskTitle ? (
                    <>
                      {' '}
                      <AppText variant="bodyMedium">· {item.taskTitle}</AppText>
                    </>
                  ) : null}
                </AppText>
                <View style={styles.timelineMeta}>
                  {item.status ? <StatusPill status={item.status} /> : null}
                  <AppText variant="micro" color="textSecondary">
                    {item.timestampLabel}
                  </AppText>
                </View>
              </View>
            </Pressable>
          ))
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  content: {
    paddingHorizontal: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  headerIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: spacing.xs,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    marginLeft: spacing.sm,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: spacing.xs,
  },
  iconButton: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadge: {
    position: 'absolute',
    top: 10,
    right: 11,
    width: 8,
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
  },
  chatUnreadPill: {
    position: 'absolute',
    top: -3,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    paddingHorizontal: spacing.xxs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatUnreadText: {
    color: colors.surface,
    fontSize: 11,
    fontFamily: fontFamilies.bold,
  },
  primaryIconButton: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attentionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  attentionPrimary: {
    flex: 1.15,
  },
  attentionSecondary: {
    flex: 1,
  },
  attentionValue: {
    marginTop: spacing.xxs,
    marginBottom: 2,
  },
  quickActionsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  quickActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs + 2,
    minHeight: touchTarget.minHeight,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickActionPillPressed: {
    backgroundColor: colors.bgSecondary,
  },
  quickActionPrimary: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  quickActionPrimaryPressed: {
    backgroundColor: colors.accentPrimaryPressed,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: spacing.sm,
  },
  ledgerContainer: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    marginBottom: spacing.lg,
    overflow: 'hidden',
  },
  ledgerRow: {
    flexDirection: 'row',
    paddingVertical: spacing.sm,
  },
  ledgerCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.xxs,
  },
  ledgerDividerVertical: {
    width: 1,
    backgroundColor: colors.border,
  },
  notStartedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bgSecondary,
  },
  toolsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  toolCard: {
    flex: 1,
    minWidth: 145,
    gap: spacing.xxs,
  },
  toolIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xxs,
  },
  timeline: {
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  emptyTimeline: {
    paddingVertical: spacing.md,
  },
  timelineRow: {
    paddingVertical: spacing.sm,
  },
  timelineBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  timelinePressed: {
    backgroundColor: colors.bgSecondary,
  },
  timelineContent: {
    gap: spacing.xs,
  },
  timelineMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
