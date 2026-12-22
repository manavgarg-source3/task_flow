import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useAppSelector } from '../../../app/store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppHeader,
  EmptyState,
  ErrorState,
  FilterChips,
  LoadingState,
  SearchInput,
  TaskCard,
} from '../../../components';
import { useEmployeeTasks } from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { computeIsOverdue, toTaskSummary } from '../../../utils/taskLifecycle';

type EmployeeFilter = 'TODAY' | 'UPCOMING' | 'PREVIOUS' | 'OVERDUE' | 'ALL';

export const MyTasksScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {
    data: taskData,
    isLoading,
    isError,
    isRefetching,
    refetch,
  } = useEmployeeTasks({ limit: 100 });

  const employeeName = useAppSelector(state => state.auth.user)?.fullName ?? 'Team Member';
  const tasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<EmployeeFilter>(
    route.params?.initialFilter ?? 'ALL',
  );

  useEffect(() => {
    if (route.params?.initialFilter) {
      setFilter(route.params.initialFilter);
    }
  }, [route.params?.initialFilter]);

  // Backend /employee/tasks already filters by assigneeId OR active TaskAssignment (multi-employee)
  const myTasks = tasks;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    return myTasks
      .filter(t => {
        if (filter === 'TODAY') {
          return (
            (t.status === 'NOT_STARTED' ||
              t.status === 'IN_PROGRESS' ||
              t.status === 'REJECTED') &&
            new Date(t.deadlineIso).getTime() <= endOfToday.getTime()
          );
        }
        if (filter === 'UPCOMING') {
          return (
            (t.status === 'NOT_STARTED' ||
              t.status === 'IN_PROGRESS' ||
              t.status === 'REJECTED') &&
            new Date(t.deadlineIso).getTime() > endOfToday.getTime()
          );
        }
        if (filter === 'PREVIOUS') {
          return (
            t.status === 'SUBMITTED' ||
            t.status === 'APPROVED' ||
            t.status === 'CANCELLED'
          );
        }
        if (filter === 'OVERDUE') {
          return computeIsOverdue(t);
        }
        return true;
      })
      .filter(t => {
        if (!q) {
          return true;
        }
        return (
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q)
        );
      })
      .map(t => toTaskSummary(t, employeeName));
  }, [myTasks, filter, search, employeeName]);

  return (
    <View style={styles.root}>
      <AppHeader title="My Tasks" subtitle={`${filtered.length} tasks`} />

      <View style={styles.controls}>
        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search your tasks..."
        />
        <View style={styles.chipsWrap}>
          <FilterChips
            options={[
              { key: 'TODAY', label: 'Today' },
              { key: 'UPCOMING', label: 'Upcoming' },
              { key: 'PREVIOUS', label: 'Previous' },
              { key: 'OVERDUE', label: 'Overdue' },
              { key: 'ALL', label: 'All Tasks' },
            ]}
            selected={filter}
            onSelect={setFilter}
          />
        </View>
      </View>

      {isLoading ? (
        <LoadingState rows={4} style={styles.stateWrap} />
      ) : isError ? (
        <ErrorState
          title="Could not load tasks"
          message="Please check your connection and try again."
          onRetry={() => {
            refetch().catch(() => {});
          }}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={item => item.id}
          refreshing={isRefetching}
          onRefresh={() => {
            refetch().catch(() => {});
          }}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg },
          ]}
          ItemSeparatorComponent={ListSeparator}
          renderItem={({ item }) => (
            <TaskCard
              task={item}
              showAssignee={false}
              onPress={taskId =>
                navigation.navigate('EmployeeTaskDetails', { taskId })
              }
            />
          )}
          ListEmptyComponent={
            <EmptyState
              title={
                filter === 'OVERDUE'
                  ? 'No overdue tasks'
                  : 'No tasks in this view'
              }
              description={
                filter === 'OVERDUE'
                  ? 'You are on track across all active deadlines.'
                  : 'Try switching filters or clearing your search.'
              }
            />
          }
        />
      )}
    </View>
  );
};

const ListSeparator = () => <View style={styles.separator} />;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  controls: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  chipsWrap: { marginTop: spacing.xs },
  stateWrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  separator: { height: spacing.sm },
});
