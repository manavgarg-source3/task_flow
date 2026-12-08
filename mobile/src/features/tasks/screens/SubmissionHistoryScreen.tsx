import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  AppHeader,
  AppText,
  EmptyState,
  FilterChips,
  SubmissionVersionCard,
} from '../../../components';
import { useEmployeeSubmissions, useEmployeeTasks } from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { SubmissionDecision, SubmissionVersion } from '../../../types/domain';

type DecisionFilter = 'ALL' | SubmissionDecision;

export const SubmissionHistoryScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { data: subData } = useEmployeeSubmissions(1);
  const { data: taskData } = useEmployeeTasks({ limit: 100 });
  const [filter, setFilter] = useState<DecisionFilter>('ALL');

  const submissions = useMemo(
    () => ((subData?.submissions ?? []) as SubmissionVersion[]),
    [subData?.submissions],
  );
  const tasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);

  const taskTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    tasks.forEach(t => map.set(t.id, t.title));
    return map;
  }, [tasks]);

  const filtered = useMemo(() => {
    return submissions.filter(s => (filter === 'ALL' ? true : s.decision === filter));
  }, [submissions, filter]);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Submission History"
        subtitle={`${filtered.length} versions`}
        onBack={() => navigation.goBack()}
      />

      <View style={styles.chipsWrap}>
        <FilterChips
          options={[
            { key: 'ALL', label: 'All' },
            { key: 'APPROVED', label: 'Approved' },
            { key: 'REJECTED', label: 'Rejected' },
            { key: 'PENDING', label: 'Pending' },
          ]}
          selected={filter}
          onSelect={setFilter}
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={ListSeparator}
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              navigation.navigate('EmployeeTaskDetails', { taskId: item.taskId })
            }>
            <AppText variant="caption" color="accentPrimary" style={styles.taskHeader}>
              {taskTitleMap.get(item.taskId) ?? 'Task'}
            </AppText>
            <SubmissionVersionCard submission={item} />
          </Pressable>
        )}
        ListEmptyComponent={
          <EmptyState
            title="No submissions yet"
            description="Completed work you submit will appear here with full version history."
          />
        }
      />
    </View>
  );
};

const ListSeparator = () => <View style={styles.separator} />;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  chipsWrap: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  taskHeader: { marginBottom: spacing.xxs, fontWeight: '500' },
  separator: { height: spacing.md },
});
