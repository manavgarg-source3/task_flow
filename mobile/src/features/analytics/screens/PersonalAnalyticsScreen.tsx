import React, { useState } from 'react';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BarChart3, Download, FileText, Flame, Repeat } from 'lucide-react-native';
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
  usePersonalAnalyticsSummary,
  usePersonalCalendarHeatmap,
  usePersonalCategoryBreakdown,
  usePersonalPriorityBreakdown,
  usePersonalRecurrenceConsistency,
  usePersonalStatusDistribution,
  usePersonalTrends,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { AnalyticsGranularity, AnalyticsPreset } from '../../../types/domain';
import { BreakdownBarList } from '../components/BreakdownBarList';
import { CalendarHeatmap } from '../components/CalendarHeatmap';
import { DateRangeFilterBar } from '../components/DateRangeFilterBar';
import { InteractiveTrendChart } from '../components/InteractiveTrendChart';
import { PeriodComparisonCard } from '../components/PeriodComparisonCard';
import { StatusDonutChart } from '../components/StatusDonutChart';

export const PersonalAnalyticsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [preset, setPreset] = useState<AnalyticsPreset>('this_month');
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('daily');
  const [customFrom, setCustomFrom] = useState(
    () => new Date(Date.now() - 14 * 86_400_000),
  );
  const [customTo, setCustomTo] = useState(() => new Date());
  const [heatmapMonth, setHeatmapMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const [exporting, setExporting] = useState(false);

  const rangeParams = {
    preset,
    granularity,
    ...(preset === 'custom'
      ? { from: customFrom.toISOString(), to: customTo.toISOString() }
      : {}),
  };

  const summaryQ = usePersonalAnalyticsSummary(rangeParams);
  const trendsQ = usePersonalTrends(rangeParams);
  const statusQ = usePersonalStatusDistribution(rangeParams);
  const categoriesQ = usePersonalCategoryBreakdown(rangeParams);
  const prioritiesQ = usePersonalPriorityBreakdown(rangeParams);
  const recurrenceQ = usePersonalRecurrenceConsistency(rangeParams);
  const heatmapQ = usePersonalCalendarHeatmap(
    heatmapMonth.year,
    heatmapMonth.month,
  );

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const csv = await exportPersonalAnalyticsCsv(rangeParams);
      await Share.share({
        title: 'My Personal Productivity Export (CSV)',
        message: csv,
      });
    } catch {
      // Ignore user cancel or share dismissal
    } finally {
      setExporting(false);
    }
  };

  const summary = summaryQ.data;
  const isLoading = summaryQ.isLoading || trendsQ.isLoading;
  const hasError = Boolean(summaryQ.error && !summary);

  const retryAll = () => {
    summaryQ.refetch();
    trendsQ.refetch();
    statusQ.refetch();
    categoriesQ.refetch();
    prioritiesQ.refetch();
    recurrenceQ.refetch();
    heatmapQ.refetch();
  };

  const trendData = (trendsQ.data?.series ?? []).map(p => ({
    key: p.key,
    label: p.label,
    primaryValue: p.completedCount,
    secondaryValue: p.createdCount,
    previousValue: p.previousCompletedCount,
  }));

  return (
    <View style={styles.root}>
      <AppHeader
        title="My Productivity"
        subtitle="Personal analytics (Private to you)"
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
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
            label="Monthly Report"
            variant="secondary"
            leftIcon={<FileText size={15} color={colors.textPrimary} strokeWidth={1.75} />}
            onPress={() => navigation.navigate('PersonalMonthlyReport')}
            style={styles.halfBtn}
          />
          <AppButton
            label="Export CSV"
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
            title="Could not load personal analytics"
            message="Check your connection and retry."
            onRetry={retryAll}
          />
        ) : summary ? (
          <>
            {/* KPI Grid */}
            <View style={styles.kpiGrid}>
              <KpiTile label="Total Items" value={String(summary.kpis.totalTasks)} />
              <KpiTile
                label="Completed"
                value={String(summary.kpis.completedTasks)}
                accent="success"
              />
              <KpiTile
                label="Pending"
                value={String(summary.kpis.pendingTasks)}
                accent="accentPrimary"
              />
              <KpiTile
                label="Overdue"
                value={String(summary.kpis.overdueTasks)}
                accent="error"
              />
              <KpiTile
                label="Completion Rate"
                value={`${summary.kpis.completionRate}%`}
                hint={
                  summary.kpis.onTimeCompletionRate !== null
                    ? `${summary.kpis.onTimeCompletionRate}% on time`
                    : 'No due dates'
                }
              />
              <KpiTile
                label="Active Streak"
                value={`${summary.kpis.currentStreakDays}d`}
                hint={`Best: ${summary.kpis.longestStreakDays}d`}
                icon={<Flame size={13} color={colors.accentPrimary} strokeWidth={2} />}
              />
            </View>

            <AppCard variant="sand" style={styles.defCard}>
              <View style={styles.defHeader}>
                <BarChart3 size={14} color={colors.accentSage} strokeWidth={1.75} />
                <AppText variant="micro" color="accentSage" style={styles.defTitle}>
                  Metric Transparency
                </AppText>
              </View>
              <AppText variant="micro" color="textSecondary">
                {summary.definitions.completionRateFormula}
              </AppText>
              <AppText variant="micro" color="textSecondary" style={styles.defLine}>
                Planned estimate completed: {summary.kpis.plannedEstimatedMinutes} min (planned
                estimate, not tracked actual time).
              </AppText>
            </AppCard>

            {/* Interactive Trend Chart */}
            <InteractiveTrendChart
              title="Productivity Trend"
              subtitle="Completed personal tasks & occurrences over time"
              data={trendData}
              primaryLabel="Completed"
              secondaryLabel="Scheduled"
              previousLabel={summary.period.prevLabel}
              granularity={granularity}
              onChangeGranularity={setGranularity}
            />

            {/* Status Distribution Donut */}
            {statusQ.data ? (
              <StatusDonutChart
                title="Status Distribution"
                total={statusQ.data.total}
                overdueCount={statusQ.data.overdueCount}
                overdueNote={statusQ.data.overdueNote}
                slices={statusQ.data.slices}
              />
            ) : null}

            {/* Calendar Heatmap */}
            <CalendarHeatmap
              heatmap={heatmapQ.data}
              onChangeMonth={(y, m) => setHeatmapMonth({ year: y, month: m })}
            />

            {/* Category Breakdown */}
            <BreakdownBarList
              title="Category Breakdown"
              emptyMessage="No categorized personal tasks in this period."
              items={(categoriesQ.data ?? []).map(c => ({
                key: c.categoryId ?? 'uncategorized',
                label: c.name,
                total: c.total,
                completed: c.completed,
                rate: c.completionRate,
                color: c.color,
                subtitle:
                  c.plannedMinutes > 0
                    ? `Planned est: ${c.plannedMinutes} min`
                    : undefined,
              }))}
            />

            {/* Priority Breakdown */}
            <BreakdownBarList
              title="Priority Breakdown"
              emptyMessage="No tasks across priorities in this period."
              items={(prioritiesQ.data ?? []).map(p => ({
                key: p.priority,
                label: `${p.priority.charAt(0)}${p.priority.slice(1).toLowerCase()}`,
                total: p.total,
                completed: p.completed,
                rate: p.completionRate,
                color:
                  p.priority === 'URGENT'
                    ? colors.error
                    : p.priority === 'HIGH'
                      ? colors.accentPrimary
                      : colors.accentSage,
              }))}
            />

            {/* Recurring Task Consistency */}
            {recurrenceQ.data ? (
              <AppCard variant="surface" style={styles.recCard}>
                <View style={styles.recHeader}>
                  <Repeat size={16} color={colors.accentSage} strokeWidth={1.75} />
                  <AppText variant="h2" style={styles.recHeading}>
                    Recurring Task Consistency
                  </AppText>
                </View>

                <View style={styles.recGrid}>
                  <MiniMetric
                    label="Consistency"
                    value={
                      recurrenceQ.data.consistencyRate !== null
                        ? `${recurrenceQ.data.consistencyRate}%`
                        : 'N/A'
                    }
                  />
                  <MiniMetric label="Completed" value={String(recurrenceQ.data.completed)} />
                  <MiniMetric label="Skipped" value={String(recurrenceQ.data.skipped)} />
                  <MiniMetric label="Missed" value={String(recurrenceQ.data.missed)} />
                </View>

                <AppText variant="micro" color="textSecondary" style={styles.recNote}>
                  {recurrenceQ.data.ruleNote} (Upcoming future occurrences:{' '}
                  {recurrenceQ.data.futurePending})
                </AppText>
              </AppCard>
            ) : null}

            {/* Previous Period Comparison */}
            <PeriodComparisonCard
              currentLabel={summary.period.label}
              previousLabel={summary.period.prevLabel}
              currentCount={summary.kpis.completedTasks}
              previousCount={summary.comparison.previousCompleted}
              countDelta={summary.comparison.completedDelta}
              currentRate={summary.kpis.completionRate}
              previousRate={summary.comparison.previousCompletionRate}
              rateDelta={summary.comparison.completionRateDelta}
              partialPeriodWarning={summary.comparison.isPartialPeriodWarning}
            />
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
  accent?: 'success' | 'error' | 'accentPrimary';
  icon?: React.ReactNode;
}> = ({ label, value, hint, accent, icon }) => (
  <View style={styles.kpiTile}>
    <View style={styles.kpiTop}>
      <AppText variant="h1" color={accent ?? 'textPrimary'} tabularNums>
        {value}
      </AppText>
      {icon}
    </View>
    <AppText variant="micro" color="textSecondary">
      {label}
    </AppText>
    {hint ? (
      <AppText variant="micro" color="textSecondary" style={styles.kpiHint}>
        {hint}
      </AppText>
    ) : null}
  </View>
);

const MiniMetric: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={styles.miniMetric}>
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
  kpiTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  kpiHint: { marginTop: 2, fontSize: 10 },
  defCard: { marginBottom: spacing.md },
  defHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  defTitle: { marginLeft: 5 },
  defLine: { marginTop: 4 },
  recCard: { marginBottom: spacing.md },
  recHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  recHeading: { marginLeft: 6 },
  recGrid: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.xs },
  miniMetric: { alignItems: 'center', flex: 1 },
  recNote: { marginTop: 4 },
});
