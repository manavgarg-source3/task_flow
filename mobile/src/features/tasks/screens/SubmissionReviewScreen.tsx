import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
  ErrorState,
  SubmissionVersionCard,
} from '../../../components';
import {
  useAdminTaskDetail,
  useReviewSubmissionMutation,
} from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { SubmissionVersion } from '../../../types/domain';

export const SubmissionReviewScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();

  const taskId: string = route.params.taskId;
  const { data: task } = useAdminTaskDetail(taskId);
  const reviewMutation = useReviewSubmissionMutation(taskId);

  const taskSubmissions = useMemo(
    () =>
      ((task as unknown as { submissions?: SubmissionVersion[] })?.submissions ?? [])
        .slice()
        .sort((a, b) => b.version - a.version),
    [task],
  );

  const latest = taskSubmissions[0];

  const [approveModal, setApproveModal] = useState(false);
  const [closingNote, setClosingNote] = useState('');
  const [rejectModal, setRejectModal] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | undefined>();

  if (!task || !latest) {
    return (
      <View style={styles.root}>
        <AppHeader title="Submission Review" onBack={() => navigation.goBack()} />
        <ErrorState
          title="No submission available"
          message="There is no active submission to review for this task."
          onRetry={() => navigation.goBack()}
          retryLabel="Go Back"
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <AppHeader
        title="Submission Review"
        subtitle={task.title}
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {task.instructions ? (
          <AppCard variant="sand" style={styles.instructionsCard}>
            <AppText variant="micro" color="textSecondary" style={styles.instLabel}>
              Original Instructions
            </AppText>
            <AppText variant="caption">{task.instructions}</AppText>
          </AppCard>
        ) : null}

        <AppText variant="h2" style={styles.sectionTitle}>
          Latest Submission
        </AppText>
        <SubmissionVersionCard submission={latest} isLatest />

        {taskSubmissions.length > 1 ? (
          <View style={styles.priorSection}>
            <AppText variant="h2" style={styles.sectionTitle}>
              Previous Versions ({taskSubmissions.length - 1})
            </AppText>
            <View style={styles.stack}>
              {taskSubmissions.slice(1).map(sub => (
                <SubmissionVersionCard key={sub.id} submission={sub} />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {task.status === 'SUBMITTED' ? (
        <View
          style={[
            styles.stickyFooter,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}>
          <AppButton
            label="Reject"
            variant="destructive"
            onPress={() => setRejectModal(true)}
            style={styles.decisionBtn}
          />
          <AppButton
            label="Approve"
            onPress={() => setApproveModal(true)}
            style={styles.decisionBtn}
          />
        </View>
      ) : null}

      <ConfirmModal
        visible={approveModal}
        title="Approve Submission?"
        message="This marks the task as Approved and notifies the employee."
        confirmLabel="Approve"
        onCancel={() => setApproveModal(false)}
        onConfirm={async () => {
          if (reviewMutation.isPending) return;
          await reviewMutation.mutateAsync({
            decision: 'APPROVE',
            note: closingNote.trim() || undefined,
          });
          setApproveModal(false);
          navigation.goBack();
        }}>
        <AppInput
          label="Closing Note (Optional)"
          placeholder="e.g., Clean and thorough work."
          value={closingNote}
          onChangeText={setClosingNote}
          multiline
        />
      </ConfirmModal>

      <ConfirmModal
        visible={rejectModal}
        title="Request Revisions"
        message="Provide clear feedback explaining what must be updated before resubmission."
        confirmLabel="Reject Submission"
        destructive
        onCancel={() => {
          setRejectModal(false);
          setFeedbackError(undefined);
        }}
        onConfirm={async () => {
          if (feedback.trim().length < 5) {
            setFeedbackError('Feedback is required (at least 5 characters).');
            return;
          }
          if (reviewMutation.isPending) return;
          await reviewMutation.mutateAsync({
            decision: 'REJECT',
            note: feedback.trim(),
          });
          setRejectModal(false);
          navigation.goBack();
        }}>
        <AppInput
          label="Rejection Feedback (Required)"
          placeholder="Explain what needs to be revised..."
          value={feedback}
          onChangeText={v => {
            setFeedback(v);
            setFeedbackError(undefined);
          }}
          error={feedbackError}
          multiline
        />
      </ConfirmModal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  instructionsCard: { marginBottom: spacing.lg },
  instLabel: { marginBottom: 4 },
  sectionTitle: { marginBottom: spacing.sm },
  priorSection: { marginTop: spacing.xl },
  stack: { gap: spacing.sm },
  stickyFooter: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  decisionBtn: { flex: 1 },
});
