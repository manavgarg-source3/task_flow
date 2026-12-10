import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Crown, Star, Users } from 'lucide-react-native';
import {
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../components';
import { useEmployeeMyTeams } from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { formatTeamDate } from '../utils/teamLabels';

export const EmployeeTeamsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { data, isLoading, isError, error, refetch } = useEmployeeMyTeams();

  const teams = data?.teams ?? [];

  return (
    <View style={styles.root}>
      <AppHeader
        title="My Teams"
        subtitle="Your active CAD team memberships"
        onBack={() => navigation.goBack()}
      />

      {isLoading ? (
        <View style={styles.pad}>
          <LoadingState rows={3} />
        </View>
      ) : isError ? (
        <View style={styles.pad}>
          <ErrorState
            message={
              error instanceof Error
                ? error.message
                : 'Unable to load your team memberships.'
            }
            onRetry={() => refetch()}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {teams.length === 0 ? (
            <EmptyState
              title="No active team memberships"
              description="Your administrator has not assigned you to a team yet."
            />
          ) : (
            teams.map(team => (
              <AppCard key={team.membershipId} variant="surface" style={styles.card}>
                <View style={styles.headerRow}>
                  <AppText variant="title" style={styles.flex}>
                    {team.teamName}
                  </AppText>
                  <View
                    style={[
                      styles.statusBadge,
                      team.teamStatus === 'ACTIVE'
                        ? styles.activeBadge
                        : styles.inactiveBadge,
                    ]}>
                    <AppText variant="micro" color="textSecondary">
                      {team.teamStatus === 'ACTIVE' ? 'Active' : 'Inactive'}
                    </AppText>
                  </View>
                </View>

                {team.teamDescription ? (
                  <AppText variant="caption" color="textSecondary">
                    {team.teamDescription}
                  </AppText>
                ) : null}

                <View style={styles.badgesRow}>
                  {team.isPrimary ? (
                    <View style={styles.primaryPill}>
                      <Star size={12} color={colors.accentSage} />
                      <AppText variant="micro" color="accentSage">
                        Primary Team
                      </AppText>
                    </View>
                  ) : null}
                  {team.isTeamLead ? (
                    <View style={styles.leadPill}>
                      <Crown size={12} color={colors.accentPrimary} />
                      <AppText variant="micro" color="accentPrimary">
                        Team Lead
                      </AppText>
                    </View>
                  ) : null}
                </View>

                <View style={styles.metaRow}>
                  <View style={styles.metaItem}>
                    <Crown size={14} color={colors.textSecondary} />
                    <AppText variant="caption" color="textSecondary">
                      {team.leadEmployee
                        ? `Lead: ${team.leadEmployee.fullName}`
                        : 'No Team Lead'}
                    </AppText>
                  </View>
                  {team.activeMemberCount !== undefined ? (
                    <View style={styles.metaItem}>
                      <Users size={14} color={colors.textSecondary} />
                      <AppText variant="caption" color="textSecondary">
                        {team.activeMemberCount} members
                      </AppText>
                    </View>
                  ) : null}
                </View>

                <AppText variant="micro" color="textSecondary">
                  Member since {formatTeamDate(team.joinedAt)}
                </AppText>
              </AppCard>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  pad: { padding: spacing.lg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  card: { gap: spacing.xs },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  statusBadge: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  activeBadge: { backgroundColor: colors.statusApprovedBg },
  inactiveBadge: { backgroundColor: colors.statusNotStartedBg },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  primaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.statusSubmittedBg,
  },
  leadPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
});
