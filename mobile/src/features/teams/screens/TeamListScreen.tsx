import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Crown, Plus, Users } from 'lucide-react-native';
import {
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  FilterChips,
  LoadingState,
  SearchInput,
} from '../../../components';
import { useAdminTeams } from '../../../services/hooks';
import { colors, radius, spacing, touchTarget } from '../../../theme';

type TeamFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export const TeamListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { data, isLoading, isError, error, refetch } = useAdminTeams({
    status: 'ALL',
    limit: 100,
  });
  const teams = useMemo(() => data?.teams ?? [], [data?.teams]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<TeamFilter>('ALL');

  const options = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All', count: teams.length },
      {
        key: 'ACTIVE' as const,
        label: 'Active',
        count: teams.filter(t => t.status === 'ACTIVE').length,
      },
      {
        key: 'INACTIVE' as const,
        label: 'Inactive',
        count: teams.filter(t => t.status === 'INACTIVE').length,
      },
    ],
    [teams],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teams
      .filter(t => {
        if (filter === 'ACTIVE') return t.status === 'ACTIVE';
        if (filter === 'INACTIVE') return t.status === 'INACTIVE';
        return true;
      })
      .filter(t => {
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          (t.description ?? '').toLowerCase().includes(q) ||
          (t.leadEmployee?.fullName ?? '').toLowerCase().includes(q)
        );
      });
  }, [teams, filter, search]);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Teams"
        subtitle={`${teams.filter(t => t.status === 'ACTIVE').length} active teams`}
        onBack={() => navigation.goBack()}
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create team"
            onPress={() => navigation.navigate('CreateTeam')}
            style={styles.addBtn}>
            <Plus size={20} color={colors.surface} strokeWidth={2} />
          </Pressable>
        }
      />

      <View style={styles.controls}>
        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search team, description, or lead..."
        />
        <View style={styles.chipsWrap}>
          <FilterChips options={options} selected={filter} onSelect={setFilter} />
        </View>
      </View>

      {isLoading ? (
        <View style={styles.statePad}>
          <LoadingState rows={4} />
        </View>
      ) : isError ? (
        <View style={styles.statePad}>
          <ErrorState
            message={
              error instanceof Error ? error.message : 'Could not load teams.'
            }
            onRetry={() => refetch()}
          />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const isActive = item.status === 'ACTIVE';
            return (
              <AppCard
                variant="surface"
                onPress={() =>
                  navigation.navigate('TeamDetails', { teamId: item.id })
                }
                style={styles.teamCard}>
                <View style={styles.cardTop}>
                  <View style={styles.titleWrap}>
                    <AppText variant="title" numberOfLines={1}>
                      {item.name}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.statusBadge,
                      isActive ? styles.activeBadge : styles.inactiveBadge,
                    ]}>
                    <AppText
                      variant="micro"
                      style={{
                        color: isActive
                          ? colors.statusApprovedText
                          : colors.statusNotStartedText,
                      }}>
                      {isActive ? 'Active' : 'Inactive'}
                    </AppText>
                  </View>
                </View>

                {item.description ? (
                  <AppText
                    variant="caption"
                    color="textSecondary"
                    numberOfLines={2}
                    style={styles.description}>
                    {item.description}
                  </AppText>
                ) : null}

                <View style={styles.metaRow}>
                  <View style={styles.metaChip}>
                    <Crown
                      size={14}
                      color={
                        item.leadEmployee
                          ? colors.accentPrimary
                          : colors.textSecondary
                      }
                      strokeWidth={1.75}
                    />
                    <AppText
                      variant="caption"
                      color={item.leadEmployee ? 'textPrimary' : 'textSecondary'}
                      numberOfLines={1}>
                      {item.leadEmployee
                        ? `Lead: ${item.leadEmployee.fullName}`
                        : 'No Team Lead'}
                    </AppText>
                  </View>

                  <View style={styles.metaChip}>
                    <Users
                      size={14}
                      color={colors.accentSage}
                      strokeWidth={1.75}
                    />
                    <AppText variant="caption" color="textSecondary">
                      {item.activeMemberCount}{' '}
                      {item.activeMemberCount === 1 ? 'member' : 'members'}
                    </AppText>
                  </View>
                </View>
              </AppCard>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              title="No teams found"
              description={
                teams.length === 0
                  ? 'Create your first CAD team to organize employees.'
                  : 'Try adjusting your search or filter.'
              }
              actionLabel="Create Team"
              onAction={() => navigation.navigate('CreateTeam')}
            />
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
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
  statePad: { padding: spacing.lg },
  listContent: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  teamCard: {
    gap: spacing.xs,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleWrap: { flex: 1 },
  description: { marginTop: 2 },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
