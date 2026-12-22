import React, { useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Check, Lightbulb, ListPlus, MessageCircle } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
  DraftLink,
  ErrorPopupModal,
  ErrorState,
  LinkBuilder,
  LoadingState,
} from '../../../components';
import {
  useCreateMyMeetingSubmissionMutation,
  useMyMeetingDetail,
  useUpdateMyMeetingSubmissionMutation,
} from '../../../services/hooks';
import {
  MeetingSubmissionItem,
  MeetingSubmissionType,
} from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import { validateExternalUrl } from '../../../utils/urlValidator';
import {
  formatMeetingDateTime,
  formatSubmissionCountdown,
} from '../utils/meetingDateTime';

const TYPE_CARDS: Array<{
  type: MeetingSubmissionType;
  title: string;
  description: string;
}> = [
  {
    type: 'AGENDA',
    title: 'Agenda Item',
    description: 'For topics you want included in the meeting agenda.',
  },
  {
    type: 'SUGGESTION',
    title: 'Suggestion',
    description: 'For improvements, ideas, and recommendations.',
  },
  {
    type: 'DISCUSSION_POINT',
    title: 'Discussion Point',
    description: 'For questions, concerns, or topics requiring team discussion.',
  },
];

function renderTypeIcon(type: MeetingSubmissionType, selected: boolean) {
  const color = selected ? colors.accentPrimary : colors.textSecondary;
  if (type === 'AGENDA') return <ListPlus size={18} color={color} strokeWidth={1.8} />;
  if (type === 'SUGGESTION') return <Lightbulb size={18} color={color} strokeWidth={1.8} />;
  return <MessageCircle size={18} color={color} strokeWidth={1.8} />;
}

export const MeetingSubmissionFormScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();

  const meetingId: string = route.params?.meetingId ?? '';
  const existingSub: MeetingSubmissionItem | undefined =
    route.params?.initialSubmission;
  const isEdit = Boolean(existingSub?.id);

  const detailQ = useMyMeetingDetail(meetingId);
  const createMutation = useCreateMyMeetingSubmissionMutation(meetingId);
  const updateMutation = useUpdateMyMeetingSubmissionMutation(meetingId);

  const [clientRequestId] = useState(
    () => `msub_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  );
  const submittingRef = useRef(false);

  const [submissionType, setSubmissionType] = useState<MeetingSubmissionType>(
    existingSub?.submissionType ?? 'AGENDA',
  );
  const [title, setTitle] = useState(existingSub?.title ?? '');
  const [description, setDescription] = useState(existingSub?.description ?? '');
  const [category, setCategory] = useState(existingSub?.category ?? '');
  const [links, setLinks] = useState<DraftLink[]>(() =>
    (existingSub?.attachments ?? []).map((att, idx) => ({
      id: `init-${idx}`,
      url: att.url,
      label: att.label ?? '',
    })),
  );
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const meeting = detailQ.data?.meeting;
  const windowInfo = detailQ.data?.submissionWindow;
  const isWindowOpen = windowInfo?.status === 'OPEN';
  const countdown = useMemo(
    () => formatSubmissionCountdown(windowInfo?.closesAt),
    [windowInfo?.closesAt],
  );

  const validateForm = (): string | null => {
    if (!isWindowOpen) {
      return 'The submission window for this meeting is closed.';
    }
    if (title.trim().length < 2) {
      return 'Title must be at least 2 characters.';
    }
    if (description.trim().length < 2) {
      return 'Please provide detailed description notes (at least 2 characters).';
    }
    for (const l of links) {
      if (l.url.trim().length === 0) continue;
      const check = validateExternalUrl(l.url.trim(), {
        allowLocalhostHttpInDev: __DEV__,
      });
      if (!check.isValid) {
        return check.error ?? 'One or more attachment links are invalid.';
      }
    }
    return null;
  };

  const handlePressReviewSubmit = () => {
    setError(null);
    const err = validateForm();
    if (err) {
      setError(err);
      return;
    }
    setConfirmVisible(true);
  };

  const handleConfirmSubmit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setConfirmVisible(false);
    setError(null);

    const normalizedAttachments = links
      .filter(l => l.url.trim().length > 0)
      .map(l => ({
        url: l.url.trim(),
        label: l.label.trim() ? l.label.trim() : null,
      }));

    try {
      if (isEdit && existingSub) {
        await updateMutation.mutateAsync({
          submissionId: existingSub.id,
          payload: {
            submissionType,
            title: title.trim(),
            description: description.trim(),
            category: category.trim() ? category.trim() : null,
            attachments: normalizedAttachments,
          },
        });
      } else {
        await createMutation.mutateAsync({
          submissionType,
          title: title.trim(),
          description: description.trim(),
          category: category.trim() ? category.trim() : null,
          ...(normalizedAttachments.length > 0
            ? { attachments: normalizedAttachments }
            : {}),
          clientRequestId,
        });
      }
      navigation.goBack();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save submission.',
      );
    } finally {
      submittingRef.current = false;
    }
  };

  if (detailQ.isLoading) {
    return (
      <View style={styles.container}>
        <AppHeader title="Submit Agenda" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  if (detailQ.error || !meeting) {
    return (
      <View style={styles.container}>
        <AppHeader title="Submit Agenda" onBack={() => navigation.goBack()} />
        <ErrorState
          message={
            detailQ.error instanceof Error
              ? detailQ.error.message
              : 'Unable to load meeting details.'
          }
          onRetry={detailQ.refetch}
        />
      </View>
    );
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <View style={styles.container}>
      <AppHeader
        title={isEdit ? 'Edit Submission' : 'New Submission'}
        subtitle={meeting.title}
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + spacing.xxxl },
          ]}
          keyboardShouldPersistTaps="handled">
          {!isWindowOpen ? (
            <AppCard variant="surface" style={styles.closedBanner}>
              <AppText variant="bodyMedium" color="error">
                Agenda submissions are now closed.
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Submissions and edits are only accepted while the meeting
                submission window is open on the server.
              </AppText>
            </AppCard>
          ) : windowInfo?.closesAt ? (
            <AppCard variant="sand" style={styles.deadlineBanner}>
              <AppText variant="caption" color="accentPrimary" style={styles.boldText}>
                {countdown || 'Submission window open'}
              </AppText>
              <AppText variant="micro" color="textSecondary">
                Closes: {formatMeetingDateTime(windowInfo.closesAt, meeting.timeZone)}
              </AppText>
            </AppCard>
          ) : null}

          <AppText variant="title" style={styles.sectionTitle}>
            Select Submission Type
          </AppText>
          <View style={styles.typeCardsWrap}>
            {TYPE_CARDS.map(card => {
              const selected = submissionType === card.type;
              return (
                <Pressable
                  key={card.type}
                  accessibilityRole="button"
                  disabled={!isWindowOpen}
                  onPress={() => setSubmissionType(card.type)}
                  style={[
                    styles.typeCard,
                    selected && styles.typeCardSelected,
                  ]}>
                  <View style={styles.typeIconCol}>
                    {renderTypeIcon(card.type, selected)}
                  </View>
                  <View style={styles.typeBody}>
                    <AppText variant="bodyMedium" style={styles.boldText}>
                      {card.title}
                    </AppText>
                    <AppText variant="micro" color="textSecondary">
                      {card.description}
                    </AppText>
                  </View>
                  {selected ? (
                    <View style={styles.selectedCheck}>
                      <Check size={14} color={colors.surface} strokeWidth={2.5} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          <View style={styles.field}>
            <AppInput
              label={`Title (${title.length}/200)`}
              placeholder="Concise topic or recommendation title"
              value={title}
              onChangeText={v => {
                setTitle(v);
                setError(null);
              }}
              maxLength={200}
              editable={isWindowOpen}
            />
          </View>

          <View style={styles.field}>
            <AppInput
              label={`Detailed Description (${description.length}/8000)`}
              placeholder="Explain context, proposed solution, or discussion questions..."
              value={description}
              onChangeText={v => {
                setDescription(v);
                setError(null);
              }}
              maxLength={8000}
              multiline
              editable={isWindowOpen}
            />
          </View>

          <View style={styles.field}>
            <AppInput
              label="Category (Optional)"
              placeholder="e.g., Process, Engineering, Operations"
              value={category}
              onChangeText={setCategory}
              maxLength={80}
              editable={isWindowOpen}
            />
          </View>

          <View style={styles.field}>
            <LinkBuilder
              links={links}
              onChange={setLinks}
              title="Reference Attachments (Optional HTTPS Links)"
              maxLinks={5}
              allowLocalhostHttpInDev={__DEV__}
            />
          </View>

          <AppButton
            label={isEdit ? 'Save Submission Changes' : 'Submit to Meeting'}
            loading={isPending}
            disabled={!isWindowOpen || isPending}
            onPress={handlePressReviewSubmit}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmModal
        visible={confirmVisible}
        title={isEdit ? 'Confirm Update' : 'Confirm Submission'}
        message={`Submit "${title.trim()}" as a ${TYPE_CARDS.find(t => t.type === submissionType)?.title ?? submissionType}? You can still edit or delete it until the submission deadline closes.`}
        confirmLabel={isEdit ? 'Save Changes' : 'Submit'}
        onConfirm={handleConfirmSubmit}
        onCancel={() => setConfirmVisible(false)}
      />

      <ErrorPopupModal
        visible={Boolean(error)}
        title="Submission Error"
        message={error ?? ''}
        onClose={() => setError(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.md, gap: spacing.sm },
  closedBanner: {
    borderColor: '#E4BCB6',
    backgroundColor: '#F6E5E2',
    gap: 4,
  },
  deadlineBanner: { gap: 2 },
  boldText: { fontWeight: '600' },
  sectionTitle: { marginTop: spacing.xs },
  typeCardsWrap: { gap: spacing.xs, marginBottom: spacing.xs },
  typeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  typeCardSelected: {
    borderColor: colors.accentPrimary,
    backgroundColor: '#FAF4EE',
  },
  typeIconCol: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeBody: { flex: 1, gap: 2 },
  selectedCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: { marginBottom: spacing.xs },
});
