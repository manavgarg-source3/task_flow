import React, { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  Plus,
} from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  FilterChips,
  LoadingState,
} from '../../../components';
import {
  usePersonalTasks,
  useTogglePersonalTaskCompletionMutation,
} from '../../../services/hooks';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import { PersonalTaskRecord } from '../../../types/domain';
import {
  classifyMyDayTask,
  computeMyDayProgress,
  filterMyDayTasks,
  formatMyDayDateLabel,
  getLocalTodayDateKey,
  isTaskOverdueForReference,
  MyDayFilter,
  selectMyDayTasksForDate,
  shiftDateKey,
  sortMyDayTasks,
} from '../utils/myDayUtils';
import {
  formatPersonalDateTime,
  getPersonalPriorityStyle,
  getPersonalStatusStyle,
} from '../utils/personalTaskUi';

interface MyDaySection {
  key: 'PENDING' | 'COMPLETED';
  title: string;
  count: number;
  data: PersonalTaskRecord[];
}

export const MyDayScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const todayKey = getLocalTodayDateKey();
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [activeFilter, setActiveFilter] = useState<MyDayFilter>('ALL');
  const [actionError, setActionError] = useState<string | null>(null);

  const tasksQuery = usePersonalTasks({
    page: 1,
    limit: 100,
    view: 'all',
    sortBy: 'dueAt',
    sortOrder: 'asc',
  });

  const toggleMutation = useTogglePersonalTaskCompletionMutation();

  const allTasks = useMemo(
    () => tasksQuery.data?.tasks ?? [],
    [tasksQuery.data?.tasks],
  );

  const tasksForDate = useMemo(
    () => selectMyDayTasksForDate(allTasks, selectedDateKey, todayKey),
    [allTasks, selectedDateKey, todayKey],
  );

  const progress = useMemo(
    () => computeMyDayProgress(tasksForDate),
    [tasksForDate],
  );

  const overdueCount = useMemo(
    () =>
      tasksForDate.filter(t => isTaskOverdueForReference(t, selectedDateKey))
        .length,
    [tasksForDate, selectedDateKey],
  );

  const sortedFilteredTasks = useMemo(() => {
    const filtered = filterMyDayTasks(
      tasksForDate,
      activeFilter,
      selectedDateKey,
    );
    return sortMyDayTasks(filtered, selectedDateKey);
  }, [tasksForDate, activeFilter, selectedDateKey]);

  const sections: MyDaySection[] = useMemo(() => {
    if (activeFilter === 'PENDING' || activeFilter === 'OVERDUE') {
      if (sortedFilteredTasks.length === 0) {
        return [];
      }
      return [
        {
          key: 'PENDING',
          title: activeFilter === 'OVERDUE' ? 'Overdue' : 'Pending',
          count: sortedFilteredTasks.length,
          data: sortedFilteredTasks,
        },
      ];
    }
    if (activeFilter === 'COMPLETED') {
      if (sortedFilteredTasks.length === 0) {
        return [];
      }
      return [
        {
          key: 'COMPLETED',
          title: 'Completed',
          count: sortedFilteredTasks.length,
          data: sortedFilteredTasks,
        },
      ];
    }

    const pendingItems = sortedFilteredTasks.filter(
      t => t.status !== 'COMPLETED',
    );
    const completedItems = sortedFilteredTasks.filter(
      t => t.status === 'COMPLETED',
    );
    const result: MyDaySection[] = [];
    if (pendingItems.length > 0) {
      result.push({
        key: 'PENDING',
        title: 'Pending',
        count: pendingItems.length,
        data: pendingItems,
      });
    }
    if (completedItems.length > 0) {
      result.push({
        key: 'COMPLETED',
        title: 'Completed',
        count: completedItems.length,
        data: completedItems,
      });
    }
    return result;
  }, [activeFilter, sortedFilteredTasks]);

  const filterOptions = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All', count: progress.total },
      { key: 'PENDING' as const, label: 'Pending', count: progress.pending },
      {
        key: 'COMPLETED' as const,
        label: 'Completed',
        count: progress.completed,
      },
      { key: 'OVERDUE' as const, label: 'Overdue', count: overdueCount },
    ],
    [progress.total, progress.pending, progress.completed, overdueCount],
  );

  const handleToggleTask = useCallback(
    (task: PersonalTaskRecord) => {
      if (
        toggleMutation.isPending &&
        toggleMutation.variables?.taskId === task.id
      ) {
        return;
      }
      setActionError(null);
      const shouldComplete = task.status !== 'COMPLETED';
      toggleMutation.mutate(
        { taskId: task.id, complete: shouldComplete },
        {
          onError: err => {
            const msg =
              err instanceof Error && err.message
                ? err.message
                : 'Unable to update task status. Changes were reverted.';
            setActionError(msg);
          },
        },
      );
    },
    [toggleMutation],
  );

  const handlePreviousDay = useCallback(() => {
    setActionError(null);
    setSelectedDateKey(prev => shiftDateKey(prev, -1));
  }, []);

  const handleNextDay = useCallback(() => {
    setActionError(null);
    setSelectedDateKey(prev => shiftDateKey(prev, 1));
  }, []);

  const handleResetToday = useCallback(() => {
    setActionError(null);
    setSelectedDateKey(todayKey);
  }, [todayKey]);

  const isViewingToday = selectedDateKey === todayKey;
  const dateLabel = formatMyDayDateLabel(selectedDateKey, todayKey);

  const renderTaskRow = useCallback(
    ({ item }: { item: PersonalTaskRecord }) => {
      const isCompleted = item.status === 'COMPLETED';
      const tier = classifyMyDayTask(item, selectedDateKey);
      const isOverdue = tier === 'OVERDUE';
      const priorityStyle = getPersonalPriorityStyle(item.priority);
      const statusStyle = getPersonalStatusStyle(item.status);
      const isTogglingThis =
        toggleMutation.isPending && toggleMutation.variables?.taskId === item.id;

      return (
        <View
          style={[
            styles.taskRow,
            isCompleted && styles.taskRowCompleted,
            isOverdue && !isCompleted && styles.taskRowOverdue,
          ]}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{
              checked: isCompleted,
              disabled: isTogglingThis,
            }}
            accessibilityLabel={`${
              isCompleted ? 'Reopen' : 'Complete'
            } personal task ${item.title}`}
            hitSlop={6}
            disabled={isTogglingThis}
            onPress={() => handleToggleTask(item)}
            testID={`my-day-checkbox-${item.id}`}
            style={({ pressed }) => [
              styles.checkboxTouchTarget,
              pressed && styles.checkboxPressed,
            ]}>
            <View
              style={[
                styles.checkboxBox,
                isCompleted && styles.checkboxBoxChecked,
                isOverdue && !isCompleted && styles.checkboxBoxOverdue,
              ]}>
              {isCompleted ? (
                <Check size={14} color={colors.surface} strokeWidth={2.5} />
              ) : null}
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`View details for ${item.title}`}
            onPress={() =>
              navigation.navigate('PersonalTaskDetails', { taskId: item.id })
            }
            testID={`my-day-task-row-${item.id}`}
            style={styles.taskBody}>
            <View style={styles.taskTitleRow}>
              <AppText
                variant="bodyMedium"
                numberOfLines={2}
                style={[
                  styles.taskTitle,
                  isCompleted && styles.taskTitleCompleted,
                ]}>
                {item.title}
              </AppText>
              {isOverdue ? (
                <View style={styles.overdueBadge}>
                  <AlertTriangle
                    size={11}
                    color={colors.error}
                    strokeWidth={2.2}
                  />
                  <AppText variant="micro" color="error">
                    Overdue
                  </AppText>
                </View>
              ) : null}
            </View>

            <View style={styles.taskMetaRow}>
              <View style={styles.metaChip}>
                <Clock
                  size={12}
                  color={isOverdue ? colors.error : colors.textSecondary}
                  strokeWidth={1.75}
                />
                <AppText
                  variant="micro"
                  color={isOverdue ? 'error' : 'textSecondary'}>
                  {item.dueAt
                    ? formatPersonalDateTime(item.dueAt)
                    : 'No due time'}
                </AppText>
              </View>

              <View
                style={[styles.pill, { backgroundColor: priorityStyle.bg }]}>
                <AppText
                  variant="micro"
                  style={{ color: priorityStyle.color }}>
                  {priorityStyle.label}
                </AppText>
              </View>

              <View style={[styles.pill, { backgroundColor: statusStyle.bg }]}>
                <AppText variant="micro" style={{ color: statusStyle.text }}>
                  {statusStyle.label}
                </AppText>
              </View>
            </View>
          </Pressable>
        </View>
      );
    },
    [handleToggleTask, navigation, selectedDateKey, toggleMutation],
  );

  const listHeader = (
    <View style={styles.headerContent}>
      <View style={styles.privacyBanner}>
        <Lock size={13} color={colors.accentSage} strokeWidth={2} />
        <AppText variant="micro" color="accentSage">
          Private personal checklist · Separate from organization tasks
        </AppText>
      </View>

      {/* Date Navigation */}
      <AppCard style={styles.dateCard}>
        <View style={styles.dateStepperRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous day"
            onPress={handlePreviousDay}
            testID="my-day-prev-day"
            style={({ pressed }) => [
              styles.dateNavButton,
              pressed && styles.dateNavButtonPressed,
            ]}>
            <ChevronLeft
              size={20}
              color={colors.textPrimary}
              strokeWidth={1.8}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isViewingToday ? 'Viewing Today' : 'Jump back to Today'
            }
            onPress={handleResetToday}
            testID="my-day-date-label"
            style={styles.dateCenter}>
            <View style={styles.dateLabelRow}>
              <Calendar
                size={15}
                color={colors.accentPrimary}
                strokeWidth={1.8}
              />
              <AppText variant="title" color="textPrimary">
                {dateLabel}
              </AppText>
            </View>
            {!isViewingToday ? (
              <AppText variant="micro" color="accentPrimary">
                Tap to return to Today
              </AppText>
            ) : null}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next day"
            onPress={handleNextDay}
            testID="my-day-next-day"
            style={({ pressed }) => [
              styles.dateNavButton,
              pressed && styles.dateNavButtonPressed,
            ]}>
            <ChevronRight
              size={20}
              color={colors.textPrimary}
              strokeWidth={1.8}
            />
          </Pressable>
        </View>
      </AppCard>

      {/* Live Progress */}
      <AppCard style={styles.progressCard}>
        <View style={styles.progressTopRow}>
          <View>
            <AppText variant="caption" color="textSecondary">
              Daily Progress
            </AppText>
            <AppText variant="h2" tabularNums testID="my-day-progress-summary">
              {progress.completed} of {progress.total} completed
            </AppText>
          </View>
          <View style={styles.progressPercentBadge}>
            <AppText
              variant="h2"
              color="success"
              tabularNums
              testID="my-day-progress-percent">
              {progress.percentage}%
            </AppText>
          </View>
        </View>

        <View style={styles.progressBarTrack}>
          <View
            style={[
              styles.progressBarFill,
              { width: `${progress.percentage}%` },
            ]}
          />
        </View>

        <View style={styles.progressStatsRow}>
          <AppText variant="micro" color="textSecondary" tabularNums>
            Total: {progress.total}
          </AppText>
          <AppText variant="micro" color="accentPrimary" tabularNums>
            Pending: {progress.pending}
          </AppText>
          <AppText variant="micro" color="success" tabularNums>
            Done: {progress.completed}
          </AppText>
        </View>
      </AppCard>

      {actionError ? (
        <View
          style={styles.errorBanner}
          accessibilityRole="alert"
          testID="my-day-action-error">
          <AlertTriangle size={16} color={colors.error} strokeWidth={2} />
          <AppText variant="caption" color="error" style={styles.errorBannerText}>
            {actionError}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss error"
            onPress={() => setActionError(null)}
            hitSlop={8}>
            <AppText variant="micro" color="error">
              Dismiss
            </AppText>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.filterContainer}>
        <FilterChips
          options={filterOptions}
          selected={activeFilter}
          onSelect={setActiveFilter}
        />
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <AppHeader
        title="My Day"
        subtitle="Personal daily task checklist"
        onBack={() => navigation.goBack()}
        rightAction={
          <AppButton
            label="Add"
            variant="primary"
            fullWidth={false}
            leftIcon={<Plus size={15} color={colors.surface} strokeWidth={2} />}
            onPress={() => navigation.navigate('PersonalTaskForm')}
          />
        }
      />

      {tasksQuery.isLoading ? (
        <LoadingState rows={4} style={styles.loadingState} />
      ) : tasksQuery.isError ? (
        <ErrorState
          title="Could not load My Day"
          message={
            tasksQuery.error instanceof Error
              ? tasksQuery.error.message
              : 'Please check your connection and try again.'
          }
          onRetry={() => tasksQuery.refetch()}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={item => item.id}
          renderItem={renderTaskRow}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={listHeader}
          refreshControl={
            <RefreshControl
              refreshing={tasksQuery.isRefetching}
              onRefresh={() => {
                tasksQuery.refetch();
              }}
              tintColor={colors.accentPrimary}
            />
          }
          renderSectionHeader={({ section }) => (
            <View
              style={[
                styles.sectionHeader,
                section.key === 'COMPLETED' && styles.sectionHeaderCompleted,
              ]}>
              <AppText
                variant="title"
                color={
                  section.key === 'COMPLETED' ? 'textSecondary' : 'textPrimary'
                }>
                {section.title}
              </AppText>
              <AppText
                variant="micro"
                color={
                  section.key === 'COMPLETED' ? 'success' : 'accentPrimary'
                }
                tabularNums>
                {section.count} {section.count === 1 ? 'task' : 'tasks'}
              </AppText>
            </View>
          )}
          ListEmptyComponent={
            <EmptyState
              title={
                activeFilter === 'OVERDUE'
                  ? 'No overdue tasks'
                  : activeFilter === 'COMPLETED'
                  ? 'No completed tasks yet'
                  : activeFilter === 'PENDING'
                  ? 'All caught up'
                  : `Nothing scheduled for ${
                      isViewingToday ? 'today' : dateLabel
                    }`
              }
              description={
                activeFilter === 'ALL'
                  ? 'Add a personal task to start checking items off your daily list.'
                  : 'Switch filters or select another day to inspect your tasks.'
              }
              actionLabel={activeFilter === 'ALL' ? 'Add Personal Task' : 'Show All'}
              onAction={() => {
                if (activeFilter === 'ALL') {
                  navigation.navigate('PersonalTaskForm');
                } else {
                  setActiveFilter('ALL');
                }
              }}
            />
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  loadingState: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  headerContent: {
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  privacyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
  },
  dateCard: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  dateStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateNavButton: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateNavButtonPressed: {
    backgroundColor: colors.bgSecondary,
  },
  dateCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: touchTarget.minHeight,
    paddingHorizontal: spacing.sm,
  },
  dateLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  progressCard: {
    gap: spacing.sm,
  },
  progressTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressPercentBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.statusApprovedBg,
  },
  progressBarTrack: {
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: radius.full,
    backgroundColor: colors.success,
  },
  progressStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: spacing.xs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.statusRejectedBg,
    borderWidth: 1,
    borderColor: colors.error,
  },
  errorBannerText: {
    flex: 1,
  },
  filterContainer: {
    marginBottom: spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sectionHeaderCompleted: {
    marginTop: spacing.xl,
  },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingRight: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
  },
  taskRowOverdue: {
    borderColor: colors.error,
  },
  taskRowCompleted: {
    backgroundColor: colors.bgSecondary,
    opacity: 0.78,
  },
  checkboxTouchTarget: {
    width: touchTarget.minHeight,
    minHeight: touchTarget.minHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxPressed: {
    opacity: 0.7,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.accentPrimary,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  checkboxBoxOverdue: {
    borderColor: colors.error,
  },
  taskBody: {
    flex: 1,
    paddingTop: 6,
    gap: spacing.xs,
  },
  taskTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  taskTitle: {
    flex: 1,
    color: colors.textPrimary,
  },
  taskTitleCompleted: {
    color: colors.textSecondary,
    textDecorationLine: 'line-through',
  },
  overdueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.statusRejectedBg,
  },
  taskMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginRight: spacing.xs,
  },
  pill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
});
