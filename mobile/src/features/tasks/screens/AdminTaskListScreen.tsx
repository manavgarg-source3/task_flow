import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Plus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AdminTaskFilterKey } from '../../../app/navigation/types';
import {
  AppHeader,
  EmptyState,
  ErrorState,
  FilterChips,
  LoadingState,
  SearchInput,
  TaskCard,
} from '../../../components';
import { useAdminEmployees, useAdminTasks } from '../../../services/hooks';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import { computeIsOverdue, toTaskSummary } from '../../../utils/taskLifecycle';

export const AdminTaskListScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const {
    data: taskData,
    isLoading,
    isError,
    isRefetching,
    refetch,
  } = useAdminTasks({ limit: 100 });
  const { data: empData } = useAdminEmployees({ limit: 100 });
  const tasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);
  const employees = useMemo(() => empData?.employees ?? [], [empData?.employees]);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AdminTaskFilterKey>(
    route.params?.initialFilter ?? 'ALL',
  );

  useEffect(() => {
    if (route.params?.initialFilter) {
      setFilter(route.params.initialFilter);
    }
  }, [route.params?.initialFilter]);

  const employeeMap = useMemo(() => {
    const map = new Map<string, string>();
    employees.forEach(e => map.set(e.id, e.fullName));
    return map;
  }, [employees]);

  const filterOptions = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All', count: tasks.length },
      {
        key: 'SUBMITTED' as const,
        label: 'Awaiting Review',
        count: tasks.filter(t => t.status === 'SUBMITTED').length,
      },
      {
        key: 'OVERDUE' as const,
        label: 'Overdue',
        count: tasks.filter(t => computeIsOverdue(t)).length,
      },
      {
        key: 'IN_PROGRESS' as const,
        label: 'In Progress',
        count: tasks.filter(t => t.status === 'IN_PROGRESS').length,
      },
      {
        key: 'NOT_STARTED' as const,
        label: 'Not Started',
        count: tasks.filter(t => t.status === 'NOT_STARTED').length,
      },
      {
        key: 'REJECTED' as const,
        label: 'Rejected',
        count: tasks.filter(t => t.status === 'REJECTED').length,
      },
      {
        key: 'APPROVED' as const,
        label: 'Approved',
        count: tasks.filter(t => t.status === 'APPROVED').length,
      },
      {
        key: 'CANCELLED' as const,
        label: 'Cancelled',
        count: tasks.filter(t => t.status === 'CANCELLED').length,
      },
    ],
    [tasks],
  );

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks
      .filter(t => {
        if (filter === 'OVERDUE') {
          return computeIsOverdue(t);
        }
        if (filter !== 'ALL') {
          return t.status === filter;
        }
        return true;
      })
      .filter(t => {
        if (!q) {
          return true;
        }
        const empName = employeeMap.get(t.assigneeId)?.toLowerCase() ?? '';
        return (
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          empName.includes(q)
        );
      })
      .map(t => toTaskSummary(t, employeeMap.get(t.assigneeId) ?? 'Unassigned'));
  }, [tasks, filter, search, employeeMap]);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Tasks"
        subtitle={`${filteredTasks.length} shown`}
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create new task"
            onPress={() => navigation.navigate('CreateTask')}
            style={styles.addBtn}>
            <Plus size={20} color={colors.surface} strokeWidth={2} />
          </Pressable>
        }
      />

      <View style={styles.controls}>
        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search tasks or assignees..."
        />
        <View style={styles.chipsWrap}>
          <FilterChips
            options={filterOptions}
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
          data={filteredTasks}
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
              onPress={taskId =>
                navigation.navigate('AdminTaskDetails', { taskId })
              }
            />
          )}
          ListEmptyComponent={
            <EmptyState
              title="No tasks match these filters"
              description="Adjust your search or create a new task assignment."
              actionLabel={filter !== 'ALL' || search ? 'Clear Filters' : 'Create Task'}
              onAction={() => {
                if (filter !== 'ALL' || search) {
                  setFilter('ALL');
                  setSearch('');
                } else {
                  navigation.navigate('CreateTask');
                }
              }}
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
  addBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  chipsWrap: {
    marginTop: spacing.xs,
  },
  stateWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  separator: {
    height: spacing.sm,
  },
});
