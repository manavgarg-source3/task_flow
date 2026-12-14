import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { AlertCircle, BarChart3, BellOff, BellRing, ChevronRight, MessageSquare } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppSelector } from '../../../app/store';
import {
  AppCard,
  AppText,
  EmptyState,
  PriorityPill,
  StatusPill,
  TaskCard,
} from '../../../components';
import {
  useEmployeeMeetings,
  useEmployeeTasks,
  useReceivedBuzzerCalls,
  useVoiceNotes,
} from '../../../services/hooks';
import { EmployeeAvailabilityCard } from '../../availability/components/EmployeeAvailabilityCard';
import { UpcomingMeetingsCard } from '../../meetings/components/UpcomingMeetingsCard';
import { useChatUnreadSummary } from '../../chat/hooks/useChatQueries';
import { formatUnreadBadge } from '../../chat/utils/chatHelpers';
import { PersonalProductivityCard } from '../../personal/components/PersonalProductivityCard';
import { VoiceNotesQuickCard } from '../../voiceNotes/components/VoiceNotesQuickCard';
import { recoverInterruptedDrafts } from '../../voiceNotes/engine/VoiceAudioEngine';
import { useNotificationPermissionStatus } from '../../../services/useNotificationPermission';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import {
  computeIsOverdue,
  formatShortDateTime,
  toTaskSummary,
} from '../../../utils/taskLifecycle';

export const EmployeeDashboardScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const user = useAppSelector(state => state.auth.user);
  const { data: taskData } = useEmployeeTasks({ limit: 100 });
  const { data: meetingsData, isLoading: meetingsLoading } = useEmployeeMeetings({
    view: 'upcoming',
    limit: 5,
  });
  const { data: pendingBuzzerData } = useReceivedBuzzerCalls({
    page: 1,
    limit: 5,
    status: 'PENDING',
  });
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
  const { permissionDenied, requestOrOpenSettings } = useNotificationPermissionStatus();

  const activePendingBuzzer = useMemo(
    () =>
      (pendingBuzzerData?.buzzerCalls ?? []).find(
        c => c.status === 'PENDING' && new Date(c.expiresAt).getTime() > Date.now(),
      ),
    [pendingBuzzerData?.buzzerCalls],
  );

  const employeeName = user?.fullName ?? 'Team Member';
  const myTasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);

  const metrics = useMemo(() => {
    return {
      total: myTasks.filter(t => t.status !== 'CANCELLED').length,
      completed: myTasks.filter(t => t.status === 'APPROVED').length,
      inProgress: myTasks.filter(t => t.status === 'IN_PROGRESS').length,
      awaitingApproval: myTasks.filter(t => t.status === 'SUBMITTED').length,
      overdue: myTasks.filter(t => computeIsOverdue(t)).length,
      rejected: myTasks.filter(t => t.status === 'REJECTED').length,
    };
  }, [myTasks]);

  const todayTasks = useMemo(() => {
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    return myTasks
      .filter(
        t =>
          (t.status === 'NOT_STARTED' ||
            t.status === 'IN_PROGRESS' ||
            t.status === 'REJECTED') &&
          new Date(t.deadlineIso).getTime() <= endOfToday.getTime(),
      )
      .map(t => toTaskSummary(t, employeeName));
  }, [myTasks, employeeName]);

  const upcomingTasks = useMemo(() => {
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    return myTasks.filter(
      t =>
        (t.status === 'NOT_STARTED' ||
          t.status === 'IN_PROGRESS' ||
          t.status === 'REJECTED') &&
        new Date(t.deadlineIso).getTime() > endOfToday.getTime(),
    );
  }, [myTasks]);

  const hasAttention = metrics.rejected > 0 || metrics.overdue > 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(insets.top, spacing.md) + spacing.sm },
      ]}>
      {/* Warm Greeting Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <AppText variant="caption" color="accentPrimary" numberOfLines={1}>
            CAD · Computer Application Division
          </AppText>
          <AppText variant="display" numberOfLines={1}>
            Hello, {employeeName.split(' ')[0]}
          </AppText>
        </View>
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
      </View>

      {/* Active Office Buzzer Shortcut */}
      {activePendingBuzzer ? (
        <AppCard
          variant="sand"
          onPress={() =>
            navigation.navigate('BuzzerCall', { buzzerId: activePendingBuzzer.id })
          }
          accessibilityLabel="Open pending office buzzer call"
          style={styles.buzzerBanner}>
          <View style={styles.attentionLeft}>
            <BellRing size={18} color={colors.accentPrimary} strokeWidth={1.75} />
            <View style={styles.attentionText}>
              <AppText variant="bodyMedium">Your manager is calling you</AppText>
              <AppText variant="caption" color="textSecondary">
                {activePendingBuzzer.sender.fullName} · Tap to respond “I’m Coming”
              </AppText>
            </View>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} strokeWidth={1.75} />
        </AppCard>
      ) : null}

      {/* Permission Disabled Explanation */}
      {permissionDenied ? (
        <AppCard
          variant="surface"
          onPress={requestOrOpenSettings}
          accessibilityLabel="Enable notification permission"
          style={styles.permissionBanner}>
          <View style={styles.attentionLeft}>
            <BellOff size={18} color={colors.warning} strokeWidth={1.75} />
            <View style={styles.attentionText}>
              <AppText variant="bodyMedium">Notifications disabled</AppText>
              <AppText variant="caption" color="textSecondary">
                Tap to allow alerts so office buzzer calls reach you in the background.
              </AppText>
            </View>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} strokeWidth={1.75} />
        </AppCard>
      ) : null}

      {/* Conditional Action Required Banner */}
      {hasAttention ? (
        <AppCard
          variant="surface"
          onPress={() =>
            metrics.rejected > 0
              ? navigation.navigate('RejectedTasks')
              : navigation.navigate('MyTasks', { initialFilter: 'OVERDUE' })
          }
          accessibilityLabel="View action required tasks"
          style={styles.attentionBanner}>
          <View style={styles.attentionLeft}>
            <AlertCircle size={18} color={colors.error} strokeWidth={1.75} />
            <View style={styles.attentionText}>
              <AppText variant="bodyMedium">Action required</AppText>
              <AppText variant="caption" color="textSecondary">
                {metrics.rejected} revision requested · {metrics.overdue} overdue
              </AppText>
            </View>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} strokeWidth={1.75} />
        </AppCard>
      ) : null}

      {/* Compact Personal Summary Strip */}
      <View style={styles.summaryStrip}>
        <Pressable
          style={styles.summaryItem}
          onPress={() => navigation.navigate('MyTasks', { initialFilter: 'ALL' })}>
          <AppText variant="h2" tabularNums>
            {metrics.total}
          </AppText>
          <AppText variant="micro" color="textSecondary">
            Total
          </AppText>
        </Pressable>
        <Pressable
          style={styles.summaryItem}
          onPress={() => navigation.navigate('MyTasks', { initialFilter: 'TODAY' })}>
          <AppText variant="h2" color="accentPrimary" tabularNums>
            {metrics.inProgress}
          </AppText>
          <AppText variant="micro" color="textSecondary">
            Active
          </AppText>
        </Pressable>
        <Pressable
          style={styles.summaryItem}
          onPress={() =>
            navigation.navigate('MyTasks', { initialFilter: 'PREVIOUS' })
          }>
          <AppText variant="h2" color="accentSage" tabularNums>
            {metrics.awaitingApproval}
          </AppText>
          <AppText variant="micro" color="textSecondary">
            Submitted
          </AppText>
        </Pressable>
        <Pressable
          style={styles.summaryItem}
          onPress={() =>
            navigation.navigate('MyTasks', { initialFilter: 'PREVIOUS' })
          }>
          <AppText variant="h2" color="success" tabularNums>
            {metrics.completed}
          </AppText>
          <AppText variant="micro" color="textSecondary">
            Done
          </AppText>
        </Pressable>
      </View>

      {/* Employee Work Availability & Break Control */}
      <EmployeeAvailabilityCard
        onOpenHistory={() => navigation.navigate('EmployeeBreakHistory')}
      />

      {/* Upcoming Meetings & Calendar */}
      <UpcomingMeetingsCard
        role="EMPLOYEE"
        meetings={meetingsData?.meetings ?? []}
        isLoading={meetingsLoading}
        timeZone={meetingsData?.meta?.timeZone}
        onPressCalendar={() => navigation.navigate('MeetingCalendar')}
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

      {/* Personal Productivity Summary (Strictly separate from Organization Tasks) */}
      <PersonalProductivityCard
        onOpenOverview={() => navigation.navigate('PersonalProductivity')}
        onQuickAdd={() => navigation.navigate('PersonalTaskForm')}
      />

      {/* Employee Organization Performance Entry (Separate Domain) */}
      <AppCard
        variant="sand"
        onPress={() => navigation.navigate('EmployeeOrgAnalytics')}
        accessibilityLabel="Open My Organization Performance Analytics"
        style={styles.permissionBanner}>
        <View style={styles.attentionLeft}>
          <BarChart3 size={18} color={colors.accentPrimary} strokeWidth={1.75} />
          <View style={styles.attentionText}>
            <AppText variant="bodyMedium">My Organization Performance</AppText>
            <AppText variant="caption" color="textSecondary">
              Assigned tasks, on-time submissions & approval trends
            </AppText>
          </View>
        </View>
        <ChevronRight size={18} color={colors.textSecondary} strokeWidth={1.75} />
      </AppCard>

      {/* Today's Tasks */}
      <View style={styles.sectionHeader}>
        <AppText variant="h2">Today’s Organization Tasks</AppText>
        <Pressable
          onPress={() =>
            navigation.navigate('MyTasks', { initialFilter: 'TODAY' })
          }>
          <AppText variant="caption" color="accentPrimary">
            {todayTasks.length} due · See all
          </AppText>
        </Pressable>
      </View>

      {todayTasks.length === 0 ? (
        <EmptyState
          title="No tasks due today"
          description="Enjoy the breathing room or check Upcoming Deadlines."
          actionLabel="View All Tasks"
          onAction={() =>
            navigation.navigate('MyTasks', { initialFilter: 'ALL' })
          }
        />
      ) : (
        <View style={styles.taskStack}>
          {todayTasks.map(task => (
            <TaskCard
              key={task.id}
              task={task}
              showAssignee={false}
              onPress={taskId =>
                navigation.navigate('EmployeeTaskDetails', { taskId })
              }
            />
          ))}
        </View>
      )}

      {/* Upcoming Deadlines */}
      <View style={styles.sectionHeader}>
        <AppText variant="h2">Upcoming Deadlines</AppText>
        <Pressable
          onPress={() =>
            navigation.navigate('MyTasks', { initialFilter: 'UPCOMING' })
          }>
          <AppText variant="caption" color="accentPrimary">
            See all
          </AppText>
        </Pressable>
      </View>

      <View style={styles.upcomingList}>
        {upcomingTasks.length === 0 ? (
          <AppText variant="caption" color="textSecondary" style={styles.emptyUpcoming}>
            No upcoming deadlines scheduled.
          </AppText>
        ) : (
          upcomingTasks.map(task => (
            <Pressable
              key={task.id}
              onPress={() =>
                navigation.navigate('EmployeeTaskDetails', { taskId: task.id })
              }
              style={({ pressed }) => [
                styles.upcomingRow,
                pressed && styles.upcomingPressed,
              ]}>
              <View style={styles.upcomingMain}>
                <AppText variant="bodyMedium" numberOfLines={1}>
                  {task.title}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Due {formatShortDateTime(task.deadlineIso)}
                </AppText>
              </View>
              <View style={styles.upcomingBadges}>
                <PriorityPill priority={task.priority} />
                <StatusPill status={task.status} />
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
    marginRight: spacing.sm,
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
  attentionBanner: {
    borderColor: colors.statusRejectedBorder,
    backgroundColor: colors.statusRejectedBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  buzzerBanner: {
    borderColor: colors.accentPrimary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  permissionBanner: {
    borderColor: colors.warning,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  attentionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  attentionText: {
    marginLeft: spacing.sm,
  },
  summaryStrip: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    marginBottom: spacing.xl,
  },
  summaryItem: {
    flex: 1,
    alignItems: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: spacing.sm,
  },
  taskStack: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  upcomingList: {
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  emptyUpcoming: {
    paddingVertical: spacing.md,
  },
  upcomingRow: {
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  upcomingPressed: {
    backgroundColor: colors.bgSecondary,
  },
  upcomingMain: {
    flex: 1,
    marginRight: spacing.sm,
  },
  upcomingBadges: {
    alignItems: 'flex-end',
    gap: spacing.xxs,
  },
});
