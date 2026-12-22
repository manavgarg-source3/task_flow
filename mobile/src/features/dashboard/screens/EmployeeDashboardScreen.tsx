import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  AlertCircle,
  BarChart3,
  BellOff,
  BellRing,
  CheckSquare,
  ChevronRight,
  ListChecks,
  MessageSquare,
  Mic,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppSelector } from '../../../app/store';
import {
  AppCard,
  AppText,
  Avatar,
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
import { recoverInterruptedDrafts } from '../../voiceNotes/engine/VoiceAudioEngine';
import { useNotificationPermissionStatus } from '../../../services/useNotificationPermission';
import {
  colors,
  fontFamilies,
  radius,
  spacing,
  touchTarget,
} from '../../../theme';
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
  const { permissionDenied, requestOrOpenSettings } =
    useNotificationPermissionStatus();

  const activePendingBuzzer = useMemo(
    () =>
      (pendingBuzzerData?.buzzerCalls ?? []).find(
        c =>
          c.status === 'PENDING' && new Date(c.expiresAt).getTime() > Date.now(),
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
  const voiceCount = voiceNotesData?.meta?.total ?? 0;
  const todayPreview = todayTasks.slice(0, 3);
  const upcomingPreview = upcomingTasks.slice(0, 3);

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
          <Avatar name={employeeName} size={40} tone="sand" />
          <View style={styles.headerText}>
            <AppText variant="micro" color="accentPrimary" numberOfLines={1}>
              CAD · Computer Application Division
            </AppText>
            <AppText variant="h1" numberOfLines={1}>
              Hello, {employeeName.split(' ')[0]}
            </AppText>
          </View>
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
      </View>

      {/* 2. Urgent Banners */}
      {activePendingBuzzer ? (
        <AppCard
          variant="sand"
          onPress={() =>
            navigation.navigate('BuzzerCall', {
              buzzerId: activePendingBuzzer.id,
            })
          }
          accessibilityLabel="Open pending office buzzer call"
          style={styles.buzzerBanner}>
          <View style={styles.attentionLeft}>
            <BellRing
              size={18}
              color={colors.accentPrimary}
              strokeWidth={1.75}
            />
            <View style={styles.attentionText}>
              <AppText variant="bodyMedium">Your manager is calling you</AppText>
              <AppText variant="caption" color="textSecondary" numberOfLines={2}>
                {activePendingBuzzer.sender.fullName} · Tap to respond “I’m Coming”
              </AppText>
            </View>
          </View>
          <ChevronRight
            size={18}
            color={colors.textSecondary}
            strokeWidth={1.75}
          />
        </AppCard>
      ) : null}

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
              <AppText variant="caption" color="textSecondary" numberOfLines={2}>
                Tap to allow alerts for buzzer calls and meeting invites.
              </AppText>
            </View>
          </View>
          <ChevronRight
            size={18}
            color={colors.textSecondary}
            strokeWidth={1.75}
          />
        </AppCard>
      ) : null}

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
              <AppText variant="caption" color="textSecondary" numberOfLines={2}>
                {metrics.rejected} revision requested · {metrics.overdue} overdue
              </AppText>
            </View>
          </View>
          <ChevronRight
            size={18}
            color={colors.textSecondary}
            strokeWidth={1.75}
          />
        </AppCard>
      ) : null}

      {/* 3. Summary Strip & Quick Shortcuts */}
      <View style={styles.summaryStrip}>
        <Pressable
          style={styles.summaryItem}
          onPress={() => navigation.navigate('MyTasks', { initialFilter: 'ALL' })}>
          <AppText variant="h2" tabularNums>
            {metrics.total}
          </AppText>
          <AppText variant="micro" color="textSecondary" numberOfLines={1}>
            Total
          </AppText>
        </Pressable>
        <View style={styles.summaryDivider} />
        <Pressable
          style={styles.summaryItem}
          onPress={() =>
            navigation.navigate('MyTasks', { initialFilter: 'TODAY' })
          }>
          <AppText variant="h2" color="accentPrimary" tabularNums>
            {metrics.inProgress}
          </AppText>
          <AppText variant="micro" color="textSecondary" numberOfLines={1}>
            Active
          </AppText>
        </Pressable>
        <View style={styles.summaryDivider} />
        <Pressable
          style={styles.summaryItem}
          onPress={() =>
            navigation.navigate('MyTasks', { initialFilter: 'PREVIOUS' })
          }>
          <AppText variant="h2" color="accentSage" tabularNums>
            {metrics.awaitingApproval}
          </AppText>
          <AppText variant="micro" color="textSecondary" numberOfLines={1}>
            Submitted
          </AppText>
        </Pressable>
        <View style={styles.summaryDivider} />
        <Pressable
          style={styles.summaryItem}
          onPress={() =>
            navigation.navigate('MyTasks', { initialFilter: 'PREVIOUS' })
          }>
          <AppText variant="h2" color="success" tabularNums>
            {metrics.completed}
          </AppText>
          <AppText variant="micro" color="textSecondary" numberOfLines={1}>
            Done
          </AppText>
        </Pressable>
      </View>

      <View style={styles.quickActionsBar}>
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('MyDay')}
          style={({ pressed }) => [
            styles.quickActionPill,
            styles.quickActionPrimary,
            pressed && styles.quickActionPrimaryPressed,
          ]}>
          <CheckSquare size={15} color={colors.surface} strokeWidth={2} />
          <AppText variant="caption" color="surface" numberOfLines={1}>
            My Day Checklist
          </AppText>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() =>
            navigation.navigate('MyTasks', { initialFilter: 'TODAY' })
          }
          style={({ pressed }) => [
            styles.quickActionPill,
            pressed && styles.quickActionPillPressed,
          ]}>
          <ListChecks
            size={15}
            color={colors.accentPrimary}
            strokeWidth={1.75}
          />
          <AppText variant="caption" color="textPrimary" numberOfLines={1}>
            Today’s Org Tasks
          </AppText>
        </Pressable>
      </View>

      {/* 4. Availability */}
      <EmployeeAvailabilityCard
        onOpenHistory={() => navigation.navigate('EmployeeBreakHistory')}
      />

      {/* 5. Upcoming Meetings */}
      <UpcomingMeetingsCard
        role="EMPLOYEE"
        meetings={meetingsData?.meetings ?? []}
        isLoading={meetingsLoading}
        timeZone={meetingsData?.meta?.timeZone}
        onPressCalendar={() => navigation.navigate('MeetingCalendar')}
        onPressHub={() => navigation.navigate('EmployeeMeetings')}
        onPressMeeting={meetingId =>
          navigation.navigate('MeetingDetails', { meetingId })
        }
      />

      {/* 6. Today's Organization Tasks Preview */}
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

      {todayPreview.length === 0 ? (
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
          {todayPreview.map(task => (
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

      {/* 7. Upcoming Deadlines */}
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
        {upcomingPreview.length === 0 ? (
          <AppText
            variant="caption"
            color="textSecondary"
            style={styles.emptyUpcoming}>
            No upcoming deadlines scheduled.
          </AppText>
        ) : (
          upcomingPreview.map(task => (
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
                <AppText variant="caption" color="textSecondary" numberOfLines={1}>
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

      {/* 8. Compact Tools Row: Voice Notes & My Org Performance */}
      <View style={[styles.sectionHeader, styles.toolsHeader]}>
        <AppText variant="h2">Tools & Performance</AppText>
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
          onPress={() => navigation.navigate('EmployeeOrgAnalytics')}
          accessibilityLabel="Open My Organization Performance Analytics"
          style={styles.toolCard}>
          <View style={styles.toolIcon}>
            <BarChart3
              size={18}
              color={colors.accentPrimary}
              strokeWidth={1.75}
            />
          </View>
          <AppText variant="bodyMedium" numberOfLines={1}>
            My Performance
          </AppText>
          <AppText variant="micro" color="textSecondary" numberOfLines={2}>
            On-time & approval trends
          </AppText>
        </AppCard>
      </View>

      {/* 9. Private Personal Productivity */}
      <PersonalProductivityCard
        onOpenOverview={() => navigation.navigate('PersonalProductivity')}
        onQuickAdd={() => navigation.navigate('PersonalTaskForm')}
        onOpenMyDay={() => navigation.navigate('MyDay')}
      />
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
    paddingHorizontal: spacing.xxs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatUnreadText: {
    color: colors.surface,
    fontSize: 11,
    fontFamily: fontFamilies.bold,
  },
  attentionBanner: {
    borderColor: colors.statusRejectedBorder,
    backgroundColor: colors.statusRejectedBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  buzzerBanner: {
    borderColor: colors.accentPrimary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  permissionBanner: {
    borderColor: colors.warning,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  attentionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: spacing.xs,
  },
  attentionText: {
    flex: 1,
    minWidth: 0,
    marginLeft: spacing.sm,
  },
  summaryStrip: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  summaryItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.xxs,
  },
  summaryDivider: {
    width: 1,
    backgroundColor: colors.border,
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
  toolsHeader: {
    marginTop: spacing.lg,
  },
  taskStack: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  upcomingList: {
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  emptyUpcoming: {
    paddingVertical: spacing.md,
  },
  upcomingRow: {
    paddingVertical: spacing.sm,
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
    minWidth: 0,
    marginRight: spacing.sm,
  },
  upcomingBadges: {
    alignItems: 'flex-end',
    gap: spacing.xxs,
    flexShrink: 0,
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
});
