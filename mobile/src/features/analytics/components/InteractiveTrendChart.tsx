import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Line,
  Path,
  Rect,
  Text as SvgText,
} from 'react-native-svg';
import { AppCard, AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { AnalyticsGranularity } from '../../../types/domain';

export interface TrendChartDatum {
  key: string;
  label: string;
  primaryValue: number;
  secondaryValue?: number;
  previousValue?: number;
}

export interface InteractiveTrendChartProps {
  title: string;
  subtitle?: string;
  data: TrendChartDatum[];
  primaryLabel: string;
  secondaryLabel?: string;
  previousLabel?: string;
  granularity: AnalyticsGranularity;
  onChangeGranularity?: (g: AnalyticsGranularity) => void;
  defaultMode?: 'line' | 'bar';
}

const GRANULARITIES: Array<{ key: AnalyticsGranularity; label: string }> = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
];

export const InteractiveTrendChart: React.FC<InteractiveTrendChartProps> = ({
  title,
  subtitle,
  data,
  primaryLabel,
  secondaryLabel,
  previousLabel = 'Previous period',
  granularity,
  onChangeGranularity,
  defaultMode = 'line',
}) => {
  const [chartMode, setChartMode] = useState<'line' | 'bar'>(defaultMode);
  const [showPrev, setShowPrev] = useState(true);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [width, setWidth] = useState(320);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width);
    if (w > 120 && w !== width) setWidth(w);
  };

  const chartHeight = 172;
  const padLeft = 28;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 26;
  const innerW = Math.max(80, width - padLeft - padRight);
  const innerH = chartHeight - padTop - padBottom;

  const maxVal = useMemo(() => {
    let m = 4;
    for (const d of data) {
      m = Math.max(m, d.primaryValue, d.secondaryValue ?? 0, d.previousValue ?? 0);
    }
    return Math.ceil(m * 1.15);
  }, [data]);

  const points = useMemo(() => {
    if (data.length === 0) return [];
    const step = data.length === 1 ? innerW / 2 : innerW / Math.max(1, data.length - 1);
    return data.map((d, idx) => {
      const x =
        chartMode === 'bar'
          ? padLeft + ((idx + 0.5) / Math.max(1, data.length)) * innerW
          : data.length === 1
            ? padLeft + innerW / 2
            : padLeft + idx * step;
      const yPrimary = padTop + innerH - (d.primaryValue / maxVal) * innerH;
      const yPrev =
        d.previousValue !== undefined
          ? padTop + innerH - (d.previousValue / maxVal) * innerH
          : undefined;
      return { ...d, idx, x, yPrimary, yPrev };
    });
  }, [data, innerW, innerH, maxVal, chartMode]);

  const linePath = useMemo(() => {
    if (points.length === 0) return '';
    return points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yPrimary.toFixed(1)}`)
      .join(' ');
  }, [points]);

  const prevPath = useMemo(() => {
    if (!showPrev || points.length === 0) return '';
    return points
      .filter(p => p.yPrev !== undefined)
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${(p.yPrev ?? 0).toFixed(1)}`,
      )
      .join(' ');
  }, [points, showPrev]);

  const activeDatum =
    selectedIdx !== null && data[selectedIdx]
      ? data[selectedIdx]
      : data.length > 0
        ? data[data.length - 1]
        : null;

  const hasAnyValues = data.some(
    d => d.primaryValue > 0 || (d.secondaryValue ?? 0) > 0 || (d.previousValue ?? 0) > 0,
  );

  const labelStep = Math.max(1, Math.ceil(data.length / 5));

  return (
    <AppCard variant="surface" style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleCol}>
          <AppText variant="h2">{title}</AppText>
          {subtitle ? (
            <AppText variant="micro" color="textSecondary">
              {subtitle}
            </AppText>
          ) : null}
        </View>
        <View style={styles.modeSwitch}>
          <Pressable
            onPress={() => setChartMode('line')}
            style={[styles.modeBtn, chartMode === 'line' && styles.modeBtnActive]}>
            <AppText
              variant="micro"
              color={chartMode === 'line' ? 'accentPrimary' : 'textSecondary'}>
              Line
            </AppText>
          </Pressable>
          <Pressable
            onPress={() => setChartMode('bar')}
            style={[styles.modeBtn, chartMode === 'bar' && styles.modeBtnActive]}>
            <AppText
              variant="micro"
              color={chartMode === 'bar' ? 'accentPrimary' : 'textSecondary'}>
              Bar
            </AppText>
          </Pressable>
        </View>
      </View>

      {onChangeGranularity ? (
        <View style={styles.granRow}>
          {GRANULARITIES.map(g => {
            const active = granularity === g.key;
            return (
              <Pressable
                key={g.key}
                onPress={() => {
                  setSelectedIdx(null);
                  onChangeGranularity(g.key);
                }}
                style={[styles.granChip, active && styles.granChipActive]}>
                <AppText
                  variant="micro"
                  color={active ? 'surface' : 'textSecondary'}>
                  {g.label}
                </AppText>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setShowPrev(p => !p)}
            style={[styles.granChip, showPrev && styles.prevToggleActive]}>
            <AppText
              variant="micro"
              color={showPrev ? 'accentSage' : 'textSecondary'}>
              vs Prev
            </AppText>
          </Pressable>
        </View>
      ) : null}

      <View onLayout={onLayout} style={styles.chartWrap}>
        {data.length === 0 || !hasAnyValues ? (
          <View style={styles.emptyBox}>
            <AppText variant="caption" color="textSecondary">
              No completed activity recorded in this period yet.
            </AppText>
          </View>
        ) : (
          <Svg width={width} height={chartHeight}>
            {[0, 0.5, 1].map(ratio => {
              const y = padTop + innerH * (1 - ratio);
              const val = Math.round(maxVal * ratio);
              return (
                <React.Fragment key={ratio}>
                  <Line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke={colors.border}
                    strokeDasharray="3,3"
                    strokeWidth={1}
                  />
                  <SvgText
                    x={4}
                    y={y + 3}
                    fontSize={10}
                    fill={colors.textSecondary}>
                    {val}
                  </SvgText>
                </React.Fragment>
              );
            })}

            {chartMode === 'line' && prevPath ? (
              <Path
                d={prevPath}
                fill="none"
                stroke={colors.accentSage}
                strokeWidth={1.75}
                strokeDasharray="4,4"
              />
            ) : null}

            {chartMode === 'line' && linePath ? (
              <Path
                d={linePath}
                fill="none"
                stroke={colors.accentPrimary}
                strokeWidth={2.5}
              />
            ) : null}

            {points.map(p => {
              const isSelected = activeDatum?.key === p.key;
              const barW = Math.min(20, Math.max(6, innerW / Math.max(2, data.length * 1.8)));
              const barH = Math.max(2, padTop + innerH - p.yPrimary);

              return (
                <React.Fragment key={p.key}>
                  {chartMode === 'bar' ? (
                    <Rect
                      x={p.x - barW / 2}
                      y={p.yPrimary}
                      width={barW}
                      height={barH}
                      rx={4}
                      fill={isSelected ? colors.accentPrimary : '#C48E76'}
                      onPress={() => setSelectedIdx(p.idx)}
                    />
                  ) : (
                    <Circle
                      cx={p.x}
                      cy={p.yPrimary}
                      r={isSelected ? 6 : 3.5}
                      fill={isSelected ? colors.accentPrimary : colors.surface}
                      stroke={colors.accentPrimary}
                      strokeWidth={2}
                      onPress={() => setSelectedIdx(p.idx)}
                    />
                  )}

                  {p.idx % labelStep === 0 || p.idx === data.length - 1 ? (
                    <SvgText
                      x={p.x}
                      y={chartHeight - 6}
                      fontSize={9}
                      fill={colors.textSecondary}
                      textAnchor="middle">
                      {p.label}
                    </SvgText>
                  ) : null}
                </React.Fragment>
              );
            })}
          </Svg>
        )}
      </View>

      {activeDatum && hasAnyValues ? (
        <View style={styles.tooltip}>
          <AppText variant="micro" color="textPrimary">
            {activeDatum.label} ({activeDatum.key})
          </AppText>
          <View style={styles.tooltipStats}>
            <AppText variant="micro" color="accentPrimary">
              {primaryLabel}: {activeDatum.primaryValue}
            </AppText>
            {activeDatum.secondaryValue !== undefined && secondaryLabel ? (
              <AppText variant="micro" color="textSecondary">
                {secondaryLabel}: {activeDatum.secondaryValue}
              </AppText>
            ) : null}
            {showPrev && activeDatum.previousValue !== undefined ? (
              <AppText variant="micro" color="accentSage">
                {previousLabel}: {activeDatum.previousValue}
              </AppText>
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: colors.accentPrimary }]} />
          <AppText variant="micro" color="textSecondary">
            {primaryLabel}
          </AppText>
        </View>
        {showPrev ? (
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.accentSage }]} />
            <AppText variant="micro" color="textSecondary">
              {previousLabel}
            </AppText>
          </View>
        ) : null}
      </View>
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.xs,
  },
  titleCol: { flex: 1, marginRight: spacing.xs },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.sm,
    padding: 2,
  },
  modeBtn: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    borderRadius: radius.sm - 2,
  },
  modeBtnActive: { backgroundColor: colors.surface },
  granRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  granChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
  },
  granChipActive: { backgroundColor: colors.textPrimary },
  prevToggleActive: {
    borderWidth: 1,
    borderColor: colors.accentSage,
    backgroundColor: colors.surface,
  },
  chartWrap: { minHeight: 140, justifyContent: 'center' },
  emptyBox: {
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
  },
  tooltip: {
    marginTop: spacing.xs,
    padding: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
  },
  tooltipStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 2,
  },
  legend: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center' },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    marginRight: 5,
  },
});
