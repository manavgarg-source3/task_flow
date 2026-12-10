import React, { useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Calendar,
  Lock,
  MessageSquare,
  UserMinus,
  Users,
  XCircle,
} from 'lucide-react-native';
import { AdminStackParamList } from '../../../app/navigation/types';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  Avatar,
  ConfirmModal,
  ErrorState,
  LoadingState,
  PriorityPill,
  StatusPill,
} from '../../../components';
import {
  useAdminAssignmentGroupDetail,
  useCancelAssignmentGroupMutation,
  useRemoveGroupParticipantMutation,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import { TeamMembershipSnapshotRecord } from '../../../types/domain';
import { formatShortDateTime } from '../../../utils/taskLifecycle';

type Nav = NativeStackNavigationProp<AdminStackParamList, 'AssignmentGroupDetails'>;
type Route = RouteProp<AdminStackParamList, 'AssignmentGroupDetails'>;

export const AssignmentGroupDetailsScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const insets = useSafeAreaInsets();
  const { groupId } = route.params;

  const detailQuery = useAdminAssignmentGroupDetail(groupId);
  const cancelMutation = useCancelAssignmentGroupMutation(groupId);
  const removeParticipantMutation = useRemoveGroupParticipantMutation(groupId);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [removeTarget, setRemoveTarget] = useState<TeamMembershipSnapshotRecord | null>(
    null,
  );
  const [removeReason, setRemoveReason] = useState('');

  if (detailQuery.isLoading) {
    return (
      <View style={styles.root}>
        <AppHeader title="Batch Details" onBack={() => navigation.goBack()} />
        <View style={{ padding: spacing.lg }}>
          <LoadingState rows={4} />
        </View>
      </View>
    );
  }

  if (detailQuery.error || !detailQuery.data) {
    return (
      <View style={styles.root}>
        <AppHeader title="Batch Details" onBack={() => navigation.goBack()} />
        <ErrorState
          message="Could not load this assignment batch."
          onRetry={() => detailQuery.refetch()}
        />
      </View>
    );
  }

  const { assignmentGroup: group, snapshots, tasks } = detailQuery.data;
  const activeCount = snapshots.filter(s => s.isActiveParticipant).length;
  const isCancelled = Boolean(group.cancelledAt);
  const convId = group.conversation?.id ?? group.conversationId ?? undefined;

  const teamRenameNote =
    group.sourceTeamName &&
    group.currentTeam &&
    group.currentTeam.name !== group.sourceTeamName
      ? `Now named ${group.currentTeam.name}${group.currentTeam.status === 'INACTIVE' ? ' (Inactive)' : ''}`
      : group.currentTeam?.status === 'INACTIVE'
        ? 'Team is currently inactive'
        : null;

  return (
    <View style={styles.root}>
      <AppHeader
        title="Batch Details"
        subtitle={group.sourceTeamName ?? 'Multi-Employee Batch'}
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={detailQuery.isRefetching}
            onRefresh={() => {
              void detailQuery.refetch();
            }}
            tintColor={colors.accentPrimary}
          />
        }
        showsVerticalScrollIndicator={false}>
        <AppCard variant="sand" style={styles.heroCard}>
          <View style={styles.pillRow}>
            <View style={styles.modePill}>
              <AppText variant="micro" color="accentPrimary">
                {group.executionMode === 'COLLABORATIVE'
                  ? 'Collaborative Team Task'
                  : group.executionMode === 'INDIVIDUAL'
                    ? 'Individual Batch Tasks'
                    : 'Multi-Assignee Batch'}
              </AppText>
            </View>
            <PriorityPill priority={group.priority} />
          </View>

          <AppText variant="h2" style={styles.title}>
            {group.title}
          </AppText>

          {group.description ? (
            <AppText variant="body" color="textSecondary" style={styles.desc}>
              {group.description}
            </AppText>
          ) : null}

          <View style={styles.metaStack}>
            <View style={styles.metaRow}>
              <Users size={14} color={colors.textSecondary} strokeWidth={1.75} />
              <AppText variant="caption" color="textSecondary" style={styles.metaText}>
                {group.sourceTeamName
                  ? `Source Team: ${group.sourceTeamName}`
                  : 'Target: Selected Employees'}
                {teamRenameNote ? ` (${teamRenameNote})` : ''}
              </AppText>
            </View>
            <View style={styles.metaRow}>
              <Lock size={14} color={colors.textSecondary} strokeWidth={1.75} />
              <AppText variant="caption" color="textSecondary" style={styles.metaText}>
                Snapshot locked {formatShortDateTime(group.statusSnapshotAt)} ·{' '}
                {activeCount}/{snapshots.length} active
              </AppText>
            </View>
            <View style={styles.metaRow}>
              <Calendar size={14} color={colors.textSecondary} strokeWidth={1.75} />
              <AppText variant="caption" color="textSecondary" style={styles.metaText}>
                Due {formatShortDateTime(group.submissionDeadline)}
              </AppText>
            </View>
            {group.taskLead ? (
              <AppText variant="caption" color="accentPrimary">
                Task Lead: {group.taskLead.fullName}
              </AppText>
            ) : null}
          </View>

          {isCancelled ? (
            <View style={styles.cancelledBanner}>
              <AlertCircle
                size={14}
                color={colors.statusRejectedText}
                strokeWidth={1.75}
              />
              <AppText variant="caption" style={styles.cancelledText}>
                Batch cancelled
                {group.cancellationReason ? `: ${group.cancellationReason}` : '.'}
              </AppText>
            </View>
          ) : null}

          <AppButton
            label="Open Group Discussion"
            variant="secondary"
            leftIcon={
              <MessageSquare
                size={16}
                color={colors.accentPrimary}
                strokeWidth={1.75}
              />
            }
            onPress={() =>
              navigation.navigate('TaskDiscussion', {
                ...(group.executionMode === 'COLLABORATIVE' && tasks[0]?.id
                  ? { taskId: tasks[0].id }
                  : { assignmentGroupId: group.id }),
                ...(convId ? { conversationId: convId } : {}),
                title: group.title,
              })
            }
          />
        </AppCard>

        {group.statusRollup ? (
          <View style={styles.section}>
            <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
              BATCH PROGRESS ROLLUP
            </AppText>
            <View style={styles.rollupGrid}>
              {[
                { label: 'Approved', count: group.statusRollup.approved },
                { label: 'Submitted', count: group.statusRollup.submitted },
                { label: 'In Progress', count: group.statusRollup.inProgress },
                { label: 'Not Started', count: group.statusRollup.notStarted },
                { label: 'Rejected', count: group.statusRollup.rejected },
                { label: 'Overdue', count: group.statusRollup.overdue },
              ].map(item => (
                <AppCard key={item.label} style={styles.rollupCell}>
                  <AppText variant="h2">{item.count}</AppText>
                  <AppText variant="micro" color="textSecondary">
                    {item.label}
                  </AppText>
                </AppCard>
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
            {group.executionMode === 'COLLABORATIVE'
              ? 'SHARED COLLABORATIVE TASK'
              : `INDIVIDUAL TASK INSTANCES (${tasks.length})`}
          </AppText>

          <View style={styles.listStack}>
            {tasks.map(task => {
              const latestSub = task.submissions?.[0];
              return (
                <Pressable
                  key={task.id}
                  onPress={() =>
                    navigation.navigate('AdminTaskDetails', { taskId: task.id })
                  }>
                  <AppCard style={styles.itemCard}>
                    <View style={styles.itemTopRow}>
                      <Avatar name={task.assignee.fullName} size={36} tone="sand" />
                      <View style={styles.itemMain}>
                        <AppText variant="bodyMedium" numberOfLines={1}>
                          {task.assignee.fullName}
                        </AppText>
                        <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                          {task.assignee.jobTitle || task.assignee.email}
                        </AppText>
                      </View>
                      <StatusPill status={task.status} />
                    </View>

                    <View style={styles.itemMetaRow}>
                      <AppText variant="micro" color="textSecondary">
                        Progress {task.progressPercent ?? 0}%
                        {task.isOverdue ? ' · Overdue' : ''}
                      </AppText>
                      {latestSub ? (
                        <AppText variant="micro" color="accentPrimary">
                          v{latestSub.version} · {latestSub.decision}
                        </AppText>
                      ) : null}
                    </View>
                  </AppCard>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
            IMMUTABLE MEMBERSHIP SNAPSHOT ({snapshots.length})
          </AppText>
          <AppText variant="caption" color="textSecondary" style={styles.snapshotHint}>
            Captured when assigned. Adding or removing team members later does not
            alter historical assignment participants.
          </AppText>

          <View style={styles.listStack}>
            {snapshots.map(snap => {
              const empName = snap.employee?.fullName ?? 'Employee';
              const canRemove = !isCancelled && snap.isActiveParticipant;
              return (
                <AppCard key={snap.id} style={styles.itemCard}>
                  <View style={styles.itemTopRow}>
                    <Avatar name={empName} size={34} tone="sand" />
                    <View style={styles.itemMain}>
                      <AppText variant="bodyMedium">{empName}</AppText>
                      <View style={styles.tagRow}>
                        {snap.taskRole === 'LEAD' ? (
                          <View style={styles.tagPill}>
                            <AppText variant="micro" color="accentPrimary">
                              Task Lead
                            </AppText>
                          </View>
                        ) : null}
                        {snap.wasTeamLeadAtAssignment ? (
                          <View style={styles.tagPillNeutral}>
                            <AppText variant="micro" color="textSecondary">
                              Team Lead @ Assign
                            </AppText>
                          </View>
                        ) : null}
                        {!snap.isActiveParticipant ? (
                          <View style={styles.tagPillRemoved}>
                            <AppText variant="micro" style={styles.cancelledText}>
                              Removed from Task
                            </AppText>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    {canRemove ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${empName} from batch`}
                        onPress={() => {
                          setRemoveReason('');
                          setRemoveTarget(snap);
                        }}
                        style={styles.removeBtn}>
                        <UserMinus
                          size={15}
                          color={colors.statusRejectedText}
                          strokeWidth={1.75}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                </AppCard>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {!isCancelled ? (
        <View
          style={[
            styles.footerBar,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}>
          <AppButton
            label="Cancel Batch"
            variant="destructive"
            leftIcon={
              <XCircle
                size={16}
                color={colors.statusRejectedText}
                strokeWidth={1.75}
              />
            }
            onPress={() => setCancelOpen(true)}
          />
        </View>
      ) : null}

      <ConfirmModal
        visible={cancelOpen}
        title="Cancel this assignment batch?"
        message="Active tasks in this batch will be marked cancelled and participants notified."
        confirmLabel="Cancel Batch"
        destructive
        onCancel={() => setCancelOpen(false)}
        onConfirm={() => {
          if (!cancelMutation.isPending) {
            cancelMutation.mutate(cancelReason.trim() || undefined);
          }
          setCancelOpen(false);
        }}>
        <AppInput
          label="Reason (Optional)"
          placeholder="e.g., Replaced by updated division timeline"
          value={cancelReason}
          onChangeText={setCancelReason}
        />
      </ConfirmModal>

      <ConfirmModal
        visible={Boolean(removeTarget)}
        title={`Remove ${removeTarget?.employee?.fullName ?? 'participant'}?`}
        message="Explicitly revokes this participant's active access to the batch task and group discussion while keeping the historical snapshot record."
        confirmLabel="Remove Participant"
        destructive
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget && !removeParticipantMutation.isPending) {
            removeParticipantMutation.mutate({
              employeeId: removeTarget.employeeId,
              reason: removeReason.trim() || undefined,
            });
          }
          setRemoveTarget(null);
        }}>
        <AppInput
          label="Reason (Optional)"
          placeholder="e.g., Reassigned to another division task"
          value={removeReason}
          onChangeText={setRemoveReason}
        />
      </ConfirmModal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  heroCard: { gap: spacing.sm, marginBottom: spacing.lg },
  pillRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  title: { marginTop: spacing.xxs },
  desc: { lineHeight: 20 },
  metaStack: { gap: 6, marginVertical: spacing.xs },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  metaText: { flex: 1 },
  cancelledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.statusRejectedBg,
  },
  cancelledText: { color: colors.statusRejectedText },
  section: { marginBottom: spacing.xl },
  sectionLabel: { marginBottom: spacing.sm },
  snapshotHint: { marginBottom: spacing.sm },
  rollupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  rollupCell: {
    width: '31.5%',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    gap: 2,
  },
  listStack: { gap: spacing.sm },
  itemCard: { gap: spacing.xs },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  itemMain: { flex: 1 },
  itemMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xxs,
    marginTop: 4,
  },
  tagPill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  tagPillNeutral: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
  },
  tagPillRemoved: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.statusRejectedBg,
  },
  removeBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.statusRejectedBg,
  },
  footerBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
