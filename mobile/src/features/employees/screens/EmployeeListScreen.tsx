import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BellRing, Clock, Plus } from 'lucide-react-native';
import {
  AppHeader,
  AppText,
  Avatar,
  EmptyState,
  FilterChips,
  SearchInput,
} from '../../../components';
import { useAdminEmployees, useAdminTasks } from '../../../services/hooks';
import { colors, radius, spacing, touchTarget } from '../../../theme';

type EmpFilter = 'ALL' | 'ACTIVE' | 'DEACTIVATED';

export const EmployeeListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { data: empData } = useAdminEmployees({ limit: 100 });
  const { data: taskData } = useAdminTasks({ limit: 100 });
  const employees = useMemo(() => empData?.employees ?? [], [empData?.employees]);
  const tasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<EmpFilter>('ALL');

  const options = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All', count: employees.length },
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
        if (filter === 'ACTIVE') {
          return e.isActive;
        }
        if (filter === 'DEACTIVATED') {
          return !e.isActive;
        }
        return true;
      })
      .filter(e => {
        if (!q) {
          return true;
        }
        return (
          e.fullName.toLowerCase().includes(q) ||
          e.jobTitle.toLowerCase().includes(q) ||
          e.email.toLowerCase().includes(q)
        );
      });
  }, [employees, filter, search]);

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
        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name, role, or email..."
        />
        <View style={styles.chipsWrap}>
          <FilterChips options={options} selected={filter} onSelect={setFilter} />
        </View>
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
                <AppText variant="bodyMedium" numberOfLines={1}>
                  {item.fullName}
                </AppText>
                <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                  {item.jobTitle} · {openCount} active
                </AppText>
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
  },
  chipsWrap: { marginTop: spacing.xs },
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
});
