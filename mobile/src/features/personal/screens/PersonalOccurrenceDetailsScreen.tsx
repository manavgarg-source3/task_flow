import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import {
  AlarmClock,
  Bell,
  BellOff,
  Calendar,
  CheckCircle2,
  Clock,
  Plus,
  Repeat,
  SkipForward,
  Trash2,
} from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  ConfirmModal,
  ErrorState,
  LoadingState,
} from '../../../components';
import { normalizeApiError } from '../../../services/apiClient';
import {
  useCompletePersonalOccurrenceMutation,
  useCreateOccurrenceReminderMutation,
  useDeletePersonalReminderMutation,
  useDismissPersonalReminderMutation,
  usePersonalOccurrenceDetail,
  useReschedulePersonalOccurrenceMutation,
  useSkipPersonalOccurrenceMutation,
  useSnoozePersonalReminderMutation,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { PersonalReminderOffsetType } from '../../../types/domain';
import {
  formatRecurrenceSummary,
  formatReminderOffsetLabel,
  getOccurrenceStatusStyle,
  REMINDER_OFFSET_OPTIONS,
} from '../utils/personalRecurrenceUi';
import {
  formatPersonalDateTime,
  getPersonalPriorityStyle,
} from '../utils/personalTaskUi';

export const PersonalOccurrenceDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const occurrenceId: string = route.params.occurrenceId;

  const { data, isLoading, error, refetch } =
    usePersonalOccurrenceDetail(occurrenceId);
  const completeMutation = useCompletePersonalOccurrenceMutation();
  const skipMutation = useSkipPersonalOccurrenceMutation();
  const rescheduleMutation = useReschedulePersonalOccurrenceMutation(occurrenceId);
  const createReminderMutation = useCreateOccurrenceReminderMutation(occurrenceId);
  const deleteReminderMutation = useDeletePersonalReminderMutation();
  const snoozeMutation = useSnoozePersonalReminderMutation();
  const dismissMutation = useDismissPersonalReminderMutation();

  const [actionError, setActionError] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<Date | null>(null);
  const [rescheduleScope, setRescheduleScope] = useState<'THIS_ONLY' | 'THIS_AND_FUTURE'>(
    'THIS_ONLY',
  );
  const [showRescheduleBox, setShowRescheduleBox] = useState(false);
  const [showConfirmReschedule, setShowConfirmReschedule] = useState(false);
  const [pickerState, setPickerState] = useState<{
    target: 'reschedule' | 'custom_reminder';
    mode: 'date' | 'time';
  } | null>(null);
  const [customReminderDate, setCustomReminderDate] = useState<Date>(
    () => new Date(Date.now() + 30 * 60_000),
  );
  const [selectedOffset, setSelectedOffset] =
    useState<PersonalReminderOffsetType>('MINUTES_15');

  const occ = data?.occurrence;
  const previousOccurrences = data?.previousOccurrences ?? [];
  const upcomingOccurrences = data?.upcomingOccurrences ?? [];

  const runAction = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(normalizeApiError(err).message);
    }
  };

  const handlePickerChange = (
    event: DateTimePickerEvent,
    selected?: Date,
  ) => {
    const active = pickerState;
    setPickerState(null);
    if (event.type !== 'set' || !selected || !active) {
      return;
    }

    const base =
      active.target === 'reschedule'
        ? rescheduleDate ?? new Date(occ?.scheduledFor ?? Date.now())
        : customReminderDate;
    const next = new Date(base.getTime());
    if (active.mode === 'date') {
      next.setFullYear(
        selected.getFullYear(),
        selected.getMonth(),
        selected.getDate(),
      );
    } else {
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }

    if (active.target === 'reschedule') {
      setRescheduleDate(next);
    } else {
      setCustomReminderDate(next);
    }
  };

  if (isLoading) {
    return (
      <View style={styles.root}>
        <AppHeader title="Occurrence" onBack={() => navigation.goBack()} />
        <View style={styles.pad}>
          <LoadingState rows={3} />
        </View>
      </View>
    );
  }

  if (error || !occ) {
    return (
      <View style={styles.root}>
        <AppHeader title="Occurrence" onBack={() => navigation.goBack()} />
        <View style={styles.pad}>
          <ErrorState
            title="Could not load occurrence"
            message="This scheduled occurrence may have been removed."
            onRetry={refetch}
          />
        </View>
      </View>
    );
  }

  const statusStyle = getOccurrenceStatusStyle(occ.status, occ.isMissed);
  const priStyle = getPersonalPriorityStyle(occ.priority);
  const isClosed =
    occ.status === 'COMPLETED' || occ.status === 'CANCELLED';

  return (
    <View style={styles.root}>
      <AppHeader
        title="Scheduled Occurrence"
        subtitle={occ.category?.name ?? 'Personal Task'}
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.badgesRow}>
          <View
            style={[
              styles.pill,
              {
                backgroundColor: statusStyle.bg,
                borderColor: statusStyle.border,
              },
            ]}>
            <AppText variant="micro" style={{ color: statusStyle.text }}>
              {statusStyle.label}
            </AppText>
          </View>
          <View
            style={[
              styles.pill,
              { backgroundColor: priStyle.bg, borderColor: colors.border },
            ]}>
            <AppText variant="micro" style={{ color: priStyle.color }}>
              {priStyle.label} Priority
            </AppText>
          </View>
          {occ.isCustomized ? (
            <View style={styles.pill}>
              <AppText variant="micro" color="textSecondary">
                Customized
              </AppText>
            </View>
          ) : null}
        </View>

        <AppText variant="h1" style={styles.title}>
          {occ.title}
        </AppText>

        {occ.description ? (
          <AppCard variant="surface" style={styles.cardGap}>
            <AppText variant="body">{occ.description}</AppText>
          </AppCard>
        ) : null}

        <AppCard variant="surface" style={styles.cardGap}>
          <MetaRow
            label="Scheduled For"
            value={formatPersonalDateTime(occ.scheduledFor)}
          />
          <MetaRow
            label="Due At"
            value={formatPersonalDateTime(occ.dueAt)}
          />
          {occ.recurrence ? (
            <View style={styles.recSummaryRow}>
              <Repeat size={14} color={colors.accentSage} strokeWidth={1.75} />
              <AppText variant="caption" color="accentSage" style={styles.recText}>
                {formatRecurrenceSummary(occ.recurrence)}
              </AppText>
            </View>
          ) : null}
          {occ.completedAt ? (
            <MetaRow
              label="Completed"
              value={formatPersonalDateTime(occ.completedAt)}
            />
          ) : null}
          {occ.skippedAt ? (
            <MetaRow
              label="Skipped"
              value={formatPersonalDateTime(occ.skippedAt)}
            />
          ) : null}
        </AppCard>

        {actionError ? (
          <AppCard variant="sand" style={styles.errorCard}>
            <AppText variant="caption" color="error">
              {actionError}
            </AppText>
          </AppCard>
        ) : null}

        {/* Occurrence Actions */}
        {!isClosed ? (
          <View style={styles.actionsBlock}>
            <AppButton
              label="Complete Occurrence"
              loading={completeMutation.isPending}
              leftIcon={<CheckCircle2 size={16} color={colors.surface} strokeWidth={2} />}
              onPress={() => runAction(() => completeMutation.mutateAsync({ occurrenceId: occ.id }))}
            />
            <View style={styles.twoColRow}>
              {occ.status !== 'SKIPPED' ? (
                <AppButton
                  label="Skip"
                  variant="secondary"
                  loading={skipMutation.isPending}
                  leftIcon={
                    <SkipForward size={15} color={colors.textPrimary} strokeWidth={1.75} />
                  }
                  onPress={() => runAction(() => skipMutation.mutateAsync({ occurrenceId: occ.id }))}
                  style={styles.halfBtn}
                />
              ) : null}
              <AppButton
                label={showRescheduleBox ? 'Close Reschedule' : 'Reschedule'}
                variant="secondary"
                leftIcon={
                  <Calendar size={15} color={colors.textPrimary} strokeWidth={1.75} />
                }
                onPress={() => {
                  setRescheduleDate(new Date(occ.scheduledFor));
                  setShowRescheduleBox(prev => !prev);
                }}
                style={styles.halfBtn}
              />
            </View>
          </View>
        ) : null}

        {showRescheduleBox && !isClosed ? (
          <AppCard variant="sand" style={styles.cardGap}>
            <AppText variant="h2" style={styles.subHeading}>
              Reschedule Occurrence
            </AppText>
            <AppText variant="body" style={styles.datePreview}>
              {formatPersonalDateTime(
                (rescheduleDate ?? new Date(occ.scheduledFor)).toISOString(),
              )}
            </AppText>
            <View style={styles.pickerRow}>
              <Pressable
                onPress={() =>
                  setPickerState({ target: 'reschedule', mode: 'date' })
                }
                style={styles.pickerChip}>
                <Calendar size={14} color={colors.textPrimary} strokeWidth={1.75} />
                <AppText variant="micro" style={styles.pickerChipText}>
                  Pick Date
                </AppText>
              </Pressable>
              <Pressable
                onPress={() =>
                  setPickerState({ target: 'reschedule', mode: 'time' })
                }
                style={styles.pickerChip}>
                <Clock size={14} color={colors.textPrimary} strokeWidth={1.75} />
                <AppText variant="micro" style={styles.pickerChipText}>
                  Pick Time
                </AppText>
              </Pressable>
            </View>

            {occ.recurrence ? (
              <View style={styles.scopeWrap}>
                <Pressable
                  onPress={() => setRescheduleScope('THIS_ONLY')}
                  style={[
                    styles.scopeBtn,
                    rescheduleScope === 'THIS_ONLY' && styles.scopeBtnActive,
                  ]}>
                  <AppText
                    variant="micro"
                    color={
                      rescheduleScope === 'THIS_ONLY'
                        ? 'accentPrimary'
                        : 'textSecondary'
                    }>
                    This occurrence only
                  </AppText>
                </Pressable>
                <Pressable
                  onPress={() => setRescheduleScope('THIS_AND_FUTURE')}
                  style={[
                    styles.scopeBtn,
                    rescheduleScope === 'THIS_AND_FUTURE' && styles.scopeBtnActive,
                  ]}>
                  <AppText
                    variant="micro"
                    color={
                      rescheduleScope === 'THIS_AND_FUTURE'
                        ? 'accentPrimary'
                        : 'textSecondary'
                    }>
                    This & future
                  </AppText>
                </Pressable>
              </View>
            ) : null}

            <AppText variant="micro" color="textSecondary" style={styles.impactCopy}>
              {rescheduleScope === 'THIS_ONLY'
                ? 'Only this scheduled instance and its relative reminders will move. Other occurrences remain untouched.'
                : 'Future uncompleted occurrences from this date forward will follow the new time; historical completed/skipped occurrences stay preserved.'}
            </AppText>

            <AppButton
              label="Apply New Schedule"
              loading={rescheduleMutation.isPending}
              onPress={() => setShowConfirmReschedule(true)}
            />
          </AppCard>
        ) : null}

        {/* Reminders Section */}
        <AppText variant="h2" style={styles.sectionTitle}>
          Reminders
        </AppText>

        {occ.reminders.length === 0 ? (
          <AppCard variant="sand" style={styles.cardGap}>
            <AppText variant="caption" color="textSecondary">
              No reminders scheduled for this occurrence. Add one below if needed.
            </AppText>
          </AppCard>
        ) : (
          <View style={styles.stack}>
            {occ.reminders.map(rem => {
              const isActionable =
                rem.status === 'PENDING' ||
                rem.status === 'SNOOZED' ||
                rem.status === 'SENT' ||
                rem.status === 'FAILED';
              return (
                <AppCard key={rem.id} variant="surface" style={styles.remCard}>
                  <View style={styles.remHeader}>
                    <View style={styles.remTitleRow}>
                      <Bell size={15} color={colors.accentPrimary} strokeWidth={1.75} />
                      <AppText variant="bodyMedium" style={styles.remTitleText}>
                        {formatReminderOffsetLabel(rem.offsetType)}
                      </AppText>
                    </View>
                    <AppText variant="micro" color="textSecondary">
                      {rem.status}
                    </AppText>
                  </View>
                  <AppText variant="caption" color="textSecondary" style={styles.remTime}>
                    Alert time: {formatPersonalDateTime(rem.effectiveReminderAt)}
                  </AppText>

                  {isActionable ? (
                    <View style={styles.remActions}>
                      <Pressable
                        onPress={() =>
                          runAction(() =>
                            snoozeMutation.mutateAsync({
                              reminderId: rem.id,
                              minutes: 10,
                            }),
                          )
                        }
                        style={styles.smallChipBtn}>
                        <AlarmClock size={12} color={colors.textPrimary} strokeWidth={1.75} />
                        <AppText variant="micro" style={styles.smallChipLabel}>
                          Snooze 10m
                        </AppText>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          runAction(() =>
                            snoozeMutation.mutateAsync({
                              reminderId: rem.id,
                              minutes: 30,
                            }),
                          )
                        }
                        style={styles.smallChipBtn}>
                        <AppText variant="micro">Snooze 30m</AppText>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          runAction(() => dismissMutation.mutateAsync(rem.id))
                        }
                        style={styles.smallChipBtn}>
                        <BellOff size={12} color={colors.textSecondary} strokeWidth={1.75} />
                        <AppText variant="micro" style={styles.smallChipLabel}>
                          Dismiss
                        </AppText>
                      </Pressable>
                      <Pressable
                        accessibilityLabel="Delete reminder"
                        onPress={() =>
                          runAction(() => deleteReminderMutation.mutateAsync(rem.id))
                        }
                        style={styles.smallChipBtn}>
                        <Trash2 size={12} color={colors.error} strokeWidth={1.75} />
                      </Pressable>
                    </View>
                  ) : null}
                </AppCard>
              );
            })}
          </View>
        )}

        {!isClosed ? (
          <AppCard variant="surface" style={styles.cardGap}>
            <AppText variant="caption" style={styles.subHeading}>
              Add Reminder
            </AppText>
            <View style={styles.chipsWrap}>
              {REMINDER_OFFSET_OPTIONS.map(opt => {
                const active = selectedOffset === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => setSelectedOffset(opt.value)}
                    style={[styles.offsetChip, active && styles.offsetChipActive]}>
                    <AppText
                      variant="micro"
                      color={active ? 'accentPrimary' : 'textSecondary'}>
                      {opt.label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>

            {selectedOffset === 'CUSTOM' ? (
              <View style={styles.customRemBox}>
                <AppText variant="caption">
                  {formatPersonalDateTime(customReminderDate.toISOString())}
                </AppText>
                <View style={styles.pickerRow}>
                  <Pressable
                    onPress={() =>
                      setPickerState({ target: 'custom_reminder', mode: 'date' })
                    }
                    style={styles.pickerChip}>
                    <AppText variant="micro">Date</AppText>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      setPickerState({ target: 'custom_reminder', mode: 'time' })
                    }
                    style={styles.pickerChip}>
                    <AppText variant="micro">Time</AppText>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <AppButton
              label="Add Reminder"
              variant="secondary"
              loading={createReminderMutation.isPending}
              leftIcon={<Plus size={15} color={colors.textPrimary} strokeWidth={2} />}
              onPress={() =>
                runAction(() =>
                  createReminderMutation.mutateAsync({
                    offsetType: selectedOffset,
                    ...(selectedOffset === 'CUSTOM'
                      ? { customReminderAt: customReminderDate.toISOString() }
                      : {}),
                  }),
                )
              }
            />
          </AppCard>
        ) : null}

        {/* Upcoming & Previous Occurrences */}
        {upcomingOccurrences.length > 0 ? (
          <>
            <AppText variant="h2" style={styles.sectionTitle}>
              Future Scheduled
            </AppText>
            <View style={styles.stack}>
              {upcomingOccurrences.map(item => (
                <AppCard
                  key={item.id}
                  variant="surface"
                  onPress={() =>
                    navigation.push('PersonalOccurrenceDetails', {
                      occurrenceId: item.id,
                    })
                  }>
                  <View style={styles.historyRow}>
                    <AppText variant="bodyMedium">
                      {formatPersonalDateTime(item.scheduledFor)}
                    </AppText>
                    <AppText variant="micro" color="textSecondary">
                      {getOccurrenceStatusStyle(item.status, item.isMissed).label}
                    </AppText>
                  </View>
                </AppCard>
              ))}
            </View>
          </>
        ) : null}

        {previousOccurrences.length > 0 ? (
          <>
            <AppText variant="h2" style={styles.sectionTitle}>
              Previous History
            </AppText>
            <View style={styles.stack}>
              {previousOccurrences.map(item => (
                <AppCard
                  key={item.id}
                  variant="sand"
                  onPress={() =>
                    navigation.push('PersonalOccurrenceDetails', {
                      occurrenceId: item.id,
                    })
                  }>
                  <View style={styles.historyRow}>
                    <AppText variant="body">
                      {formatPersonalDateTime(item.scheduledFor)}
                    </AppText>
                    <AppText variant="micro" color="textSecondary">
                      {getOccurrenceStatusStyle(item.status, item.isMissed).label}
                    </AppText>
                  </View>
                </AppCard>
              ))}
            </View>
          </>
        ) : null}

        <AppButton
          label="View Parent Series Details"
          variant="secondary"
          onPress={() =>
            navigation.navigate('PersonalTaskDetails', {
              taskId: occ.personalTaskId,
            })
          }
          style={styles.parentBtn}
        />
      </ScrollView>

      {pickerState ? (
        <DateTimePicker
          value={
            pickerState.target === 'reschedule'
              ? rescheduleDate ?? new Date(occ.scheduledFor)
              : customReminderDate
          }
          mode={pickerState.mode}
          minimumDate={
            pickerState.mode === 'date'
              ? (() => {
                  const t = new Date();
                  t.setHours(0, 0, 0, 0);
                  return t;
                })()
              : undefined
          }
          display="default"
          onChange={handlePickerChange}
        />
      ) : null}

      <ConfirmModal
        visible={showConfirmReschedule}
        title="Confirm Schedule Change"
        message={
          rescheduleScope === 'THIS_ONLY'
            ? 'Move only this occurrence and adjust its relative reminders?'
            : 'Update this and future pending occurrences? Completed and skipped history will stay unchanged.'
        }
        confirmLabel="Update Schedule"
        onCancel={() => setShowConfirmReschedule(false)}
        onConfirm={() => {
          const targetDate = rescheduleDate ?? new Date(occ.scheduledFor);
          setShowConfirmReschedule(false);
          setShowRescheduleBox(false);
          runAction(() =>
            rescheduleMutation.mutateAsync({
              scope: rescheduleScope,
              scheduledFor: targetDate.toISOString(),
            }),
          );
        }}
      />
    </View>
  );
};

const MetaRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={styles.metaRow}>
    <AppText variant="caption" color="textSecondary">
      {label}
    </AppText>
    <AppText variant="caption">{value}</AppText>
  </View>
);

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  pad: { padding: spacing.lg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  pill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  title: { marginBottom: spacing.md },
  cardGap: { marginBottom: spacing.md },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.bgSecondary,
  },
  recSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.xs,
  },
  recText: { marginLeft: spacing.xs },
  errorCard: {
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.statusRejectedBorder,
  },
  actionsBlock: { gap: spacing.sm, marginBottom: spacing.md },
  twoColRow: { flexDirection: 'row', gap: spacing.sm },
  halfBtn: { flex: 1 },
  subHeading: { marginBottom: spacing.xs },
  datePreview: { marginBottom: spacing.xs },
  pickerRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm },
  pickerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  pickerChipText: { marginLeft: 4 },
  scopeWrap: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.xs },
  scopeBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scopeBtnActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  impactCopy: { marginBottom: spacing.sm },
  sectionTitle: { marginTop: spacing.sm, marginBottom: spacing.sm },
  stack: { gap: spacing.xs, marginBottom: spacing.md },
  remCard: { marginBottom: 4 },
  remHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  remTitleRow: { flexDirection: 'row', alignItems: 'center' },
  remTitleText: { marginLeft: spacing.xs },
  remTime: { marginTop: 4 },
  remActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  smallChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    paddingHorizontal: spacing.xs,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  smallChipLabel: { marginLeft: 4 },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  offsetChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  offsetChipActive: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentPrimary,
  },
  customRemBox: { marginBottom: spacing.sm },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  parentBtn: { marginTop: spacing.sm },
});
