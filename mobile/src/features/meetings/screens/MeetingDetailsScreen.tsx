import React, { useState } from 'react';
import {
  Linking,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Users,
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
  ErrorPopupModal,
  ErrorState,
  LoadingState,
} from '../../../components';
import {
  useCancelMeetingMutation,
  useCompleteMeetingMutation,
  useMeetingDetail,
} from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { validateExternalUrl } from '../../../utils/urlValidator';
import { MeetingStatusBadge } from '../components/MeetingStatusBadge';
import {
  formatMeetingDate,
  formatMeetingTimeRange,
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

  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [completeModalVisible, setCompleteModalVisible] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const meeting = data?.meeting;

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

  if (isLoading) {
    return (
      <View style={styles.container}>
        <AppHeader title="Meeting Details" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  if (error || !meeting) {
    return (
      <View style={styles.container}>
        <AppHeader title="Meeting Details" onBack={() => navigation.goBack()} />
        <ErrorState
          message={
            error instanceof Error ? error.message : 'Unable to load meeting.'
          }
          onRetry={refetch}
        />
      </View>
    );
  }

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
          </View>

          <View style={styles.organizerRow}>
            <AppText variant="micro" color="textSecondary">
              Scheduled by {meeting.createdBy.fullName}
            </AppText>
          </View>
        </AppCard>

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

        {/* Description / Agenda */}
        <AppCard variant="surface" style={styles.card}>
          <AppText variant="title" style={styles.sectionTitle}>
            Description & Agenda
          </AppText>
          <AppText
            variant="body"
            color={meeting.description ? 'textPrimary' : 'neutral'}>
            {meeting.description || 'No additional agenda notes provided.'}
          </AppText>
        </AppCard>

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
                    {p.employee.jobTitle || p.employee.email}
                  </AppText>
                </View>
              </View>
            ))}
          </View>
        </AppCard>

        {/* Admin-Only Controls */}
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
      </ScrollView>

      {/* Cancel Modal */}
      <ConfirmModal
        visible={cancelModalVisible}
        title="Cancel Meeting"
        message="Cancelled meetings remain visible in calendar history with a Cancelled status."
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
  container: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  content: {
    padding: spacing.md,
    gap: spacing.md,
  },
  card: {
    gap: spacing.sm,
  },
  errorBanner: {
    borderColor: colors.error,
    backgroundColor: '#F6E5E2',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    flex: 1,
    color: colors.textPrimary,
  },
  metaStack: {
    gap: 6,
    marginTop: spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  flexText: {
    flex: 1,
  },
  organizerRow: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.xs,
    marginTop: spacing.xs,
  },
  cancelledCard: {
    borderColor: '#E4BCB6',
    backgroundColor: '#F6E5E2',
  },
  completedCard: {
    borderColor: '#B8D0BC',
    backgroundColor: '#E7EFE8',
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  bannerDesc: {
    marginTop: 4,
  },
  sectionTitle: {
    color: colors.textPrimary,
  },
  linkActionWrap: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  partHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  participantList: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  participantInfo: {
    flex: 1,
  },
  adminControls: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  adminSecondaryRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfBtn: {
    flex: 1,
  },
});
