import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Calendar } from 'lucide-react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { AnalyticsPreset } from '../../../types/domain';

export const ANALYTICS_PRESETS: Array<{ key: AnalyticsPreset; label: string }> = [
  { key: 'this_week', label: 'This Week' },
  { key: 'last_week', label: 'Last Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'last_3_months', label: 'Last 3M' },
  { key: 'this_year', label: 'This Year' },
  { key: 'custom', label: 'Custom' },
];

export interface DateRangeFilterBarProps {
  preset: AnalyticsPreset;
  customFrom: Date;
  customTo: Date;
  periodLabel?: string;
  isPartialPeriod?: boolean;
  onSelectPreset: (preset: AnalyticsPreset) => void;
  onChangeCustomRange: (from: Date, to: Date) => void;
}

export const DateRangeFilterBar: React.FC<DateRangeFilterBarProps> = ({
  preset,
  customFrom,
  customTo,
  periodLabel,
  isPartialPeriod,
  onSelectPreset,
  onChangeCustomRange,
}) => {
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);

  const handleChange = (event: DateTimePickerEvent, selected?: Date) => {
    const target = picking;
    setPicking(null);
    if (event.type !== 'set' || !selected || !target) return;
    if (target === 'from') {
      const nextFrom = new Date(selected);
      nextFrom.setHours(0, 0, 0, 0);
      const nextTo =
        nextFrom.getTime() > customTo.getTime() ? new Date(nextFrom) : customTo;
      onChangeCustomRange(nextFrom, nextTo);
    } else {
      const nextTo = new Date(selected);
      nextTo.setHours(23, 59, 59, 999);
      const nextFrom =
        customFrom.getTime() > nextTo.getTime() ? new Date(nextTo) : customFrom;
      onChangeCustomRange(nextFrom, nextTo);
    }
  };

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}>
        {ANALYTICS_PRESETS.map(item => {
          const active = preset === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              onPress={() => onSelectPreset(item.key)}
              style={[styles.chip, active && styles.chipActive]}>
              <AppText
                variant="micro"
                color={active ? 'surface' : 'textSecondary'}>
                {item.label}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      {preset === 'custom' ? (
        <View style={styles.customRow}>
          <Pressable onPress={() => setPicking('from')} style={styles.dateBtn}>
            <Calendar size={13} color={colors.textPrimary} strokeWidth={1.75} />
            <AppText variant="micro" style={styles.dateBtnText}>
              From: {customFrom.toLocaleDateString()}
            </AppText>
          </Pressable>
          <Pressable onPress={() => setPicking('to')} style={styles.dateBtn}>
            <Calendar size={13} color={colors.textPrimary} strokeWidth={1.75} />
            <AppText variant="micro" style={styles.dateBtnText}>
              To: {customTo.toLocaleDateString()}
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {periodLabel ? (
        <View style={styles.metaRow}>
          <AppText variant="micro" color="textSecondary">
            Period: {periodLabel}
          </AppText>
          {isPartialPeriod ? (
            <View style={styles.partialPill}>
              <AppText variant="micro" color="accentPrimary">
                In progress
              </AppText>
            </View>
          ) : null}
        </View>
      ) : null}

      {picking ? (
        <DateTimePicker
          value={picking === 'from' ? customFrom : customTo}
          mode="date"
          display="default"
          onChange={handleChange}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  chipsRow: { gap: spacing.xs, paddingVertical: 2 },
  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary,
  },
  customRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  dateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
  },
  dateBtnText: { marginLeft: 5 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  partialPill: {
    backgroundColor: colors.accentSoft,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
});
