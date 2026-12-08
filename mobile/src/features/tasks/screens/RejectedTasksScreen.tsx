import React, { useMemo } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { CheckCircle2 } from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import { AppCard, AppHeader, AppText, EmptyState, TaskCard } from '../../../components';
import { useEmployeeSubmissions, useEmployeeTasks } from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { SubmissionVersion } from '../../../types/domain';
import { toTaskSummary } from '../../../utils/taskLifecycle';

export const RejectedTasksScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const user = useAppSelector(state => state.auth.user);
  const { data: taskData } = useEmployeeTasks({ status: 'REJECTED', limit: 100 });
  const { data: subData } = useEmployeeSubmissions(1);

  const employeeName = user?.fullName ?? 'Team Member';
  const tasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);
  const submissions = useMemo(
    () => ((subData?.submissions ?? []) as SubmissionVersion[]),
    [subData?.submissions],
  );

  const rejectedItems = useMemo(() => {
    return tasks
      .filter(t => t.status === 'REJECTED')
      .map(t => {
        const latestRejected = submissions
          .filter(s => s.taskId === t.id && s.decision === 'REJECTED')
          .sort((a, b) => b.version - a.version)[0];
        return {
          summary: toTaskSummary(t, employeeName),
          feedback: latestRejected?.adminFeedback,
        };
      });
  }, [tasks, submissions, employeeName]);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Rejected Tasks"
        subtitle={`${rejectedItems.length} needing revision`}
        onBack={() => navigation.goBack()}
      />

      <FlatList
        data={rejectedItems}
        keyExtractor={item => item.summary.id}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={ListSeparator}
        renderItem={({ item }) => (
          <View style={styles.itemBlock}>
            <TaskCard
              task={item.summary}
              showAssignee={false}
              onPress={taskId =>
                navigation.navigate('EmployeeTaskDetails', { taskId })
              }
            />
            {item.feedback ? (
              <AppCard variant="sand" style={styles.feedbackSnippet}>
                <AppText variant="micro" color="statusRejectedText">
                  Feedback: {item.feedback}
                </AppText>
              </AppCard>
            ) : null}
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            title="No rejected tasks"
            description="All your submissions are in good standing."
            icon={<CheckCircle2 size={24} color={colors.success} strokeWidth={1.75} />}
          />
        }
      />
    </View>
  );
};

const ListSeparator = () => <View style={styles.separator} />;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  listContent: { padding: spacing.lg, paddingBottom: spacing.xxl },
  itemBlock: { gap: spacing.xs },
  feedbackSnippet: { padding: spacing.sm },
  separator: { height: spacing.md },
});
