import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { AppText } from '../../../components';
import { MeetingDayMarker } from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import {
  addDaysToDateKey,
  formatDateKeyFromParts,
  formatMonthYearTitle,
  getDaysInMonthLocal,
} from '../utils/meetingDateTime';

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface Props {
  mode: 'month' | 'week';
  year: number;
  month: number;
  weekFromDateKey: string;
  selectedDateKey: string;
  todayDateKey: string;
  disablePastDates?: boolean;
  dayMarkers: Record<string, MeetingDayMarker>;
  onSelectDate: (dateKey: string) => void;
  onChangeMode: (mode: 'month' | 'week') => void;
  onPrevPeriod: () => void;
  onNextPeriod: () => void;
  onPressToday: () => void;
}

interface CalendarCell {
  dateKey: string | null;
  dayNumber: number | null;
  isOutsideMonth?: boolean;
}

export const MeetingMonthCalendar: React.FC<Props> = ({
  mode,
  year,
  month,
  weekFromDateKey,
  selectedDateKey,
  todayDateKey,
  disablePastDates = true,
  dayMarkers,
  onSelectDate,
  onChangeMode,
  onPrevPeriod,
  onNextPeriod,
  onPressToday,
}) => {
  const cells = useMemo<CalendarCell[]>(() => {
    if (mode === 'week') {
      const items: CalendarCell[] = [];
      for (let i = 0; i < 7; i += 1) {
        const key = addDaysToDateKey(weekFromDateKey, i);
        const dayNum = Number(key.split('-')[2] ?? '1');
        items.push({ dateKey: key, dayNumber: dayNum });
      }
      return items;
    }

    const totalDays = getDaysInMonthLocal(year, month);
    const firstWeekday = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0)).getUTCDay();
    const list: CalendarCell[] = [];

    for (let i = 0; i < firstWeekday; i += 1) {
      list.push({ dateKey: null, dayNumber: null, isOutsideMonth: true });
    }
    for (let day = 1; day <= totalDays; day += 1) {
      list.push({
        dateKey: formatDateKeyFromParts(year, month, day),
        dayNumber: day,
      });
    }
    while (list.length % 7 !== 0) {
      list.push({ dateKey: null, dayNumber: null, isOutsideMonth: true });
    }
    return list;
  }, [mode, year, month, weekFromDateKey]);

  const titleLabel =
    mode === 'week'
      ? `Week of ${weekFromDateKey}`
      : formatMonthYearTitle(year, month);

  return (
    <View style={styles.container}>
      {/* Controls Row */}
      <View style={styles.topRow}>
        <View style={styles.navGroup}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous calendar period"
            onPress={onPrevPeriod}
            style={styles.iconBtn}>
            <ChevronLeft size={18} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
          <AppText variant="title" style={styles.monthTitle} numberOfLines={1}>
            {titleLabel}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next calendar period"
            onPress={onNextPeriod}
            style={styles.iconBtn}>
            <ChevronRight size={18} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
        </View>

        <View style={styles.rightControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Jump to Today"
            onPress={onPressToday}
            style={styles.todayBtn}>
            <AppText variant="micro" style={styles.todayText}>
              Today
            </AppText>
          </Pressable>

          <View style={styles.modeSwitch}>
            {(['month', 'week'] as const).map(item => {
              const active = mode === item;
              return (
                <Pressable
                  key={item}
                  accessibilityRole="button"
                  onPress={() => onChangeMode(item)}
                  style={[styles.modePill, active && styles.modePillActive]}>
                  <AppText
                    variant="micro"
                    style={active ? styles.modeTextActive : styles.modeText}>
                    {item === 'month' ? 'Month' : 'Week'}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      {/* Weekday Labels */}
      <View style={styles.weekdayRow}>
        {WEEKDAY_HEADERS.map(label => (
          <View key={label} style={styles.weekdayCell}>
            <AppText variant="micro" color="neutral" numberOfLines={1}>
              {label}
            </AppText>
          </View>
        ))}
      </View>

      {/* Calendar Cells */}
      <View style={styles.grid}>
        {cells.map((cell, index) => {
          if (!cell.dateKey || cell.dayNumber === null) {
            return <View key={`empty-${index}`} style={styles.cellWrapper} />;
          }

          const isSelected = cell.dateKey === selectedDateKey;
          const isToday = cell.dateKey === todayDateKey;
          const isPastDate = disablePastDates && cell.dateKey < todayDateKey;
          const marker = dayMarkers[cell.dateKey];
          const count = marker?.total ?? 0;

          let markerBg: string = colors.accentPrimary;
          if (marker && marker.scheduled === 0) {
            markerBg =
              marker.completed > 0 ? colors.accentSage : colors.neutral;
          }

          return (
            <Pressable
              key={cell.dateKey}
              disabled={isPastDate}
              accessibilityRole="button"
              accessibilityState={{ disabled: isPastDate, selected: isSelected }}
              accessibilityLabel={`Select ${cell.dateKey}${count > 0 ? `, ${count} meetings` : ''}${isPastDate ? ' (past date disabled)' : ''}`}
              onPress={() => {
                if (!isPastDate) {
                  onSelectDate(cell.dateKey!);
                }
              }}
              style={[styles.cellWrapper, isPastDate && styles.pastCellWrapper]}>
              <View
                style={[
                  styles.dayBox,
                  isToday && !isSelected && styles.todayBox,
                  isSelected && styles.selectedBox,
                ]}>
                <AppText
                  variant="caption"
                  tabularNums
                  style={[
                    styles.dayNumber,
                    isPastDate && styles.pastNumberText,
                    isToday && !isSelected && styles.todayNumberText,
                    isSelected && styles.selectedNumberText,
                  ]}>
                  {cell.dayNumber}
                </AppText>

                <View style={styles.markerSlot}>
                  {count > 0 ? (
                    count > 1 ? (
                      <View
                        style={[
                          styles.countBadge,
                          {
                            backgroundColor: isSelected
                              ? colors.surface
                              : markerBg,
                          },
                        ]}>
                        <AppText
                          variant="micro"
                          style={[
                            styles.countBadgeText,
                            {
                              color: isSelected
                                ? colors.accentPrimary
                                : colors.surface,
                            },
                          ]}>
                          {count > 9 ? '9+' : count}
                        </AppText>
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.singleDot,
                          {
                            backgroundColor: isSelected
                              ? colors.surface
                              : markerBg,
                          },
                        ]}
                      />
                    )
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  navGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    color: colors.textPrimary,
    marginHorizontal: 4,
    flexShrink: 1,
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  todayBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgPrimary,
  },
  todayText: {
    color: colors.accentPrimary,
    fontWeight: '600',
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.full,
    padding: 2,
  },
  modePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  modePillActive: {
    backgroundColor: colors.surface,
  },
  modeText: {
    color: colors.textSecondary,
  },
  modeTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekdayCell: {
    width: '14.2857%',
    alignItems: 'center',
    paddingVertical: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cellWrapper: {
    width: '14.2857%',
    paddingVertical: 3,
    paddingHorizontal: 2,
    alignItems: 'center',
  },
  pastCellWrapper: {
    opacity: 0.38,
  },
  pastNumberText: {
    color: colors.neutral,
  },
  dayBox: {
    width: '100%',
    minHeight: 42,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
  },
  todayBox: {
    borderWidth: 1.2,
    borderColor: colors.accentPrimary,
    backgroundColor: '#FAF4EE',
  },
  selectedBox: {
    backgroundColor: colors.accentPrimary,
  },
  dayNumber: {
    color: colors.textPrimary,
    fontWeight: '500',
  },
  todayNumberText: {
    color: colors.accentPrimary,
    fontWeight: '700',
  },
  selectedNumberText: {
    color: colors.surface,
    fontWeight: '700',
  },
  markerSlot: {
    height: 15,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  singleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  countBadge: {
    minWidth: 16,
    height: 14,
    borderRadius: 7,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 9,
    lineHeight: 11,
    fontWeight: '700',
  },
});
