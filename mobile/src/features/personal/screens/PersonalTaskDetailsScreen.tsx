import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  CheckCircle2,
  Edit3,
  PauseCircle,
  Play,
  PlayCircle,
  Repeat,
  RotateCcw,
  StopCircle,
  Trash2,
  XCircle,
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
  useCancelPersonalTaskMutation,
  useCompletePersonalTaskMutation,
  useDeletePersonalRecurrenceMutation,
  useDeletePersonalTaskMutation,
  usePausePersonalRecurrenceMutation,
  usePersonalTaskDetail,
  useReopenPersonalTaskMutation,
  useResumePersonalRecurrenceMutation,
  useStartPersonalTaskMutation,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import {
  formatRecurrenceSummary,
  formatReminderOffsetLabel,
  getOccurrenceStatusStyle,
} from '../utils/personalRecurrenceUi';
import {
  formatActivityLabel,
  formatDurationLabel,
  formatPersonalDateTime,
  getPersonalPriorityStyle,
  getPersonalStatusStyle,
} from '../utils/personalTaskUi';

export const PersonalTaskDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const taskId: string = route.params.taskId;

  const { data, isLoading, error, refetch } = usePersonalTaskDetail(taskId);
  const startMutation = useStartPersonalTaskMutation(taskId);
  const completeMutation = useCompletePersonalTaskMutation(taskId);
  const reopenMutation = useReopenPersonalTaskMutation(taskId);
  const cancelMutation = useCancelPersonalTaskMutation(taskId);
  const deleteMutation = useDeletePersonalTaskMutation();
  const pauseRecMutation = usePausePersonalRecurrenceMutation(taskId);
  const resumeRecMutation = useResumePersonalRecurrenceMutation(taskId);
  const stopRecMutation = useDeletePersonalRecurrenceMutation(taskId);

  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    'CANCEL' | 'DELETE' | 'STOP_RECURRENCE' | null
  >(null);

  const task = data?.task;
  const activities = data?.activities ?? [];
  const occurrences = data?.occurrences ?? [];
  const recurrence = task?.recurrence ?? null;

  const runAction = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(normalizeApiError(err).message);
    }
  };

  if (isLoading) {
    return (
      <View style={styles.root}>
        <AppHeader title="Personal Task" onBack={() => navigation.goBack()} />
        <View style={styles.pad}>
          <LoadingState rows={3} />
        </View>
      </View>
    );
  }

  if (error || !task) {
    return (
      <View style={styles.root}>
        <AppHeader title="Personal Task" onBack={() => navigation.goBack()} />
        <View style={styles.pad}>
          <ErrorState
            title="Could not load personal task"
            message="This task may have been deleted or is unavailable."
            onRetry={refetch}
          />
        </View>
      </View>
    );
  }

  const statusStyle = getPersonalStatusStyle(task.status);
  const priStyle = getPersonalPriorityStyle(task.priority);

  return (
    <View style={styles.root}>
      <AppHeader
        title="Personal Task"
        subtitle={task.category?.name ?? 'Uncategorized'}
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

          {task.isOverdue ? (
            <View
              style={[
                styles.pill,
                {
                  backgroundColor: colors.statusRejectedBg,
                  borderColor: colors.statusRejectedBorder,
                },
              ]}>
              <AppText variant="micro" color="statusRejectedText">
                Overdue
              </AppText>
            </View>
          ) : null}
        </View>

        <AppText variant="h1" style={styles.title}>
          {task.title}
        </AppText>

        {task.description ? (
          <AppCard variant="surface" style={styles.descCard}>
            <AppText variant="body">{task.description}</AppText>
          </AppCard>
        ) : null}

        <AppCard variant="surface" style={styles.metaCard}>
          <MetaRow label="Category" value={task.category?.name ?? 'Uncategorized'} />
          <MetaRow label="Start" value={formatPersonalDateTime(task.startAt)} />
          <MetaRow label="Due" value={formatPersonalDateTime(task.dueAt)} />
          <MetaRow
            label="Est. Duration"
            value={formatDurationLabel(task.estimatedDurationMinutes)}
          />
          {task.completedAt ? (
            <MetaRow
              label="Completed"
              value={formatPersonalDateTime(task.completedAt)}
            />
          ) : null}
          <MetaRow label="Created" value={formatPersonalDateTime(task.createdAt)} />
          <MetaRow
            label="Last Updated"
            value={formatPersonalDateTime(task.updatedAt)}
          />
        </AppCard>

        {recurrence ? (
          <AppCard variant="sand" style={styles.metaCard}>
            <View style={styles.recHeader}>
              <View style={styles.recTitleRow}>
                <Repeat size={15} color={colors.accentSage} strokeWidth={1.75} />
                <AppText variant="bodyMedium" style={styles.recTitleText}>
                  Recurring Schedule
                </AppText>
              </View>
              <AppText
                variant="micro"
                color={recurrence.isActive ? 'success' : 'textSecondary'}>
                {recurrence.isActive ? 'Active' : 'Paused'}
              </AppText>
            </View>
            <MetaRow
              label="Pattern"
              value={formatRecurrenceSummary(recurrence)}
            />
            <MetaRow
              label="Next Occurrence"
              value={formatPersonalDateTime(recurrence.nextOccurrenceAt)}
            />
            <MetaRow
              label="Timezone"
              value={recurrence.timezone}
            />
            <MetaRow
              label="Reminders"
              value={
                recurrence.defaultReminders.length > 0
                  ? recurrence.defaultReminders
                      .map(r => formatReminderOffsetLabel(r.offsetType))
                      .join(', ')
                  : 'None configured'
              }
            />
            <View style={styles.secondaryRow}>
              {recurrence.isActive ? (
                <AppButton
                  label="Pause"
                  variant="secondary"
                  loading={pauseRecMutation.isPending}
                  leftIcon={
                    <PauseCircle size={15} color={colors.textPrimary} strokeWidth={1.75} />
                  }
                  onPress={() => runAction(() => pauseRecMutation.mutateAsync())}
                  style={styles.halfBtn}
                />
              ) : (
                <AppButton
                  label="Resume"
                  loading={resumeRecMutation.isPending}
                  leftIcon={
                    <PlayCircle size={15} color={colors.surface} strokeWidth={1.75} />
                  }
                  onPress={() => runAction(() => resumeRecMutation.mutateAsync())}
                  style={styles.halfBtn}
                />
              )}
              <AppButton
                label="Stop Series"
                variant="destructive"
                loading={stopRecMutation.isPending}
                leftIcon={
                  <StopCircle
                    size={15}
                    color={colors.statusRejectedText}
                    strokeWidth={1.75}
                  />
                }
                onPress={() => setConfirmAction('STOP_RECURRENCE')}
                style={styles.halfBtn}
              />
            </View>
          </AppCard>
        ) : null}

        {occurrences.length > 0 ? (
          <>
            <AppText variant="h2" style={styles.historyTitle}>
              Scheduled Occurrences ({occurrences.length})
            </AppText>
            <View style={styles.occList}>
              {occurrences.slice(0, 8).map(occ => {
                const occSt = getOccurrenceStatusStyle(occ.status, occ.isMissed);
                return (
                  <AppCard
                    key={occ.id}
                    variant="surface"
                    onPress={() =>
                      navigation.navigate('PersonalOccurrenceDetails', {
                        occurrenceId: occ.id,
                      })
                    }>
                    <View style={styles.occRow}>
                      <View>
                        <AppText variant="bodyMedium">
                          {formatPersonalDateTime(occ.scheduledFor)}
                        </AppText>
                        <AppText variant="micro" color="textSecondary">
                          {occ.reminders.length} reminder
                          {occ.reminders.length === 1 ? '' : 's'}
                        </AppText>
                      </View>
                      <View
                        style={[
                          styles.pill,
                          {
                            backgroundColor: occSt.bg,
                            borderColor: occSt.border,
                          },
                        ]}>
                        <AppText variant="micro" style={{ color: occSt.text }}>
                          {occSt.label}
                        </AppText>
                      </View>
                    </View>
                  </AppCard>
                );
              })}
            </View>
          </>
        ) : null}

        {actionError ? (
          <AppCard variant="sand" style={styles.errorCard}>
            <AppText variant="caption" color="error">
              {actionError}
            </AppText>
          </AppCard>
        ) : null}

        <View style={styles.actionsBlock}>
          {task.status === 'NOT_STARTED' ? (
            <>
              <AppButton
                label="Start Task"
                loading={startMutation.isPending}
                leftIcon={<Play size={16} color={colors.surface} strokeWidth={2} />}
                onPress={() => runAction(() => startMutation.mutateAsync())}
              />
              <AppButton
                label="Mark Complete"
                variant="secondary"
                loading={completeMutation.isPending}
                leftIcon={
                  <CheckCircle2
                    size={16}
                    color={colors.textPrimary}
                    strokeWidth={1.75}
                  />
                }
                onPress={() => runAction(() => completeMutation.mutateAsync())}
              />
            </>
          ) : null}

          {task.status === 'IN_PROGRESS' ? (
            <>
              <AppButton
                label="Mark Complete"
                loading={completeMutation.isPending}
                leftIcon={
                  <CheckCircle2 size={16} color={colors.surface} strokeWidth={2} />
                }
                onPress={() => runAction(() => completeMutation.mutateAsync())}
              />
              <AppText variant="micro" color="textSecondary" align="center">
                In progress — ready when you finish
              </AppText>
            </>
          ) : null}

          {(task.status === 'NOT_STARTED' || task.status === 'IN_PROGRESS') ? (
            <View style={styles.secondaryRow}>
              <AppButton
                label="Edit"
                variant="secondary"
                leftIcon={
                  <Edit3 size={15} color={colors.textPrimary} strokeWidth={1.75} />
                }
                onPress={() =>
                  navigation.navigate('PersonalTaskForm', { taskId: task.id })
                }
                style={styles.halfBtn}
              />
              <AppButton
                label="Cancel Task"
                variant="destructive"
                leftIcon={
                  <XCircle
                    size={15}
                    color={colors.statusRejectedText}
                    strokeWidth={1.75}
                  />
                }
                onPress={() => setConfirmAction('CANCEL')}
                style={styles.halfBtn}
              />
            </View>
          ) : null}

          {(task.status === 'COMPLETED' || task.status === 'CANCELLED') ? (
            <AppButton
              label="Reopen Task"
              variant="secondary"
              loading={reopenMutation.isPending}
              leftIcon={
                <RotateCcw size={16} color={colors.textPrimary} strokeWidth={1.75} />
              }
              onPress={() => runAction(() => reopenMutation.mutateAsync())}
            />
          ) : null}

          {task.status !== 'IN_PROGRESS' ? (
            <AppButton
              label="Delete Task"
              variant="ghost"
              leftIcon={<Trash2 size={15} color={colors.error} strokeWidth={1.75} />}
              onPress={() => setConfirmAction('DELETE')}
            />
          ) : null}
        </View>

        <AppText variant="h2" style={styles.historyTitle}>
          Activity History ({activities.length})
        </AppText>
        <View style={styles.timeline}>
          {activities.map(act => (
            <View key={act.id} style={styles.activityRow}>
              <AppText variant="bodyMedium">
                {formatActivityLabel(act.activityType)}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                {formatPersonalDateTime(act.createdAt)}
              </AppText>
            </View>
          ))}
        </View>
      </ScrollView>

      <ConfirmModal
        visible={confirmAction === 'CANCEL'}
        title="Cancel this personal task?"
        message="You can reopen it later if your plans change."
        confirmLabel="Cancel Task"
        destructive
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          setConfirmAction(null);
          await runAction(() => cancelMutation.mutateAsync());
        }}
      />

      <ConfirmModal
        visible={confirmAction === 'DELETE'}
        title="Delete personal task?"
        message="This permanently removes this personal task and its history."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          setConfirmAction(null);
          setActionError(null);
          try {
            await deleteMutation.mutateAsync(task.id);
            navigation.goBack();
          } catch (err) {
            setActionError(normalizeApiError(err).message);
          }
        }}
      />
      <ConfirmModal
        visible={confirmAction === 'STOP_RECURRENCE'}
        title="Stop recurring schedule?"
        message="Future scheduled occurrences and unsent reminders will be removed, while your completed and skipped history will be preserved."
        confirmLabel="Stop Recurrence"
        destructive
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          setConfirmAction(null);
          await runAction(() => stopRecMutation.mutateAsync());
        }}
      />
    </View>
  );
};

const MetaRow: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <View style={styles.metaRow}>
    <AppText variant="caption" color="textSecondary">
      {label}
    </AppText>
    <AppText variant="caption" color="textPrimary">
      {value}
    </AppText>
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
  },
  title: { marginBottom: spacing.md },
  descCard: { marginBottom: spacing.md },
  metaCard: { marginBottom: spacing.md, gap: spacing.xs },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.xs,
    paddingVertical: 3,
  },
  errorCard: { marginBottom: spacing.md },
  recHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  recTitleRow: { flexDirection: 'row', alignItems: 'center' },
  recTitleText: { marginLeft: spacing.xs },
  occList: { gap: spacing.xs, marginBottom: spacing.lg },
  occRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  actionsBlock: { gap: spacing.sm, marginBottom: spacing.xl },
  secondaryRow: { flexDirection: 'row', gap: spacing.sm },
  halfBtn: { flex: 1 },
  historyTitle: { marginBottom: spacing.sm },
  timeline: {
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  activityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
});
