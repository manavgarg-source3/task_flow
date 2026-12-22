import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Pressable, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { AlertCircle, CheckCircle2, Clock, MessageSquare } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppSelector } from '../../../app/store';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  LinkCard,
  LoadingState,
  PriorityPill,
  StatusPill,
  SubmissionVersionCard,
} from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import {
  canEmployeeStart,
  canEmployeeSubmit,
  canEmployeeUpdateProgress,
  computeIsOverdue,
  formatOverdueLabel,
  formatShortDate,
  formatShortDateTime,
  isCollaborativeNonLead,
} from '../../../utils/taskLifecycle';
import {
  useEmployeeTaskDetail,
  useStartTaskMutation,
} from '../../../services/hooks';
import { SubmissionVersion, TaskActivityRecord } from '../../../types/domain';
import { TaskVoiceNotesSection } from '../../voiceNotes/components/TaskVoiceNotesSection';

export const EmployeeTaskDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();

  const taskId: string = route.params.taskId;
  const user = useAppSelector(state => state.auth.user);
  const { data: task, isLoading } = useEmployeeTaskDetail(taskId);
  const startTaskMutation = useStartTaskMutation(taskId);

  const employeeId = user?.id ?? '';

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
          description="This task is no longer assigned to you or has been removed."
          actionLabel="Go Back"
          onAction={() => navigation.goBack()}
        />
      </View>
    );
  }

  const isOverdue = computeIsOverdue(task);
  const nonLeadCollaborator = isCollaborativeNonLead(task, employeeId);
  const latestRejected =
    task.status === 'REJECTED'
      ? taskSubmissions.find(s => s.decision === 'REJECTED')
      : undefined;

  return (
    <View style={styles.root}>
      <AppHeader
        title="Task Details"
        subtitle={`Assigned ${task.assignedAtLabel}`}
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

        {latestRejected?.adminFeedback ? (
          <AppCard variant="surface" style={styles.rejectedBanner}>
            <View style={styles.bannerHeader}>
              <AlertCircle size={16} color={colors.error} strokeWidth={1.75} />
              <AppText variant="bodyMedium" color="statusRejectedText">
                Revision Requested (v{latestRejected.version})
              </AppText>
            </View>
            <AppText variant="body">{latestRejected.adminFeedback}</AppText>
          </AppCard>
        ) : null}

        {task.status === 'APPROVED' ? (
          <AppCard variant="surface" style={styles.approvedBanner}>
            <View style={styles.bannerHeader}>
              <CheckCircle2 size={16} color={colors.success} strokeWidth={1.75} />
              <AppText variant="bodyMedium" color="statusApprovedText">
                Submission Approved
              </AppText>
            </View>
            {taskSubmissions[0]?.adminFeedback ? (
              <AppText variant="caption" color="textSecondary">
                {taskSubmissions[0].adminFeedback}
              </AppText>
            ) : null}
          </AppCard>
        ) : null}

        <View style={styles.metaGrid}>
          <View style={styles.metaCell}>
            <AppText variant="micro" color="textSecondary">
              Start Date
            </AppText>
            <AppText variant="bodyMedium">
              {formatShortDate(task.startDateIso)}
            </AppText>
          </View>
          <View style={styles.metaCellWide}>
            <AppText variant="micro" color="textSecondary">
              Deadline
            </AppText>
            <AppText variant="bodyMedium">
              {formatShortDateTime(task.deadlineIso)}
            </AppText>
          </View>
          <View style={styles.metaCell}>
            <AppText variant="micro" color="textSecondary">
              Progress
            </AppText>
            <AppText variant="bodyMedium" tabularNums>
              {task.progressPercent ?? 0}%
            </AppText>
          </View>
        </View>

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
          {task.executionMode === 'INDIVIDUAL' && task.assignmentGroupId ? (
            <AppButton
              label="Open Team Batch Discussion"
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
                  assignmentGroupId: task.assignmentGroupId!,
                  title: task.title,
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

        <View style={styles.section}>
          <AppText variant="h2" style={styles.sectionTitle}>
            Reference Links
          </AppText>
          {task.referenceLinks.length === 0 ? (
            <AppText variant="caption" color="textSecondary">
              No reference links provided.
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

        <View style={styles.section}>
          <AppText variant="h2" style={styles.sectionTitle}>
            Submission Area ({taskSubmissions.length})
          </AppText>
          {taskSubmissions.length === 0 ? (
            <AppText variant="caption" color="textSecondary">
              No submissions yet. Start the task and submit your work links when ready.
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

        {task.assignments && task.assignments.length > 0 ? (
          <View style={styles.section}>
            <AppText variant="h2" style={styles.sectionTitle}>
              Participants ({task.assignments.length})
            </AppText>
            <View style={styles.stack}>
              {task.assignments.map(member => (
                <AppCard key={member.id} variant="surface">
                  <View style={styles.participantRow}>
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

        <TaskVoiceNotesSection
          taskId={taskId}
          onOpenVoiceNote={voiceNoteId =>
            navigation.navigate('VoiceNoteDetails', { voiceNoteId })
          }
        />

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

      {/* Status-Driven Sticky Action Bar (Strict Employee Lifecycle Enforcement) */}
      <View
        style={[
          styles.footerBar,
          { paddingBottom: Math.max(insets.bottom, spacing.md) },
        ]}>
        {canEmployeeStart(task, employeeId) ? (
          <View style={styles.startActionWrap}>
            {startTaskMutation.isError ? (
              <AppText variant="caption" color="error">
                {startTaskMutation.error instanceof Error
                  ? startTaskMutation.error.message
                  : 'Unable to start task. Please try again.'}
              </AppText>
            ) : null}
            <AppButton
              label={startTaskMutation.isPending ? 'Starting...' : 'Start Task'}
              loading={startTaskMutation.isPending}
              onPress={() => {
                if (!startTaskMutation.isPending) {
                  startTaskMutation.mutate();
                }
              }}
            />
          </View>
        ) : canEmployeeUpdateProgress(task, employeeId) && nonLeadCollaborator ? (
          <View style={styles.startActionWrap}>
            <AppButton
              label="Continue Task"
              variant="secondary"
              onPress={() =>
                navigation.navigate('ProgressUpdate', { taskId: task.id })
              }
            />
            <AppCard variant="sand" style={styles.lockedBanner}>
              <AppText variant="caption" color="textSecondary" align="center">
                Collaborative Task — Only the designated Task Lead submits the shared work.
              </AppText>
            </AppCard>
          </View>
        ) : canEmployeeSubmit(task, employeeId) ? (
          <View style={styles.dualActions}>
            {canEmployeeUpdateProgress(task, employeeId) ? (
              <AppButton
                label="Continue Task"
                variant="secondary"
                onPress={() =>
                  navigation.navigate('ProgressUpdate', { taskId: task.id })
                }
                style={styles.halfBtn}
              />
            ) : null}
            <AppButton
              label={
                (task.myAssignment?.status ?? task.status) === 'REJECTED'
                  ? 'Resubmit Work'
                  : 'Submit Work'
              }
              onPress={() =>
                navigation.navigate('WorkSubmission', { taskId: task.id })
              }
              style={styles.halfBtn}
            />
          </View>
        ) : task.status === 'SUBMITTED' ? (
          <AppCard variant="sand" style={styles.lockedBanner}>
            <AppText variant="caption" color="textSecondary" align="center">
              Awaiting Admin Review — submissions are locked while under review.
            </AppText>
          </AppCard>
        ) : task.status === 'CANCELLED' ? (
          <AppCard variant="sand" style={styles.lockedBanner}>
            <AppText variant="caption" color="textSecondary" align="center">
              This task was cancelled by an administrator.
            </AppText>
          </AppCard>
        ) : null}
      </View>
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
  participantRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { marginBottom: spacing.xs },
  overdueRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  overdueText: { marginLeft: spacing.xxs },
  rejectedBanner: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
    marginBottom: spacing.lg,
    gap: spacing.xs,
  },
  approvedBanner: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
    marginBottom: spacing.lg,
    gap: spacing.xxs,
  },
  bannerHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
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
  metaCellWide: { flex: 1.5 },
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dualActions: { flexDirection: 'row', gap: spacing.sm },
  halfBtn: { flex: 1 },
  startActionWrap: { gap: spacing.xs },
  lockedBanner: { padding: spacing.sm },
});
