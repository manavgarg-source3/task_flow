import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../components';
import {
  useAdminEmployeeTeamHistory,
  useAdminTeamHistory,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import {
  describeTeamEvent,
  formatTeamDate,
  formatTeamDateTime,
} from '../utils/teamLabels';

export const TeamHistoryScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const teamId: string | undefined = route.params?.teamId;
  const employeeId: string | undefined = route.params?.employeeId;
  const title: string = route.params?.title ?? 'Membership History';

  const teamQuery = useAdminTeamHistory(teamId ?? '', 1);
  const employeeQuery = useAdminEmployeeTeamHistory(employeeId ?? '', 1);

  const isEmployeeMode = Boolean(employeeId);
  const activeQuery = isEmployeeMode ? employeeQuery : teamQuery;

  const events = activeQuery.data?.events ?? [];
  const stints = isEmployeeMode ? employeeQuery.data?.stints ?? [] : [];

  return (
    <View style={styles.root}>
      <AppHeader title={title} onBack={() => navigation.goBack()} />

      {activeQuery.isLoading ? (
        <View style={styles.pad}>
          <LoadingState rows={4} />
        </View>
      ) : activeQuery.isError ? (
        <View style={styles.pad}>
          <ErrorState
            message={
              activeQuery.error instanceof Error
                ? activeQuery.error.message
                : 'Unable to load membership history.'
            }
            onRetry={() => activeQuery.refetch()}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {isEmployeeMode && stints.length > 0 ? (
            <View style={styles.section}>
              <AppText variant="h2" style={styles.sectionTitle}>
                Membership Stints ({stints.length})
              </AppText>
              <View style={styles.stack}>
                {stints.map(stint => (
                  <AppCard key={stint.id} variant="surface" style={styles.card}>
                    <View style={styles.stintHeader}>
                      <AppText variant="title">{stint.team.name}</AppText>
                      <View
                        style={[
                          styles.badge,
                          stint.isActive
                            ? styles.activeBadge
                            : styles.pastBadge,
                        ]}>
                        <AppText
                          variant="micro"
                          color={stint.isActive ? 'success' : 'textSecondary'}>
                          {stint.isActive ? 'Current' : 'Removed'}
                        </AppText>
                      </View>
                    </View>
                    <AppText variant="caption" color="textSecondary">
                      Joined {formatTeamDate(stint.joinedAt)} · Added by{' '}
                      {stint.addedBy.fullName}
                    </AppText>
                    {!stint.isActive && stint.removedAt ? (
                      <AppText variant="caption" color="textSecondary">
                        Removed {formatTeamDate(stint.removedAt)}
                        {stint.removedBy ? ` by ${stint.removedBy.fullName}` : ''}
                      </AppText>
                    ) : null}
                  </AppCard>
                ))}
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <AppText variant="h2" style={styles.sectionTitle}>
              Audit Timeline ({events.length})
            </AppText>
            {events.length === 0 ? (
              <EmptyState
                title="No history recorded"
                description="Membership and leadership changes will appear here chronologically."
              />
            ) : (
              <View style={styles.stack}>
                {events.map(ev => (
                  <AppCard key={ev.id} variant="surface" style={styles.card}>
                    <AppText variant="bodyMedium">{describeTeamEvent(ev)}</AppText>
                    <AppText variant="micro" color="textSecondary">
                      {formatTeamDateTime(ev.createdAt)}
                    </AppText>
                  </AppCard>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  pad: { padding: spacing.lg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  section: { gap: spacing.sm },
  sectionTitle: { marginBottom: 2 },
  stack: { gap: spacing.xs },
  card: { gap: 4 },
  stintHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  activeBadge: { backgroundColor: colors.statusApprovedBg },
  pastBadge: { backgroundColor: colors.statusNotStartedBg },
});
