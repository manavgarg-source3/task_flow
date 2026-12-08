import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Coffee } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  FilterChips,
} from '../../../components';
import { useMyBreakHistory } from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { BreakType } from '../../../types/domain';
import {
  formatClockTime,
  formatDateHeading,
  formatDurationSummary,
  getBreakTypeIconComponent,
} from '../utils/availabilityUi';

type BreakFilter = 'ALL' | BreakType;
type DatePreset = 'ALL' | 'TODAY' | '7D' | '30D';

function resolveFromIso(preset: DatePreset): string | undefined {
  if (preset === 'ALL') return undefined;
  const now = new Date();
  if (preset === 'TODAY') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start.toISOString();
  }
  const days = preset === '7D' ? 7 : 30;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

export const EmployeeBreakHistoryScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [filter, setFilter] = useState<BreakFilter>('ALL');
  const [datePreset, setDatePreset] = useState<DatePreset>('ALL');
  const [limit, setLimit] = useState(20);

  const queryParams = useMemo(
    () => ({
      page: 1,
      limit,
      ...(filter !== 'ALL' ? { breakType: filter } : {}),
      ...(datePreset !== 'ALL' ? { from: resolveFromIso(datePreset) } : {}),
    }),
    [filter, datePreset, limit],
  );

  const { data, isLoading, isError, isRefetching, refetch } =
    useMyBreakHistory(queryParams);
  const breaks = data?.breaks ?? [];
  const hasMore = data?.meta?.hasMore ?? false;

  const filterOptions = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All Types' },
      { key: 'LUNCH' as const, label: 'Lunch' },
      { key: 'TEA_BREAK' as const, label: 'Tea / Coffee' },
      { key: 'PERSONAL' as const, label: 'Personal' },
      { key: 'OTHER' as const, label: 'Other' },
    ],
    [],
  );

  const dateOptions = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All Dates' },
      { key: 'TODAY' as const, label: 'Today' },
      { key: '7D' as const, label: 'Last 7 Days' },
      { key: '30D' as const, label: 'Last 30 Days' },
    ],
    [],
  );

  return (
    <View style={styles.root}>
      <AppHeader
        title="Break History"
        subtitle="Your recorded break sessions"
        onBack={() => navigation.goBack()}
      />

      <View style={styles.filterWrap}>
        <FilterChips
          options={dateOptions}
          selected={datePreset}
          onSelect={key => {
            setLimit(20);
            setDatePreset(key);
          }}
        />
        <FilterChips
          options={filterOptions}
          selected={filter}
          onSelect={key => {
            setLimit(20);
            setFilter(key);
          }}
        />
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accentPrimary} />
          <AppText variant="caption" color="textSecondary">
            Loading break history...
          </AppText>
        </View>
      ) : isError ? (
        <View style={styles.center}>
          <AppText variant="body" color="error">
            Unable to load break history.
          </AppText>
          <AppButton
            label="Retry"
            variant="secondary"
            fullWidth={false}
            onPress={() => {
              refetch().catch(() => {});
            }}
          />
        </View>
      ) : (
        <FlatList
          data={breaks}
          keyExtractor={item => item.id}
          refreshing={isRefetching}
          onRefresh={() => {
            refetch().catch(() => {});
          }}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <EmptyState
              icon={<Coffee size={24} color={colors.textSecondary} />}
              title="No break history yet"
              description="Breaks you start and complete will appear here."
            />
          }
          renderItem={({ item }) => {
            const IconComp = getBreakTypeIconComponent(item.breakType);
            const isActive = item.status === 'ACTIVE';

            return (
              <AppCard variant="surface" style={styles.itemCard}>
                <View style={styles.itemTop}>
                  <View style={styles.itemTitleRow}>
                    <IconComp
                      size={16}
                      color={isActive ? colors.statusBreakText : colors.accentPrimary}
                      strokeWidth={1.75}
                    />
                    <AppText variant="bodyMedium" style={styles.itemTitle}>
                      {item.breakTypeLabel}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.pill,
                      isActive ? styles.pillActive : styles.pillCompleted,
                    ]}>
                    <AppText
                      variant="micro"
                      style={isActive ? styles.pillTextActive : styles.pillTextCompleted}>
                      {isActive ? 'Active' : 'Completed'}
                    </AppText>
                  </View>
                </View>

                <AppText variant="caption" color="textSecondary">
                  {formatDateHeading(item.startedAt)} · {formatClockTime(item.startedAt)}
                  {item.returnedAt
                    ? ` – ${formatClockTime(item.returnedAt)}`
                    : ' – In progress'}
                </AppText>

                {item.expectedReturnAt ? (
                  <AppText variant="micro" color="textSecondary">
                    Expected return: {formatClockTime(item.expectedReturnAt)}
                  </AppText>
                ) : null}

                <AppText variant="caption" color="accentPrimary" tabularNums>
                  Total duration: {formatDurationSummary(item.durationSeconds)}
                </AppText>
              </AppCard>
            );
          }}
          ListFooterComponent={
            hasMore ? (
              <View style={styles.footerWrap}>
                <AppButton
                  label="Load More"
                  variant="secondary"
                  loading={isRefetching}
                  onPress={() => setLimit(prev => prev + 20)}
                />
              </View>
            ) : undefined
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  filterWrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.xs,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  itemCard: {
    gap: 4,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: 2,
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
    minWidth: 0,
  },
  itemTitle: {
    flexShrink: 1,
  },
  pill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  pillActive: {
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
  },
  pillCompleted: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  pillTextActive: {
    color: colors.statusBreakText,
  },
  pillTextCompleted: {
    color: colors.statusApprovedText,
  },
  footerWrap: {
    paddingTop: spacing.sm,
  },
});
