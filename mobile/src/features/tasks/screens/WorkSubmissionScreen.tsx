import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { AlertCircle, Clock } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
  DraftLink,
  LinkBuilder,
} from '../../../components';
import {
  useEmployeeTaskDetail,
  useSubmitWorkMutation,
} from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { SubmissionVersion } from '../../../types/domain';
import { computeIsOverdue } from '../../../utils/taskLifecycle';
import { validateExternalUrl } from '../../../utils/urlValidator';

export const WorkSubmissionScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();

  const taskId: string = route.params.taskId;
  const { data: task } = useEmployeeTaskDetail(taskId);
  const submitWorkMutation = useSubmitWorkMutation(taskId);
  const latestRejected = useMemo(
    () =>
      ((task as unknown as { submissions?: SubmissionVersion[] })?.submissions ?? [])
        .filter(s => s.decision === 'REJECTED')
        .sort((a, b) => b.version - a.version)[0],
    [task],
  );

  const isResubmission = task?.status === 'REJECTED';
  const isLate = task ? computeIsOverdue(task) : false;

  const [links, setLinks] = useState<DraftLink[]>([
    { id: 'init-1', url: '', label: '' },
  ]);
  const [completionDescription, setCompletionDescription] = useState('');
  const [progressRemarks, setProgressRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const validateAndPrepare = () => {
    const validLinks = [];
    for (const item of links) {
      if (!item.url.trim()) {
        continue;
      }
      const res = validateExternalUrl(item.url, { allowLocalhostHttpInDev: __DEV__ });
      if (!res.isValid || !res.normalizedUrl || !res.domain) {
        setError(res.error ?? 'Fix invalid submission URLs before submitting.');
        return null;
      }
      validLinks.push({
        id: item.id,
        url: res.normalizedUrl,
        label: item.label.trim() || undefined,
        domain: res.domain,
      });
    }

    if (validLinks.length === 0 && completionDescription.trim().length < 10) {
      setError(
        'Provide at least one valid HTTPS submission URL or a completion description (min 10 characters).',
      );
      return null;
    }

    if (!completionDescription.trim()) {
      setError('Completion description is required.');
      return null;
    }

    setError(null);
    return validLinks;
  };

  const handleConfirmSubmit = async () => {
    const validLinks = validateAndPrepare();
    if (!validLinks || submitWorkMutation.isPending) {
      setConfirmOpen(false);
      return;
    }

    try {
      await submitWorkMutation.mutateAsync({
        completionDescription: completionDescription.trim(),
        progressRemarks: progressRemarks.trim() || undefined,
        links: validLinks.map(l => ({ url: l.url, label: l.label })),
      });
      setConfirmOpen(false);
      navigation.goBack();
    } catch (err) {
      setConfirmOpen(false);
      setError(err instanceof Error ? err.message : 'Unable to submit work');
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={isResubmission ? 'Revise & Resubmit' : 'Submit Work'}
        subtitle={task?.title}
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          {isResubmission && latestRejected?.adminFeedback ? (
            <AppCard variant="surface" style={styles.feedbackCard}>
              <View style={styles.noticeRow}>
                <AlertCircle size={16} color={colors.error} strokeWidth={1.75} />
                <AppText variant="bodyMedium" color="statusRejectedText">
                  Previous Feedback (v{latestRejected.version})
                </AppText>
              </View>
              <AppText variant="caption">{latestRejected.adminFeedback}</AppText>
            </AppCard>
          ) : null}

          {isLate ? (
            <AppCard variant="sand" style={styles.lateCard}>
              <View style={styles.noticeRow}>
                <Clock size={16} color={colors.warning} strokeWidth={1.75} />
                <AppText variant="caption" color="warning">
                  This task is past its deadline. Your submission will be marked as late.
                </AppText>
              </View>
            </AppCard>
          ) : null}

          <View style={styles.field}>
            <LinkBuilder
              title="Submission Links (Google Drive, GitHub, Figma, Docs)"
              links={links}
              onChange={next => {
                setLinks(next);
                setError(null);
              }}
              allowLocalhostHttpInDev={__DEV__}
            />
          </View>

          <AppInput
            label="Completion Description"
            placeholder="Summarize the completed deliverables and what was verified..."
            value={completionDescription}
            onChangeText={v => {
              setCompletionDescription(v);
              setError(null);
            }}
            multiline
            containerStyle={styles.field}
          />

          <AppInput
            label="Progress Remarks (Optional)"
            placeholder="Any notes or context for the reviewer..."
            value={progressRemarks}
            onChangeText={setProgressRemarks}
            multiline
            containerStyle={styles.field}
          />

          {error ? (
            <AppCard variant="surface" style={styles.errorCard}>
              <AppText variant="caption" color="error">
                {error}
              </AppText>
            </AppCard>
          ) : null}
        </ScrollView>

        <View
          style={[
            styles.stickyFooter,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}>
          <AppButton
            label={isResubmission ? 'Resubmit Work' : 'Submit for Review'}
            onPress={() => {
              const ok = validateAndPrepare();
              if (ok) {
                setConfirmOpen(true);
              }
            }}
          />
        </View>
      </KeyboardAvoidingView>

      <ConfirmModal
        visible={confirmOpen}
        title={isResubmission ? 'Resubmit Work?' : 'Submit Work for Review?'}
        message="This creates a new immutable submission version and notifies your administrator."
        confirmLabel={isResubmission ? 'Resubmit' : 'Submit'}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmSubmit}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  feedbackCard: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  lateCard: { marginBottom: spacing.md },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  field: { marginBottom: spacing.md },
  errorCard: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
    padding: spacing.sm,
  },
  stickyFooter: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
