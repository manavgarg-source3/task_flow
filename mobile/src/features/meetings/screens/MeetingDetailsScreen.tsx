import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileBarChart2,
  Lock,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Users,
  X,
  XCircle,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppSelector } from '../../../app/store';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  Avatar,
  ConfirmModal,
  EmptyState,
  ErrorPopupModal,
  ErrorState,
  LoadingState,
} from '../../../components';
import {
  useCancelMeetingMutation,
  useCloseMeetingSubmissionsMutation,
  useCompleteMeetingMutation,
  useMeetingDetail,
  usePublishMeetingMutation,
  useReopenMeetingSubmissionsMutation,
} from '../../../services/hooks';
import { colors, radius, shadows, spacing } from '../../../theme';
import { validateExternalUrl } from '../../../utils/urlValidator';
import { AdminSubmissionReviewSection } from '../components/AdminSubmissionReviewSection';
import {
  MeetingStatusBadge,
  MeetingSubmissionStatusBadge,
  SubmissionReviewStatusBadge,
  SubmissionTypeBadge,
} from '../components/MeetingStatusBadge';
import {
  formatMeetingDate,
  formatMeetingDateTime,
  formatMeetingTime,
  formatMeetingTimeRange,
  formatSubmissionCountdown,
  toIstIso,
} from '../utils/meetingDateTime';

export const MeetingDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const user = useAppSelector(state => state.auth.user);
  const isAdmin = user?.role === 'ADMIN';

  const meetingId: string = route.params?.meetingId ?? '';
  const { data, isLoading, error, refetch } = useMeetingDetail(meetingId);
  const cancelMutation = useCancelMeetingMutation(meetingId);
  const completeMutation = useCompleteMeetingMutation(meetingId);
  const publishMutation = usePublishMeetingMutation(meetingId);
  const closeSubmissionsMutation = useCloseMeetingSubmissionsMutation(meetingId);
  const reopenSubmissionsMutation = useReopenMeetingSubmissionsMutation(meetingId);

  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [completeModalVisible, setCompleteModalVisible] = useState(false);
  const [publishModalVisible, setPublishModalVisible] = useState(false);
  const [closeSubModalVisible, setCloseSubModalVisible] = useState(false);
  const [reopenModalVisible, setReopenModalVisible] = useState(false);
  const [reopenPickerMode, setReopenPickerMode] = useState<'date' | 'time' | null>(null);
  const [reopenDateObj, setReopenDateObj] = useState<Date>(
    () => new Date(Date.now() + 2 * 60 * 60 * 1000),
  );
  const [reopenTimeObj, setReopenTimeObj] = useState<Date>(
    () => new Date(Date.now() + 2 * 60 * 60 * 1000),
  );
  const [reopenReason, setReopenReason] = useState('');
  const [closeSubReason, setCloseSubReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const meeting = data?.meeting;
  const mySubmissions = data?.mySubmissions ?? [];
  const submissionSummary = data?.submissionSummary;

  const handleOpenExternalUrl = async () => {
    if (!meeting?.externalUrl) return;
    setActionError(null);
    const check = validateExternalUrl(meeting.externalUrl, {
      allowLocalhostHttpInDev: __DEV__,
    });
    if (!check.isValid || !check.normalizedUrl) {
      setActionError(check.error ?? 'Meeting URL is invalid or unsafe.');
      return;
    }
    try {
      await Linking.openURL(check.normalizedUrl);
    } catch {
      setActionError('Unable to open external meeting link on this device.');
    }
  };

  const handleConfirmPublish = async () => {
    setActionError(null);
    try {
      await publishMutation.mutateAsync(meetingId);
      setPublishModalVisible(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to publish meeting.',
      );
    }
  };

  const handleConfirmCloseSubmissions = async () => {
    setActionError(null);
    try {
      await closeSubmissionsMutation.mutateAsync(closeSubReason.trim() || null);
      setCloseSubModalVisible(false);
      setCloseSubReason('');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to close submissions.',
      );
    }
  };

  const handleConfirmReopenSubmissions = async () => {
    setActionError(null);
    if (reopenReason.trim().length < 3) {
      setActionError('Please enter a reason (at least 3 characters) to reopen submissions.');
      return;
    }
    const combined = new Date(
      reopenDateObj.getFullYear(),
      reopenDateObj.getMonth(),
      reopenDateObj.getDate(),
      reopenTimeObj.getHours(),
      reopenTimeObj.getMinutes(),
      0,
      0,
    );
    try {
      await reopenSubmissionsMutation.mutateAsync({
        reason: reopenReason.trim(),
        submissionClosesAt: toIstIso(combined),
      });
      setReopenModalVisible(false);
      setReopenReason('');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to reopen submissions.',
      );
    }
  };

  const handleConfirmCancel = async () => {
    setActionError(null);
    try {
      await cancelMutation.mutateAsync(cancelReason.trim() || null);
      setCancelModalVisible(false);
      setCancelReason('');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to cancel meeting.',
      );
    }
  };

  const handleConfirmComplete = async () => {
    setActionError(null);
    try {
      await completeMutation.mutateAsync();
      setCompleteModalVisible(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to mark meeting completed.',
      );
    }
  };

  const onReopenPickerChange = (event: DateTimePickerEvent, selected?: Date) => {
    const mode = reopenPickerMode;
    if (Platform.OS === 'android') {
      setReopenPickerMode(null);
      if (event.type !== 'set' || !selected) return;
    } else if (!selected) {
      return;
    }
    if (mode === 'date') setReopenDateObj(selected);
    if (mode === 'time') setReopenTimeObj(selected);
  };

  if (isLoading) {
    return (
      <View style={styles.container}>
        <AppHeader title="Meeting Details" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  if (error || !meeting) {
    const isMissing = !error || (error as { status?: number })?.status === 404;
    return (
      <View style={styles.container}>
        <AppHeader title="Meeting Details" onBack={() => navigation.goBack()} />
        {isMissing ? (
          <EmptyState
            title="Meeting not available"
            description="This meeting is no longer available or is outside your access scope."
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        ) : (
          <ErrorState
            message={
              error instanceof Error
                ? error.message
                : 'Please check your connection and try again.'
            }
            onRetry={refetch}
          />
        )}
      </View>
    );
  }

  const hasSubmissionWindow = Boolean(
    meeting.submissionClosesAt ||
      (meeting.submissionStatus && meeting.submissionStatus !== 'NOT_OPEN'),
  );
  const isSubmissionOpen =
    meeting.status === 'SCHEDULED' && meeting.submissionStatus === 'OPEN';
  const isSubmissionClosed =
    meeting.submissionStatus === 'CLOSED' && hasSubmissionWindow;
  const countdown = isSubmissionOpen
    ? formatSubmissionCountdown(meeting.submissionClosesAt)
    : null;
  const canReopen =
    isAdmin &&
    meeting.status === 'SCHEDULED' &&
    meeting.submissionStatus === 'CLOSED' &&
    new Date(meeting.startAt).getTime() > Date.now();

  return (
    <View style={styles.container}>
      <AppHeader
        title="Meeting Details"
        subtitle="Time zone: IST"
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxxl },
        ]}>
        {actionError ? (
          <AppCard variant="surface" style={styles.errorBanner}>
            <AppText variant="caption" color="error">
              {actionError}
            </AppText>
          </AppCard>
        ) : null}

        {/* Title & Status */}
        <AppCard variant="surface" style={styles.card}>
          <View style={styles.titleRow}>
            <AppText variant="h2" style={styles.title}>
              {meeting.title}
            </AppText>
            <MeetingStatusBadge
              status={meeting.status}
              isInProgress={meeting.isInProgress}
            />
          </View>

          {hasSubmissionWindow && meeting.submissionStatus ? (
            <View style={styles.subBadgeRow}>
              <MeetingSubmissionStatusBadge status={meeting.submissionStatus} />
              {countdown ? (
                <AppText variant="micro" color="success" style={styles.boldText}>
                  {countdown}
                </AppText>
              ) : null}
            </View>
          ) : null}

          <View style={styles.metaStack}>
            <View style={styles.metaRow}>
              <Calendar size={16} color={colors.accentPrimary} strokeWidth={1.75} />
              <AppText variant="bodyMedium">
                {formatMeetingDate(meeting.startAt, meeting.timeZone)}
              </AppText>
            </View>
            <View style={styles.metaRow}>
              <Clock size={16} color={colors.accentPrimary} strokeWidth={1.75} />
              <AppText variant="bodyMedium">
                {formatMeetingTimeRange(
                  meeting.startAt,
                  meeting.endAt,
                  meeting.timeZone,
                )}{' '}
                (IST)
              </AppText>
            </View>
            {meeting.department ? (
              <View style={styles.metaRow}>
                <Building2 size={16} color={colors.textSecondary} strokeWidth={1.75} />
                <AppText variant="caption" color="textSecondary">
                  Department: {meeting.department.name}
                </AppText>
              </View>
            ) : null}
          </View>

          <View style={styles.organizerRow}>
            <AppText variant="micro" color="textSecondary">
              Organizer: {meeting.createdBy.fullName}
            </AppText>
          </View>
        </AppCard>

        {/* Draft Banner for Admin */}
        {isAdmin && meeting.status === 'DRAFT' ? (
          <AppCard variant="sand" style={styles.card}>
            <AppText variant="bodyMedium">Draft Meeting — Not Published</AppText>
            <AppText variant="caption" color="textSecondary">
              This meeting is currently hidden from employees and no invitations
              have been sent. Publish when ready to notify participants.
            </AppText>
            <View style={styles.adminSecondaryRow}>
              <AppButton
                label="Edit Draft"
                variant="secondary"
                onPress={() =>
                  navigation.navigate('EditMeeting', { meetingId: meeting.id })
                }
                style={styles.halfBtn}
              />
              <AppButton
                label="Publish Meeting"
                leftIcon={<Send size={15} color={colors.surface} strokeWidth={2} />}
                loading={publishMutation.isPending}
                onPress={() => setPublishModalVisible(true)}
                style={styles.halfBtn}
              />
            </View>
          </AppCard>
        ) : null}

        {/* Cancelled / Completed Banner */}
        {meeting.status === 'CANCELLED' ? (
          <AppCard variant="surface" style={styles.cancelledCard}>
            <View style={styles.bannerRow}>
              <XCircle size={18} color={colors.error} strokeWidth={1.8} />
              <AppText variant="bodyMedium" color="error">
                Meeting Cancelled
              </AppText>
            </View>
            {meeting.cancellationReason ? (
              <AppText variant="caption" color="textSecondary" style={styles.bannerDesc}>
                Reason: {meeting.cancellationReason}
              </AppText>
            ) : null}
          </AppCard>
        ) : null}

        {meeting.status === 'COMPLETED' ? (
          <AppCard variant="surface" style={styles.completedCard}>
            <View style={styles.bannerRow}>
              <CheckCircle2 size={18} color={colors.success} strokeWidth={1.8} />
              <AppText variant="bodyMedium" color="success">
                Meeting Completed
              </AppText>
            </View>
          </AppCard>
        ) : null}

        {/* Objective & Description */}
        <AppCard variant="surface" style={styles.card}>
          {meeting.objective ? (
            <View style={styles.objectiveBlock}>
              <AppText variant="caption" color="accentPrimary" style={styles.boldText}>
                Meeting Objective
              </AppText>
              <AppText variant="body">{meeting.objective}</AppText>
            </View>
          ) : null}

          <AppText variant="title" style={styles.sectionTitle}>
            Description & Agenda
          </AppText>
          <AppText
            variant="body"
            color={meeting.description ? 'textPrimary' : 'neutral'}>
            {meeting.description || 'No additional agenda notes provided.'}
          </AppText>
        </AppCard>

        {/* Submission Window Details & Actions */}
        {hasSubmissionWindow ? (
          <AppCard variant="surface" style={styles.card}>
            <View style={styles.titleRow}>
              <View style={styles.partHeader}>
                <MessageSquarePlus
                  size={16}
                  color={colors.accentPrimary}
                  strokeWidth={1.8}
                />
                <AppText variant="title">Agenda Submission Window</AppText>
              </View>
              <MeetingSubmissionStatusBadge status={meeting.submissionStatus} />
            </View>

            {meeting.submissionOpensAt ? (
              <AppText variant="caption" color="textSecondary">
                Opens: {formatMeetingDateTime(meeting.submissionOpensAt, meeting.timeZone)}
              </AppText>
            ) : null}
            {meeting.submissionClosesAt ? (
              <AppText variant="caption" color="textPrimary">
                Deadline: {formatMeetingDateTime(meeting.submissionClosesAt, meeting.timeZone)}
              </AppText>
            ) : null}

            {/* Employee Submission Experience */}
            {!isAdmin ? (
              isSubmissionOpen ? (
                <View style={styles.empSubmissionBox}>
                  <AppText variant="caption" color="textSecondary">
                    Share your ideas and discussion points before the submission
                    deadline.
                  </AppText>
                  <AppButton
                    label="Submit Your Agenda / Suggestion"
                    onPress={() =>
                      navigation.navigate('MeetingSubmissionForm', {
                        meetingId: meeting.id,
                      })
                    }
                  />
                  <AppButton
                    label={`My Submissions (${mySubmissions.length})`}
                    variant="secondary"
                    onPress={() =>
                      navigation.navigate('MyMeetingSubmissions', {
                        meetingId: meeting.id,
                      })
                    }
                  />
                </View>
              ) : isSubmissionClosed ? (
                <View style={styles.closedNoticeBox}>
                  <AppText variant="bodyMedium" color="textPrimary">
                    Agenda submissions are now closed.
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    {mySubmissions.length > 0
                      ? 'Your submissions have been recorded and are available to the meeting organizer.'
                      : 'The submission window has closed. You can still view the meeting details.'}
                  </AppText>
                  {mySubmissions.length > 0 ? (
                    <AppButton
                      label={`View My Submissions (${mySubmissions.length})`}
                      variant="secondary"
                      onPress={() =>
                        navigation.navigate('MyMeetingSubmissions', {
                          meetingId: meeting.id,
                        })
                      }
                    />
                  ) : null}
                </View>
              ) : (
                <AppText variant="caption" color="textSecondary">
                  {meeting.submissionOpensAt
                    ? `Submissions open on ${formatMeetingDateTime(
                        meeting.submissionOpensAt,
                        meeting.timeZone,
                      )}.`
                    : 'Submissions are not yet open for this meeting.'}
                </AppText>
              )
            ) : (
              /* Admin Window Controls */
              <View style={styles.adminWindowControls}>
                {submissionSummary ? (
                  <AppText variant="caption" color="textSecondary">
                    Participation: {submissionSummary.submittedEmployees}/
                    {submissionSummary.totalInvited} employees ·{' '}
                    {submissionSummary.totalSubmissions} total submission(s)
                  </AppText>
                ) : null}

                <View style={styles.adminSecondaryRow}>
                  {meeting.status !== 'DRAFT' ? (
                    <AppButton
                      label="View Report"
                      variant="secondary"
                      leftIcon={
                        <FileBarChart2
                          size={15}
                          color={colors.accentPrimary}
                          strokeWidth={1.8}
                        />
                      }
                      onPress={() =>
                        navigation.navigate('MeetingReport', {
                          meetingId: meeting.id,
                        })
                      }
                      style={styles.halfBtn}
                    />
                  ) : null}

                  {isSubmissionOpen ? (
                    <AppButton
                      label="Close Early"
                      variant="destructive"
                      leftIcon={<Lock size={14} color={colors.surface} strokeWidth={2} />}
                      loading={closeSubmissionsMutation.isPending}
                      onPress={() => setCloseSubModalVisible(true)}
                      style={styles.halfBtn}
                    />
                  ) : canReopen ? (
                    <AppButton
                      label="Reopen Window"
                      variant="secondary"
                      leftIcon={
                        <RefreshCw
                          size={14}
                          color={colors.accentPrimary}
                          strokeWidth={2}
                        />
                      }
                      loading={reopenSubmissionsMutation.isPending}
                      onPress={() => setReopenModalVisible(true)}
                      style={styles.halfBtn}
                    />
                  ) : null}
                </View>
              </View>
            )}
          </AppCard>
        ) : isAdmin && meeting.status !== 'DRAFT' ? (
          <AppButton
            label="View Consolidated Report"
            variant="secondary"
            leftIcon={
              <FileBarChart2
                size={16}
                color={colors.accentPrimary}
                strokeWidth={1.8}
              />
            }
            onPress={() =>
              navigation.navigate('MeetingReport', { meetingId: meeting.id })
            }
          />
        ) : null}

        {/* Employee inline My Submissions preview */}
        {!isAdmin && mySubmissions.length > 0 ? (
          <AppCard variant="surface" style={styles.card}>
            <View style={styles.titleRow}>
              <AppText variant="title">
                My Submissions ({mySubmissions.length})
              </AppText>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  navigation.navigate('MyMeetingSubmissions', {
                    meetingId: meeting.id,
                  })
                }>
                <AppText variant="caption" color="accentPrimary" style={styles.boldText}>
                  Manage All
                </AppText>
              </Pressable>
            </View>
            {mySubmissions.slice(0, 3).map(sub => (
              <View key={sub.id} style={styles.mySubPreview}>
                <View style={styles.titleRow}>
                  <SubmissionTypeBadge type={sub.submissionType} />
                  <SubmissionReviewStatusBadge status={sub.reviewStatus} />
                </View>
                <AppText variant="bodyMedium">{sub.title}</AppText>
              </View>
            ))}
          </AppCard>
        ) : null}

        {/* Location & Link */}
        {meeting.location || meeting.externalUrl ? (
          <AppCard variant="surface" style={styles.card}>
            <AppText variant="title" style={styles.sectionTitle}>
              Venue & Join Link
            </AppText>

            {meeting.location ? (
              <View style={styles.metaRow}>
                <MapPin size={16} color={colors.textSecondary} strokeWidth={1.75} />
                <AppText variant="body" style={styles.flexText}>
                  {meeting.location}
                </AppText>
              </View>
            ) : null}

            {meeting.externalUrl ? (
              <View style={styles.linkActionWrap}>
                <AppButton
                  label="Open Meeting Link"
                  variant="secondary"
                  leftIcon={
                    <ExternalLink
                      size={16}
                      color={colors.accentPrimary}
                      strokeWidth={1.8}
                    />
                  }
                  onPress={handleOpenExternalUrl}
                />
                <AppText variant="micro" color="neutral" numberOfLines={2}>
                  {meeting.externalUrl}
                </AppText>
              </View>
            ) : null}
          </AppCard>
        ) : null}

        {/* Admin Submission Overview, Participation Table & Review Queue */}
        {isAdmin && meeting.status !== 'DRAFT' ? (
          <AdminSubmissionReviewSection meetingId={meeting.id} />
        ) : null}

        {/* Participants */}
        <AppCard variant="surface" style={styles.card}>
          <View style={styles.partHeader}>
            <Users size={16} color={colors.accentPrimary} strokeWidth={1.75} />
            <AppText variant="title">
              Invited Participants ({meeting.participantCount})
            </AppText>
          </View>

          <View style={styles.participantList}>
            {meeting.participants.map(p => (
              <View key={p.id} style={styles.participantRow}>
                <Avatar name={p.employee.fullName} size={34} />
                <View style={styles.participantInfo}>
                  <AppText variant="bodyMedium">{p.employee.fullName}</AppText>
                  <AppText variant="micro" color="textSecondary">
                    {p.employee.jobTitle || p.employee.email || 'Participant'}
                  </AppText>
                </View>
              </View>
            ))}
          </View>
        </AppCard>

        {/* Admin-Only Lifecycle Controls */}
        {isAdmin && meeting.status === 'SCHEDULED' ? (
          <View style={styles.adminControls}>
            <AppButton
              label="Edit / Reschedule Meeting"
              onPress={() =>
                navigation.navigate('EditMeeting', { meetingId: meeting.id })
              }
            />
            <View style={styles.adminSecondaryRow}>
              <AppButton
                label="Mark Completed"
                variant="secondary"
                loading={completeMutation.isPending}
                onPress={() => setCompleteModalVisible(true)}
                style={styles.halfBtn}
              />
              <AppButton
                label="Cancel Meeting"
                variant="destructive"
                loading={cancelMutation.isPending}
                onPress={() => setCancelModalVisible(true)}
                style={styles.halfBtn}
              />
            </View>
          </View>
        ) : null}

        {isAdmin && meeting.status === 'DRAFT' ? (
          <AppButton
            label="Cancel Draft Meeting"
            variant="destructive"
            loading={cancelMutation.isPending}
            onPress={() => setCancelModalVisible(true)}
          />
        ) : null}
      </ScrollView>

      {/* Publish Draft Modal */}
      <ConfirmModal
        visible={publishModalVisible}
        title="Publish Meeting"
        message={`Publishing "${meeting.title}" will send in-app notifications and email invitations to all ${meeting.participantCount} selected participant(s).`}
        confirmLabel="Publish Meeting"
        onConfirm={handleConfirmPublish}
        onCancel={() => setPublishModalVisible(false)}
      />

      {/* Close Submissions Early Modal */}
      <ConfirmModal
        visible={closeSubModalVisible}
        title="Close Submissions Early"
        message="Closing the submission window immediately stops new employee submissions, generates the consolidated report, and notifies participants."
        confirmLabel="Close Submissions"
        destructive
        onConfirm={handleConfirmCloseSubmissions}
        onCancel={() => {
          setCloseSubModalVisible(false);
          setCloseSubReason('');
        }}>
        <AppInput
          label="Reason (Optional)"
          placeholder="e.g., All participants submitted"
          value={closeSubReason}
          onChangeText={setCloseSubReason}
        />
      </ConfirmModal>

      {/* Reopen Submissions Modal */}
      <Modal
        visible={reopenModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setReopenModalVisible(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.centerBackdrop}>
          <View style={[styles.reopenCard, shadows.sheet]}>
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              <View style={styles.titleRow}>
                <AppText variant="title">Reopen Submission Window</AppText>
                <Pressable onPress={() => setReopenModalVisible(false)} hitSlop={8}>
                  <X size={18} color={colors.textPrimary} />
                </Pressable>
              </View>
              <AppInput
                label="Reason (Required)"
                placeholder="Explain why the submission window is being reopened"
                value={reopenReason}
                onChangeText={setReopenReason}
                multiline
              />
              <View style={styles.adminSecondaryRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setReopenPickerMode('date')}
                  style={[styles.pickerBtn, styles.halfBtn]}>
                  <AppText variant="micro" color="textSecondary">New Deadline Date</AppText>
                  <AppText variant="caption">
                    {formatMeetingDate(toIstIso(reopenDateObj))}
                  </AppText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setReopenPickerMode('time')}
                  style={[styles.pickerBtn, styles.halfBtn]}>
                  <AppText variant="micro" color="textSecondary">New Deadline Time</AppText>
                  <AppText variant="caption">
                    {formatMeetingTime(toIstIso(reopenTimeObj))}
                  </AppText>
                </Pressable>
              </View>

              {reopenPickerMode ? (
                <DateTimePicker
                  value={reopenPickerMode === 'date' ? reopenDateObj : reopenTimeObj}
                  mode={reopenPickerMode}
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={onReopenPickerChange}
                />
              ) : null}

              <View style={styles.adminSecondaryRow}>
                <AppButton
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setReopenModalVisible(false)}
                  style={styles.halfBtn}
                />
                <AppButton
                  label="Reopen"
                  loading={reopenSubmissionsMutation.isPending}
                  onPress={handleConfirmReopenSubmissions}
                  style={styles.halfBtn}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Cancel Modal */}
      <ConfirmModal
        visible={cancelModalVisible}
        title="Cancel Meeting"
        message="Cancelled meetings remain visible in history with a Cancelled status and preserve any existing submissions."
        confirmLabel="Cancel Meeting"
        destructive
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelModalVisible(false)}>
        <AppInput
          label="Cancellation Reason (Optional)"
          placeholder="e.g., Rescheduling for next week"
          value={cancelReason}
          onChangeText={setCancelReason}
        />
      </ConfirmModal>

      {/* Complete Modal */}
      <ConfirmModal
        visible={completeModalVisible}
        title="Mark Meeting Completed"
        message="Confirm marking this meeting as completed?"
        confirmLabel="Mark Completed"
        onConfirm={handleConfirmComplete}
        onCancel={() => setCompleteModalVisible(false)}
      />

      <ErrorPopupModal
        visible={Boolean(actionError)}
        title="Meeting Action Failed"
        message={actionError ?? ''}
        onClose={() => setActionError(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.md, gap: spacing.md },
  card: { gap: spacing.sm },
  errorBanner: { borderColor: colors.error, backgroundColor: '#F6E5E2' },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: { flex: 1, color: colors.textPrimary },
  subBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  boldText: { fontWeight: '600' },
  metaStack: { gap: 6, marginTop: spacing.xs },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  flexText: { flex: 1 },
  organizerRow: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.xs,
    marginTop: spacing.xs,
  },
  cancelledCard: { borderColor: '#E4BCB6', backgroundColor: '#F6E5E2' },
  completedCard: { borderColor: '#B8D0BC', backgroundColor: '#E7EFE8' },
  bannerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  bannerDesc: { marginTop: 4 },
  objectiveBlock: {
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 2,
  },
  sectionTitle: { color: colors.textPrimary },
  empSubmissionBox: { gap: spacing.xs, marginTop: spacing.xs },
  closedNoticeBox: {
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
    gap: spacing.xs,
  },
  adminWindowControls: { gap: spacing.sm, marginTop: spacing.xs },
  mySubPreview: {
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  linkActionWrap: { gap: spacing.xs, marginTop: spacing.xs },
  partHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  participantList: { gap: spacing.sm, marginTop: spacing.xs },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  participantInfo: { flex: 1 },
  adminControls: { gap: spacing.sm, marginTop: spacing.xs },
  adminSecondaryRow: { flexDirection: 'row', gap: spacing.sm },
  halfBtn: { flex: 1 },
  centerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(41, 42, 38, 0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  reopenCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  pickerBtn: {
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 2,
  },
});
