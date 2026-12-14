import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { BarChart3, Bell, BellRing, MessageSquare, Plus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppSelector } from '../../../app/store';
import { AppCard, AppText, StatusPill } from '../../../components';
import { AdminAvailabilitySummaryCard } from '../../availability/components/AdminAvailabilitySummaryCard';
import { UpcomingMeetingsCard } from '../../meetings/components/UpcomingMeetingsCard';
import { useChatUnreadSummary } from '../../chat/hooks/useChatQueries';
import { formatUnreadBadge } from '../../chat/utils/chatHelpers';
import { PersonalProductivityCard } from '../../personal/components/PersonalProductivityCard';
import { VoiceNotesQuickCard } from '../../voiceNotes/components/VoiceNotesQuickCard';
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
import { colors, radius, spacing, touchTarget } from '../../../theme';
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
    const summary = dashData as Record<string, number> | undefined;
    return {
      totalEmployees: summary?.totalEmployees ?? employees.length,
      totalTasks: summary?.totalTasks ?? activeTasks.length,
      completed: summary?.completed ?? tasks.filter(t => t.status === 'APPROVED').length,
      inProgress: summary?.inProgress ?? tasks.filter(t => t.status === 'IN_PROGRESS').length,
      notStarted: summary?.notStarted ?? tasks.filter(t => t.status === 'NOT_STARTED').length,
      awaitingApproval: summary?.awaitingApproval ?? tasks.filter(t => t.status === 'SUBMITTED').length,
      overdue: summary?.overdue ?? tasks.filter(t => computeIsOverdue(t)).length,
    };
  }, [dashData, empData?.employees, taskData?.tasks]);

  const unreadAdminCount = notifData?.unreadCount ?? 0;
  const recentActivities = useMemo(
    () => ((activityData?.items ?? []) as Array<{ id: string; taskId?: string; taskTitle?: string; actorName?: string; summary?: string; timestampLabel?: string; status?: import('../../../types/domain').TaskStatus }>).slice(0, 5),
    [activityData?.items],
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(insets.top, spacing.md) + spacing.sm },
      ]}>
      {/* Editorial Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <AppText variant="caption" color="accentPrimary" numberOfLines={1}>
            CAD · Computer Application Division
          </AppText>
          <AppText
            variant="display"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}>
            {user?.fullName ?? 'Admin'}
          </AppText>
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
            <MessageSquare size={19} color={colors.textPrimary} strokeWidth={1.75} />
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
            <Bell size={20} color={colors.textPrimary} strokeWidth={1.75} />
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

      {/* Asymmetric Priority Attention Strip */}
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
          <AppText variant="display" tabularNums style={styles.attentionValue}>
            {metrics.awaitingApproval}
          </AppText>
          <AppText variant="caption" color="textSecondary">
            Awaiting approval
          </AppText>
        </AppCard>

        <AppCard
          variant="sand"
          onPress={() => navigation.navigate('Tasks', { initialFilter: 'OVERDUE' })}
          accessibilityLabel="View overdue tasks"
          style={styles.attentionSecondary}>
          <AppText variant="micro" color="error">
            Attention
          </AppText>
          <AppText variant="display" tabularNums style={styles.attentionValue}>
            {metrics.overdue}
          </AppText>
          <AppText variant="caption" color="textSecondary">
            Overdue tasks
          </AppText>
        </AppCard>
      </View>

      {/* Quick Action: Call Employee */}
      <AppCard
        variant="surface"
        onPress={() => navigation.navigate('CallEmployee')}
        accessibilityLabel="Call an Employee using Office Buzzer"
        style={styles.quickActionCard}>
        <View style={styles.quickActionRow}>
          <View style={styles.quickActionIcon}>
            <BellRing size={20} color={colors.accentPrimary} strokeWidth={1.75} />
          </View>
          <View style={styles.quickActionText}>
            <AppText variant="bodyMedium">Call Employee</AppText>
            <AppText variant="caption" color="textSecondary">
              Send an immediate office buzzer alert to an employee’s phone
            </AppText>
          </View>
        </View>
      </AppCard>

      {/* Live Team Availability Summary */}
      <AdminAvailabilitySummaryCard
        onPressViewAll={() => navigation.navigate('AdminAvailability')}
      />

      {/* Upcoming Meetings & Scheduling Shortcuts */}
      <UpcomingMeetingsCard
        role="ADMIN"
        meetings={meetingsData?.meetings ?? []}
        isLoading={meetingsLoading}
        timeZone={meetingsData?.meta?.timeZone}
        onPressCalendar={() => navigation.navigate('MeetingCalendar')}
        onPressSchedule={() => navigation.navigate('ScheduleMeeting')}
        onPressMeeting={meetingId =>
          navigation.navigate('MeetingDetails', { meetingId })
        }
      />

      {/* Voice Notes Quick Entry */}
      <VoiceNotesQuickCard
        savedCount={voiceNotesData?.meta?.total ?? 0}
        pendingLocalCount={pendingVoiceDraftsCount}
        onPressRecord={() => navigation.navigate('VoiceRecorder')}
        onPressLibrary={() => navigation.navigate('VoiceNotesLibrary')}
      />

      {/* Operational Ledger */}
      <View style={styles.sectionHeader}>
        <AppText variant="h2">Organization Team Ledger</AppText>
        <AppText variant="caption" color="textSecondary">
          Assigned work snapshot
        </AppText>
      </View>

      <View style={styles.ledgerContainer}>
        <View style={styles.ledgerRow}>
          <Pressable
            style={styles.ledgerCell}
            onPress={() => navigation.navigate('Employees')}>
            <AppText variant="h1" tabularNums>
              {metrics.totalEmployees}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Employees
            </AppText>
          </Pressable>
          <View style={styles.ledgerDividerVertical} />
          <Pressable
            style={styles.ledgerCell}
            onPress={() => navigation.navigate('Tasks', { initialFilter: 'ALL' })}>
            <AppText variant="h1" tabularNums>
              {metrics.totalTasks}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Assigned
            </AppText>
          </Pressable>
          <View style={styles.ledgerDividerVertical} />
          <Pressable
            style={styles.ledgerCell}
            onPress={() =>
              navigation.navigate('Tasks', { initialFilter: 'APPROVED' })
            }>
            <AppText variant="h1" color="success" tabularNums>
              {metrics.completed}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Completed
            </AppText>
          </Pressable>
        </View>

        <View style={styles.ledgerDividerHorizontal} />

        <View style={styles.ledgerRow}>
          <Pressable
            style={styles.ledgerCell}
            onPress={() =>
              navigation.navigate('Tasks', { initialFilter: 'IN_PROGRESS' })
            }>
            <AppText variant="h1" color="accentPrimary" tabularNums>
              {metrics.inProgress}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              In Progress
            </AppText>
          </Pressable>
          <View style={styles.ledgerDividerVertical} />
          <Pressable
            style={styles.ledgerCell}
            onPress={() =>
              navigation.navigate('Tasks', { initialFilter: 'NOT_STARTED' })
            }>
            <AppText variant="h1" color="neutral" tabularNums>
              {metrics.notStarted}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Not Started
            </AppText>
          </Pressable>
          <View style={styles.ledgerDividerVertical} />
          <View style={styles.ledgerCell} />
        </View>
      </View>

      {/* Personal Productivity Summary (Strictly separate from Organization Tasks) */}
      <PersonalProductivityCard
        onOpenOverview={() => navigation.navigate('PersonalProductivity')}
        onQuickAdd={() => navigation.navigate('PersonalTaskForm')}
      />

      {/* Admin Organization Analytics Entry (Organization Work Only) */}
      <AppCard
        variant="sand"
        onPress={() => navigation.navigate('AdminOrgAnalytics')}
        accessibilityLabel="Open Organization Analytics and Monthly Reports"
        style={styles.quickActionCard}>
        <View style={styles.quickActionRow}>
          <View style={styles.quickActionIcon}>
            <BarChart3 size={20} color={colors.accentPrimary} strokeWidth={1.75} />
          </View>
          <View style={styles.quickActionText}>
            <AppText variant="bodyMedium">Organization Analytics & Reports</AppText>
            <AppText variant="caption" color="textSecondary">
              Trends, workload, employee performance & monthly org reports
            </AppText>
          </View>
        </View>
      </AppCard>

      {/* Recent Activities Timeline */}
      <View style={styles.sectionHeader}>
        <AppText variant="h2">Recent Activity</AppText>
        <Pressable onPress={() => navigation.navigate('Activity')}>
          <AppText variant="caption" color="accentPrimary">
            See all
          </AppText>
        </Pressable>
      </View>

      <View style={styles.timeline}>
        {recentActivities.map((item, idx) => (
          <Pressable
            key={item.id}
            onPress={() => {
              if (item.taskId) {
                navigation.navigate('AdminTaskDetails', { taskId: item.taskId });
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
        ))}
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
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    marginRight: spacing.sm,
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
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatUnreadText: {
    color: colors.surface,
    fontSize: 10,
    fontWeight: '700',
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
    marginBottom: spacing.xl,
  },
  attentionPrimary: {
    flex: 1.2,
  },
  attentionSecondary: {
    flex: 1,
  },
  attentionValue: {
    marginTop: spacing.xs,
    marginBottom: 2,
  },
  quickActionCard: {
    marginBottom: spacing.lg,
  },
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  quickActionIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  quickActionText: {
    flex: 1,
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
    marginBottom: spacing.xl,
  },
  ledgerRow: {
    flexDirection: 'row',
    paddingVertical: spacing.md,
  },
  ledgerCell: {
    flex: 1,
    paddingHorizontal: spacing.xs,
  },
  ledgerDividerVertical: {
    width: 1,
    backgroundColor: colors.border,
  },
  ledgerDividerHorizontal: {
    height: 1,
    backgroundColor: colors.border,
  },
  timeline: {
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  timelineRow: {
    paddingVertical: spacing.md,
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
