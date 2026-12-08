import React, { useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react-native';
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
  useAdminOrgMonthlyReport,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { BreakdownBarList } from '../components/BreakdownBarList';
import { InteractiveTrendChart } from '../components/InteractiveTrendChart';
import { PeriodComparisonCard } from '../components/PeriodComparisonCard';
import { StatusDonutChart } from '../components/StatusDonutChart';

export const AdminOrgMonthlyReportScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [selected, setSelected] = useState(() => {
    const now = new Date();
    let m = now.getMonth();
    let y = now.getFullYear();
    if (m === 0) {
      m = 12;
      y -= 1;
    }
    return { year: y, month: m };
  });
  const [exporting, setExporting] = useState(false);

  const reportQ = useAdminOrgMonthlyReport(selected.year, selected.month);
  const report = reportQ.data;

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
      const csv = await exportAdminOrgAnalyticsCsv({
        preset: 'custom',
        from: report.reportMeta.periodStart,
        to: report.reportMeta.periodEnd,
      });
      await Share.share({
        title: `Organization Monthly Report — ${report.reportMeta.monthLabel}`,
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
        title="Organization Monthly Report"
        subtitle="Organization performance only"
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <AppCard variant="surface" style={styles.monthBar}>
          <Pressable
            accessibilityLabel="Previous org report month"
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
            accessibilityLabel="Next org report month"
            onPress={() => stepMonth(1)}
            style={styles.navBtn}>
            <ChevronRight size={18} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
        </AppCard>

        {report ? (
          <AppButton
            label="Export Month Organization CSV"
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
            title="Could not load organization report"
            message="Please check your connection and try again."
            onRetry={reportQ.refetch}
          />
        ) : (
          <>
            <AppCard variant="sand" style={styles.cardGap}>
              <AppText variant="micro" color="accentPrimary">
                ORGANIZATION OVERVIEW (EMPLOYEE PERSONAL TASKS EXCLUDED)
              </AppText>
              <View style={styles.summaryRow}>
                <MiniStat label="Assigned" value={String(report.overview.assignedTasks)} />
                <MiniStat label="Approved" value={String(report.overview.approved)} />
                <MiniStat label="Overdue" value={String(report.overview.overdue)} />
                <MiniStat
                  label="On-Time"
                  value={
                    report.overview.onTimeSubmissionRate !== null
                      ? `${report.overview.onTimeSubmissionRate}%`
                      : 'N/A'
                  }
                />
              </View>
            </AppCard>

            <PeriodComparisonCard
              currentLabel={report.reportMeta.monthLabel}
              previousLabel="Previous Month"
              currentCount={report.overview.approved}
              previousCount={report.comparisonWithPreviousMonth.previousApproved}
              countDelta={report.comparisonWithPreviousMonth.approvedDelta}
              currentRate={report.overview.approvalRate}
              previousRate={report.comparisonWithPreviousMonth.previousApprovalRate}
              rateDelta={report.comparisonWithPreviousMonth.approvalRateDelta}
              metricUnitLabel="Approved"
              partialPeriodWarning={
                !report.reportMeta.isCompleteMonth
                  ? 'Calendar month in progress.'
                  : null
              }
            />

            <InteractiveTrendChart
              title="Monthly Approval Trend"
              data={report.trendSeries.map(p => ({
                key: p.key,
                label: p.label,
                primaryValue: p.approvedCount,
                secondaryValue: p.submittedCount,
                previousValue: p.previousApprovedCount,
              }))}
              primaryLabel="Approved"
              secondaryLabel="Submitted"
              granularity="daily"
            />

            <StatusDonutChart
              title="Monthly Organization Status"
              total={report.statusDistribution.total}
              overdueCount={report.statusDistribution.overdueCount}
              slices={report.statusDistribution.slices}
            />

            <BreakdownBarList
              title="Employee Workload Share"
              emptyMessage="No employee assignments in this month."
              items={report.workloadDistribution.map(w => ({
                key: w.employeeId,
                label: w.fullName,
                total: report.overview.assignedTasks || 1,
                completed: w.assignedCount,
                rate: w.sharePercent,
                color: colors.accentPrimary,
              }))}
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
  cardGap: { marginBottom: spacing.md },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  mini: { alignItems: 'center', flex: 1 },
});
