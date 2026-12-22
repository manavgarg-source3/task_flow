import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Clock, Edit3, MessageSquare, UserCheck, XCircle } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  Avatar,
  ConfirmModal,
  EmptyState,
  LinkCard,
  LoadingState,
  PriorityPill,
  StatusPill,
  SubmissionVersionCard,
} from '../../../components';
import { colors, radius, shadows, spacing } from '../../../theme';
import {
  canAdminCancel,
  canAdminEdit,
  canAdminReview,
  computeIsOverdue,
  formatOverdueLabel,
  formatShortDate,
  formatShortDateTime,
} from '../../../utils/taskLifecycle';
import {
  useAdminEmployees,
  useAdminTaskDetail,
  useCancelTaskMutation,
  useReassignTaskMutation,
} from '../../../services/hooks';
import { SubmissionVersion, TaskActivityRecord } from '../../../types/domain';
import { TaskVoiceNotesSection } from '../../voiceNotes/components/TaskVoiceNotesSection';

export const AdminTaskDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();

  const taskId: string = route.params.taskId;
  const { data: task, isLoading } = useAdminTaskDetail(taskId);
  const { data: empData } = useAdminEmployees({ isActive: true, limit: 100 });
  const reassignMutation = useReassignTaskMutation(taskId);
  const cancelMutation = useCancelTaskMutation(taskId);

  const employees = useMemo(() => empData?.employees ?? [], [empData?.employees]);
  const assignee = useMemo(
    () => employees.find(e => e.id === task?.assigneeId),
    [employees, task?.assigneeId],
  );
  const taskSubmissions = useMemo(
    () =>
      ((task as unknown as { submissions?: SubmissionVersion[] })?.submissions ?? [])
        .slice()
        .sort((a, b) => b.version - a.version),
    [task],
  );
  const taskActivities = useMemo(
    () => ((task as unknown as { activities?: TaskActivityRecord[] })?.activities ?? []),
    [task],
  );

  const [reassignOpen, setReassignOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  if (isLoading) {
    return (
      <View style={styles.root}>
        <AppHeader title="Task Details" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  if (!task) {
    return (
      <View style={styles.root}>
        <AppHeader title="Task Details" onBack={() => navigation.goBack()} />
        <EmptyState
          title="Task unavailable"
          description="This task may have been removed or is no longer active."
          actionLabel="Go Back"
          onAction={() => navigation.goBack()}
        />
      </View>
    );
  }

  const isOverdue = computeIsOverdue(task);
  const activeEmployees = employees.filter(
    e => e.isActive && e.id !== task.assigneeId,
  );

  return (
    <View style={styles.root}>
      <AppHeader
        title="Task Details"
        subtitle={assignee?.fullName ?? 'Unassigned'}
        onBack={() => navigation.goBack()}
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open task discussion"
            onPress={() =>
              navigation.navigate('TaskDiscussion', {
                taskId: task.id,
                title: task.title,
              })
            }
            style={styles.headerDiscussionBtn}>
            <MessageSquare size={18} color={colors.accentPrimary} strokeWidth={1.75} />
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.badgesRow}>
          <StatusPill status={task.status} />
          <View style={{ flexDirection: 'row', gap: spacing.xs, alignItems: 'center' }}>
            {task.sourceTeamName ? (
              <View style={styles.teamBadge}>
                <AppText variant="micro" color="accentPrimary">
                  {task.sourceTeamName}
                </AppText>
              </View>
            ) : null}
            {task.executionMode && task.executionMode !== 'SINGLE' ? (
              <View style={styles.modeBadge}>
                <AppText variant="micro" color="textSecondary">
                  {task.executionMode === 'COLLABORATIVE'
                    ? 'Collaborative'
                    : 'Individual Batch'}
                </AppText>
              </View>
            ) : null}
            <PriorityPill priority={task.priority} />
          </View>
        </View>

        <AppText variant="h1" style={styles.title}>
          {task.title}
        </AppText>

        {isOverdue ? (
          <View style={styles.overdueRow}>
            <Clock size={14} color={colors.error} strokeWidth={1.75} />
            <AppText variant="caption" color="error" style={styles.overdueText}>
              {formatOverdueLabel(task.deadlineIso)}
            </AppText>
          </View>
        ) : null}

        {canAdminReview(task) ? (
          <AppCard variant="surface" elevated style={styles.reviewBanner}>
            <AppText variant="bodyMedium" color="accentPrimary">
              Submission awaiting your review
            </AppText>
            <AppText variant="caption" color="textSecondary" style={styles.reviewSub}>
              Inspect submitted links and approve or request revisions.
            </AppText>
            <AppButton
              label="Review Submission"
              onPress={() =>
                navigation.navigate('SubmissionReview', { taskId: task.id })
              }
            />
          </AppCard>
        ) : null}

        {/* Metadata Grid */}
        <View style={styles.metaGrid}>
          <Pressable
            style={styles.metaCell}
            onPress={() =>
              assignee &&
              navigation.navigate('EmployeeDetails', { employeeId: assignee.id })
            }>
            <AppText variant="micro" color="textSecondary">
              Assignee
            </AppText>
            <AppText variant="bodyMedium" numberOfLines={1}>
              {assignee?.fullName ?? 'Unassigned'}
            </AppText>
          </Pressable>
          <View style={styles.metaCell}>
            <AppText variant="micro" color="textSecondary">
              Start Date
            </AppText>
            <AppText variant="bodyMedium">
              {formatShortDate(task.startDateIso)}
            </AppText>
          </View>
          <View style={styles.metaCell}>
            <AppText variant="micro" color="textSecondary">
              Deadline
            </AppText>
            <AppText variant="bodyMedium">
              {formatShortDateTime(task.deadlineIso)}
            </AppText>
          </View>
        </View>

        {/* Description & Instructions */}
        <View style={styles.section}>
          <AppButton
            label={
              task.executionMode === 'COLLABORATIVE' && task.sourceTeamName
                ? 'Open Team Task Discussion'
                : 'Open Task Discussion'
            }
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
                taskId: task.id,
                title: task.title,
              })
            }
            style={styles.discussionBtn}
          />
          {task.assignmentGroupId ? (
            <AppButton
              label="View Batch & Immutable Snapshot"
              variant="secondary"
              onPress={() =>
                navigation.navigate('AssignmentGroupDetails', {
                  groupId: task.assignmentGroupId!,
                })
              }
              style={styles.discussionBtn}
            />
          ) : null}
          <AppText variant="h2" style={styles.sectionTitle}>
            Description
          </AppText>
          <AppText variant="body">{task.description}</AppText>
        </View>

        {task.instructions ? (
          <View style={styles.section}>
            <AppText variant="h2" style={styles.sectionTitle}>
              Instructions
            </AppText>
            <AppCard variant="sand">
              <AppText variant="body">{task.instructions}</AppText>
            </AppCard>
          </View>
        ) : null}

        {/* Team Overview & Assignments */}
        {task.assignments && task.assignments.length > 0 ? (
          <View style={styles.section}>
            <AppText variant="h2" style={styles.sectionTitle}>
              Team ({task.assignments.length})
            </AppText>
            {task.teamOverview ? (
              <AppCard variant="sand" style={{ marginBottom: spacing.sm }}>
                <AppText variant="caption" color="textSecondary">
                  {task.teamOverview.totalAssigned} assigned ·{' '}
                  {task.teamOverview.inProgress} in progress ·{' '}
                  {task.teamOverview.submitted} submitted ·{' '}
                  {task.teamOverview.approved} approved
                </AppText>
              </AppCard>
            ) : null}
            <View style={styles.stack}>
              {task.assignments.map(member => (
                <AppCard key={member.id} variant="surface">
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}>
                    <View style={{ flex: 1 }}>
                      <AppText variant="bodyMedium">
                        {member.employee?.fullName ?? 'Employee'}
                        {member.assignmentRole === 'LEAD' ? ' · Task Lead' : ''}
                      </AppText>
                      <AppText variant="micro" color="textSecondary">
                        {member.employee?.jobTitle ?? member.assignmentRole} ·{' '}
                        {member.progressPercent}%
                      </AppText>
                    </View>
                    <StatusPill status={member.status} />
                  </View>
                </AppCard>
              ))}
            </View>
          </View>
        ) : null}

        {/* Reference Links */}
        <View style={styles.section}>
          <AppText variant="h2" style={styles.sectionTitle}>
            Reference Links
          </AppText>
          {task.referenceLinks.length === 0 ? (
            <AppText variant="caption" color="textSecondary">
              No reference links attached.
            </AppText>
          ) : (
            <View style={styles.stack}>
              {task.referenceLinks.map(link => (
                <LinkCard
                  key={link.id}
                  link={link}
                  allowLocalhostHttpInDev={__DEV__}
                />
              ))}
            </View>
          )}
        </View>

        {/* Submission Versions */}
        <View style={styles.section}>
          <AppText variant="h2" style={styles.sectionTitle}>
            Submissions ({taskSubmissions.length})
          </AppText>
          {taskSubmissions.length === 0 ? (
            <AppText variant="caption" color="textSecondary">
              No work submitted yet.
            </AppText>
          ) : (
            <View style={styles.stack}>
              {taskSubmissions.map((sub, idx) => (
                <SubmissionVersionCard
                  key={sub.id}
                  submission={sub}
                  isLatest={idx === 0}
                />
              ))}
            </View>
          )}
        </View>

        {/* Voice Notes */}
        <TaskVoiceNotesSection
          taskId={taskId}
          onOpenVoiceNote={voiceNoteId =>
            navigation.navigate('VoiceNoteDetails', { voiceNoteId })
          }
        />

        {/* Activity History */}
        <View style={styles.section}>
          <AppText variant="h2" style={styles.sectionTitle}>
            Activity History
          </AppText>
          <View style={styles.timeline}>
            {taskActivities.map((act, idx) => (
              <View
                key={act.id}
                style={[
                  styles.timelineRow,
                  idx < taskActivities.length - 1 && styles.timelineBorder,
                ]}>
                <AppText variant="body">
                  <AppText variant="bodyMedium">{act.actorName}</AppText>{' '}
                  <AppText variant="body" color="textSecondary">
                    {act.summary}
                  </AppText>
                </AppText>
                <AppText variant="micro" color="textSecondary">
                  {act.timestampLabel}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      {canAdminEdit(task) || canAdminCancel(task) ? (
        <View
          style={[
            styles.footerBar,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}>
          {canAdminEdit(task) ? (
            <AppButton
              label="Edit"
              variant="secondary"
              leftIcon={<Edit3 size={16} color={colors.textPrimary} strokeWidth={1.75} />}
              onPress={() => navigation.navigate('EditTask', { taskId: task.id })}
              style={styles.footerBtn}
            />
          ) : null}
          {canAdminEdit(task) && activeEmployees.length > 0 ? (
            <AppButton
              label="Reassign"
              variant="secondary"
              leftIcon={<UserCheck size={16} color={colors.textPrimary} strokeWidth={1.75} />}
              onPress={() => setReassignOpen(true)}
              style={styles.footerBtn}
            />
          ) : null}
          {canAdminCancel(task) ? (
            <AppButton
              label="Cancel"
              variant="destructive"
              leftIcon={<XCircle size={16} color={colors.statusRejectedText} strokeWidth={1.75} />}
              onPress={() => setCancelOpen(true)}
              style={styles.footerBtn}
            />
          ) : null}
        </View>
      ) : null}

      {/* Reassign Sheet */}
      <Modal
        visible={reassignOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setReassignOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setReassignOpen(false)}>
          <Pressable style={[styles.sheet, shadows.sheet]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <AppText variant="h2" style={styles.sheetTitle}>
              Reassign Task
            </AppText>
            <AppText variant="caption" color="textSecondary" style={styles.sheetSub}>
              If the task is In Progress or Rejected, status resets to Not Started for the new assignee.
            </AppText>
            <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
              {activeEmployees.map(emp => (
                <Pressable
                  key={emp.id}
                  onPress={() => {
                    if (!reassignMutation.isPending) {
                      reassignMutation.mutate(emp.id);
                    }
                    setReassignOpen(false);
                  }}
                  style={styles.empRow}>
                  <Avatar name={emp.fullName} size={36} tone="sand" />
                  <View style={styles.empInfo}>
                    <AppText variant="bodyMedium">{emp.fullName}</AppText>
                    <AppText variant="caption" color="textSecondary">
                    {emp.jobTitle}
                  </AppText>
                </View>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Cancel Task Dialog */}
      <ConfirmModal
        visible={cancelOpen}
        title="Cancel this task?"
        message="Cancelled tasks are locked and excluded from active overdue metrics."
        confirmLabel="Cancel Task"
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
          placeholder="e.g., Scope shifted to Q1"
          value={cancelReason}
          onChangeText={setCancelReason}
        />
      </ConfirmModal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  badgesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  teamBadge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  modeBadge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
  },
  title: { marginBottom: spacing.xs },
  overdueRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  overdueText: { marginLeft: spacing.xxs },
  reviewBanner: { marginBottom: spacing.lg, gap: spacing.xs },
  reviewSub: { marginBottom: spacing.xs },
  metaGrid: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  metaCell: { flex: 1 },
  headerDiscussionBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discussionBtn: { marginBottom: spacing.lg },
  section: { marginBottom: spacing.xl },
  sectionTitle: { marginBottom: spacing.sm },
  stack: { gap: spacing.sm },
  timeline: { borderTopWidth: 1, borderColor: colors.border },
  timelineRow: { paddingVertical: spacing.sm, gap: 2 },
  timelineBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  footerBar: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerBtn: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    maxHeight: '75%',
  },
  sheetScroll: {
    maxHeight: 340,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  sheetTitle: { marginBottom: spacing.xxs },
  sheetSub: { marginBottom: spacing.md },
  empRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  empInfo: { marginLeft: spacing.sm, flex: 1 },
});
