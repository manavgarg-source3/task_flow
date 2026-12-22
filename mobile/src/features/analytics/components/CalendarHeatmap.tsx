import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { AppCard, AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import {
  CalendarHeatmapDay,
  PersonalCalendarHeatmapResponse,
} from '../../../types/domain';

export interface CalendarHeatmapProps {
  heatmap: PersonalCalendarHeatmapResponse | undefined;
  onChangeMonth: (year: number, month: number) => void;
}

const MONTH_LABELS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_HEADERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const LEVEL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: colors.bgSecondary,
  1: '#D7DFD2',
  2: '#A7B59D',
  3: '#75816B',
  4: '#4D5A43',
};

export const CalendarHeatmap: React.FC<CalendarHeatmapProps> = ({
  heatmap,
  onChangeMonth,
}) => {
  const [selectedDay, setSelectedDay] = useState<CalendarHeatmapDay | null>(null);

  const year = heatmap?.year ?? new Date().getFullYear();
  const month = heatmap?.month ?? new Date().getMonth() + 1;

  const cells = useMemo(() => {
    if (!heatmap) return [];
    const leadingBlanks = Array.from(
      { length: heatmap.firstWeekday },
      (_, idx) => ({ blank: true as const, key: `b-${idx}` }),
    );
    const dayItems = heatmap.days.map(d => ({
      blank: false as const,
      key: d.dateKey,
      data: d,
    }));
    return [...leadingBlanks, ...dayItems];
  }, [heatmap]);

  const handlePrev = () => {
    setSelectedDay(null);
    let m = month - 1;
    let y = year;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    onChangeMonth(y, m);
  };

  const handleNext = () => {
    setSelectedDay(null);
    let m = month + 1;
    let y = year;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    onChangeMonth(y, m);
  };

  return (
    <AppCard variant="surface" style={styles.card}>
      <View style={styles.header}>
        <View>
          <AppText variant="h2">Activity Calendar</AppText>
          <AppText variant="micro" color="textSecondary">
            Daily personal task completions
          </AppText>
        </View>
        <View style={styles.monthNav}>
          <Pressable
            accessibilityLabel="Previous month"
            onPress={handlePrev}
            style={styles.navBtn}>
            <ChevronLeft size={16} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
          <AppText variant="caption" style={styles.monthLabel}>
            {MONTH_LABELS[month - 1]} {year}
          </AppText>
          <Pressable
            accessibilityLabel="Next month"
            onPress={handleNext}
            style={styles.navBtn}>
            <ChevronRight size={16} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
        </View>
      </View>

      <View style={styles.weekdayRow}>
        {WEEKDAY_HEADERS.map((h, i) => (
          <View key={`${h}-${i}`} style={styles.cellSlot}>
            <AppText variant="micro" color="textSecondary">
              {h}
            </AppText>
          </View>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map(cell => {
          if (cell.blank) {
            return <View key={cell.key} style={styles.cellSlot} />;
          }
          const d = cell.data;
          const isSelected = selectedDay?.dateKey === d.dateKey;
          return (
            <View key={cell.key} style={styles.cellSlot}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${d.dateKey}: ${d.completedCount} completed, ${d.scheduledCount} scheduled`}
                onPress={() => setSelectedDay(d)}
                style={[
                  styles.dayBox,
                  { backgroundColor: LEVEL_COLORS[d.level] },
                  d.isToday && styles.todayRing,
                  isSelected && styles.selectedRing,
                ]}>
                <AppText
                  variant="micro"
                  color={d.level >= 3 ? 'surface' : 'textPrimary'}
                  style={styles.dayNum}>
                  {d.day}
                </AppText>
              </Pressable>
            </View>
          );
        })}
      </View>

      <View style={styles.legendRow}>
        <AppText variant="micro" color="textSecondary">
          Less
        </AppText>
        {[0, 1, 2, 3, 4].map(lvl => (
          <View
            key={lvl}
            style={[
              styles.legendSwatch,
              { backgroundColor: LEVEL_COLORS[lvl as 0 | 1 | 2 | 3 | 4] },
            ]}
          />
        ))}
        <AppText variant="micro" color="textSecondary">
          More
        </AppText>
      </View>

      {selectedDay ? (
        <View style={styles.daySummary}>
          <AppText variant="caption">
            {`${selectedDay.dateKey}${selectedDay.isToday ? ' (Today)' : ''}: ${selectedDay.completedCount} completed · ${selectedDay.scheduledCount} scheduled`}
          </AppText>
        </View>
      ) : null}

      {heatmap?.note ? (
        <AppText variant="micro" color="textSecondary" style={styles.note}>
          {heatmap.note}
        </AppText>
      ) : null}
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  monthNav: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  navBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: { minWidth: 96, textAlign: 'center' },
  weekdayRow: { flexDirection: 'row', marginBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cellSlot: {
    width: '14.285%',
    aspectRatio: 1,
    padding: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBox: {
    width: '100%',
    height: '100%',
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayRing: {
    borderWidth: 1.5,
    borderColor: colors.accentPrimary,
  },
  selectedRing: {
    borderWidth: 2,
    borderColor: colors.textPrimary,
  },
  dayNum: { fontSize: 10 },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: spacing.xs,
  },
  legendSwatch: {
    width: 12,
    height: 12,
    borderRadius: 3,
  },
  daySummary: {
    marginTop: spacing.xs,
    padding: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
  },
  note: { marginTop: spacing.xs },
});
