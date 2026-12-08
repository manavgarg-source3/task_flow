import React from 'react';
import { StyleSheet, View } from 'react-native';
import { TrendingDown, TrendingUp } from 'lucide-react-native';
import { AppCard, AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';

export interface PeriodComparisonCardProps {
  currentLabel: string;
  previousLabel: string;
  currentCount: number;
  previousCount: number;
  countDelta: number;
  currentRate: number;
  previousRate: number;
  rateDelta: number;
  metricUnitLabel?: string;
  partialPeriodWarning?: string | null;
}

export const PeriodComparisonCard: React.FC<PeriodComparisonCardProps> = ({
  currentLabel,
  previousLabel,
  currentCount,
  previousCount,
  countDelta,
  currentRate,
  previousRate,
  rateDelta,
  metricUnitLabel = 'Completed',
  partialPeriodWarning,
}) => {
  const positiveCount = countDelta >= 0;
  const positiveRate = rateDelta >= 0;

  return (
    <AppCard variant="sand" style={styles.card}>
      <AppText variant="h2" style={styles.title}>
        Period Comparison
      </AppText>
      <AppText variant="micro" color="textSecondary" style={styles.sub}>
        {currentLabel} vs {previousLabel}
      </AppText>

      <View style={styles.row}>
        <View style={styles.cell}>
          <AppText variant="micro" color="textSecondary">
            {metricUnitLabel}
          </AppText>
          <AppText variant="h1" tabularNums>
            {currentCount}
          </AppText>
          <View style={styles.deltaRow}>
            {positiveCount ? (
              <TrendingUp size={13} color={colors.success} strokeWidth={2} />
            ) : (
              <TrendingDown size={13} color={colors.error} strokeWidth={2} />
            )}
            <AppText
              variant="micro"
              color={positiveCount ? 'success' : 'error'}
              style={styles.deltaText}>
              {countDelta >= 0 ? `+${countDelta}` : countDelta} (prev {previousCount})
            </AppText>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.cell}>
          <AppText variant="micro" color="textSecondary">
            Completion Rate
          </AppText>
          <AppText variant="h1" tabularNums>
            {currentRate}%
          </AppText>
          <View style={styles.deltaRow}>
            {positiveRate ? (
              <TrendingUp size={13} color={colors.success} strokeWidth={2} />
            ) : (
              <TrendingDown size={13} color={colors.error} strokeWidth={2} />
            )}
            <AppText
              variant="micro"
              color={positiveRate ? 'success' : 'error'}
              style={styles.deltaText}>
              {rateDelta >= 0 ? `+${rateDelta}%` : `${rateDelta}%`} (prev {previousRate}%)
            </AppText>
          </View>
        </View>
      </View>

      {partialPeriodWarning ? (
        <View style={styles.warnBox}>
          <AppText variant="micro" color="accentPrimary">
            {partialPeriodWarning}
          </AppText>
        </View>
      ) : null}
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  title: { marginBottom: 2 },
  sub: { marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center' },
  cell: { flex: 1 },
  divider: {
    width: 1,
    height: 48,
    backgroundColor: colors.border,
    marginHorizontal: spacing.md,
  },
  deltaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  deltaText: { marginLeft: 4 },
  warnBox: {
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
});
