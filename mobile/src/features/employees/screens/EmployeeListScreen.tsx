import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BellRing, ChevronRight, Clock, Crown, Layers, Plus } from 'lucide-react-native';
import {
  AppCard,
  AppHeader,
  AppText,
  Avatar,
  EmptyState,
  FilterChips,
  SearchInput,
} from '../../../components';
import {
  useAdminEmployees,
  useAdminTasks,
  useAdminTeams,
} from '../../../services/hooks';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import {
  formatClockTime,
  formatCombinedPresenceLabel,
  getPresenceVisual,
} from '../../availability/utils/availabilityUi';

type EmpFilter =
  | 'ALL'
  | 'ONLINE'
  | 'OFFLINE'
  | 'AVAILABLE'
  | 'ON_BREAK'
  | 'ACTIVE'
  | 'DEACTIVATED';

export const EmployeeListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { data: empData } = useAdminEmployees({ limit: 100 });
  const { data: taskData } = useAdminTasks({ limit: 100 });
  const { data: teamData } = useAdminTeams({ status: 'ACTIVE', limit: 100 });
  const employees = useMemo(() => empData?.employees ?? [], [empData?.employees]);
  const tasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);
  const activeTeams = useMemo(() => teamData?.teams ?? [], [teamData?.teams]);
  const activeTeamsCount = activeTeams.length;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<EmpFilter>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');

  const options = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All', count: employees.length },
      {
        key: 'ONLINE' as const,
        label: 'Online',
        count: employees.filter(
          e => e.availability?.connectionStatus === 'ONLINE',
        ).length,
      },
      {
        key: 'OFFLINE' as const,
        label: 'Offline',
        count: employees.filter(
          e => (e.availability?.connectionStatus ?? 'OFFLINE') === 'OFFLINE',
        ).length,
      },
      {
        key: 'AVAILABLE' as const,
        label: 'Available',
        count: employees.filter(
          e => e.availability?.workStatus === 'AVAILABLE',
        ).length,
      },
      {
        key: 'ON_BREAK' as const,
        label: 'On Break',
        count: employees.filter(
          e => e.availability?.workStatus === 'ON_BREAK',
        ).length,
      },
      {
        key: 'ACTIVE' as const,
        label: 'Active',
        count: employees.filter(e => e.isActive).length,
      },
      {
        key: 'DEACTIVATED' as const,
        label: 'Deactivated',
        count: employees.filter(e => !e.isActive).length,
      },
    ],
    [employees],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter(e => {
        if (filter === 'ONLINE') {
          return e.availability?.connectionStatus === 'ONLINE';
        }
        if (filter === 'OFFLINE') {
          return (e.availability?.connectionStatus ?? 'OFFLINE') === 'OFFLINE';
        }
        if (filter === 'AVAILABLE') {
          return e.availability?.workStatus === 'AVAILABLE';
        }
        if (filter === 'ON_BREAK') {
          return e.availability?.workStatus === 'ON_BREAK';
        }
        if (filter === 'ACTIVE') {
          return e.isActive;
        }
        if (filter === 'DEACTIVATED') {
          return !e.isActive;
        }
        return true;
      })
      .filter(e => {
        if (teamFilter === 'ALL') return true;
        return Boolean(e.teams?.some(t => (t.id ?? t.teamId) === teamFilter));
      })
      .filter(e => {
        if (!q) {
          return true;
        }
        return (
          e.fullName.toLowerCase().includes(q) ||
          (e.jobTitle ?? '').toLowerCase().includes(q) ||
          e.email.toLowerCase().includes(q)
        );
      });
  }, [employees, filter, teamFilter, search]);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Employees"
        subtitle={`${employees.filter(e => e.isActive).length} active`}
        rightAction={
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Team availability"
              onPress={() => navigation.navigate('AdminAvailability')}
              style={styles.callBtn}>
              <Clock size={18} color={colors.accentSage} strokeWidth={1.75} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Call employee"
              onPress={() => navigation.navigate('CallEmployee')}
              style={styles.callBtn}>
              <BellRing size={18} color={colors.accentPrimary} strokeWidth={1.75} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add employee"
              onPress={() => navigation.navigate('AddEmployee')}
              style={styles.addBtn}>
              <Plus size={20} color={colors.surface} strokeWidth={2} />
            </Pressable>
          </View>
        }
      />

      <View style={styles.controls}>
        <AppCard
          variant="surface"
          onPress={() => navigation.navigate('TeamList')}
          accessibilityLabel="Manage teams"
          style={styles.teamsBanner}>
          <View style={styles.teamsBannerLeft}>
            <View style={styles.teamsBannerIcon}>
              <Layers size={18} color={colors.accentPrimary} strokeWidth={1.75} />
            </View>
            <View style={styles.teamsBannerText}>
              <AppText variant="bodyMedium" numberOfLines={1}>
                Team Management
              </AppText>
              <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                {activeTeamsCount} active {activeTeamsCount === 1 ? 'team' : 'teams'} · Leads & memberships
              </AppText>
            </View>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </AppCard>
        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name, role, or email..."
        />
        <View style={styles.chipsWrap}>
          <FilterChips options={options} selected={filter} onSelect={setFilter} />
        </View>
        {activeTeams.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: spacing.xs }}>
              <Pressable
                onPress={() => setTeamFilter('ALL')}
                style={[
                  styles.teamChip,
                  teamFilter === 'ALL' && styles.teamChipActive,
                ]}>
                <AppText
                  variant="micro"
                  style={{
                    color:
                      teamFilter === 'ALL' ? colors.surface : colors.textSecondary,
                  }}>
                  All Teams
                </AppText>
              </Pressable>
              {activeTeams.map(team => {
                const selected = teamFilter === team.id;
                return (
                  <Pressable
                    key={team.id}
                    onPress={() => setTeamFilter(team.id)}
                    style={[styles.teamChip, selected && styles.teamChipActive]}>
                    <AppText
                      variant="micro"
                      style={{
                        color: selected ? colors.surface : colors.textSecondary,
                      }}>
                      {team.name}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        ) : null}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item, index }) => {
          const openCount = tasks.filter(
            t =>
              t.assigneeId === item.id &&
              t.status !== 'APPROVED' &&
              t.status !== 'CANCELLED',
          ).length;

          return (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                navigation.navigate('EmployeeDetails', { employeeId: item.id })
              }
              style={({ pressed }) => [
                styles.row,
                index === 0 && styles.rowFirst,
                pressed && styles.rowPressed,
              ]}>
              <Avatar
                name={item.fullName}
                size={44}
                tone={item.isActive ? 'sand' : 'terracotta'}
              />
              <View style={styles.rowText}>
                <View style={styles.nameRow}>
                  <AppText variant="bodyMedium" numberOfLines={1}>
                    {item.fullName}
                  </AppText>
                  {item.isTeamLead ? (
                    <View style={styles.leadMiniBadge}>
                      <Crown size={11} color={colors.accentPrimary} />
                      <AppText variant="micro" color="accentPrimary">
                        Lead
                      </AppText>
                    </View>
                  ) : null}
                </View>
                <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                  {item.jobTitle || 'Employee'} · {openCount} active
                  {item.teams && item.teams.length > 0
                    ? ` · ${item.teams.map(t => t.name ?? t.teamName).join(', ')}`
                    : item.primaryTeam
                      ? ` · ${item.primaryTeam.name}`
                      : ''}
                </AppText>
                {item.availability ? (
                  <View style={styles.presenceRow}>
                    <View
                      style={[
                        styles.presenceDot,
                        {
                          backgroundColor: getPresenceVisual(
                            item.availability.connectionStatus,
                          ).dotColor,
                        },
                      ]}
                    />
                    <AppText variant="micro" color="textSecondary" numberOfLines={1}>
                      {formatCombinedPresenceLabel(
                        item.availability.connectionStatus,
                        item.availability.workStatus,
                      )}
                      {item.availability.sessionStartedAt
                        ? ` · Since ${formatClockTime(item.availability.sessionStartedAt)}`
                        : ''}
                      {item.availability.lastHeartbeatAt || item.availability.lastSeenAt
                        ? ` · ${formatClockTime(
                            (item.availability.lastHeartbeatAt ??
                              item.availability.lastSeenAt)!,
                          )}`
                        : ''}
                    </AppText>
                  </View>
                ) : null}
              </View>
              <View
                style={[
                  styles.statusBadge,
                  item.isActive ? styles.activeBadge : styles.inactiveBadge,
                ]}>
                <AppText
                  variant="micro"
                  style={{
                    color: item.isActive
                      ? colors.statusApprovedText
                      : colors.statusNotStartedText,
                  }}>
                  {item.isActive ? 'Active' : 'Inactive'}
                </AppText>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            title="No employees found"
            description="Adjust your filter or add a new team member."
            actionLabel="Add Employee"
            onAction={() => navigation.navigate('AddEmployee')}
          />
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  callBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
    gap: spacing.sm,
  },
  teamsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  teamsBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    marginRight: spacing.xs,
    gap: spacing.sm,
  },
  teamsBannerText: {
    flex: 1,
    minWidth: 0,
  },
  teamsBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xxs + 2 },
  leadMiniBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  chipsWrap: { marginTop: 2 },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  rowFirst: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowPressed: {
    backgroundColor: colors.bgSecondary,
  },
  rowText: {
    flex: 1,
    marginLeft: spacing.sm,
    marginRight: spacing.xs,
  },
  statusBadge: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  activeBadge: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  inactiveBadge: {
    backgroundColor: colors.statusNotStartedBg,
    borderColor: colors.statusNotStartedBorder,
  },
  presenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  presenceDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  teamChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  teamChipActive: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
});
