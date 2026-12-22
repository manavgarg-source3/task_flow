import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  XCircle,
} from 'lucide-react-native';
import {
  AppCard,
  AppInput,
  AppText,
  ConfirmModal,
  EmptyState,
  FilterChips,
  LinkCard,
  LoadingState,
  SearchInput,
} from '../../../components';
import {
  useAdminMeetingReport,
  useAdminMeetingSubmissions,
  useReviewMeetingSubmissionMutation,
} from '../../../services/hooks';
import {
  MeetingSubmissionItem,
  MeetingSubmissionReviewStatus,
  MeetingSubmissionType,
} from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import { formatMeetingDateTime } from '../utils/meetingDateTime';
import {
  SubmissionReviewStatusBadge,
  SubmissionTypeBadge,
} from './MeetingStatusBadge';

interface Props {
  meetingId: string;
}

type SubmissionTab = 'ALL' | MeetingSubmissionType;
type ParticipationFilter = 'ALL' | 'SUBMITTED' | 'NOT_SUBMITTED';

const TYPE_TABS: Array<{ key: SubmissionTab; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'AGENDA', label: 'Agenda' },
  { key: 'SUGGESTION', label: 'Suggestions' },
  { key: 'DISCUSSION_POINT', label: 'Discussion Points' },
];

const PARTICIPATION_FILTERS: Array<{ key: ParticipationFilter; label: string }> = [
  { key: 'ALL', label: 'All Invited' },
  { key: 'SUBMITTED', label: 'Submitted' },
  { key: 'NOT_SUBMITTED', label: 'Not Submitted' },
];

export const AdminSubmissionReviewSection: React.FC<Props> = ({ meetingId }) => {
  const [typeFilter, setTypeFilter] = useState<SubmissionTab>('ALL');
  const [subSearch, setSubSearch] = useState('');
  const [partSearch, setPartSearch] = useState('');
  const [partFilter, setPartFilter] = useState<ParticipationFilter>('ALL');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');

  const [reviewTarget, setReviewTarget] = useState<{
    submission: MeetingSubmissionItem;
    nextStatus: MeetingSubmissionReviewStatus;
  } | null>(null);
  const [remarks, setRemarks] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);

  const reportQ = useAdminMeetingReport(meetingId, { page: 1, limit: 100 });
  const subsQ = useAdminMeetingSubmissions(meetingId, {
    submissionType: typeFilter,
    search: subSearch.trim() ? subSearch.trim() : undefined,
    page: 1,
    limit: 50,
  });
  const reviewMutation = useReviewMeetingSubmissionMutation(meetingId);

  const summary = reportQ.data?.report.summary;
  const totalInvited = summary?.totalInvitedParticipants ?? 0;
  const submittedCount = summary?.employeesSubmittedCount ?? 0;
  const participationPct =
    totalInvited > 0 ? Math.round((submittedCount / totalInvited) * 100) : 0;

  const participationRows = useMemo(() => {
    if (!summary) return [];
    const submittedRows = summary.submittedEmployees.map(emp => ({
      ...emp,
      status: 'SUBMITTED' as const,
      submissionsCount: (reportQ.data?.report.submissions ?? []).filter(
        s => s.employeeId === emp.employeeId,
      ).length,
    }));
    const missingRows = summary.notSubmittedEmployees.map(emp => ({
      ...emp,
      status: 'NOT_SUBMITTED' as const,
      submissionsCount: 0,
    }));
    return [...submittedRows, ...missingRows];
  }, [summary, reportQ.data?.report.submissions]);

  const departments = useMemo(() => {
    const names = new Set<string>();
    for (const row of participationRows) {
      for (const d of row.departments) {
        names.add(d.name);
      }
    }
    return ['ALL', ...Array.from(names).sort()];
  }, [participationRows]);

  const filteredParticipation = useMemo(() => {
    return participationRows.filter(row => {
      if (partFilter !== 'ALL' && row.status !== partFilter) return false;
      if (
        selectedDept !== 'ALL' &&
        !row.departments.some(d => d.name === selectedDept)
      ) {
        return false;
      }
      if (partSearch.trim()) {
        const q = partSearch.trim().toLowerCase();
        const deptStr = row.departments.map(d => d.name).join(' ').toLowerCase();
        if (
          !row.fullName.toLowerCase().includes(q) &&
          !deptStr.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [participationRows, partFilter, selectedDept, partSearch]);

  const handleConfirmReview = async () => {
    if (!reviewTarget) return;
    setReviewError(null);
    try {
      await reviewMutation.mutateAsync({
        submissionId: reviewTarget.submission.id,
        payload: {
          reviewStatus: reviewTarget.nextStatus,
          remarks: remarks.trim() ? remarks.trim() : null,
        },
      });
      setReviewTarget(null);
      setRemarks('');
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Unable to update review status.',
      );
    }
  };

  const submissions = subsQ.data?.submissions ?? [];

  return (
    <View style={styles.root}>
      {/* Overview Analytics */}
      <AppCard variant="surface" style={styles.card}>
        <AppText variant="title">Submission Overview</AppText>
        {reportQ.isLoading ? (
          <LoadingState rows={2} />
        ) : summary ? (
          <>
            <View style={styles.progressHeader}>
              <AppText variant="caption" color="textSecondary">
                Employee Participation ({submittedCount}/{totalInvited})
              </AppText>
              <AppText variant="caption" color="accentPrimary" tabularNums style={styles.boldText}>
                {participationPct}%
              </AppText>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${Math.min(100, Math.max(0, participationPct))}%` },
                ]}
              />
            </View>

            <View style={styles.kpiGrid}>
              <View style={styles.kpiCell}>
                <AppText variant="h2" tabularNums>{summary.totalInvitedParticipants}</AppText>
                <AppText variant="micro" color="textSecondary">Total Invited</AppText>
              </View>
              <View style={styles.kpiCell}>
                <AppText variant="h2" color="success" tabularNums>
                  {summary.employeesSubmittedCount}
                </AppText>
                <AppText variant="micro" color="textSecondary">Submitted</AppText>
              </View>
              <View style={styles.kpiCell}>
                <AppText variant="h2" color="error" tabularNums>
                  {summary.employeesNotSubmittedCount}
                </AppText>
                <AppText variant="micro" color="textSecondary">Not Submitted</AppText>
              </View>
              <View style={styles.kpiCell}>
                <AppText variant="h2" color="accentPrimary" tabularNums>
                  {summary.countsByType.AGENDA}
                </AppText>
                <AppText variant="micro" color="textSecondary">Agenda Items</AppText>
              </View>
              <View style={styles.kpiCell}>
                <AppText variant="h2" color="accentSage" tabularNums>
                  {summary.countsByType.SUGGESTION}
                </AppText>
                <AppText variant="micro" color="textSecondary">Suggestions</AppText>
              </View>
              <View style={styles.kpiCell}>
                <AppText variant="h2" tabularNums>
                  {summary.countsByType.DISCUSSION_POINT}
                </AppText>
                <AppText variant="micro" color="textSecondary">Discussion Pts</AppText>
              </View>
            </View>
          </>
        ) : null}
      </AppCard>

      {/* Employee Participation Table */}
      <AppCard variant="surface" style={styles.card}>
        <AppText variant="title">Employee Participation</AppText>
        <FilterChips
          options={PARTICIPATION_FILTERS}
          selected={partFilter}
          onSelect={key => setPartFilter(key as ParticipationFilter)}
        />
        {departments.length > 2 ? (
          <FilterChips
            options={departments.map(d => ({
              key: d,
              label: d === 'ALL' ? 'All Departments' : d,
            }))}
            selected={selectedDept}
            onSelect={setSelectedDept}
          />
        ) : null}
        <SearchInput
          value={partSearch}
          onChangeText={setPartSearch}
          placeholder="Filter participants by name or department"
        />

        {filteredParticipation.length === 0 ? (
          <AppText variant="caption" color="neutral">
            No participants match the current filters.
          </AppText>
        ) : (
          filteredParticipation.map(row => (
            <View key={row.employeeId} style={styles.participantRow}>
              <View style={styles.participantInfo}>
                <AppText variant="bodyMedium" numberOfLines={1}>
                  {row.fullName}
                </AppText>
                <AppText variant="micro" color="textSecondary" numberOfLines={1}>
                  {row.departments.map(d => d.name).join(', ') || 'No department'}
                </AppText>
              </View>
              <View style={styles.participantRight}>
                <AppText variant="micro" color="textSecondary" tabularNums>
                  {row.submissionsCount} {row.submissionsCount === 1 ? 'item' : 'items'}
                </AppText>
                <AppText
                  variant="micro"
                  color={row.status === 'SUBMITTED' ? 'success' : 'neutral'}>
                  {row.status === 'SUBMITTED' ? 'Submitted' : 'Pending'}
                </AppText>
              </View>
            </View>
          ))
        )}
      </AppCard>

      {/* Submission Review Queue */}
      <AppCard variant="surface" style={styles.card}>
        <View style={styles.reviewHeader}>
          <FileText size={16} color={colors.accentPrimary} strokeWidth={1.8} />
          <AppText variant="title">
            Submissions Review ({subsQ.data?.meta?.total ?? submissions.length})
          </AppText>
        </View>

        <FilterChips
          options={TYPE_TABS}
          selected={typeFilter}
          onSelect={key => setTypeFilter(key as SubmissionTab)}
        />
        <SearchInput
          value={subSearch}
          onChangeText={setSubSearch}
          placeholder="Search submissions by title, content, or employee"
        />

        {subsQ.isLoading ? (
          <LoadingState rows={2} />
        ) : submissions.length === 0 ? (
          <EmptyState
            title="No submissions yet"
            description="Employee agenda items, suggestions, and discussion points will appear here once submitted."
          />
        ) : (
          <View style={styles.subList}>
            {submissions.map(sub => (
              <View key={sub.id} style={styles.subCard}>
                <View style={styles.subTopRow}>
                  <SubmissionTypeBadge type={sub.submissionType} />
                  <SubmissionReviewStatusBadge status={sub.reviewStatus} />
                </View>

                <AppText variant="bodyMedium" style={styles.subTitle}>
                  {sub.title}
                </AppText>
                <AppText variant="caption" color="textPrimary">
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
                  By {sub.employee.fullName}
                  {sub.employee.departments.length > 0
                    ? ` (${sub.employee.departments.map(d => d.name).join(', ')})`
                    : ''}{' '}
                  · {formatMeetingDateTime(sub.submittedAt)}
                </AppText>

                {sub.reviewRemarks ? (
                  <View style={styles.remarksBox}>
                    <AppText variant="micro" color="textSecondary">
                      Admin Remarks: {sub.reviewRemarks}
                    </AppText>
                  </View>
                ) : null}

                {sub.reviewHistory && sub.reviewHistory.length > 0 ? (
                  <View style={styles.historyBox}>
                    <AppText variant="micro" color="textSecondary" style={styles.boldText}>
                      Review History
                    </AppText>
                    {sub.reviewHistory.map(h => (
                      <View key={h.id} style={styles.historyRow}>
                        <Clock size={11} color={colors.neutral} strokeWidth={1.75} />
                        <AppText variant="micro" color="textSecondary" style={styles.flexOne}>
                          {h.reviewedBy.fullName}: {h.previousStatus} → {h.newStatus}
                          {h.remarks ? ` ("${h.remarks}")` : ''} ·{' '}
                          {formatMeetingDateTime(h.createdAt)}
                        </AppText>
                      </View>
                    ))}
                  </View>
                ) : null}

                <View style={styles.reviewActionsRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setRemarks(sub.reviewRemarks ?? '');
                      setReviewTarget({ submission: sub, nextStatus: 'UNDER_REVIEW' });
                    }}
                    style={styles.reviewBtn}>
                    <Eye size={13} color={colors.statusBreakText} strokeWidth={1.8} />
                    <AppText variant="micro" style={styles.reviewBtnWarnText}>
                      Under Review
                    </AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setRemarks(sub.reviewRemarks ?? '');
                      setReviewTarget({ submission: sub, nextStatus: 'SHORTLISTED' });
                    }}
                    style={[styles.reviewBtn, styles.shortlistBtn]}>
                    <CheckCircle2 size={13} color={colors.success} strokeWidth={1.8} />
                    <AppText variant="micro" color="success" style={styles.boldText}>
                      Shortlist
                    </AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setRemarks(sub.reviewRemarks ?? '');
                      setReviewTarget({ submission: sub, nextStatus: 'NOT_SELECTED' });
                    }}
                    style={[styles.reviewBtn, styles.rejectBtn]}>
                    <XCircle size={13} color={colors.error} strokeWidth={1.8} />
                    <AppText variant="micro" color="error" style={styles.boldText}>
                      Not Selected
                    </AppText>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}
      </AppCard>

      <ConfirmModal
        visible={Boolean(reviewTarget)}
        title={
          reviewTarget?.nextStatus === 'SHORTLISTED'
            ? 'Shortlist Submission'
            : reviewTarget?.nextStatus === 'UNDER_REVIEW'
            ? 'Mark Under Review'
            : 'Mark Not Selected'
        }
        message={
          reviewTarget
            ? `Update review status for "${reviewTarget.submission.title}"? Original employee content remains preserved.`
            : ''
        }
        confirmLabel="Save Review"
        onConfirm={handleConfirmReview}
        onCancel={() => {
          setReviewTarget(null);
          setReviewError(null);
        }}>
        <AppInput
          label="Admin Remarks (Optional)"
          placeholder="Add context or decision notes"
          value={remarks}
          onChangeText={setRemarks}
          multiline
        />
        {reviewError ? (
          <AppText variant="micro" color="error">
            {reviewError}
          </AppText>
        ) : null}
      </ConfirmModal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { gap: spacing.md },
  card: { gap: spacing.sm },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressTrack: {
    height: 8,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.accentPrimary,
    borderRadius: radius.full,
  },
  boldText: { fontWeight: '600' },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  kpiCell: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 88,
    padding: spacing.xs + 2,
    borderRadius: radius.md,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.xs + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  participantInfo: {
    flex: 1,
    minWidth: 0,
  },
  participantRight: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  colStat: { width: 70, textAlign: 'right', fontWeight: '600' },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  subList: { gap: spacing.sm },
  subCard: {
    padding: spacing.sm + 2,
    borderRadius: radius.md,
    backgroundColor: colors.bgPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  subTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  subTitle: { color: colors.textPrimary },
  attachList: { gap: 4, marginTop: 2 },
  remarksBox: {
    padding: spacing.xs + 2,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  historyBox: {
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 3,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  flexOne: { flex: 1 },
  reviewActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 4,
  },
  reviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.statusBreakBg,
    borderWidth: 1,
    borderColor: colors.statusBreakBorder,
  },
  reviewBtnWarnText: { color: colors.statusBreakText, fontWeight: '600' },
  shortlistBtn: {
    backgroundColor: '#E7EFE8',
    borderColor: '#B8D0BC',
  },
  rejectBtn: {
    backgroundColor: '#F6E5E2',
    borderColor: '#E4BCB6',
  },
});
