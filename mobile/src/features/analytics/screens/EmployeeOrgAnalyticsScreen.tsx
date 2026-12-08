import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AppCard, AppHeader, AppText, ErrorState, LoadingState } from '../../../components';
import { useEmployeeOwnOrgAnalytics } from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { AnalyticsGranularity, AnalyticsPreset } from '../../../types/domain';
import { DateRangeFilterBar } from '../components/DateRangeFilterBar';
import { InteractiveTrendChart } from '../components/InteractiveTrendChart';
import { PeriodComparisonCard } from '../components/PeriodComparisonCard';

export const EmployeeOrgAnalyticsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [preset, setPreset] = useState<AnalyticsPreset>('this_month');
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('daily');
  const [customFrom, setCustomFrom] = useState(
    () => new Date(Date.now() - 14 * 86_400_000),
  );
  const [customTo, setCustomTo] = useState(() => new Date());

  const { data, isLoading, error, refetch } = useEmployeeOwnOrgAnalytics({
    preset,
    granularity,
    ...(preset === 'custom'
      ? { from: customFrom.toISOString(), to: customTo.toISOString() }
      : {}),
  });

  return (
    <View style={styles.root}>
      <AppHeader
        title="My Organization Performance"
        subtitle="Assigned organization tasks only"
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <DateRangeFilterBar
          preset={preset}
          customFrom={customFrom}
          customTo={customTo}
          periodLabel={data?.period.label}
          isPartialPeriod={data?.period.isPartialPeriod}
          onSelectPreset={setPreset}
          onChangeCustomRange={(f, t) => {
            setCustomFrom(f);
            setCustomTo(t);
          }}
        />

        {isLoading ? (
          <LoadingState rows={3} />
        ) : error || !data ? (
          <ErrorState
            title="Could not load organization performance"
            message="Please check your connection and try again."
            onRetry={refetch}
          />
        ) : (
          <>
            <AppCard variant="sand" style={styles.domainBanner}>
              <AppText variant="micro" color="accentPrimary">
                Organization Work Only — Personal productivity is tracked separately in My
                Productivity.
              </AppText>
            </AppCard>

            <View style={styles.kpiGrid}>
              <KpiCell label="Assigned" value={String(data.kpis.assigned)} />
              <KpiCell
                label="Approved"
                value={String(data.kpis.approved)}
                color="success"
              />
              <KpiCell label="Submitted" value={String(data.kpis.submitted)} />
              <KpiCell label="Rejected" value={String(data.kpis.rejected)} color="error" />
              <KpiCell label="Overdue" value={String(data.kpis.overdue)} color="error" />
              <KpiCell
                label="On-Time"
                value={
                  data.kpis.onTimeSubmissionRate !== null
                    ? `${data.kpis.onTimeSubmissionRate}%`
                    : 'N/A'
                }
              />
            </View>

            <InteractiveTrendChart
              title="Organization Completion Trend"
              subtitle="Approved vs submitted work over time"
              data={data.trendSeries.map(p => ({
                key: p.key,
                label: p.label,
                primaryValue: p.approvedCount,
                secondaryValue: p.submittedCount,
              }))}
              primaryLabel="Approved"
              secondaryLabel="Submitted"
              granularity={granularity}
              onChangeGranularity={setGranularity}
              defaultMode="bar"
            />

            <PeriodComparisonCard
              currentLabel={data.period.label}
              previousLabel={data.period.prevLabel}
              currentCount={data.kpis.approved}
              previousCount={data.comparison.previousApproved}
              countDelta={data.comparison.approvedDelta}
              currentRate={data.kpis.approvalRate}
              previousRate={data.comparison.previousApprovalRate}
              rateDelta={data.comparison.approvalRateDelta}
              metricUnitLabel="Approved"
            />
          </>
        )}
      </ScrollView>
    </View>
  );
};

const KpiCell: React.FC<{
  label: string;
  value: string;
  color?: 'success' | 'error';
}> = ({ label, value, color }) => (
  <View style={styles.kpiTile}>
    <AppText variant="h1" color={color ?? 'textPrimary'} tabularNums>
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
  domainBanner: { marginBottom: spacing.md },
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
});
