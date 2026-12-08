import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  BellOff,
  BellRing,
  CheckCircle2,
  Clock,
  MessageSquare,
} from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  Avatar,
  EmptyState,
  LoadingState,
} from '../../../components';
import { normalizeApiError } from '../../../services/apiClient';
import {
  playBuzzerSound,
  stopBuzzerSound,
} from '../../../services/buzzerSoundService';
import {
  useAcknowledgeBuzzerCallMutation,
  useBuzzerCallDetail,
  useReceivedBuzzerCalls,
} from '../../../services/hooks';
import { cancelBuzzerNotification } from '../../../services/nativeNotifications';
import { useNotificationPermissionStatus } from '../../../services/useNotificationPermission';
import { colors, radius, spacing } from '../../../theme';
import {
  formatBuzzerTime,
  formatCountdownSeconds,
  getRemainingBuzzerSeconds,
} from '../utils/buzzerStatus';

export const BuzzerCallScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const paramBuzzerId: string | undefined = route.params?.buzzerId;

  const { data: receivedData } = useReceivedBuzzerCalls(
    { page: 1, limit: 10 },
    { enabled: !paramBuzzerId },
  );
  const resolvedBuzzerId =
    paramBuzzerId ??
    receivedData?.buzzerCalls.find(c => c.status === 'PENDING')?.id ??
    receivedData?.buzzerCalls[0]?.id ??
    '';

  const {
    data: buzzerCall,
    isLoading,
    error,
    refetch,
  } = useBuzzerCallDetail(resolvedBuzzerId);
  const ackMutation = useAcknowledgeBuzzerCallMutation();

  const { permissionDenied, requestOrOpenSettings } = useNotificationPermissionStatus();
  const [actionError, setActionError] = useState<string | null>(null);
  const [steppedAwayNotice, setSteppedAwayNotice] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const remainingSeconds = getRemainingBuzzerSeconds(
    buzzerCall?.expiresAt,
    nowTick,
  );
  const isActuallyPending =
    buzzerCall?.status === 'PENDING' && remainingSeconds > 0;

  useEffect(() => {
    if (!buzzerCall || buzzerCall.status !== 'PENDING') {
      return;
    }
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [buzzerCall]);

  useEffect(() => {
    if (isActuallyPending && !steppedAwayNotice) {
      playBuzzerSound({
        loop: true,
        pace: buzzerCall?.pace ?? 'NORMAL',
        expiresAtIso: buzzerCall?.expiresAt,
      }).catch(() => {});
    } else {
      stopBuzzerSound().catch(() => {});
    }

    return () => {
      stopBuzzerSound().catch(() => {});
    };
  }, [isActuallyPending, steppedAwayNotice, buzzerCall?.pace, buzzerCall?.expiresAt]);

  const handleImComing = async () => {
    if (!buzzerCall) return;
    setActionError(null);
    await stopBuzzerSound();
    try {
      await ackMutation.mutateAsync(buzzerCall.id);
      await cancelBuzzerNotification(buzzerCall.id);
    } catch (err) {
      const normalized = normalizeApiError(err);
      setActionError(normalized.message);
      refetch();
    }
  };

  const handleUnableToRespond = async () => {
    // Only stops local ring without marking the buzzer call as rejected
    await stopBuzzerSound();
    setSteppedAwayNotice(true);
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Office Buzzer"
        subtitle="Cabin Call"
        onBack={() => {
          stopBuzzerSound().catch(() => {});
          navigation.goBack();
        }}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {permissionDenied ? (
          <AppCard variant="sand" style={styles.permissionCard}>
            <View style={styles.permissionHeader}>
              <BellOff size={18} color={colors.warning} strokeWidth={1.75} />
              <AppText variant="bodyMedium" style={styles.permissionTitle}>
                Notifications are turned off
              </AppText>
            </View>
            <AppText variant="caption" color="textSecondary" style={styles.permissionBody}>
              Enable notifications for TaskFlow in device settings so buzzer alerts can reach you when the app is in the background or locked.
            </AppText>
            <AppButton
              label="Open Notification Settings"
              variant="secondary"
              onPress={requestOrOpenSettings}
              style={styles.settingsBtn}
            />
          </AppCard>
        ) : null}

        {isLoading && resolvedBuzzerId ? (
          <LoadingState rows={2} />
        ) : !buzzerCall ? (
          <EmptyState
            title="No active buzzer calls"
            description={
              error
                ? 'Could not load this buzzer call.'
                : 'When your manager calls you to their office, the alert appears here.'
            }
            actionLabel="Go Home"
            onAction={() => navigation.goBack()}
          />
        ) : (
          <AppCard variant="surface" elevated style={styles.callCard}>
            <View style={styles.iconCircle}>
              {buzzerCall.status === 'ACKNOWLEDGED' ? (
                <CheckCircle2
                  size={28}
                  color={colors.success}
                  strokeWidth={1.75}
                />
              ) : (
                <BellRing
                  size={28}
                  color={colors.accentPrimary}
                  strokeWidth={1.75}
                />
              )}
            </View>

            <AppText variant="h1" align="center" style={styles.heading}>
              Your manager is calling you
            </AppText>

            <View style={styles.senderBox}>
              <Avatar
                name={buzzerCall.sender.fullName}
                size={46}
                tone="sand"
              />
              <View style={styles.senderText}>
                <AppText variant="bodyMedium">
                  {buzzerCall.sender.fullName}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  {buzzerCall.sender.jobTitle || 'Manager / Admin'}
                </AppText>
              </View>
            </View>

            {buzzerCall.message ? (
              <View style={styles.messageBox}>
                <MessageSquare
                  size={16}
                  color={colors.accentPrimary}
                  strokeWidth={1.75}
                />
                <AppText variant="body" style={styles.messageText}>
                  {buzzerCall.message}
                </AppText>
              </View>
            ) : null}

            <View style={styles.metaRow}>
              <View style={styles.metaLeft}>
                <Clock
                  size={14}
                  color={colors.textSecondary}
                  strokeWidth={1.75}
                />
                <AppText variant="caption" color="textSecondary" style={styles.metaLabel}>
                  Received at {formatBuzzerTime(buzzerCall.createdAt)}
                </AppText>
              </View>

              {isActuallyPending ? (
                <View style={styles.countdownPill}>
                  <AppText variant="micro" color="accentPrimary" tabularNums>
                    Expires in {formatCountdownSeconds(remainingSeconds)}
                  </AppText>
                </View>
              ) : null}
            </View>

            {actionError ? (
              <AppText variant="caption" color="error" style={styles.actionError}>
                {actionError}
              </AppText>
            ) : null}

            {buzzerCall.status === 'ACKNOWLEDGED' ? (
              <View style={styles.resolvedBanner}>
                <AppText variant="bodyMedium" color="success" align="center">
                  Confirmed: I’m Coming
                </AppText>
                {buzzerCall.acknowledgedAt ? (
                  <AppText variant="caption" color="textSecondary" align="center">
                    Acknowledged at {formatBuzzerTime(buzzerCall.acknowledgedAt)}
                  </AppText>
                ) : null}
              </View>
            ) : buzzerCall.status === 'CANCELLED' ? (
              <View style={styles.resolvedNeutralBanner}>
                <AppText variant="bodyMedium" color="textSecondary" align="center">
                  This buzzer call was cancelled by the sender.
                </AppText>
              </View>
            ) : !isActuallyPending || buzzerCall.status === 'EXPIRED' ? (
              <View style={styles.resolvedNeutralBanner}>
                <AppText variant="bodyMedium" color="textSecondary" align="center">
                  This buzzer call has expired.
                </AppText>
              </View>
            ) : (
              <View style={styles.actionsBlock}>
                <AppButton
                  label="I'm Coming"
                  loading={ackMutation.isPending}
                  leftIcon={
                    <CheckCircle2
                      size={18}
                      color={colors.surface}
                      strokeWidth={2}
                    />
                  }
                  onPress={handleImComing}
                />

                {!steppedAwayNotice ? (
                  <AppButton
                    label="Unable to respond"
                    variant="secondary"
                    onPress={handleUnableToRespond}
                    style={styles.secondaryBtn}
                  />
                ) : (
                  <AppText
                    variant="caption"
                    color="textSecondary"
                    align="center"
                    style={styles.mutedNote}>
                    Alert sound silenced locally. You can still tap “I’m Coming” before it expires.
                  </AppText>
                )}
              </View>
            )}
          </AppCard>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  permissionCard: { marginBottom: spacing.md },
  permissionHeader: { flexDirection: 'row', alignItems: 'center' },
  permissionTitle: { marginLeft: spacing.xs },
  permissionBody: { marginTop: spacing.xs },
  settingsBtn: { marginTop: spacing.sm },
  callCard: { paddingVertical: spacing.xl },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  heading: { marginBottom: spacing.lg },
  senderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  senderText: { marginLeft: spacing.sm, flex: 1 },
  messageBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  messageText: { marginLeft: spacing.xs, flex: 1 },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  metaLeft: { flexDirection: 'row', alignItems: 'center' },
  metaLabel: { marginLeft: 4 },
  countdownPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  actionError: { marginBottom: spacing.sm, textAlign: 'center' },
  actionsBlock: { gap: spacing.sm },
  secondaryBtn: { marginTop: spacing.xxs },
  mutedNote: { marginTop: spacing.xs },
  resolvedBanner: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 4,
  },
  resolvedNeutralBanner: {
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
});
