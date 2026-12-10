import React, { useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Download, FileText } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  ErrorState,
  LoadingState,
} from '../../../components';
import {
  exportAdminOrgAnalyticsCsv,
  useAdminEmployeePerfAnalytics,
  useAdminEmployees,
  useAdminOrgStatusDist,
  useAdminOrgSummary,
  useAdminOrgTrends,
  useAdminTeamAnalytics,
  useAdminWorkloadDist,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import {
  AnalyticsGranularity,
  AnalyticsPreset,
  TaskPriority,
  TaskStatus,
} from '../../../types/domain';
import { BreakdownBarList } from '../components/BreakdownBarList';
import { DateRangeFilterBar } from '../components/DateRangeFilterBar';
import { InteractiveTrendChart } from '../components/InteractiveTrendChart';
import { PeriodComparisonCard } from '../components/PeriodComparisonCard';
import { StatusDonutChart } from '../components/StatusDonutChart';

const STATUS_FILTERS: Array<{ key?: TaskStatus; label: string }> = [
  { key: undefined, label: 'All Statuses' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'IN_PROGRESS', label: 'In Progress' },
  { key: 'REJECTED', label: 'Rejected' },
];

const PRIORITY_FILTERS: Array<{ key?: TaskPriority; label: string }> = [
  { key: undefined, label: 'All Priorities' },
  { key: 'URGENT', label: 'Urgent' },
  { key: 'HIGH', label: 'High' },
  { key: 'MEDIUM', label: 'Medium' },
  { key: 'LOW', label: 'Low' },
];

export const AdminOrgAnalyticsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [preset, setPreset] = useState<AnalyticsPreset>('this_month');
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('daily');
  const [customFrom, setCustomFrom] = useState(
    () => new Date(Date.now() - 14 * 86_400_000),
  );
  const [customTo, setCustomTo] = useState(() => new Date());
  const [employeeId, setEmployeeId] = useState<string | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<TaskStatus | undefined>(undefined);
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | undefined>(undefined);
  const [exporting, setExporting] = useState(false);

  const rangeParams = {
    preset,
    granularity,
    ...(preset === 'custom'
      ? { from: customFrom.toISOString(), to: customTo.toISOString() }
      : {}),
  };

  const summaryQ = useAdminOrgSummary(rangeParams);
  const trendsQ = useAdminOrgTrends(rangeParams);
  const statusQ = useAdminOrgStatusDist(rangeParams);
  const empPerfQ = useAdminEmployeePerfAnalytics({
    ...rangeParams,
    ...(employeeId ? { employeeId } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(priorityFilter ? { priority: priorityFilter } : {}),
  });
  const workloadQ = useAdminWorkloadDist(rangeParams);
  const teamAnalyticsQ = useAdminTeamAnalytics(rangeParams);
  const employeesQ = useAdminEmployees({ limit: 50 });

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const csv = await exportAdminOrgAnalyticsCsv(rangeParams);
      await Share.share({
        title: 'TaskFlow Organization Analytics Export (CSV)',
        message: csv,
      });
    } catch {
      // Ignore cancel
    } finally {
      setExporting(false);
    }
  };

  const summary = summaryQ.data;
  const isLoading = summaryQ.isLoading || trendsQ.isLoading;
  const hasError = Boolean(summaryQ.error && !summary);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Organization Analytics"
        subtitle="Organization-assigned tasks only"
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <AppCard variant="sand" style={styles.privacyBanner}>
          <AppText variant="micro" color="accentPrimary">
            Organization Domain Only — Employee personal tasks are strictly private and
            never included in Admin analytics.
          </AppText>
        </AppCard>

        <DateRangeFilterBar
          preset={preset}
          customFrom={customFrom}
          customTo={customTo}
          periodLabel={summary?.period.label}
          isPartialPeriod={summary?.period.isPartialPeriod}
          onSelectPreset={setPreset}
          onChangeCustomRange={(f, t) => {
            setCustomFrom(f);
            setCustomTo(t);
          }}
        />

        <View style={styles.actionRow}>
          <AppButton
            label="Org Monthly Report"
            variant="secondary"
            leftIcon={<FileText size={15} color={colors.textPrimary} strokeWidth={1.75} />}
            onPress={() => navigation.navigate('AdminOrgMonthlyReport')}
            style={styles.halfBtn}
          />
          <AppButton
            label="Export Org CSV"
            variant="secondary"
            loading={exporting}
            leftIcon={<Download size={15} color={colors.textPrimary} strokeWidth={1.75} />}
            onPress={handleExportCsv}
            style={styles.halfBtn}
          />
        </View>

        {isLoading ? (
          <LoadingState rows={4} />
        ) : hasError ? (
          <ErrorState
            title="Could not load organization analytics"
            message="Please check your connection and retry."
            onRetry={() => {
              summaryQ.refetch();
              trendsQ.refetch();
              statusQ.refetch();
              empPerfQ.refetch();
              workloadQ.refetch();
            }}
          />
        ) : summary ? (
          <>
            <View style={styles.kpiGrid}>
              <KpiTile label="Assigned" value={String(summary.kpis.assignedTasks)} />
              <KpiTile
                label="Approved"
                value={String(summary.kpis.approved)}
                accent="success"
              />
              <KpiTile label="Submitted" value={String(summary.kpis.submitted)} />
              <KpiTile
                label="Rejected"
                value={String(summary.kpis.rejected)}
                accent="error"
              />
              <KpiTile
                label="Overdue"
                value={String(summary.kpis.overdue)}
                accent="error"
              />
              <KpiTile
                label="On-Time"
                value={
                  summary.kpis.onTimeSubmissionRate !== null
                    ? `${summary.kpis.onTimeSubmissionRate}%`
                    : 'N/A'
                }
                hint={`Approval: ${summary.kpis.approvalRate}%`}
              />
            </View>

            <InteractiveTrendChart
              title="Team Task Completion Trend"
              subtitle="Approved & submitted organization deliverables"
              data={(trendsQ.data?.series ?? []).map(p => ({
                key: p.key,
                label: p.label,
                primaryValue: p.approvedCount,
                secondaryValue: p.submittedCount,
                previousValue: p.previousApprovedCount,
              }))}
              primaryLabel="Approved"
              secondaryLabel="Submitted"
              previousLabel={summary.period.prevLabel}
              granularity={granularity}
              onChangeGranularity={setGranularity}
            />

            {statusQ.data ? (
              <StatusDonutChart
                title="Organization Status Distribution"
                total={statusQ.data.total}
                overdueCount={statusQ.data.overdueCount}
                slices={statusQ.data.slices}
              />
            ) : null}

            <BreakdownBarList
              title="Workload Distribution"
              emptyMessage="No organization task workload recorded."
              items={(workloadQ.data ?? []).map(w => ({
                key: w.employeeId,
                label: w.fullName,
                total: summary.kpis.assignedTasks || 1,
                completed: w.assignedCount,
                rate: w.sharePercent,
                color: colors.accentPrimary,
                subtitle: `${w.activeOpenCount} open · ${w.overdueCount} overdue`,
              }))}
            />

            {/* Employee Performance Filters & Table */}
            <AppCard variant="surface" style={styles.perfCard}>
              <AppText variant="h2" style={styles.perfTitle}>
                Employee Organization Performance
              </AppText>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}>
                <Pressable
                  onPress={() => setEmployeeId(undefined)}
                  style={[styles.filterChip, !employeeId && styles.filterChipActive]}>
                  <AppText
                    variant="micro"
                    color={!employeeId ? 'surface' : 'textSecondary'}>
                    All Employees
                  </AppText>
                </Pressable>
                {(employeesQ.data?.employees ?? []).map(emp => {
                  const active = employeeId === emp.id;
                  return (
                    <Pressable
                      key={emp.id}
                      onPress={() => setEmployeeId(emp.id)}
                      style={[styles.filterChip, active && styles.filterChipActive]}>
                      <AppText
                        variant="micro"
                        color={active ? 'surface' : 'textSecondary'}>
                        {emp.fullName}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}>
                {STATUS_FILTERS.map(sf => {
                  const active = statusFilter === sf.key;
                  return (
                    <Pressable
                      key={sf.label}
                      onPress={() => setStatusFilter(sf.key)}
                      style={[styles.filterChip, active && styles.filterChipActive]}>
                      <AppText
                        variant="micro"
                        color={active ? 'surface' : 'textSecondary'}>
                        {sf.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}>
                {PRIORITY_FILTERS.map(pf => {
                  const active = priorityFilter === pf.key;
                  return (
                    <Pressable
                      key={pf.label}
                      onPress={() => setPriorityFilter(pf.key)}
                      style={[styles.filterChip, active && styles.filterChipActive]}>
                      <AppText
                        variant="micro"
                        color={active ? 'surface' : 'textSecondary'}>
                        {pf.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {(empPerfQ.data?.employees ?? []).length === 0 ? (
                <AppText variant="caption" color="textSecondary">
                  No matching organization employee records.
                </AppText>
              ) : (
                (empPerfQ.data?.employees ?? []).map(emp => (
                  <View key={emp.employeeId} style={styles.empRow}>
                    <View style={styles.empTop}>
                      <AppText variant="bodyMedium">{emp.fullName}</AppText>
                      <AppText variant="micro" color="accentPrimary">
                        Approval: {emp.approvalRate}%
                      </AppText>
                    </View>
                    <AppText variant="micro" color="textSecondary">
                      Assigned {emp.assigned} · Approved {emp.approved} · Submitted{' '}
                      {emp.submitted} · Rejected {emp.rejected} · Overdue {emp.overdue}
                      {emp.onTimeSubmissionRate !== null
                        ? ` · On-time ${emp.onTimeSubmissionRate}%`
                        : ''}
                    </AppText>
                    {emp.lowSampleWarning ? (
                      <AppText variant="micro" color="textSecondary">
                        Small sample size ({emp.assigned} tasks) — treat percentage carefully.
                      </AppText>
                    ) : null}
                  </View>
                ))
              )}
            </AppCard>

            <PeriodComparisonCard
              currentLabel={summary.period.label}
              previousLabel={summary.period.prevLabel}
              currentCount={summary.kpis.approved}
              previousCount={summary.comparison.previousApproved}
              countDelta={summary.comparison.approvedDelta}
              currentRate={summary.kpis.approvalRate}
              previousRate={summary.comparison.previousApprovalRate}
              rateDelta={summary.comparison.approvalRateDelta}
              metricUnitLabel="Approved"
              partialPeriodWarning={summary.comparison.isPartialPeriodWarning}
            />

            <AppCard variant="surface" style={styles.perfCard}>
              <AppText variant="h2" style={styles.perfTitle}>
                Team Analytics
              </AppText>
              {teamAnalyticsQ.isLoading ? (
                <LoadingState rows={2} />
              ) : teamAnalyticsQ.isError || !teamAnalyticsQ.data ? (
                <AppText variant="caption" color="error">
                  Could not load team analytics for this period.
                </AppText>
              ) : (
                <>
                  <AppText
                    variant="micro"
                    color="textSecondary"
                    style={{ marginBottom: spacing.xs }}>
                    Collaborative tasks count once per team; individual batches
                    track each employee instance independently.
                  </AppText>
                  <View style={styles.kpiGrid}>
                    <KpiTile
                      label="Active Teams"
                      value={String(teamAnalyticsQ.data.summary.totalActiveTeams)}
                      hint={`${teamAnalyticsQ.data.summary.totalTeamMembers} members`}
                    />
                    <KpiTile
                      label="Collaborative"
                      value={String(
                        teamAnalyticsQ.data.summary.collaborativeTaskCount,
                      )}
                      hint="Shared tasks"
                    />
                    <KpiTile
                      label="Individual"
                      value={String(
                        teamAnalyticsQ.data.summary.individualTaskInstanceCount,
                      )}
                      hint={`${teamAnalyticsQ.data.summary.individualBatchCount} batches`}
                    />
                    <KpiTile
                      label="Team Approved"
                      value={String(teamAnalyticsQ.data.summary.approvedCount)}
                      accent="success"
                    />
                    <KpiTile
                      label="Team Overdue"
                      value={String(teamAnalyticsQ.data.summary.overdueCount)}
                      accent={
                        teamAnalyticsQ.data.summary.overdueCount > 0
                          ? 'error'
                          : undefined
                      }
                    />
                    <KpiTile
                      label="Team On-Time"
                      value={
                        teamAnalyticsQ.data.summary.onTimeCompletionRate !== null
                          ? `${teamAnalyticsQ.data.summary.onTimeCompletionRate}%`
                          : 'N/A'
                      }
                      hint={
                        teamAnalyticsQ.data.summary.avgCompletionDurationHours !==
                        null
                          ? `Avg ${teamAnalyticsQ.data.summary.avgCompletionDurationHours}h`
                          : undefined
                      }
                    />
                  </View>

                  {teamAnalyticsQ.data.teams.length === 0 ? (
                    <AppText variant="caption" color="textSecondary">
                      No teams created yet.
                    </AppText>
                  ) : (
                    teamAnalyticsQ.data.teams.map(team => (
                      <Pressable
                        key={team.teamId}
                        onPress={() =>
                          navigation.navigate('TeamDetails', { teamId: team.teamId })
                        }
                        style={styles.empRow}>
                        <View style={styles.empTop}>
                          <AppText variant="bodyMedium">
                            {team.teamName}
                            {!team.isTeamActive ? ' (Inactive)' : ''}
                          </AppText>
                          <AppText variant="micro" color="accentPrimary">
                            {team.onTimeCompletionRate !== null
                              ? `${team.onTimeCompletionRate}% on-time`
                              : `${team.teamTasksAssigned} tasks`}
                          </AppText>
                        </View>
                        <AppText variant="micro" color="textSecondary">
                          {team.currentActiveMembers} members · Lead:{' '}
                          {team.leadName ?? 'None'} · Collab{' '}
                          {team.collaborativeTaskCount} · Indiv{' '}
                          {team.individualTaskInstanceCount} · Approved{' '}
                          {team.approvedCount} · Overdue {team.overdueCount}
                        </AppText>
                      </Pressable>
                    ))
                  )}

                  {teamAnalyticsQ.data.employeeWorkload.length > 0 ? (
                    <View style={{ marginTop: spacing.sm }}>
                      <AppText variant="micro" color="textSecondary">
                        TEAM WORKLOAD BY EMPLOYEE
                      </AppText>
                      {teamAnalyticsQ.data.employeeWorkload.map(w => (
                        <View key={w.employeeId} style={styles.empRow}>
                          <View style={styles.empTop}>
                            <AppText variant="bodyMedium">{w.fullName}</AppText>
                            <AppText variant="micro" color="textSecondary">
                              {w.approvedCount} approved · {w.overdueCount} overdue
                            </AppText>
                          </View>
                          <AppText variant="micro" color="textSecondary">
                            Collaborative participations:{' '}
                            {w.collaborativeParticipations} · Individual
                            instances: {w.individualInstances}
                          </AppText>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </>
              )}
            </AppCard>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
};

const KpiTile: React.FC<{
  label: string;
  value: string;
  hint?: string;
  accent?: 'success' | 'error';
}> = ({ label, value, hint, accent }) => (
  <View style={styles.kpiTile}>
    <AppText variant="h1" color={accent ?? 'textPrimary'} tabularNums>
      {value}
    </AppText>
    <AppText variant="micro" color="textSecondary">
      {label}
    </AppText>
    {hint ? (
      <AppText variant="micro" color="textSecondary">
        {hint}
      </AppText>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  privacyBanner: { marginBottom: spacing.md },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  halfBtn: { flex: 1 },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  kpiTile: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: 96,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  perfCard: { marginBottom: spacing.md },
  perfTitle: { marginBottom: spacing.xs },
  filterRow: { gap: spacing.xs, marginBottom: spacing.xs },
  filterChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
  },
  filterChipActive: { backgroundColor: colors.textPrimary },
  empRow: {
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.bgSecondary,
    gap: 2,
  },
  empTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
