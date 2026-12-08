import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ChevronRight, Users, Wifi, WifiOff } from 'lucide-react-native';
import { AppCard, AppText } from '../../../components';
import { useAdminAvailabilityList } from '../../../services/hooks';
import { useSocketConnectionState } from '../../../services/socketClient';
import { colors, radius, spacing } from '../../../theme';
import {
  formatClockTime,
  getBreakTypeIconComponent,
} from '../utils/availabilityUi';

interface AdminAvailabilitySummaryCardProps {
  onPressViewAll: () => void;
}

export const AdminAvailabilitySummaryCard: React.FC<AdminAvailabilitySummaryCardProps> = ({
  onPressViewAll,
}) => {
  const { data, isLoading, isError } = useAdminAvailabilityList();
  const socketState = useSocketConnectionState();
  const isSocketConnected = socketState === 'connected';
  const summary = data?.summary;
  const onBreakEmployees = (data?.employees ?? [])
    .filter(e => e.workStatus === 'ON_BREAK')
    .slice(0, 2);

  return (
    <AppCard
      variant="surface"
      elevated
      onPress={onPressViewAll}
      accessibilityLabel="View live team availability"
      style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleCluster}>
          <Users size={16} color={colors.accentPrimary} strokeWidth={1.75} />
          <AppText variant="title">Team Availability</AppText>
        </View>
        <View style={styles.rightCluster}>
          <View
            style={[
              styles.syncPill,
              isSocketConnected ? styles.syncPillLive : styles.syncPillOffline,
            ]}>
            {isSocketConnected ? (
              <Wifi size={12} color={colors.statusApprovedText} strokeWidth={2} />
            ) : (
              <WifiOff size={12} color={colors.textSecondary} strokeWidth={2} />
            )}
            <AppText
              variant="micro"
              style={
                isSocketConnected
                  ? styles.syncTextLive
                  : styles.syncTextOffline
              }>
              {isSocketConnected ? 'Live' : 'Delayed'}
            </AppText>
          </View>
          <ChevronRight size={16} color={colors.textSecondary} strokeWidth={1.75} />
        </View>
      </View>

      {isLoading ? (
        <AppText variant="caption" color="textSecondary">
          Loading team availability...
        </AppText>
      ) : isError ? (
        <AppText variant="caption" color="error">
          Unable to load live availability. Tap to retry.
        </AppText>
      ) : summary ? (
        <>
          <View style={styles.metricsRow}>
            <View style={styles.metricCell}>
              <AppText variant="h2" color="textPrimary" tabularNums>
                {summary.totalEmployees}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Total
              </AppText>
            </View>
            <View style={styles.metricCell}>
              <AppText variant="h2" color="success" tabularNums>
                {summary.availableCount}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Available
              </AppText>
            </View>
            <View style={styles.metricCell}>
              <AppText variant="h2" color="warning" tabularNums>
                {summary.onBreakCount}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                On Break
              </AppText>
            </View>
            <View style={styles.metricCell}>
              <AppText variant="h2" color="neutral" tabularNums>
                {summary.offlineCount}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Offline
              </AppText>
            </View>
          </View>

          {onBreakEmployees.length > 0 ? (
            <View style={styles.breakPreview}>
              {onBreakEmployees.map(emp => {
                const IconComp = getBreakTypeIconComponent(
                  emp.activeBreak?.breakType,
                );
                return (
                  <View key={emp.employeeId} style={styles.breakPreviewRow}>
                    <IconComp
                      size={13}
                      color={colors.statusBreakText}
                      strokeWidth={1.75}
                    />
                    <AppText
                      variant="caption"
                      color="textSecondary"
                      style={styles.breakPreviewText}
                      numberOfLines={1}>
                      {emp.fullName} · {emp.activeBreak?.breakTypeLabel ?? 'Break'} (
                      {emp.activeBreak?.startedAt
                        ? formatClockTime(emp.activeBreak.startedAt)
                        : 'Active'}
                      )
                    </AppText>
                  </View>
                );
              })}
            </View>
          ) : null}
        </>
      ) : null}
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  titleCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
    minWidth: 0,
  },
  rightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 0,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  syncPillLive: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  syncPillOffline: {
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  syncTextLive: {
    color: colors.statusApprovedText,
  },
  syncTextOffline: {
    color: colors.textSecondary,
  },
  metricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  metricCell: {
    flexBasis: '22%',
    flexGrow: 1,
    minWidth: 64,
    alignItems: 'center',
  },
  breakPreview: {
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.xs + 2,
    gap: 4,
  },
  breakPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  breakPreviewText: {
    flex: 1,
    minWidth: 0,
  },
});
