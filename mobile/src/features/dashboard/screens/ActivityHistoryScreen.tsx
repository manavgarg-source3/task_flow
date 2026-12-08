import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  AppHeader,
  AppText,
  EmptyState,
  FilterChips,
  StatusPill,
} from '../../../components';
import { useAdminActivity } from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { TaskActivityRecord } from '../../../types/domain';

type ActivityFilter = 'ALL' | 'SUBMISSIONS' | 'PROGRESS' | 'ASSIGNMENTS';

export const ActivityHistoryScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { data } = useAdminActivity(1);
  const activities = useMemo(
    () => ((data?.items ?? []) as TaskActivityRecord[]),
    [data?.items],
  );
  const [filter, setFilter] = useState<ActivityFilter>('ALL');

  const filtered = useMemo(() => {
    return activities.filter(a => {
      if (filter === 'SUBMISSIONS') {
        return (
          a.type === 'WORK_SUBMITTED' ||
          a.type === 'WORK_RESUBMITTED' ||
          a.type === 'SUBMISSION_APPROVED' ||
          a.type === 'SUBMISSION_REJECTED'
        );
      }
      if (filter === 'PROGRESS') {
        return a.type === 'TASK_STARTED' || a.type === 'PROGRESS_UPDATED';
      }
      if (filter === 'ASSIGNMENTS') {
        return (
          a.type === 'TASK_CREATED' ||
          a.type === 'TASK_UPDATED' ||
          a.type === 'TASK_REASSIGNED' ||
          a.type === 'TASK_CANCELLED' ||
          a.type === 'DEADLINE_CHANGED'
        );
      }
      return true;
    });
  }, [activities, filter]);

  return (
    <View style={styles.root}>
      <AppHeader title="Activity" subtitle="Organization audit log" />

      <View style={styles.chipsWrap}>
        <FilterChips
          options={[
            { key: 'ALL', label: 'All' },
            { key: 'SUBMISSIONS', label: 'Submissions' },
            { key: 'PROGRESS', label: 'Starts & Updates' },
            { key: 'ASSIGNMENTS', label: 'Assignments & Edits' },
          ]}
          selected={filter}
          onSelect={setFilter}
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item, index }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (item.taskId) {
                navigation.navigate('AdminTaskDetails', { taskId: item.taskId });
              }
            }}
            style={({ pressed }) => [
              styles.row,
              index === 0 && styles.rowFirst,
              pressed && item.taskId ? styles.rowPressed : null,
            ]}>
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
            <View style={styles.metaRow}>
              {item.status ? <StatusPill status={item.status} /> : <View />}
              <AppText variant="micro" color="textSecondary">
                {item.timestampLabel}
              </AppText>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <EmptyState
            title="No activity recorded"
            description="Task lifecycle events will appear here chronologically."
          />
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  chipsWrap: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  rowFirst: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  row: {
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.xs,
  },
  rowPressed: { backgroundColor: colors.bgSecondary },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
