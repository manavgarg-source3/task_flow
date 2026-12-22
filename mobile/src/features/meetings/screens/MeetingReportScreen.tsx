import React, { useState } from 'react';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Copy, Download, FileText } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiClientError } from '../../../services/apiClient';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  ErrorPopupModal,
  ErrorState,
  FilterChips,
  LinkCard,
  LoadingState,
  SearchInput,
} from '../../../components';
import {
  exportAdminMeetingReportCsv,
  useAdminMeetingReport,
} from '../../../services/hooks';
import {
  MeetingSubmissionReviewStatus,
  MeetingSubmissionType,
} from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import {
  MeetingStatusBadge,
  MeetingSubmissionStatusBadge,
  SubmissionReviewStatusBadge,
  SubmissionTypeBadge,
} from '../components/MeetingStatusBadge';
import {
  formatMeetingDate,
  formatMeetingDateTime,
  formatMeetingTimeRange,
} from '../utils/meetingDateTime';

type TypeFilter = 'ALL' | MeetingSubmissionType;
type ReviewFilter = 'ALL' | MeetingSubmissionReviewStatus;

const TYPE_OPTIONS: Array<{ key: TypeFilter; label: string }> = [
  { key: 'ALL', label: 'All Types' },
  { key: 'AGENDA', label: 'Agenda' },
  { key: 'SUGGESTION', label: 'Suggestions' },
  { key: 'DISCUSSION_POINT', label: 'Discussion Points' },
];

const REVIEW_OPTIONS: Array<{ key: ReviewFilter; label: string }> = [
  { key: 'ALL', label: 'All Decisions' },
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'UNDER_REVIEW', label: 'Under Review' },
  { key: 'SHORTLISTED', label: 'Shortlisted' },
  { key: 'NOT_SELECTED', label: 'Not Selected' },
];

export const MeetingReportScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const meetingId: string = route.params?.meetingId ?? '';

  const [submissionType, setSubmissionType] = useState<TypeFilter>('ALL');
  const [reviewStatus, setReviewStatus] = useState<ReviewFilter>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const reportQuery = useAdminMeetingReport(meetingId, {
    submissionType,
    reviewStatus,
    search: search.trim() ? search.trim() : undefined,
    page,
    limit: 50,
  });

  const report = reportQuery.data?.report;
  const meta = reportQuery.data?.meta;

  const handleDownloadCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const csv = await exportAdminMeetingReportCsv(meetingId, {
        submissionType,
        reviewStatus,
        search: search.trim() ? search.trim() : undefined,
      });
      await Share.share({
        title: `Meeting Report CSV — ${report?.meeting.title ?? meetingId}`,
        message: csv,
      });
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Unable to export CSV report.',
      );
    } finally {
      setExporting(false);
    }
  };

  const handleShareSummary = async () => {
    if (!report) return;
    const { meeting, summary } = report;
    const text = [
      `TaskFlow Meeting Agenda Report: ${meeting.title}`,
      `Date: ${formatMeetingDate(meeting.startAt, meeting.timeZone)} · ${formatMeetingTimeRange(meeting.startAt, meeting.endAt, meeting.timeZone)} (IST)`,
      meeting.objective ? `Objective: ${meeting.objective}` : null,
      `Organizer: ${meeting.organizer.fullName}`,
      `Invited: ${summary.totalInvitedParticipants} | Submitted: ${summary.employeesSubmittedCount} | Pending: ${summary.employeesNotSubmittedCount}`,
      `Submissions (${summary.totalSubmissions}): Agenda ${summary.countsByType.AGENDA}, Suggestions ${summary.countsByType.SUGGESTION}, Discussion Points ${summary.countsByType.DISCUSSION_POINT}`,
      '',
      ...report.submissions.map(
        (s, idx) =>
          `${idx + 1}. [${s.submissionType}] ${s.title} — ${s.employee.fullName} (${s.reviewStatus})${s.reviewRemarks ? ` | Remarks: ${s.reviewRemarks}` : ''}`,
      ),
    ]
      .filter(Boolean)
      .join('\n');

    await Share.share({
      title: `Meeting Summary — ${meeting.title}`,
      message: text,
    });
  };

  if (reportQuery.isLoading) {
    return (
      <View style={styles.container}>
        <AppHeader title="Meeting Report" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  if (reportQuery.error || !report) {
    const err = reportQuery.error;
    const isNotAvailable =
      !err || (err instanceof ApiClientError && err.status === 404);
    return (
      <View style={styles.container}>
        <AppHeader title="Meeting Report" onBack={() => navigation.goBack()} />
        {isNotAvailable ? (
          <EmptyState
            title="Report not available yet"
            description="Consolidated meeting reports become available once the meeting is published and submissions are recorded."
            icon={
              <FileText size={24} color={colors.accentPrimary} strokeWidth={1.75} />
            }
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        ) : (
          <ErrorState
            title="Couldn't load meeting report"
            message={
              err instanceof Error
                ? err.message
                : 'Please check your connection and try again.'
            }
            onRetry={reportQuery.refetch}
          />
        )}
      </View>
    );
  }

  const { meeting, summary, submissions } = report;
  const participationPct =
    summary.totalInvitedParticipants > 0
      ? Math.round(
          (summary.employeesSubmittedCount / summary.totalInvitedParticipants) * 100,
        )
      : 0;

  return (
    <View style={styles.container}>
      <AppHeader
        title="Consolidated Report"
        subtitle={meeting.title}
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxxl },
        ]}>
        {/* Report Actions */}
        <View style={styles.actionsRow}>
          <AppButton
            label={exporting ? 'Exporting CSV...' : 'Download CSV'}
            loading={exporting}
            leftIcon={<Download size={16} color={colors.surface} strokeWidth={2} />}
            onPress={handleDownloadCsv}
            style={styles.halfBtn}
          />
          <AppButton
            label="Copy / Share Summary"
            variant="secondary"
            leftIcon={<Copy size={16} color={colors.accentPrimary} strokeWidth={1.8} />}
            onPress={handleShareSummary}
            style={styles.halfBtn}
          />
        </View>

        {/* Meeting Summary */}
        <AppCard variant="surface" style={styles.card}>
          <View style={styles.headerRow}>
            <AppText variant="h2" style={styles.flexOne}>
              {meeting.title}
            </AppText>
            <MeetingStatusBadge status={meeting.status} />
          </View>
          <MeetingSubmissionStatusBadge status={meeting.submissionStatus} />
          {meeting.objective ? (
            <AppText variant="body" color="textPrimary">
              Objective: {meeting.objective}
            </AppText>
          ) : null}
          <AppText variant="caption" color="textSecondary">
            Schedule: {formatMeetingDate(meeting.startAt, meeting.timeZone)} ·{' '}
            {formatMeetingTimeRange(meeting.startAt, meeting.endAt, meeting.timeZone)} (IST)
          </AppText>
          {meeting.submissionOpensAt && meeting.submissionClosesAt ? (
            <AppText variant="caption" color="textSecondary">
              Submission Window: {formatMeetingDateTime(meeting.submissionOpensAt)} →{' '}
              {formatMeetingDateTime(meeting.submissionClosesAt)}
            </AppText>
          ) : null}
          <AppText variant="micro" color="textSecondary">
            Organizer: {meeting.organizer.fullName}
            {meeting.department ? ` · Department: ${meeting.department.name}` : ''}
          </AppText>
        </AppCard>

        {/* Participation Statistics */}
        <AppCard variant="surface" style={styles.card}>
          <AppText variant="title">Participation Statistics</AppText>
          <AppText variant="caption" color="accentPrimary">
            {summary.employeesSubmittedCount} of {summary.totalInvitedParticipants} invited
            employees submitted ({participationPct}%)
          </AppText>

          <View style={styles.statsGrid}>
            <View style={styles.statBox}>
              <AppText variant="h2" tabularNums>{summary.totalSubmissions}</AppText>
              <AppText variant="micro" color="textSecondary">Total Items</AppText>
            </View>
            <View style={styles.statBox}>
              <AppText variant="h2" color="accentPrimary" tabularNums>
                {summary.countsByType.AGENDA}
              </AppText>
              <AppText variant="micro" color="textSecondary">Agenda</AppText>
            </View>
            <View style={styles.statBox}>
              <AppText variant="h2" color="accentSage" tabularNums>
                {summary.countsByType.SUGGESTION}
              </AppText>
              <AppText variant="micro" color="textSecondary">Suggestions</AppText>
            </View>
            <View style={styles.statBox}>
              <AppText variant="h2" tabularNums>
                {summary.countsByType.DISCUSSION_POINT}
              </AppText>
              <AppText variant="micro" color="textSecondary">Discussion</AppText>
            </View>
          </View>

          {summary.notSubmittedEmployees.length > 0 ? (
            <View style={styles.pendingBox}>
              <AppText variant="micro" color="textSecondary">
                Did not submit ({summary.notSubmittedEmployees.length}):{' '}
                {summary.notSubmittedEmployees.map(e => e.fullName).join(', ')}
              </AppText>
            </View>
          ) : null}
        </AppCard>

        {/* Employee-Wise Details */}
        <AppCard variant="surface" style={styles.card}>
          <AppText variant="title">
            Employee-wise Submissions ({meta?.total ?? submissions.length})
          </AppText>

          <FilterChips
            options={TYPE_OPTIONS}
            selected={submissionType}
            onSelect={k => {
              setSubmissionType(k as TypeFilter);
              setPage(1);
            }}
          />
          <FilterChips
            options={REVIEW_OPTIONS}
            selected={reviewStatus}
            onSelect={k => {
              setReviewStatus(k as ReviewFilter);
              setPage(1);
            }}
          />
          <SearchInput
            value={search}
            onChangeText={t => {
              setSearch(t);
              setPage(1);
            }}
            placeholder="Search submissions in report"
          />

          {submissions.length === 0 ? (
            <EmptyState
              title="No matching submissions"
              description="No submissions match the selected filters for this meeting."
            />
          ) : (
            <View style={styles.list}>
              {submissions.map(sub => (
                <View key={sub.id} style={styles.rowCard}>
                  <View style={styles.headerRow}>
                    <SubmissionTypeBadge type={sub.submissionType} />
                    <SubmissionReviewStatusBadge status={sub.reviewStatus} />
                  </View>
                  <AppText variant="bodyMedium">{sub.title}</AppText>
                  <AppText variant="caption" color="textPrimary">
                    {sub.description}
                  </AppText>
                  <AppText variant="micro" color="textSecondary">
                    {sub.employee.fullName}
                    {sub.employee.departments.length > 0
                      ? ` · ${sub.employee.departments.map(d => d.name).join(', ')}`
                      : ''}{' '}
                    · {formatMeetingDateTime(sub.submittedAt)}
                  </AppText>
                  {sub.attachments.length > 0 ? (
                    <View style={styles.attachWrap}>
                      {sub.attachments.map((att, idx) => (
                        <LinkCard
                          key={`${sub.id}-rep-att-${idx}`}
                          link={{
                            id: `${sub.id}-rep-att-${idx}`,
                            url: att.url,
                            label: att.label ?? undefined,
                            domain: att.domain ?? 'link',
                          }}
                          allowLocalhostHttpInDev={__DEV__}
                        />
                      ))}
                    </View>
                  ) : null}
                  {sub.reviewRemarks ? (
                    <AppText variant="micro" color="accentPrimary">
                      Review Remarks: {sub.reviewRemarks}
                      {sub.reviewedBy ? ` — ${sub.reviewedBy.fullName}` : ''}
                    </AppText>
                  ) : null}
                </View>
              ))}
            </View>
          )}

          {meta && (page > 1 || meta.hasMore) ? (
            <View style={styles.pageRow}>
              <AppButton
                label="Previous"
                variant="secondary"
                disabled={page <= 1}
                onPress={() => setPage(p => Math.max(1, p - 1))}
                style={styles.halfBtn}
              />
              <AppButton
                label="Next"
                variant="secondary"
                disabled={!meta.hasMore}
                onPress={() => setPage(p => p + 1)}
                style={styles.halfBtn}
              />
            </View>
          ) : null}
        </AppCard>
      </ScrollView>

      <ErrorPopupModal
        visible={Boolean(exportError)}
        title="Export Failed"
        message={exportError ?? ''}
        onClose={() => setExportError(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.md, gap: spacing.md },
  actionsRow: { flexDirection: 'row', gap: spacing.sm },
  halfBtn: { flex: 1 },
  card: { gap: spacing.sm },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  flexOne: { flex: 1 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  statBox: {
    width: '48%',
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pendingBox: {
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
  },
  list: { gap: spacing.sm },
  rowCard: {
    padding: spacing.sm + 2,
    borderRadius: radius.md,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  attachWrap: { gap: 4, marginTop: 2 },
  pageRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
});
