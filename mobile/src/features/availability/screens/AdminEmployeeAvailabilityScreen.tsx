import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { Clock } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  Avatar,
  EmptyState,
} from '../../../components';
import { AdminStackParamList } from '../../../app/navigation/types';
import { useAdminEmployeeAvailabilityDetail } from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import {
  formatClockTime,
  formatDateHeading,
  formatDurationSummary,
  getBreakTypeIconComponent,
  getPresenceVisual,
  getWorkStatusVisual,
} from '../utils/availabilityUi';

export const AdminEmployeeAvailabilityScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route =
    useRoute<RouteProp<AdminStackParamList, 'AdminEmployeeAvailability'>>();
  const { employeeId } = route.params;

  const { data, isLoading, isError, isRefetching, refetch } =
    useAdminEmployeeAvailabilityDetail(employeeId, { page: 1, limit: 30 });

  const emp = data?.employee;
  const history = data?.history ?? [];

  const workMeta = emp ? getWorkStatusVisual(emp.workStatus) : null;
  const presenceMeta = emp ? getPresenceVisual(emp.connectionStatus) : null;
  const ActiveBreakIcon = getBreakTypeIconComponent(emp?.activeBreak?.breakType);

  return (
    <View style={styles.root}>
      <AppHeader
        title={emp?.fullName ?? 'Employee Availability'}
        subtitle={emp?.jobTitle ?? 'Read-only status & break history'}
        onBack={() => navigation.goBack()}
      />

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accentPrimary} />
          <AppText variant="caption" color="textSecondary">
            Loading employee availability...
          </AppText>
        </View>
      ) : isError || !emp || !workMeta || !presenceMeta ? (
        <View style={styles.center}>
          <AppText variant="body" color="error">
            Unable to load employee availability details.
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
        <ScrollView contentContainerStyle={styles.content}>
          <AppCard variant="surface" elevated style={styles.card}>
            <View style={styles.profileRow}>
              <Avatar
                name={emp.fullName}
                size={48}
                tone={
                  emp.connectionStatus === 'OFFLINE'
                    ? 'sand'
                    : emp.workStatus === 'ON_BREAK'
                      ? 'terracotta'
                      : 'sage'
                }
              />
              <View style={styles.profileText}>
                <AppText variant="title">{emp.fullName}</AppText>
                {emp.jobTitle ? (
                  <AppText variant="caption" color="textSecondary">
                    {emp.jobTitle}
                  </AppText>
                ) : null}
              </View>
            </View>

            <View style={styles.badgesWrap}>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: workMeta.bg,
                    borderColor: workMeta.border,
                  },
                ]}>
                <View
                  style={[styles.dot, { backgroundColor: workMeta.dotColor }]}
                />
                <AppText variant="micro" style={{ color: workMeta.textColor }}>
                  {emp.workStatus === 'ON_BREAK' && emp.activeBreak
                    ? `On Break · ${emp.activeBreak.breakTypeLabel}`
                    : workMeta.label}
                </AppText>
              </View>

              <View style={styles.presenceBadge}>
                <View
                  style={[styles.dot, { backgroundColor: presenceMeta.dotColor }]}
                />
                <AppText variant="micro" style={{ color: presenceMeta.textColor }}>
                  {presenceMeta.label}
                </AppText>
              </View>
            </View>

            {emp.connectionStatus === 'OFFLINE' ? (
              <AppText variant="caption" color="textSecondary">
                {emp.lastSeenAt
                  ? `Last seen at ${formatClockTime(emp.lastSeenAt)}`
                  : 'Not yet seen online'}
                {` · Last known work status: ${workMeta.label}`}
              </AppText>
            ) : null}

            {emp.activeBreak ? (
              <View style={styles.activeBreakBox}>
                <View style={styles.activeBreakTitleRow}>
                  <ActiveBreakIcon
                    size={15}
                    color={colors.statusBreakText}
                    strokeWidth={1.75}
                  />
                  <AppText variant="bodyMedium" style={styles.breakText}>
                    {emp.activeBreak.breakTypeLabel}
                  </AppText>
                </View>
                <AppText variant="caption" color="textSecondary">
                  Started at {formatClockTime(emp.activeBreak.startedAt)}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  {emp.activeBreak.expectedReturnAt
                    ? `Expected back at ${formatClockTime(
                        emp.activeBreak.expectedReturnAt,
                      )}`
                    : 'No expected return time set'}
                </AppText>
                {emp.activeBreak.elapsedSeconds !== undefined ? (
                  <View style={styles.elapsedRow}>
                    <Clock
                      size={13}
                      color={colors.statusBreakText}
                      strokeWidth={1.75}
                    />
                    <AppText variant="micro" tabularNums style={styles.breakText}>
                      Elapsed:{' '}
                      {formatDurationSummary(emp.activeBreak.elapsedSeconds)}
                    </AppText>
                  </View>
                ) : null}
              </View>
            ) : null}
          </AppCard>

          <AppText variant="title" style={styles.sectionTitle}>
            Recent Break History
          </AppText>

          {history.length === 0 ? (
            <EmptyState
              title="No breaks recorded"
              description="Historical break sessions for this employee will appear here."
            />
          ) : (
            history.map(item => {
              const BreakIcon = getBreakTypeIconComponent(item.breakType);
              const isActive = item.status === 'ACTIVE';

              return (
                <AppCard key={item.id} variant="surface" style={styles.historyCard}>
                  <View style={styles.historyTop}>
                    <View style={styles.activeBreakTitleRow}>
                      <BreakIcon
                        size={15}
                        color={colors.accentPrimary}
                        strokeWidth={1.75}
                      />
                      <AppText variant="bodyMedium">{item.breakTypeLabel}</AppText>
                    </View>
                    <View
                      style={[
                        styles.historyPill,
                        isActive
                          ? styles.historyPillActive
                          : styles.historyPillCompleted,
                      ]}>
                      <AppText
                        variant="micro"
                        style={
                          isActive
                            ? styles.breakText
                            : styles.completedPillText
                        }>
                        {isActive ? 'Active' : 'Completed'}
                      </AppText>
                    </View>
                  </View>

                  <AppText variant="caption" color="textSecondary">
                    {formatDateHeading(item.startedAt)} ·{' '}
                    {formatClockTime(item.startedAt)}
                    {item.returnedAt
                      ? ` – ${formatClockTime(item.returnedAt)}`
                      : ' – In progress'}
                  </AppText>

                  <AppText variant="caption" color="accentPrimary" tabularNums>
                    Duration: {formatDurationSummary(item.durationSeconds)}
                  </AppText>
                </AppCard>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  card: {
    gap: spacing.sm,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  profileText: {
    flex: 1,
    minWidth: 0,
  },
  badgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    alignItems: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  presenceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  activeBreakBox: {
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 3,
  },
  activeBreakTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  elapsedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  breakText: {
    color: colors.statusBreakText,
  },
  sectionTitle: {
    marginTop: spacing.sm,
  },
  historyCard: {
    gap: 4,
  },
  historyTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  historyPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  historyPillActive: {
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
  },
  historyPillCompleted: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  completedPillText: {
    color: colors.statusApprovedText,
  },
});
