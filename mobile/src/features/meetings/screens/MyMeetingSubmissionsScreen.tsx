import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Pencil, Plus, Trash2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  ConfirmModal,
  EmptyState,
  ErrorPopupModal,
  ErrorState,
  LinkCard,
  LoadingState,
} from '../../../components';
import {
  useDeleteMyMeetingSubmissionMutation,
  useMyMeetingDetail,
} from '../../../services/hooks';
import { MeetingSubmissionItem } from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import {
  MeetingSubmissionStatusBadge,
  SubmissionReviewStatusBadge,
  SubmissionTypeBadge,
} from '../components/MeetingStatusBadge';
import {
  formatMeetingDateTime,
  formatSubmissionCountdown,
} from '../utils/meetingDateTime';

export const MyMeetingSubmissionsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();

  const meetingId: string = route.params?.meetingId ?? '';
  const detailQ = useMyMeetingDetail(meetingId);
  const deleteMutation = useDeleteMyMeetingSubmissionMutation(meetingId);

  const [deleteTarget, setDeleteTarget] = useState<MeetingSubmissionItem | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);

  const meeting = detailQ.data?.meeting;
  const windowInfo = detailQ.data?.submissionWindow;
  const submissions = detailQ.data?.mySubmissions ?? [];
  const isOpen = windowInfo?.status === 'OPEN';
  const countdown = isOpen ? formatSubmissionCountdown(windowInfo?.closesAt) : null;

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setActionError(null);
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to delete submission.',
      );
    }
  };

  if (detailQ.isLoading) {
    return (
      <View style={styles.container}>
        <AppHeader title="My Submissions" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  if (detailQ.error || !meeting) {
    return (
      <View style={styles.container}>
        <AppHeader title="My Submissions" onBack={() => navigation.goBack()} />
        <ErrorState
          message={
            detailQ.error instanceof Error
              ? detailQ.error.message
              : 'Unable to load your submissions.'
          }
          onRetry={detailQ.refetch}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <AppHeader
        title="My Submissions"
        subtitle={meeting.title}
        onBack={() => navigation.goBack()}
        rightAction={
          isOpen ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add submission"
              onPress={() =>
                navigation.navigate('MeetingSubmissionForm', { meetingId })
              }
              style={styles.addBtn}>
              <Plus size={18} color={colors.surface} strokeWidth={2.2} />
            </Pressable>
          ) : undefined
        }
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxxl },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={detailQ.isFetching}
            onRefresh={() => {
              detailQ.refetch();
            }}
            tintColor={colors.accentPrimary}
          />
        }>
        <AppCard variant={isOpen ? 'surface' : 'sand'} style={styles.statusCard}>
          <View style={styles.statusRow}>
            <MeetingSubmissionStatusBadge status={windowInfo?.status} />
            {countdown ? (
              <AppText variant="micro" color="success" style={styles.boldText}>
                {countdown}
              </AppText>
            ) : null}
          </View>

          {isOpen ? (
            <AppText variant="caption" color="textSecondary">
              You can submit multiple agenda items, suggestions, or discussion
              points, and edit or delete them before{' '}
              {windowInfo?.closesAt
                ? formatMeetingDateTime(windowInfo.closesAt, meeting.timeZone)
                : 'the deadline'}
              .
            </AppText>
          ) : (
            <>
              <AppText variant="bodyMedium" color="textPrimary">
                Agenda submissions are now closed.
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {submissions.length > 0
                  ? 'Your submissions have been recorded and are available to the meeting organizer.'
                  : 'The submission window has closed. You can still view the meeting details.'}
              </AppText>
            </>
          )}
        </AppCard>

        {isOpen ? (
          <AppButton
            label="Submit Your Agenda / Suggestion"
            leftIcon={<Plus size={16} color={colors.surface} strokeWidth={2.2} />}
            onPress={() =>
              navigation.navigate('MeetingSubmissionForm', { meetingId })
            }
          />
        ) : null}

        {submissions.length === 0 ? (
          <EmptyState
            title="No submissions yet"
            description={
              isOpen
                ? 'Tap above to submit an agenda item, suggestion, or discussion point.'
                : 'You did not submit items before the window closed.'
            }
          />
        ) : (
          submissions.map(sub => (
            <AppCard key={sub.id} variant="surface" style={styles.subCard}>
              <View style={styles.statusRow}>
                <SubmissionTypeBadge type={sub.submissionType} />
                <SubmissionReviewStatusBadge status={sub.reviewStatus} />
              </View>

              <AppText variant="title">{sub.title}</AppText>
              <AppText variant="body" color="textPrimary">
                {sub.description}
              </AppText>

              {sub.category ? (
                <AppText variant="micro" color="textSecondary">
                  Category: {sub.category}
                </AppText>
              ) : null}

              {sub.attachments.length > 0 ? (
                <View style={styles.attachList}>
                  {sub.attachments.map((att, idx) => (
                    <LinkCard
                      key={`${sub.id}-att-${idx}`}
                      link={{
                        id: `${sub.id}-att-${idx}`,
                        url: att.url,
                        label: att.label ?? undefined,
                        domain: att.domain ?? 'link',
                      }}
                      allowLocalhostHttpInDev={__DEV__}
                    />
                  ))}
                </View>
              ) : null}

              <AppText variant="micro" color="textSecondary">
                Submitted: {formatMeetingDateTime(sub.submittedAt, meeting.timeZone)}
              </AppText>

              {sub.reviewRemarks ? (
                <View style={styles.remarksBox}>
                  <AppText variant="micro" color="accentPrimary">
                    Organizer Remarks: {sub.reviewRemarks}
                  </AppText>
                </View>
              ) : null}

              {isOpen ? (
                <View style={styles.cardActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      navigation.navigate('MeetingSubmissionForm', {
                        meetingId,
                        submissionId: sub.id,
                        initialSubmission: sub,
                      })
                    }
                    style={styles.actionBtn}>
                    <Pencil size={13} color={colors.textPrimary} strokeWidth={1.8} />
                    <AppText variant="micro" style={styles.boldText}>
                      Edit
                    </AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setDeleteTarget(sub)}
                    style={[styles.actionBtn, styles.deleteBtn]}>
                    <Trash2 size={13} color={colors.error} strokeWidth={1.8} />
                    <AppText variant="micro" color="error" style={styles.boldText}>
                      Delete
                    </AppText>
                  </Pressable>
                </View>
              ) : null}
            </AppCard>
          ))
        )}
      </ScrollView>

      <ConfirmModal
        visible={Boolean(deleteTarget)}
        title="Delete Submission"
        message={
          deleteTarget
            ? `Delete "${deleteTarget.title}"? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ErrorPopupModal
        visible={Boolean(actionError)}
        title="Action Failed"
        message={actionError ?? ''}
        onClose={() => setActionError(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  addBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { padding: spacing.md, gap: spacing.md },
  statusCard: { gap: spacing.xs },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  boldText: { fontWeight: '600' },
  subCard: { gap: spacing.xs },
  attachList: { gap: 4, marginTop: 2 },
  remarksBox: {
    padding: spacing.xs + 2,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
  },
  cardActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  deleteBtn: {
    backgroundColor: '#F6E5E2',
    borderColor: '#E4BCB6',
  },
});
