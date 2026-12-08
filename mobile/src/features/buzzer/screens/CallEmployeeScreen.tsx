import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { BellRing, Check, Clock, XCircle } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  Avatar,
  ConfirmModal,
  EmptyState,
  SearchInput,
} from '../../../components';
import {
  useAdminEmployees,
  useBuzzerCallDetail,
  useCancelBuzzerCallMutation,
  useCreateBuzzerCallMutation,
  useSentBuzzerCalls,
} from '../../../services/hooks';
import { normalizeApiError } from '../../../services/apiClient';
import { colors, radius, spacing } from '../../../theme';
import { BuzzerCallRecord, BuzzerPace } from '../../../types/domain';
import {
  formatBuzzerTime,
  formatCountdownSeconds,
  getRemainingBuzzerSeconds,
  getSenderBuzzerPresentation,
} from '../utils/buzzerStatus';

const QUICK_MESSAGES = [
  'Please come to my cabin',
  'Need a quick 2-minute sync',
  'Please meet at the front desk',
];

const PACE_OPTIONS: Array<{ key: BuzzerPace; label: string; hint: string }> = [
  { key: 'SLOW', label: 'Slow', hint: 'Gentle' },
  { key: 'NORMAL', label: 'Normal', hint: 'Standard' },
  { key: 'FAST', label: 'Fast', hint: 'Urgent' },
];

function createClientRequestId(): string {
  return `bz-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const CallEmployeeScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const preselectedEmployeeId: string | undefined =
    route.params?.preselectedEmployeeId;

  const { data: empData } = useAdminEmployees({ limit: 100 });
  const employees = useMemo(() => empData?.employees ?? [], [empData?.employees]);

  const [search, setSearch] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(
    preselectedEmployeeId ?? null,
  );
  const [message, setMessage] = useState('');
  const [pace, setPace] = useState<BuzzerPace>('NORMAL');
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const createMutation = useCreateBuzzerCallMutation();
  const cancelMutation = useCancelBuzzerCallMutation();
  const { data: sentData } = useSentBuzzerCalls({ page: 1, limit: 10 });
  const { data: activeCallDetail } = useBuzzerCallDetail(activeCallId ?? '');

  useEffect(() => {
    if (preselectedEmployeeId) {
      setSelectedEmployeeId(preselectedEmployeeId);
    }
  }, [preselectedEmployeeId]);

  const sentCalls = useMemo(() => sentData?.buzzerCalls ?? [], [sentData?.buzzerCalls]);

  const latestActiveCall: BuzzerCallRecord | undefined = useMemo(() => {
    if (activeCallDetail) {
      return activeCallDetail;
    }
    if (activeCallId) {
      return sentCalls.find(c => c.id === activeCallId);
    }
    return sentCalls[0];
  }, [activeCallDetail, activeCallId, sentCalls]);

  const hasPendingCall =
    latestActiveCall?.status === 'PENDING' ||
    sentCalls.some(c => c.status === 'PENDING');

  useEffect(() => {
    if (!hasPendingCall) return;
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [hasPendingCall]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter(e => {
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        (e.jobTitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [employees, search]);

  const selectedEmployee = useMemo(
    () => employees.find(e => e.id === selectedEmployeeId) ?? null,
    [employees, selectedEmployeeId],
  );

  const handleConfirmSend = async () => {
    if (!selectedEmployee || !selectedEmployee.isActive) {
      setConfirmVisible(false);
      return;
    }

    setConfirmVisible(false);
    setErrorBanner(null);

    try {
      const created = await createMutation.mutateAsync({
        recipientId: selectedEmployee.id,
        message: message.trim() ? message.trim() : undefined,
        pace,
        clientRequestId: createClientRequestId(),
      });
      setActiveCallId(created.id);
      setMessage('');
    } catch (err) {
      const normalized = normalizeApiError(err);
      setErrorBanner(normalized.message);
    }
  };

  const handleCancelCall = async (callId: string) => {
    setErrorBanner(null);
    try {
      await cancelMutation.mutateAsync(callId);
    } catch (err) {
      const normalized = normalizeApiError(err);
      setErrorBanner(normalized.message);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Call an Employee"
        subtitle="Send an office buzzer alert"
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {errorBanner ? (
          <AppCard variant="surface" style={styles.errorCard}>
            <AppText variant="bodyMedium" color="error">
              Could not send buzzer
            </AppText>
            <AppText variant="caption" color="textSecondary" style={styles.errorBody}>
              {errorBanner}
            </AppText>
          </AppCard>
        ) : null}

        {createMutation.isPending ? (
          <AppCard variant="sand" style={styles.statusBanner}>
            <AppText variant="micro" color="accentPrimary">
              Sending
            </AppText>
            <AppText variant="bodyMedium" style={styles.statusTitle}>
              Sending office buzzer to {selectedEmployee?.fullName ?? 'employee'}...
            </AppText>
          </AppCard>
        ) : latestActiveCall ? (
          <BuzzerStatusCard
            call={latestActiveCall}
            nowMs={nowTick}
            onCancel={handleCancelCall}
            cancelling={cancelMutation.isPending}
          />
        ) : null}

        <AppText variant="h2" style={styles.sectionTitle}>
          1. Select Employee
        </AppText>
        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search employee by name..."
        />

        <View style={styles.employeeList}>
          {filteredEmployees.length === 0 ? (
            <EmptyState
              title="No matching employees"
              description="Try another name or check the employee directory."
            />
          ) : (
            filteredEmployees.map(emp => {
              const isSelected = emp.id === selectedEmployeeId;
              return (
                <Pressable
                  key={emp.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${emp.fullName}`}
                  disabled={!emp.isActive}
                  onPress={() => {
                    setSelectedEmployeeId(emp.id);
                    setErrorBanner(null);
                  }}
                  style={[
                    styles.employeeCard,
                    isSelected && styles.employeeCardSelected,
                    !emp.isActive && styles.employeeCardInactive,
                  ]}>
                  <Avatar
                    name={emp.fullName}
                    size={42}
                    tone={emp.isActive ? 'sage' : 'terracotta'}
                  />
                  <View style={styles.employeeInfo}>
                    <AppText variant="bodyMedium" numberOfLines={1}>
                      {emp.fullName}
                    </AppText>
                    <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                      {emp.jobTitle || 'Team Member'}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.availabilityPill,
                      emp.isActive ? styles.activePill : styles.inactivePill,
                    ]}>
                    <AppText
                      variant="micro"
                      style={{
                        color: emp.isActive
                          ? colors.statusApprovedText
                          : colors.statusNotStartedText,
                      }}>
                      {emp.isActive ? 'Account Active' : 'Account Inactive'}
                    </AppText>
                  </View>
                  {isSelected ? (
                    <View style={styles.checkBadge}>
                      <Check size={14} color={colors.surface} strokeWidth={2.5} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })
          )}
        </View>

        <AppText variant="h2" style={styles.sectionTitle}>
          2. Optional Short Note
        </AppText>
        <AppInput
          value={message}
          onChangeText={setMessage}
          placeholder="Please come to my cabin"
          maxLength={240}
          multiline
          helperText="Shown after the employee opens the buzzer alert (not shown on lock screens)."
        />

        <View style={styles.chipsRow}>
          {QUICK_MESSAGES.map(preset => (
            <Pressable
              key={preset}
              onPress={() => setMessage(preset)}
              style={styles.quickChip}>
              <AppText variant="micro" color="textPrimary">
                {preset}
              </AppText>
            </Pressable>
          ))}
        </View>

        <AppText variant="h2" style={styles.sectionTitle}>
          3. Buzzer Speed
        </AppText>
        <View style={styles.paceRow}>
          {PACE_OPTIONS.map(opt => {
            const active = pace === opt.key;
            return (
              <Pressable
                key={opt.key}
                accessibilityRole="button"
                accessibilityLabel={`Buzzer speed ${opt.label}`}
                onPress={() => setPace(opt.key)}
                style={[styles.paceCard, active && styles.paceCardActive]}>
                <AppText
                  variant="bodyMedium"
                  color={active ? 'accentPrimary' : 'textPrimary'}>
                  {opt.label}
                </AppText>
                <AppText variant="micro" color="textSecondary">
                  {opt.hint}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        <AppButton
          label="Call Employee"
          disabled={!selectedEmployee || !selectedEmployee.isActive}
          loading={createMutation.isPending}
          leftIcon={<BellRing size={18} color={colors.surface} strokeWidth={1.75} />}
          onPress={() => setConfirmVisible(true)}
          style={styles.callButton}
        />

        {sentCalls.length > 1 ? (
          <View style={styles.historySection}>
            <AppText variant="h2" style={styles.sectionTitle}>
              Recent Buzzer Calls
            </AppText>
            {sentCalls.slice(1, 6).map(item => (
              <BuzzerHistoryRow
                key={item.id}
                call={item}
                onSelect={() => setActiveCallId(item.id)}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>

      <ConfirmModal
        visible={confirmVisible}
        title="Call Employee?"
        message={
          selectedEmployee
            ? `Send an immediate office buzzer alert to ${selectedEmployee.fullName}${
                message.trim() ? ` with note: "${message.trim()}"` : ''
              }?`
            : ''
        }
        confirmLabel="Send Buzzer"
        cancelLabel="Cancel"
        onConfirm={handleConfirmSend}
        onCancel={() => setConfirmVisible(false)}
      />
    </View>
  );
};

const BuzzerStatusCard: React.FC<{
  call: BuzzerCallRecord;
  nowMs: number;
  onCancel: (id: string) => void;
  cancelling: boolean;
}> = ({ call, nowMs, onCancel, cancelling }) => {
  const presentation = getSenderBuzzerPresentation(call);
  const remaining = getRemainingBuzzerSeconds(call.expiresAt, nowMs);

  return (
    <AppCard variant="surface" elevated style={styles.statusCard}>
      <View style={styles.statusHeaderRow}>
        <View style={styles.statusHeaderText}>
          <AppText variant="micro" color="textSecondary">
            Latest Call · {call.recipient.fullName}
          </AppText>
          <AppText variant="h2" style={styles.statusTitle}>
            {presentation.label}
          </AppText>
        </View>
        <View
          style={[
            styles.lifecyclePill,
            {
              backgroundColor: presentation.bgColor,
              borderColor: presentation.borderColor,
            },
          ]}>
          <AppText variant="micro" style={{ color: presentation.textColor }}>
            {presentation.label}
          </AppText>
        </View>
      </View>

      <AppText variant="caption" color="textSecondary" style={styles.statusDetail}>
        {presentation.detail}
      </AppText>

      {call.message ? (
        <AppText variant="caption" color="textPrimary" style={styles.noteLine}>
          Note: “{call.message}”
        </AppText>
      ) : null}

      <View style={styles.statusMetaRow}>
        <View style={styles.metaItem}>
          <Clock size={14} color={colors.textSecondary} strokeWidth={1.75} />
          <AppText variant="micro" color="textSecondary" style={styles.metaText}>
            Sent {formatBuzzerTime(call.createdAt)}
          </AppText>
        </View>
        {call.status === 'PENDING' ? (
          <AppText variant="micro" color="accentPrimary" tabularNums>
            Expires in {formatCountdownSeconds(remaining)}
          </AppText>
        ) : call.acknowledgedAt ? (
          <AppText variant="micro" color="success">
            Acknowledged {formatBuzzerTime(call.acknowledgedAt)}
          </AppText>
        ) : null}
      </View>

      {call.status === 'PENDING' ? (
        <AppButton
          label="Cancel Call"
          variant="secondary"
          loading={cancelling}
          leftIcon={<XCircle size={16} color={colors.textPrimary} strokeWidth={1.75} />}
          onPress={() => onCancel(call.id)}
          style={styles.cancelBtn}
        />
      ) : null}
    </AppCard>
  );
};

const BuzzerHistoryRow: React.FC<{
  call: BuzzerCallRecord;
  onSelect: () => void;
}> = ({ call, onSelect }) => {
  const presentation = getSenderBuzzerPresentation(call);
  return (
    <Pressable onPress={onSelect} style={styles.historyRow}>
      <View style={styles.historyMain}>
        <AppText variant="bodyMedium">{call.recipient.fullName}</AppText>
        <AppText variant="micro" color="textSecondary">
          {formatBuzzerTime(call.createdAt)}
          {call.acknowledgedAt
            ? ` · Ack ${formatBuzzerTime(call.acknowledgedAt)}`
            : ''}
        </AppText>
      </View>
      <View
        style={[
          styles.lifecyclePill,
          {
            backgroundColor: presentation.bgColor,
            borderColor: presentation.borderColor,
          },
        ]}>
        <AppText variant="micro" style={{ color: presentation.textColor }}>
          {presentation.label}
        </AppText>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  errorCard: {
    marginBottom: spacing.md,
    borderColor: colors.statusRejectedBorder,
    backgroundColor: colors.statusRejectedBg,
  },
  errorBody: { marginTop: spacing.xxs },
  statusBanner: { marginBottom: spacing.md },
  statusCard: { marginBottom: spacing.lg },
  statusHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  statusHeaderText: { flex: 1 },
  statusTitle: { marginTop: 2 },
  statusDetail: { marginTop: spacing.xs },
  noteLine: { marginTop: spacing.xs, fontStyle: 'italic' },
  statusMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  metaItem: { flexDirection: 'row', alignItems: 'center' },
  metaText: { marginLeft: 4 },
  lifecyclePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  cancelBtn: { marginTop: spacing.md },
  sectionTitle: { marginTop: spacing.md, marginBottom: spacing.sm },
  employeeList: { marginTop: spacing.sm, gap: spacing.xs },
  employeeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  employeeCardSelected: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  employeeCardInactive: {
    opacity: 0.6,
  },
  employeeInfo: { flex: 1, marginLeft: spacing.sm, marginRight: spacing.xs },
  availabilityPill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  activePill: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  inactivePill: {
    backgroundColor: colors.statusNotStartedBg,
    borderColor: colors.statusNotStartedBorder,
  },
  checkBadge: {
    marginLeft: spacing.xs,
    width: 22,
    height: 22,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
  },
  quickChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  paceRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  paceCard: {
    flex: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  paceCardActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  callButton: { marginTop: spacing.xs },
  historySection: { marginTop: spacing.xl },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyMain: { flex: 1, marginRight: spacing.sm },
});
