import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Clock, Coffee, Users, WifiOff } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  Avatar,
  EmptyState,
  FilterChips,
  SearchInput,
} from '../../../components';
import {
  useAdminAvailabilityList,
  useAdminTeams,
} from '../../../services/hooks';
import { useSocketConnectionState } from '../../../services/socketClient';
import { colors, radius, spacing } from '../../../theme';
import {
  formatClockTime,
  formatCombinedPresenceLabel,
  formatDurationSeconds,
  getBreakTypeIconComponent,
  getPresenceVisual,
  getWorkStatusVisual,
} from '../utils/availabilityUi';

type AvailabilityFilterKey =
  | 'ALL'
  | 'ONLINE'
  | 'OFFLINE'
  | 'AVAILABLE'
  | 'ON_BREAK';

export const AdminAvailabilityScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [filter, setFilter] = useState<AvailabilityFilterKey>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const socketState = useSocketConnectionState();
  const isSocketDisconnected =
    socketState === 'disconnected' || socketState === 'reconnecting';

  const { data, isLoading, isError, isRefetching, refetch } =
    useAdminAvailabilityList(teamFilter !== 'ALL' ? { teamId: teamFilter } : {});
  const { data: teamsData } = useAdminTeams({ status: 'ACTIVE', limit: 100 });
  const activeTeams = useMemo(() => teamsData?.teams ?? [], [teamsData?.teams]);

  const employees = useMemo(() => data?.employees ?? [], [data?.employees]);
  const summary = data?.summary;
  const hasActiveBreaks = (summary?.onBreakCount ?? 0) > 0;

  useEffect(() => {
    if (!hasActiveBreaks) return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        setNowMs(Date.now());
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [hasActiveBreaks]);

  const filterOptions = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All', count: summary?.totalEmployees },
      { key: 'ONLINE' as const, label: 'Online', count: summary?.onlineCount },
      { key: 'OFFLINE' as const, label: 'Offline', count: summary?.offlineCount },
      { key: 'AVAILABLE' as const, label: 'Available', count: summary?.availableCount },
      { key: 'ON_BREAK' as const, label: 'On Break', count: summary?.onBreakCount },
    ],
    [summary],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter(emp => {
      if (filter === 'ONLINE' && emp.connectionStatus !== 'ONLINE') return false;
      if (filter === 'OFFLINE' && emp.connectionStatus !== 'OFFLINE') return false;
      if (filter === 'AVAILABLE' && emp.workStatus !== 'AVAILABLE') return false;
      if (filter === 'ON_BREAK' && emp.workStatus !== 'ON_BREAK') return false;
      if (
        teamFilter !== 'ALL' &&
        emp.teams &&
        !emp.teams.some(t => t.id === teamFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        emp.fullName.toLowerCase().includes(q) ||
        (emp.jobTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [employees, filter, teamFilter, search]);

  const emptyStateCopy = useMemo(() => {
    if (search.trim().length > 0) {
      return {
        icon: <Users size={24} color={colors.textSecondary} />,
        title: 'No matching employees',
        description: `No employees matched "${search.trim()}".`,
      };
    }
    if (filter === 'ON_BREAK') {
      return {
        icon: <Coffee size={24} color={colors.textSecondary} />,
        title: 'No employees on break',
        description: 'Employees currently taking a break will appear here.',
      };
    }
    return {
      icon: <Users size={24} color={colors.textSecondary} />,
      title: 'No employees found',
      description: 'Organization employees will appear here when registered.',
    };
  }, [filter, search]);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Team Availability"
        subtitle="Real-time work status & active breaks"
        onBack={() => navigation.goBack()}
      />

      <View style={styles.controls}>
        {summary ? (
          <AppCard variant="sand" style={styles.summaryStrip}>
            <View style={styles.summaryItem}>
              <AppText variant="h2" color="textPrimary" tabularNums>
                {summary.totalEmployees}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Total
              </AppText>
            </View>
            <View style={styles.summaryItem}>
              <AppText variant="h2" color="success" tabularNums>
                {summary.onlineCount}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Online
              </AppText>
            </View>
            <View style={styles.summaryItem}>
              <AppText variant="h2" color="success" tabularNums>
                {summary.availableCount}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Available
              </AppText>
            </View>
            <View style={styles.summaryItem}>
              <AppText variant="h2" color="warning" tabularNums>
                {summary.onBreakCount}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                On Break
              </AppText>
            </View>
            <View style={styles.summaryItem}>
              <AppText variant="h2" color="neutral" tabularNums>
                {summary.offlineCount}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Offline
              </AppText>
            </View>
          </AppCard>
        ) : null}

        {isSocketDisconnected ? (
          <View accessibilityRole="alert" style={styles.staleBanner}>
            <WifiOff size={15} color={colors.textSecondary} strokeWidth={1.75} />
            <View style={styles.staleText}>
              <AppText variant="micro" color="textPrimary">
                {socketState === 'reconnecting'
                  ? 'Real-time updates paused · Reconnecting...'
                  : 'Real-time connection disconnected'}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Status counts may be delayed until reconnected.
              </AppText>
            </View>
            <AppButton
              label="Refresh"
              variant="secondary"
              fullWidth={false}
              loading={isRefetching}
              onPress={() => {
                refetch().catch(() => {});
              }}
            />
          </View>
        ) : null}

        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search employee name or role..."
        />
        <FilterChips options={filterOptions} selected={filter} onSelect={setFilter} />
        {activeTeams.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: spacing.xs }}>
              <Pressable
                onPress={() => setTeamFilter('ALL')}
                style={{
                  paddingHorizontal: spacing.sm,
                  paddingVertical: 5,
                  borderRadius: radius.full,
                  backgroundColor:
                    teamFilter === 'ALL' ? colors.accentPrimary : colors.surface,
                  borderWidth: 1,
                  borderColor:
                    teamFilter === 'ALL' ? colors.accentPrimary : colors.border,
                }}>
                <AppText
                  variant="micro"
                  style={{
                    color: teamFilter === 'ALL' ? colors.surface : colors.textSecondary,
                  }}>
                  All Teams
                </AppText>
              </Pressable>
              {activeTeams.map(t => {
                const selected = teamFilter === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => setTeamFilter(t.id)}
                    style={{
                      paddingHorizontal: spacing.sm,
                      paddingVertical: 5,
                      borderRadius: radius.full,
                      backgroundColor: selected ? colors.accentPrimary : colors.surface,
                      borderWidth: 1,
                      borderColor: selected ? colors.accentPrimary : colors.border,
                    }}>
                    <AppText
                      variant="micro"
                      style={{
                        color: selected ? colors.surface : colors.textSecondary,
                      }}>
                      {t.name}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        ) : null}
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accentPrimary} />
          <AppText variant="caption" color="textSecondary">
            Loading team availability...
          </AppText>
        </View>
      ) : isError ? (
        <View style={styles.center}>
          <AppText variant="body" color="error">
            Unable to load team availability.
          </AppText>
          <AppButton
            label="Retry"
            variant="secondary"
            fullWidth={false}
            loading={isRefetching}
            onPress={() => {
              refetch().catch(() => {});
            }}
          />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={item => item.employeeId}
          refreshing={isRefetching}
          onRefresh={() => {
            refetch().catch(() => {});
          }}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <EmptyState
              icon={emptyStateCopy.icon}
              title={emptyStateCopy.title}
              description={emptyStateCopy.description}
            />
          }
          renderItem={({ item }) => {
            const workMeta = getWorkStatusVisual(item.workStatus);
            const presenceMeta = getPresenceVisual(item.connectionStatus);
            const isEmpOffline = item.connectionStatus === 'OFFLINE';
            const BreakIcon = getBreakTypeIconComponent(
              item.activeBreak?.breakType,
            );
            const elapsedSeconds =
              item.workStatus === 'ON_BREAK' && item.activeBreak?.startedAt
                ? Math.max(
                    0,
                    Math.floor(
                      (nowMs - new Date(item.activeBreak.startedAt).getTime()) /
                        1000,
                    ),
                  )
                : 0;

            return (
              <AppCard
                variant="surface"
                accessibilityLabel={`${item.fullName}, ${
                  isEmpOffline
                    ? `Offline, last known ${workMeta.label}`
                    : `${workMeta.label}, ${presenceMeta.label}`
                }`}
                onPress={() =>
                  navigation.navigate('AdminEmployeeAvailability', {
                    employeeId: item.employeeId,
                  })
                }
                style={styles.card}>
                <View style={styles.topRow}>
                  <Avatar
                    name={item.fullName}
                    size={42}
                    tone={
                      isEmpOffline
                        ? 'sand'
                        : item.workStatus === 'ON_BREAK'
                          ? 'terracotta'
                          : 'sage'
                    }
                  />
                  <View style={styles.nameBlock}>
                    <AppText variant="bodyMedium" numberOfLines={2}>
                      {item.fullName}
                    </AppText>
                    {item.jobTitle ? (
                      <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                        {item.jobTitle}
                      </AppText>
                    ) : null}
                  </View>

                  <View style={styles.presenceChip}>
                    <View
                      style={[
                        styles.smallDot,
                        { backgroundColor: presenceMeta.dotColor },
                      ]}
                    />
                    <AppText
                      variant="micro"
                      style={{ color: presenceMeta.textColor }}>
                      {presenceMeta.label}
                    </AppText>
                  </View>
                </View>

                <View style={styles.badgeRow}>
                  {isEmpOffline ? (
                    <View style={styles.offlineBadge}>
                      <View
                        style={[
                          styles.smallDot,
                          { backgroundColor: colors.neutral },
                        ]}
                      />
                      <AppText variant="micro" color="textSecondary">
                        {formatCombinedPresenceLabel(
                          item.connectionStatus,
                          item.workStatus,
                        )}
                      </AppText>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.workBadge,
                        {
                          backgroundColor: workMeta.bg,
                          borderColor: workMeta.border,
                        },
                      ]}>
                      <View
                        style={[
                          styles.smallDot,
                          { backgroundColor: workMeta.dotColor },
                        ]}
                      />
                      <AppText variant="micro" style={{ color: workMeta.textColor }}>
                        {item.workStatus === 'ON_BREAK' && item.activeBreak
                          ? `${presenceMeta.label} · On Break (${item.activeBreak.breakTypeLabel})`
                          : formatCombinedPresenceLabel(
                              item.connectionStatus,
                              item.workStatus,
                            )}
                      </AppText>
                    </View>
                  )}
                </View>

                {item.teams && item.teams.length > 0 ? (
                  <AppText variant="micro" color="textSecondary">
                    Teams: {item.teams.map(t => t.name).join(', ')}
                  </AppText>
                ) : null}

                {item.workStatus === 'ON_BREAK' && item.activeBreak ? (
                  <View style={styles.breakBox}>
                    <View style={styles.breakBoxHeader}>
                      <View style={styles.breakTypeRow}>
                        <BreakIcon
                          size={14}
                          color={colors.statusBreakText}
                          strokeWidth={1.75}
                        />
                        <AppText
                          variant="caption"
                          style={styles.breakLabel}>
                          {item.activeBreak.breakTypeLabel}
                        </AppText>
                      </View>
                      <View style={styles.breakDurationRow}>
                        <Clock
                          size={13}
                          color={colors.statusBreakText}
                          strokeWidth={1.75}
                        />
                        <AppText
                          variant="micro"
                          tabularNums
                          style={styles.breakLabel}>
                          {formatDurationSeconds(elapsedSeconds)}
                        </AppText>
                      </View>
                    </View>
                    <AppText variant="caption" color="textSecondary">
                      Started at {formatClockTime(item.activeBreak.startedAt)}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      {item.activeBreak.expectedReturnAt
                        ? `Expected back at ${formatClockTime(
                            item.activeBreak.expectedReturnAt,
                          )}`
                        : 'No expected return time'}
                    </AppText>
                  </View>
                ) : null}

                {item.sessionStartedAt || item.lastHeartbeatAt || item.lastSeenAt ? (
                  <AppText variant="micro" color="textSecondary">
                    {item.sessionStartedAt
                      ? `Online since ${formatClockTime(item.sessionStartedAt)}`
                      : 'Offline'}
                    {item.lastHeartbeatAt || item.lastSeenAt
                      ? ` · Updated ${formatClockTime(
                          (item.lastHeartbeatAt ?? item.lastSeenAt)!,
                        )}`
                      : ''}
                  </AppText>
                ) : null}
              </AppCard>
            );
          }}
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
  controls: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    paddingBottom: spacing.sm,
  },
  summaryStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  summaryItem: {
    flexBasis: '22%',
    flexGrow: 1,
    minWidth: 64,
    alignItems: 'center',
  },
  staleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  staleText: {
    flex: 1,
    minWidth: 150,
    gap: 2,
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
  card: {
    gap: spacing.xs,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  nameBlock: {
    flex: 1,
    minWidth: 0,
  },
  presenceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  smallDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  workBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    backgroundColor: colors.statusNotStartedBg,
    borderColor: colors.statusNotStartedBorder,
  },
  breakBox: {
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.xs + 2,
    gap: 2,
  },
  breakBoxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  breakTypeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  breakDurationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  breakLabel: {
    color: colors.statusBreakText,
  },
});
