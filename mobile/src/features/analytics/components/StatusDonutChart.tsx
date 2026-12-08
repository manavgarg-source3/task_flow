import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { AppCard, AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { StatusDistributionSlice } from '../../../types/domain';

export interface StatusDonutChartProps {
  title: string;
  total: number;
  overdueCount: number;
  overdueNote?: string;
  slices: StatusDistributionSlice[];
}

export const StatusDonutChart: React.FC<StatusDonutChartProps> = ({
  title,
  total,
  overdueCount,
  overdueNote,
  slices,
}) => {
  const size = 128;
  const strokeWidth = 18;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const nonZero = slices.filter(s => s.count > 0);

  let cumulativeOffset = 0;

  return (
    <AppCard variant="surface" style={styles.card}>
      <View style={styles.header}>
        <AppText variant="h2">{title}</AppText>
        <View style={styles.overduePill}>
          <AppText variant="micro" color="error">
            Overdue: {overdueCount}
          </AppText>
        </View>
      </View>

      {total === 0 ? (
        <View style={styles.emptyBox}>
          <AppText variant="caption" color="textSecondary">
            No tasks recorded in this selected period.
          </AppText>
        </View>
      ) : (
        <View style={styles.body}>
          <View style={styles.ringWrap}>
            <Svg width={size} height={size}>
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={colors.bgSecondary}
                strokeWidth={strokeWidth}
              />
              {nonZero.map(slice => {
                const segLength = (slice.count / Math.max(1, total)) * circumference;
                const strokeDasharray = `${segLength} ${circumference - segLength}`;
                const dashOffset = -cumulativeOffset;
                cumulativeOffset += segLength;
                return (
                  <Circle
                    key={slice.key}
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={strokeWidth}
                    strokeDasharray={strokeDasharray}
                    strokeDashoffset={dashOffset}
                    originX={size / 2}
                    originY={size / 2}
                    rotation={-90}
                  />
                );
              })}
            </Svg>
            <View style={styles.centerOverlay}>
              <AppText variant="h2" tabularNums>
                {total}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Total
              </AppText>
            </View>
          </View>

          <View style={styles.legendCol}>
            {slices.map(slice => (
              <View key={slice.key} style={styles.legendRow}>
                <View style={styles.legendLeft}>
                  <View style={[styles.dot, { backgroundColor: slice.color }]} />
                  <AppText variant="micro" color="textPrimary">
                    {slice.label}
                  </AppText>
                </View>
                <AppText variant="micro" color="textSecondary" tabularNums>
                  {slice.count} ({slice.percentage}%)
                </AppText>
              </View>
            ))}
          </View>
        </View>
      )}

      {overdueNote ? (
        <AppText variant="micro" color="textSecondary" style={styles.note}>
          {overdueNote}
        </AppText>
      ) : null}
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  overduePill: {
    backgroundColor: colors.statusRejectedBg,
    borderWidth: 1,
    borderColor: colors.statusRejectedBorder,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  emptyBox: {
    paddingVertical: spacing.lg,
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
  },
  body: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.md,
  },
  ringWrap: {
    width: 128,
    height: 128,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerOverlay: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendCol: { flex: 1, minWidth: 165, gap: 6 },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  legendLeft: { flexDirection: 'row', alignItems: 'center' },
  dot: {
    width: 9,
    height: 9,
    borderRadius: radius.full,
    marginRight: 6,
  },
  note: { marginTop: spacing.sm },
});
