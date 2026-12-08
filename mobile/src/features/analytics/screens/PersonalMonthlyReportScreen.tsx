import React, { useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  ErrorState,
  LoadingState,
} from '../../../components';
import {
  exportPersonalAnalyticsCsv,
  useEmployeeOwnOrgAnalytics,
  usePersonalMonthlyReport,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { BreakdownBarList } from '../components/BreakdownBarList';
import { CalendarHeatmap } from '../components/CalendarHeatmap';
import { InteractiveTrendChart } from '../components/InteractiveTrendChart';
import { PeriodComparisonCard } from '../components/PeriodComparisonCard';
import { StatusDonutChart } from '../components/StatusDonutChart';

export const PersonalMonthlyReportScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const user = useAppSelector(state => state.auth.user);
  const [selected, setSelected] = useState(() => {
    const now = new Date();
    let m = now.getMonth(); // previous completed month index (0..11) -> 1..12
    let y = now.getFullYear();
    if (m === 0) {
      m = 12;
      y -= 1;
    }
    return { year: y, month: m };
  });
  const [exporting, setExporting] = useState(false);

  const reportQ = usePersonalMonthlyReport(selected.year, selected.month);
  const report = reportQ.data;

  // For Employees, also show strictly separate Section A Organization Task Performance for the exact same month
  const orgQ = useEmployeeOwnOrgAnalytics(
    report
      ? {
          preset: 'custom',
          from: report.reportMeta.periodStart,
          to: report.reportMeta.periodEnd,
          granularity: 'daily',
        }
      : { preset: 'last_month' },
  );

  const stepMonth = (delta: number) => {
    let m = selected.month + delta;
    let y = selected.year;
    while (m < 1) {
      m += 12;
      y -= 1;
    }
    while (m > 12) {
      m -= 12;
      y += 1;
    }
    setSelected({ year: y, month: m });
  };

  const handleExport = async () => {
    if (!report || exporting) return;
    setExporting(true);
    try {
      const csv = await exportPersonalAnalyticsCsv({
        preset: 'custom',
        from: report.reportMeta.periodStart,
        to: report.reportMeta.periodEnd,
      });
      await Share.share({
        title: `Personal Monthly Report — ${report.reportMeta.monthLabel}`,
        message: csv,
      });
    } catch {
      // Ignore dismiss
    } finally {
      setExporting(false);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Monthly Productivity Report"
        subtitle="Personal summary & monthly comparison"
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <AppCard variant="surface" style={styles.monthBar}>
          <Pressable
            accessibilityLabel="Previous month report"
            onPress={() => stepMonth(-1)}
            style={styles.navBtn}>
            <ChevronLeft size={18} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
          <View style={styles.monthCenter}>
            <AppText variant="h2">
              {report?.reportMeta.monthLabel ?? `${selected.month}/${selected.year}`}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              {report?.reportMeta.isCompleteMonth
                ? 'Completed calendar month'
                : 'Month in progress (partial)'}
            </AppText>
          </View>
          <Pressable
            accessibilityLabel="Next month report"
            onPress={() => stepMonth(1)}
            style={styles.navBtn}>
            <ChevronRight size={18} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
        </AppCard>

        {report ? (
          <AppButton
            label="Export Month Personal CSV"
            variant="secondary"
            loading={exporting}
            leftIcon={<Download size={15} color={colors.textPrimary} strokeWidth={1.75} />}
            onPress={handleExport}
            style={styles.exportBtn}
          />
        ) : null}

        {reportQ.isLoading ? (
          <LoadingState rows={4} />
        ) : reportQ.error || !report ? (
          <ErrorState
            title="Could not load monthly report"
            message="Please check your connection and try again."
            onRetry={reportQ.refetch}
          />
        ) : (
          <>
            {user?.role === 'EMPLOYEE' && orgQ.data ? (
              <AppCard variant="sand" style={styles.orgSectionCard}>
                <AppText variant="micro" color="accentPrimary">
                  SECTION A · ORGANIZATION ASSIGNED TASKS (SEPARATE DOMAIN)
                </AppText>
                <View style={styles.summaryRow}>
                  <MiniStat label="Assigned" value={String(orgQ.data.kpis.assigned)} />
                  <MiniStat label="Approved" value={String(orgQ.data.kpis.approved)} />
                  <MiniStat label="Overdue" value={String(orgQ.data.kpis.overdue)} />
                  <MiniStat
                    label="On-Time"
                    value={
                      orgQ.data.kpis.onTimeSubmissionRate !== null
                        ? `${orgQ.data.kpis.onTimeSubmissionRate}%`
                        : 'N/A'
                    }
                  />
                </View>
              </AppCard>
            ) : null}

            <AppCard variant="surface" style={styles.orgSectionCard}>
              <AppText variant="micro" color="accentSage">
                MY PERSONAL PRODUCTIVITY (PRIVATE TO YOU)
              </AppText>
              <View style={styles.summaryRow}>
                <MiniStat label="Total" value={String(report.overview.totalTasks)} />
                <MiniStat label="Completed" value={String(report.overview.completedTasks)} />
                <MiniStat label="Pending" value={String(report.overview.pendingTasks)} />
                <MiniStat label="Rate" value={`${report.overview.completionRate}%`} />
              </View>
            </AppCard>

            <PeriodComparisonCard
              currentLabel={report.reportMeta.monthLabel}
              previousLabel="Previous Month"
              currentCount={report.overview.completedTasks}
              previousCount={report.comparisonWithPreviousMonth.previousCompleted}
              countDelta={report.comparisonWithPreviousMonth.completedDelta}
              currentRate={report.overview.completionRate}
              previousRate={report.comparisonWithPreviousMonth.previousCompletionRate}
              rateDelta={report.comparisonWithPreviousMonth.completionRateDelta}
              partialPeriodWarning={
                !report.reportMeta.isCompleteMonth
                  ? 'This calendar month has not finished yet.'
                  : null
              }
            />

            <InteractiveTrendChart
              title="Daily Completion Trend"
              data={report.trendSeries.map(p => ({
                key: p.key,
                label: p.label,
                primaryValue: p.completedCount,
                secondaryValue: p.createdCount,
                previousValue: p.previousCompletedCount,
              }))}
              primaryLabel="Completed"
              secondaryLabel="Scheduled"
              granularity="daily"
            />

            <StatusDonutChart
              title="Monthly Status Distribution"
              total={report.statusDistribution.total}
              overdueCount={report.statusDistribution.overdueCount}
              overdueNote={report.statusDistribution.overdueNote}
              slices={report.statusDistribution.slices}
            />

            <BreakdownBarList
              title="Category Breakdown"
              emptyMessage="No personal tasks categorized this month."
              items={report.categoryBreakdown.map(c => ({
                key: c.categoryId ?? 'uncategorized',
                label: c.name,
                total: c.total,
                completed: c.completed,
                rate: c.completionRate,
                color: c.color,
              }))}
            />

            <BreakdownBarList
              title="Priority Breakdown"
              emptyMessage="No tasks in this month."
              items={report.priorityBreakdown.map(p => ({
                key: p.priority,
                label: p.priority,
                total: p.total,
                completed: p.completed,
                rate: p.completionRate,
              }))}
            />

            <CalendarHeatmap
              heatmap={report.calendarHeatmap}
              onChangeMonth={(y, m) => setSelected({ year: y, month: m })}
            />
          </>
        )}
      </ScrollView>
    </View>
  );
};

const MiniStat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={styles.mini}>
    <AppText variant="h2" tabularNums>
      {value}
    </AppText>
    <AppText variant="micro" color="textSecondary">
      {label}
    </AppText>
  </View>
);

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  navBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCenter: { alignItems: 'center' },
  exportBtn: { marginBottom: spacing.md },
  orgSectionCard: { marginBottom: spacing.md },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  mini: { alignItems: 'center', flex: 1 },
});
