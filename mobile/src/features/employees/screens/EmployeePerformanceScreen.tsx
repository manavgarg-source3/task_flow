import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  AppHeader,
  AppText,
  EmptyState,
  FilterChips,
  StatusPill,
} from '../../../components';
import {
  useAdminEmployeeDetail,
  useAdminTasks,
} from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { SubmissionVersion, TaskStatus } from '../../../types/domain';
import { computeIsOverdue } from '../../../utils/taskLifecycle';

type RangeKey = '30D' | '90D' | 'ALL';

const STATUS_BREAKDOWN_ORDER: TaskStatus[] = [
  'APPROVED',
  'SUBMITTED',
  'IN_PROGRESS',
  'REJECTED',
  'NOT_STARTED',
  'CANCELLED',
];

export const EmployeePerformanceScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const employeeId: string = route.params.employeeId;

  const { data: employee } = useAdminEmployeeDetail(employeeId);
  const { data: taskData } = useAdminTasks({ assigneeId: employeeId, limit: 100 });
  const [range, setRange] = useState<RangeKey>('ALL');

  const empTasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);
  const empSubmissions: SubmissionVersion[] = useMemo(() => [], []);

  const totalNonCancelled = empTasks.filter(t => t.status !== 'CANCELLED').length;
  const approvedCount = empTasks.filter(t => t.status === 'APPROVED').length;
  const overdueCount = empTasks.filter(t => computeIsOverdue(t)).length;
  const onTimeSubmissions = empSubmissions.filter(s => !s.isLateSubmission).length;

  const completionRate =
    totalNonCancelled > 0
      ? Math.round((approvedCount / totalNonCancelled) * 100)
      : 0;
  const onTimeRate =
    empSubmissions.length > 0
      ? Math.round((onTimeSubmissions / empSubmissions.length) * 100)
      : 100;
  const totalRevisions = empTasks.reduce((sum, t) => sum + t.revisionCount, 0);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Performance"
        subtitle={employee?.fullName ?? 'Employee'}
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <FilterChips
          options={[
            { key: '30D', label: '30 Days' },
            { key: '90D', label: '90 Days' },
            { key: 'ALL', label: 'All Time' },
          ]}
          selected={range}
          onSelect={setRange}
        />

        {empTasks.length === 0 ? (
          <EmptyState
            title="Not enough task history yet"
            description="Performance metrics will populate once tasks are assigned."
          />
        ) : (
          <>
            <View style={styles.ledger}>
              <View style={styles.ledgerRow}>
                <View style={styles.cell}>
                  <AppText variant="display" color="success" tabularNums>
                    {completionRate}%
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    Completion Rate
                  </AppText>
                </View>
                <View style={styles.vDivider} />
                <View style={styles.cell}>
                  <AppText variant="display" tabularNums>
                    {onTimeRate}%
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    On-Time Submissions
                  </AppText>
                </View>
              </View>
              <View style={styles.hDivider} />
              <View style={styles.ledgerRow}>
                <View style={styles.cell}>
                  <AppText variant="h1" tabularNums>
                    {totalRevisions}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    Total Revisions
                  </AppText>
                </View>
                <View style={styles.vDivider} />
                <View style={styles.cell}>
                  <AppText variant="h1" color="error" tabularNums>
                    {overdueCount}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    Currently Overdue
                  </AppText>
                </View>
              </View>
            </View>

            <AppText variant="h2" style={styles.sectionTitle}>
              Status Breakdown
            </AppText>
            <View style={styles.breakdownList}>
              {STATUS_BREAKDOWN_ORDER.map((status, idx) => {
                const count = empTasks.filter(t => t.status === status).length;
                return (
                  <View
                    key={status}
                    style={[
                      styles.breakdownRow,
                      idx < STATUS_BREAKDOWN_ORDER.length - 1 &&
                        styles.breakdownBorder,
                    ]}>
                    <StatusPill status={status} />
                    <AppText variant="title" tabularNums>
                      {count}
                    </AppText>
                  </View>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  ledger: {
    marginTop: spacing.md,
    marginBottom: spacing.xl,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  ledgerRow: { flexDirection: 'row', paddingVertical: spacing.md },
  cell: { flex: 1, paddingHorizontal: spacing.xs },
  vDivider: { width: 1, backgroundColor: colors.border },
  hDivider: { height: 1, backgroundColor: colors.border },
  sectionTitle: { marginBottom: spacing.sm },
  breakdownList: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  breakdownBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
});
