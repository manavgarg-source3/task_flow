import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, StyleSheet, View } from 'react-native';
import { BellRing, CheckCircle2 } from 'lucide-react-native';
import { AppButton, AppText, Avatar } from '../../../components';
import { getBuzzerCallById } from '../../../services/buzzerService';
import {
  playBuzzerSound,
  stopBuzzerSound,
} from '../../../services/buzzerSoundService';
import { subscribeToForegroundMessages } from '../../../services/fcmService';
import {
  useAcknowledgeBuzzerCallMutation,
  useReceivedBuzzerCalls,
} from '../../../services/hooks';
import {
  cancelBuzzerNotification,
  validateBuzzerPushPayload,
} from '../../../services/nativeNotifications';
import { colors, radius, shadows, spacing } from '../../../theme';
import { BuzzerCallRecord } from '../../../types/domain';
import { formatBuzzerTime } from '../utils/buzzerStatus';

export interface ForegroundBuzzerHostProps {
  enabled: boolean;
  onOpenBuzzerScreen: (buzzerId: string) => void;
}

export const ForegroundBuzzerHost: React.FC<ForegroundBuzzerHostProps> = ({
  enabled,
  onOpenBuzzerScreen,
}) => {
  const [activeCall, setActiveCall] = useState<BuzzerCallRecord | null>(null);
  const seenBuzzerIdsRef = useRef<Set<string>>(new Set());
  const ackMutation = useAcknowledgeBuzzerCallMutation();

  const { data: receivedData, refetch } = useReceivedBuzzerCalls(
    { page: 1, limit: 5, status: 'PENDING' },
    {
      enabled,
      refetchInterval: enabled ? 15_000 : false,
    },
  );

  const activateIncomingCall = useCallback((call: BuzzerCallRecord) => {
    const expiryMs = new Date(call.expiresAt).getTime();
    if (call.status !== 'PENDING' || !Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
      return;
    }
    if (seenBuzzerIdsRef.current.has(call.id)) {
      return;
    }
    seenBuzzerIdsRef.current.add(call.id);
    setActiveCall(call);
    playBuzzerSound({
      loop: true,
      pace: call.pace ?? 'NORMAL',
      expiresAtIso: call.expiresAt,
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!enabled) {
      setActiveCall(null);
      stopBuzzerSound().catch(() => {});
      return;
    }

    const latestPending = (receivedData?.buzzerCalls ?? []).find(
      c => c.status === 'PENDING' && new Date(c.expiresAt).getTime() > Date.now(),
    );
    if (latestPending) {
      activateIncomingCall(latestPending);
    }
  }, [enabled, receivedData?.buzzerCalls, activateIncomingCall]);

  useEffect(() => {
    if (!enabled) return;

    const unsubForeground = subscribeToForegroundMessages(async msg => {
      const validation = validateBuzzerPushPayload(msg.data);
      if (!validation.valid || !validation.buzzerId) {
        return;
      }
      if (seenBuzzerIdsRef.current.has(validation.buzzerId)) {
        return;
      }
      try {
        const fetched = await getBuzzerCallById(validation.buzzerId);
        activateIncomingCall(fetched);
      } catch {
        // Fallback minimal presentation if transient API fetch fails before expiry
        activateIncomingCall({
          id: validation.buzzerId,
          senderId: '',
          recipientId: '',
          sender: {
            id: '',
            fullName: validation.senderName ?? 'Your Manager',
            jobTitle: null,
          },
          recipient: { id: '', fullName: '', jobTitle: null },
          message: null,
          status: 'PENDING',
          pushDispatched: true,
          pushSentAt: null,
          outboxStatus: null,
          failureReason: null,
          createdAt: validation.createdAt ?? new Date().toISOString(),
          expiresAt:
            validation.expiresAt ?? new Date(Date.now() + 120_000).toISOString(),
          acknowledgedAt: null,
          cancelledAt: null,
        });
      }
    });

    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refetch();
      }
    });

    return () => {
      unsubForeground();
      appStateSub.remove();
    };
  }, [enabled, activateIncomingCall, refetch]);

  useEffect(() => {
    if (!activeCall) return;
    const msLeft = Math.max(0, new Date(activeCall.expiresAt).getTime() - Date.now());
    const timer = setTimeout(() => {
      stopBuzzerSound().catch(() => {});
      setActiveCall(null);
    }, msLeft);
    return () => clearTimeout(timer);
  }, [activeCall]);

  const handleAcknowledge = async () => {
    if (!activeCall) return;
    const targetId = activeCall.id;
    await stopBuzzerSound();
    try {
      await ackMutation.mutateAsync(targetId);
      await cancelBuzzerNotification(targetId);
      setActiveCall(null);
    } catch {
      setActiveCall(null);
      onOpenBuzzerScreen(targetId);
    }
  };

  const handleOpenScreen = async () => {
    if (!activeCall) return;
    const targetId = activeCall.id;
    setActiveCall(null);
    onOpenBuzzerScreen(targetId);
  };

  const handleDismissLocally = async () => {
    // Only stops sound and dismisses modal without rejecting
    await stopBuzzerSound();
    setActiveCall(null);
  };

  if (!activeCall) {
    return null;
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={handleDismissLocally}>
      <View style={styles.backdrop}>
        <View style={[styles.card, shadows.sheet]}>
          <View style={styles.badge}>
            <BellRing size={22} color={colors.accentPrimary} strokeWidth={1.75} />
          </View>
          <AppText variant="h2" align="center">
            Boss is calling you
          </AppText>
          <AppText variant="caption" color="textSecondary" align="center" style={styles.sub}>
            Your manager is calling you · {formatBuzzerTime(activeCall.createdAt)}
          </AppText>

          <View style={styles.senderRow}>
            <Avatar name={activeCall.sender.fullName} size={38} tone="sand" />
            <View style={styles.senderMeta}>
              <AppText variant="bodyMedium">{activeCall.sender.fullName}</AppText>
              {activeCall.message ? (
                <AppText variant="caption" color="textSecondary" numberOfLines={2}>
                  “{activeCall.message}”
                </AppText>
              ) : null}
            </View>
          </View>

          <View style={styles.actions}>
            <AppButton
              label="I'm Coming"
              loading={ackMutation.isPending}
              leftIcon={<CheckCircle2 size={18} color={colors.surface} strokeWidth={2} />}
              onPress={handleAcknowledge}
            />
            <AppButton
              label="Open Buzzer Screen"
              variant="secondary"
              onPress={handleOpenScreen}
            />
            <AppButton
              label="Unable to respond"
              variant="ghost"
              onPress={handleDismissLocally}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  sub: { marginTop: 4, marginBottom: spacing.md },
  senderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.lg,
  },
  senderMeta: { marginLeft: spacing.sm, flex: 1 },
  actions: { gap: spacing.xs },
});
