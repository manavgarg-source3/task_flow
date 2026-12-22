import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BarChart3, CheckSquare, FileText, FolderCog, Plus, Repeat } from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../components';
import {
  usePersonalOccurrences,
  usePersonalSummary,
  usePersonalTasks,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { getOccurrenceStatusStyle } from '../utils/personalRecurrenceUi';
import {
  formatDurationLabel,
  formatPersonalDateTime,
  getPersonalPriorityStyle,
  getPersonalStatusStyle,
} from '../utils/personalTaskUi';

export const PersonalProductivityScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const user = useAppSelector(state => state.auth.user);

  const {
    data: summary,
    isLoading: summaryLoading,
    error: summaryError,
    refetch: refetchSummary,
  } = usePersonalSummary();

  const {
    data: todayData,
    isLoading: todayLoading,
    refetch: refetchToday,
  } = usePersonalTasks({ view: 'today', limit: 5, sortBy: 'dueAt', sortOrder: 'asc' });

  const { data: upcomingData, refetch: refetchUpcoming } = usePersonalTasks({
    view: 'upcoming',
    limit: 5,
    sortBy: 'dueAt',
    sortOrder: 'asc',
  });

  const { data: todayOccData } = usePersonalOccurrences({
    view: 'today',
    limit: 5,
  });
  const { data: missedOccData } = usePersonalOccurrences({
    view: 'missed',
    limit: 5,
  });
  const { data: upcomingOccData } = usePersonalOccurrences({
    view: 'upcoming',
    limit: 5,
  });

  const firstName = useMemo(
    () => (user?.fullName ?? 'There').split(' ')[0],
    [user?.fullName],
  );

  const todayTasks = todayData?.tasks ?? [];
  const upcomingTasks = upcomingData?.tasks ?? [];
  const todayOccurrences = todayOccData?.occurrences ?? [];
  const missedOccurrences = missedOccData?.occurrences ?? [];
  const upcomingOccurrences = upcomingOccData?.occurrences ?? [];

  return (
    <View style={styles.root}>
      <AppHeader
        title="My Productivity"
        subtitle="Private personal tasks"
        onBack={() => navigation.goBack()}
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Manage personal categories"
            onPress={() => navigation.navigate('PersonalCategories')}
            style={styles.iconBtn}>
            <FolderCog size={18} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.greetingBlock}>
          <AppText variant="micro" color="accentSage">
            Private Workspace · Only Visible To You
          </AppText>
          <AppText variant="display" style={styles.greetingTitle}>
            Hi {firstName}, your personal focus
          </AppText>
          <AppText variant="caption" color="textSecondary">
            Independent from organization-assigned tasks and Admin reporting.
          </AppText>
        </View>

        <AppButton
          label="My Day Checklist"
          variant="secondary"
          leftIcon={
            <CheckSquare size={16} color={colors.accentSage} strokeWidth={1.85} />
          }
          onPress={() => navigation.navigate('MyDay')}
        />

        <View style={styles.actionRow}>
          <AppButton
            label="Quick Add Task"
            leftIcon={<Plus size={16} color={colors.surface} strokeWidth={2} />}
            onPress={() => navigation.navigate('PersonalTaskForm')}
            style={styles.actionHalf}
          />
          <AppButton
            label="All Personal Tasks"
            variant="secondary"
            onPress={() =>
              navigation.navigate('PersonalTaskList', { initialView: 'all' })
            }
            style={styles.actionHalf}
          />
        </View>

        <View style={styles.actionRow}>
          <AppButton
            label="Analytics & Charts"
            variant="secondary"
            leftIcon={<BarChart3 size={15} color={colors.accentPrimary} strokeWidth={1.75} />}
            onPress={() => navigation.navigate('PersonalAnalytics')}
            style={styles.actionHalf}
          />
          <AppButton
            label="Monthly Report"
            variant="secondary"
            leftIcon={<FileText size={15} color={colors.accentSage} strokeWidth={1.75} />}
            onPress={() => navigation.navigate('PersonalMonthlyReport')}
            style={styles.actionHalf}
          />
        </View>

        {summaryLoading ? (
          <LoadingState rows={2} />
        ) : summaryError ? (
          <ErrorState
            title="Could not load personal summary"
            message="Please check your connection and retry."
            onRetry={() => {
              refetchSummary();
              refetchToday();
              refetchUpcoming();
            }}
          />
        ) : (
          <View style={styles.statsGrid}>
            <Pressable
              style={styles.statCard}
              onPress={() =>
                navigation.navigate('PersonalTaskList', { initialView: 'today' })
              }>
              <AppText variant="h1" tabularNums>
                {summary?.today ?? 0}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Today
              </AppText>
            </Pressable>
            <Pressable
              style={styles.statCard}
              onPress={() =>
                navigation.navigate('PersonalTaskList', { initialView: 'all' })
              }>
              <AppText variant="h1" color="neutral" tabularNums>
                {summary?.notStarted ?? 0}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Not Started
              </AppText>
            </Pressable>
            <Pressable
              style={styles.statCard}
              onPress={() =>
                navigation.navigate('PersonalTaskList', {
                  initialView: 'in_progress',
                })
              }>
              <AppText variant="h1" color="accentPrimary" tabularNums>
                {summary?.inProgress ?? 0}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                In Progress
              </AppText>
            </Pressable>
            <Pressable
              style={styles.statCard}
              onPress={() =>
                navigation.navigate('PersonalTaskList', {
                  initialView: 'completed',
                })
              }>
              <AppText variant="h1" color="success" tabularNums>
                {summary?.completed ?? 0}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Completed
              </AppText>
            </Pressable>
            <Pressable
              style={styles.statCard}
              onPress={() =>
                navigation.navigate('PersonalTaskList', {
                  initialView: 'overdue',
                })
              }>
              <AppText variant="h1" color="error" tabularNums>
                {summary?.overdue ?? 0}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Overdue
              </AppText>
            </Pressable>
          </View>
        )}

        <View style={styles.sectionHeader}>
          <AppText variant="h2">Today’s Personal Tasks</AppText>
          <Pressable
            onPress={() =>
              navigation.navigate('PersonalTaskList', { initialView: 'today' })
            }>
            <AppText variant="caption" color="accentPrimary">
              See all
            </AppText>
          </Pressable>
        </View>

        {todayLoading ? (
          <LoadingState rows={2} />
        ) : todayTasks.length === 0 ? (
          <EmptyState
            title="Nothing due today"
            description="Add a personal learning goal, workout, or planning task."
            actionLabel="Add Personal Task"
            onAction={() => navigation.navigate('PersonalTaskForm')}
          />
        ) : (
          <View style={styles.taskStack}>
            {todayTasks.map(item => {
              const statusStyle = getPersonalStatusStyle(item.status);
              const priStyle = getPersonalPriorityStyle(item.priority);
              return (
                <AppCard
                  key={item.id}
                  variant="surface"
                  onPress={() =>
                    navigation.navigate('PersonalTaskDetails', { taskId: item.id })
                  }>
                  <View style={styles.cardTop}>
                    <AppText variant="bodyMedium" style={styles.cardTitle}>
                      {item.title}
                    </AppText>
                    <View
                      style={[
                        styles.pill,
                        { backgroundColor: priStyle.bg },
                      ]}>
                      <AppText variant="micro" style={{ color: priStyle.color }}>
                        {priStyle.label}
                      </AppText>
                    </View>
                  </View>
                  <View style={styles.cardMeta}>
                    <AppText variant="micro" color="textSecondary">
                      {item.category?.name ?? 'Uncategorized'} ·{' '}
                      {formatPersonalDateTime(item.dueAt)}
                      {item.estimatedDurationMinutes
                        ? ` · ${formatDurationLabel(item.estimatedDurationMinutes)}`
                        : ''}
                    </AppText>
                    <AppText variant="micro" style={{ color: statusStyle.text }}>
                      {statusStyle.label}
                    </AppText>
                  </View>
                </AppCard>
              );
            })}
          </View>
        )}

        <View style={styles.sectionHeader}>
          <AppText variant="h2">Upcoming Personal Tasks</AppText>
          <Pressable
            onPress={() =>
              navigation.navigate('PersonalTaskList', { initialView: 'upcoming' })
            }>
            <AppText variant="caption" color="accentPrimary">
              See all
            </AppText>
          </Pressable>
        </View>

        {upcomingTasks.length === 0 ? (
          <AppCard variant="sand">
            <AppText variant="caption" color="textSecondary">
              No upcoming scheduled personal tasks yet.
            </AppText>
          </AppCard>
        ) : (
          <View style={styles.taskStack}>
            {upcomingTasks.map(item => (
              <AppCard
                key={item.id}
                variant="surface"
                onPress={() =>
                  navigation.navigate('PersonalTaskDetails', { taskId: item.id })
                }>
                <AppText variant="bodyMedium">{item.title}</AppText>
                <AppText variant="micro" color="textSecondary" style={styles.upcomingMeta}>
                  {item.category?.name ?? 'Uncategorized'} · Due{' '}
                  {formatPersonalDateTime(item.dueAt)}
                </AppText>
              </AppCard>
            ))}
          </View>
        )}

        {todayOccurrences.length > 0 ? (
          <>
            <View style={styles.sectionHeader}>
              <AppText variant="h2">Today’s Recurring Schedule</AppText>
            </View>
            <View style={styles.taskStack}>
              {todayOccurrences.map(occ => (
                <AppCard
                  key={occ.id}
                  variant="surface"
                  onPress={() =>
                    navigation.navigate('PersonalOccurrenceDetails', {
                      occurrenceId: occ.id,
                    })
                  }>
                  <View style={styles.cardTop}>
                    <AppText variant="bodyMedium" style={styles.cardTitle}>
                      {occ.title}
                    </AppText>
                    <Repeat size={14} color={colors.accentSage} strokeWidth={1.75} />
                  </View>
                  <AppText variant="micro" color="textSecondary" style={styles.upcomingMeta}>
                    {formatPersonalDateTime(occ.scheduledFor)} ·{' '}
                    {occ.reminders.length} reminder{occ.reminders.length === 1 ? '' : 's'}
                  </AppText>
                </AppCard>
              ))}
            </View>
          </>
        ) : null}

        {missedOccurrences.length > 0 ? (
          <>
            <View style={styles.sectionHeader}>
              <AppText variant="h2" color="error">
                Missed Occurrences ({summary?.missedOccurrences ?? missedOccurrences.length})
              </AppText>
            </View>
            <View style={styles.taskStack}>
              {missedOccurrences.map(occ => {
                const st = getOccurrenceStatusStyle(occ.status, occ.isMissed);
                return (
                  <AppCard
                    key={occ.id}
                    variant="sand"
                    onPress={() =>
                      navigation.navigate('PersonalOccurrenceDetails', {
                        occurrenceId: occ.id,
                      })
                    }>
                    <View style={styles.cardTop}>
                      <AppText variant="bodyMedium" style={styles.cardTitle}>
                        {occ.title}
                      </AppText>
                      <AppText variant="micro" style={{ color: st.text }}>
                        {st.label}
                      </AppText>
                    </View>
                    <AppText variant="micro" color="textSecondary" style={styles.upcomingMeta}>
                      Scheduled {formatPersonalDateTime(occ.scheduledFor)}
                    </AppText>
                  </AppCard>
                );
              })}
            </View>
          </>
        ) : null}

        {upcomingOccurrences.length > 0 ? (
          <>
            <View style={styles.sectionHeader}>
              <AppText variant="h2">Upcoming Recurring & Scheduled</AppText>
            </View>
            <View style={styles.taskStack}>
              {upcomingOccurrences.map(occ => (
                <AppCard
                  key={occ.id}
                  variant="surface"
                  onPress={() =>
                    navigation.navigate('PersonalOccurrenceDetails', {
                      occurrenceId: occ.id,
                    })
                  }>
                  <View style={styles.cardTop}>
                    <AppText variant="bodyMedium" style={styles.cardTitle}>
                      {occ.title}
                    </AppText>
                    <Repeat size={14} color={colors.accentSage} strokeWidth={1.75} />
                  </View>
                  <AppText variant="micro" color="textSecondary" style={styles.upcomingMeta}>
                    {formatPersonalDateTime(occ.scheduledFor)}
                  </AppText>
                </AppCard>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  greetingBlock: { marginBottom: spacing.md },
  greetingTitle: { marginTop: 4, marginBottom: 4 },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.lg },
  actionHalf: { flex: 1 },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.xl,
  },
  statCard: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: 96,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: spacing.xs,
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
  },
  taskStack: { gap: spacing.xs, marginBottom: spacing.lg },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  cardTitle: { flex: 1 },
  pill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  cardMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  upcomingMeta: { marginTop: 4 },
});
