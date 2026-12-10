import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Coffee,
  Play,
  RotateCcw,
  WifiOff,
} from 'lucide-react-native';
import { AppButton, AppCard, AppText, ConfirmModal } from '../../../components';
import {
  useBackToWork,
  useGoOfflineMutation,
  useGoOnlineMutation,
  useMarkAvailable,
  useMyAvailability,
  useStartBreak,
} from '../../../services/hooks';
import { useSocketConnectionState } from '../../../services/socketClient';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import { BreakType } from '../../../types/domain';
import {
  formatClockTime,
  formatCombinedPresenceLabel,
  formatDurationSeconds,
  getBreakTypeIconComponent,
  getPresenceVisual,
  getWorkStatusVisual,
} from '../utils/availabilityUi';
import { TakeBreakModal } from './TakeBreakModal';

interface EmployeeAvailabilityCardProps {
  onOpenHistory: () => void;
}

export const EmployeeAvailabilityCard: React.FC<EmployeeAvailabilityCardProps> = ({
  onOpenHistory,
}) => {
  const { data, isLoading, isError, isRefetching, refetch } = useMyAvailability();
  const markAvailableMutation = useMarkAvailable();
  const startBreakMutation = useStartBreak();
  const backToWorkMutation = useBackToWork();
  const goOnlineMutation = useGoOnlineMutation();
  const goOfflineMutation = useGoOfflineMutation();
  const socketState = useSocketConnectionState();

  const [breakModalVisible, setBreakModalVisible] = useState(false);
  const [returnConfirmVisible, setReturnConfirmVisible] = useState(false);
  const [goOnlineConfirmVisible, setGoOnlineConfirmVisible] = useState(false);
  const [goOfflineConfirmVisible, setGoOfflineConfirmVisible] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const workStatus = data?.availability.workStatus ?? 'UNCONFIRMED';
  const serverPresence = data?.availability.connectionStatus ?? 'OFFLINE';
  const sessionStartedAt = data?.availability.sessionStartedAt ?? null;
  const activeBreak = data?.activeBreak ?? null;
  const isOffline = socketState === 'disconnected' || socketState === 'reconnecting';

  useEffect(() => {
    if (workStatus !== 'ON_BREAK' || !activeBreak?.startedAt) {
      return;
    }
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    const appStateSub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        setNowMs(Date.now());
      }
    });

    return () => {
      clearInterval(timer);
      appStateSub.remove();
    };
  }, [workStatus, activeBreak?.startedAt]);

  useEffect(() => {
    if (!successMessage) return;
    const timer = setTimeout(() => {
      setSuccessMessage(null);
    }, 5000);
    return () => clearTimeout(timer);
  }, [successMessage]);

  const elapsedSeconds = useMemo(() => {
    if (!activeBreak?.startedAt) return 0;
    const startMs = new Date(activeBreak.startedAt).getTime();
    return Math.max(0, Math.floor((nowMs - startMs) / 1000));
  }, [activeBreak?.startedAt, nowMs]);

  const isPastExpected = useMemo(() => {
    if (!activeBreak?.expectedReturnAt) return false;
    return nowMs > new Date(activeBreak.expectedReturnAt).getTime();
  }, [activeBreak?.expectedReturnAt, nowMs]);

  const isBusy =
    markAvailableMutation.isPending ||
    startBreakMutation.isPending ||
    backToWorkMutation.isPending ||
    goOnlineMutation.isPending ||
    goOfflineMutation.isPending;

  const statusMeta = useMemo(() => {
    const combinedLabel = formatCombinedPresenceLabel(serverPresence, workStatus);
    if (serverPresence === 'OFFLINE') {
      const pVis = getPresenceVisual('OFFLINE');
      return {
        dotColor: pVis.dotColor,
        bg: colors.statusNotStartedBg,
        border: colors.statusNotStartedBorder,
        textColor: pVis.textColor,
        badgeLabel: combinedLabel,
        helper: 'Tap Go Online when you start work.',
      };
    }
    if (serverPresence === 'CONNECTION_LOST') {
      const pVis = getPresenceVisual('CONNECTION_LOST');
      return {
        dotColor: pVis.dotColor,
        bg: colors.statusBreakBg,
        border: colors.statusBreakBorder,
        textColor: pVis.textColor,
        badgeLabel: combinedLabel,
        helper: 'Connection lost — will sync automatically once reconnected.',
      };
    }

    const base = getWorkStatusVisual(workStatus);
    if (workStatus === 'ON_BREAK') {
      return {
        ...base,
        badgeLabel: activeBreak?.breakTypeLabel
          ? `Online · On Break (${activeBreak.breakTypeLabel})`
          : combinedLabel,
        helper: sessionStartedAt
          ? `Online since ${formatClockTime(sessionStartedAt)} · Tap Back to Work when you resume.`
          : 'Tap Back to Work when you resume duties.',
      };
    }
    if (workStatus === 'AVAILABLE') {
      return {
        ...base,
        badgeLabel: isOffline ? `${combinedLabel} (Syncing)` : combinedLabel,
        helper: sessionStartedAt
          ? `Online since ${formatClockTime(sessionStartedAt)} · You are available for work.`
          : 'You are online and available for work.',
      };
    }
    return {
      ...base,
      badgeLabel: combinedLabel,
      helper: 'You are online. Confirm availability or take a break.',
    };
  }, [
    serverPresence,
    workStatus,
    isOffline,
    activeBreak?.breakTypeLabel,
    sessionStartedAt,
  ]);

  const ActiveBreakIcon = getBreakTypeIconComponent(activeBreak?.breakType);

  const handleMarkAvailable = async () => {
    if (isBusy) return;
    setActionError(null);
    setSuccessMessage(null);
    try {
      await markAvailableMutation.mutateAsync();
      setSuccessMessage('You are now marked Available.');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update availability.',
      );
    }
  };

  const handleConfirmStartBreak = async (payload: {
    breakType: BreakType;
    expectedReturnAt: string | null;
  }) => {
    setActionError(null);
    setSuccessMessage(null);
    try {
      const res = await startBreakMutation.mutateAsync(payload);
      setBreakModalVisible(false);
      setSuccessMessage(
        `Break started — ${res.activeBreak?.breakTypeLabel ?? 'On Break'}.`,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to start break.',
      );
    }
  };

  const handleConfirmBackToWork = async () => {
    if (isBusy) return;
    setReturnConfirmVisible(false);
    setActionError(null);
    setSuccessMessage(null);
    try {
      await backToWorkMutation.mutateAsync();
      setSuccessMessage("You're back to work.");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to end break.',
      );
    }
  };

  const handleConfirmGoOnline = async () => {
    if (isBusy) return;
    setGoOnlineConfirmVisible(false);
    setActionError(null);
    setSuccessMessage(null);
    try {
      await goOnlineMutation.mutateAsync();
      setSuccessMessage('You are now Online.');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to go online.',
      );
    }
  };

  const handleConfirmGoOffline = async () => {
    if (isBusy) return;
    setGoOfflineConfirmVisible(false);
    setActionError(null);
    setSuccessMessage(null);
    try {
      await goOfflineMutation.mutateAsync();
      setSuccessMessage('You are now Offline.');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to go offline.',
      );
    }
  };

  return (
    <AppCard variant="surface" elevated style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <AppText variant="title">Work Availability</AppText>
          <View
            accessibilityLabel={`Work status: ${statusMeta.badgeLabel}`}
            style={[
              styles.statusBadge,
              { backgroundColor: statusMeta.bg, borderColor: statusMeta.border },
            ]}>
            <View
              style={[styles.statusDot, { backgroundColor: statusMeta.dotColor }]}
            />
            <AppText
              variant="micro"
              style={[styles.badgeText, { color: statusMeta.textColor }]}
              numberOfLines={1}>
              {statusMeta.badgeLabel}
            </AppText>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View break history"
          onPress={onOpenHistory}
          style={styles.historyBtn}>
          <AppText variant="micro" color="accentPrimary">
            History
          </AppText>
          <ChevronRight size={14} color={colors.accentPrimary} strokeWidth={2} />
        </Pressable>
      </View>

      {isOffline && !isLoading ? (
        <View
          accessibilityRole="alert"
          style={styles.offlineBanner}>
          <WifiOff size={15} color={colors.textSecondary} strokeWidth={1.75} />
          <View style={styles.offlineTextWrap}>
            <AppText variant="micro" color="textPrimary">
              {socketState === 'reconnecting'
                ? 'Connection lost · Reconnecting...'
                : 'Offline · Live connection unavailable'}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              Your real-time status will synchronize once connected.
            </AppText>
          </View>
        </View>
      ) : null}

      {isLoading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={colors.accentPrimary} />
          <AppText variant="caption" color="textSecondary">
            Syncing availability...
          </AppText>
        </View>
      ) : isError ? (
        <View style={styles.errorBox}>
          <AppText variant="caption" color="error">
            Unable to load your current availability.
          </AppText>
          <AppButton
            label="Retry"
            fullWidth={false}
            variant="secondary"
            loading={isRefetching}
            onPress={() => {
              refetch().catch(() => {});
            }}
          />
        </View>
      ) : (
        <>
          <AppText variant="caption" color="textSecondary" style={styles.helperText}>
            {statusMeta.helper}
          </AppText>

          {workStatus === 'ON_BREAK' && activeBreak ? (
            <View style={styles.breakInfoBox}>
              <View style={styles.breakTopRow}>
                <View style={styles.breakTypeCluster}>
                  <ActiveBreakIcon
                    size={16}
                    color={colors.statusBreakText}
                    strokeWidth={1.75}
                  />
                  <AppText
                    variant="bodyMedium"
                    style={styles.breakTypeText}>
                    {activeBreak.breakTypeLabel}
                  </AppText>
                </View>

                <View
                  accessible
                  accessibilityLabel={`Break elapsed duration ${formatDurationSeconds(elapsedSeconds)}`}
                  accessibilityLiveRegion="none"
                  style={styles.timerCluster}>
                  <Clock size={14} color={colors.statusBreakText} strokeWidth={1.75} />
                  <AppText
                    variant="bodyMedium"
                    tabularNums
                    importantForAccessibility="no"
                    style={styles.timerText}>
                    {formatDurationSeconds(elapsedSeconds)}
                  </AppText>
                </View>
              </View>

              <AppText variant="caption" color="textSecondary">
                Started at {formatClockTime(activeBreak.startedAt)}
              </AppText>

              {activeBreak.expectedReturnAt ? (
                <AppText
                  variant="caption"
                  color={isPastExpected ? 'warning' : 'textSecondary'}>
                  Expected back at {formatClockTime(activeBreak.expectedReturnAt)}
                  {isPastExpected ? ' (past estimate)' : ''}
                </AppText>
              ) : (
                <AppText variant="caption" color="textSecondary">
                  No expected return time set
                </AppText>
              )}
            </View>
          ) : null}

          {successMessage ? (
            <View accessibilityRole="alert" style={styles.successBanner}>
              <CheckCircle2
                size={15}
                color={colors.statusApprovedText}
                strokeWidth={2}
              />
              <AppText variant="caption" style={styles.successText}>
                {successMessage}
              </AppText>
            </View>
          ) : null}

          {actionError ? (
            <AppText variant="caption" color="error" style={styles.actionError}>
              {actionError}
            </AppText>
          ) : null}

          <View style={styles.actionsRow}>
            {serverPresence === 'OFFLINE' ? (
              <AppButton
                label="Go Online"
                variant="primary"
                loading={goOnlineMutation.isPending}
                disabled={isBusy}
                onPress={() => setGoOnlineConfirmVisible(true)}
                leftIcon={<Play size={14} color={colors.surface} strokeWidth={2} />}
                style={styles.flexBtn}
              />
            ) : (
              <>
                {workStatus === 'UNCONFIRMED' ? (
                  <AppButton
                    label="Mark Available"
                    variant="primary"
                    loading={markAvailableMutation.isPending}
                    disabled={isBusy}
                    onPress={() => {
                      handleMarkAvailable().catch(() => {});
                    }}
                    leftIcon={
                      <Play size={14} color={colors.surface} strokeWidth={2} />
                    }
                    style={styles.flexBtn}
                  />
                ) : null}

                {workStatus !== 'ON_BREAK' ? (
                  <AppButton
                    label="Take a Break"
                    variant={workStatus === 'UNCONFIRMED' ? 'secondary' : 'primary'}
                    disabled={isBusy}
                    onPress={() => {
                      setActionError(null);
                      setBreakModalVisible(true);
                    }}
                    leftIcon={
                      <Coffee
                        size={14}
                        color={
                          workStatus === 'UNCONFIRMED'
                            ? colors.textPrimary
                            : colors.surface
                        }
                        strokeWidth={2}
                      />
                    }
                    style={styles.flexBtn}
                  />
                ) : (
                  <AppButton
                    label="Back to Work"
                    variant="primary"
                    loading={backToWorkMutation.isPending}
                    disabled={isBusy}
                    onPress={() => setReturnConfirmVisible(true)}
                    leftIcon={
                      <RotateCcw size={14} color={colors.surface} strokeWidth={2} />
                    }
                    style={styles.flexBtn}
                  />
                )}

                <AppButton
                  label="Go Offline"
                  variant="secondary"
                  loading={goOfflineMutation.isPending}
                  disabled={isBusy}
                  onPress={() => setGoOfflineConfirmVisible(true)}
                  style={styles.flexBtn}
                />
              </>
            )}
          </View>
        </>
      )}

      <TakeBreakModal
        visible={breakModalVisible}
        isSubmitting={startBreakMutation.isPending}
        serverError={actionError}
        onCancel={() => {
          setBreakModalVisible(false);
          setActionError(null);
        }}
        onSubmit={handleConfirmStartBreak}
      />

      <ConfirmModal
        visible={returnConfirmVisible}
        title="Back to Work?"
        message="Confirm you are ready to end your break and mark yourself Available."
        confirmLabel="Back to Work"
        cancelLabel="Stay on Break"
        onConfirm={() => {
          handleConfirmBackToWork().catch(() => {});
        }}
        onCancel={() => setReturnConfirmVisible(false)}
      />

      <ConfirmModal
        visible={goOnlineConfirmVisible}
        title="Go Online?"
        message="Start your live work presence session and mark yourself Online."
        confirmLabel="Go Online"
        onConfirm={() => {
          handleConfirmGoOnline().catch(() => {});
        }}
        onCancel={() => setGoOnlineConfirmVisible(false)}
      />

      <ConfirmModal
        visible={goOfflineConfirmVisible}
        title="Go Offline?"
        message="This will end your current live work presence session."
        confirmLabel="Go Offline"
        destructive
        onConfirm={() => {
          handleConfirmGoOffline().catch(() => {});
        }}
        onCancel={() => setGoOfflineConfirmVisible(false)}
      />
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    flex: 1,
    minWidth: 0,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    flexShrink: 1,
  },
  badgeText: {
    flexShrink: 1,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  historyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: touchTarget.minHeight,
    paddingHorizontal: spacing.xs,
    flexShrink: 0,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  offlineTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  errorBox: {
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  helperText: {
    lineHeight: 18,
  },
  breakInfoBox: {
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 4,
  },
  breakTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  breakTypeCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
    minWidth: 0,
  },
  breakTypeText: {
    color: colors.statusBreakText,
    flexShrink: 1,
  },
  timerCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  timerText: {
    color: colors.statusBreakText,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.xs + 2,
  },
  successText: {
    color: colors.statusApprovedText,
    flex: 1,
  },
  actionError: {
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  flexBtn: {
    flexGrow: 1,
    minWidth: 130,
  },
});
