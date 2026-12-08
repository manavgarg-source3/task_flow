import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { AppCard, AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';

export interface BreakdownBarItem {
  key: string;
  label: string;
  total: number;
  completed: number;
  rate: number;
  color?: string;
  subtitle?: string;
}

export interface BreakdownBarListProps {
  title: string;
  emptyMessage: string;
  items: BreakdownBarItem[];
}

export const BreakdownBarList: React.FC<BreakdownBarListProps> = ({
  title,
  emptyMessage,
  items,
}) => {
  return (
    <AppCard variant="surface" style={styles.card}>
      <AppText variant="h2" style={styles.title}>
        {title}
      </AppText>

      {items.length === 0 ? (
        <View style={styles.emptyBox}>
          <AppText variant="caption" color="textSecondary">
            {emptyMessage}
          </AppText>
        </View>
      ) : (
        <View style={styles.list}>
          {items.map(item => {
            const widthPercent = Math.max(4, Math.min(100, item.rate));
            const barColor = item.color ?? colors.accentSage;
            return (
              <View key={item.key} style={styles.row}>
                <View style={styles.rowTop}>
                  <View style={styles.nameWrap}>
                    <View
                      style={[styles.swatch, { backgroundColor: barColor }]}
                    />
                    <AppText variant="bodyMedium" numberOfLines={1} style={styles.label}>
                      {item.label}
                    </AppText>
                  </View>
                  <AppText variant="micro" color="textSecondary" tabularNums>
                    {item.completed}/{item.total} ({item.rate}%)
                  </AppText>
                </View>

                <View style={styles.track}>
                  <Svg width="100%" height={8}>
                    <Rect
                      x={0}
                      y={0}
                      width={item.total > 0 ? `${widthPercent}%` : '0%'}
                      height={8}
                      rx={4}
                      fill={barColor}
                    />
                  </Svg>
                </View>

                {item.subtitle ? (
                  <AppText variant="micro" color="textSecondary" style={styles.sub}>
                    {item.subtitle}
                  </AppText>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  title: { marginBottom: spacing.sm },
  emptyBox: {
    paddingVertical: spacing.md,
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
  },
  list: { gap: spacing.sm },
  row: { gap: 4 },
  rowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  nameWrap: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: spacing.xs },
  swatch: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    marginRight: 6,
  },
  label: { flex: 1 },
  track: {
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    overflow: 'hidden',
  },
  fill: {
    height: 8,
    borderRadius: radius.full,
  },
  sub: { marginTop: 1 },
});
