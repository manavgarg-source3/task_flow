import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  Calendar,
  FileBarChart2,
  Plus,
  Send,
  XCircle,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
  EmptyState,
  ErrorPopupModal,
  ErrorState,
  LoadingState,
  SearchInput,
} from '../../../components';
import {
  useAdminMeetings,
  useCancelMeetingMutation,
  usePublishMeetingMutation,
} from '../../../services/hooks';
import { MeetingItem } from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import {
  MeetingStatusBadge,
  MeetingSubmissionStatusBadge,
} from '../components/MeetingStatusBadge';
import {
  formatMeetingDate,
  formatMeetingDateTime,
  formatMeetingTimeRange,
} from '../utils/meetingDateTime';

type AdminMeetingTab =
  | 'ALL'
  | 'DRAFT'
  | 'UPCOMING'
  | 'OPEN'
  | 'CLOSED'
  | 'COMPLETED'
  | 'CANCELLED';

const TABS: Array<{ key: AdminMeetingTab; label: string }> = [
  { key: 'ALL', label: 'All Meetings' },
  { key: 'DRAFT', label: 'Drafts' },
  { key: 'UPCOMING', label: 'Upcoming' },
  { key: 'OPEN', label: 'Open for Discussion' },
  { key: 'CLOSED', label: 'Submissions Closed' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

export const AdminMeetingsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<AdminMeetingTab>('ALL');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(25);

  const [publishTarget, setPublishTarget] = useState<MeetingItem | null>(null);
  const [cancelTarget, setCancelTarget] = useState<MeetingItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  // Summary snapshot from backend (unfiltered org meetings)
  const overviewQuery = useAdminMeetings({ view: 'all', page: 1, limit: 100 });

  const listParams = useMemo(() => {
    const q = search.trim() ? search.trim() : undefined;
    switch (activeTab) {
      case 'DRAFT':
        return { view: 'all' as const, status: 'DRAFT' as const, search: q, page: 1, limit };
      case 'UPCOMING':
        return { view: 'upcoming' as const, status: 'SCHEDULED' as const, search: q, page: 1, limit };
      case 'OPEN':
        return {
          view: 'all' as const,
          status: 'SCHEDULED' as const,
          submissionStatus: 'OPEN' as const,
          search: q,
          page: 1,
          limit,
        };
      case 'CLOSED':
        return {
          view: 'all' as const,
          submissionStatus: 'CLOSED' as const,
          search: q,
          page: 1,
          limit,
        };
      case 'COMPLETED':
        return { view: 'all' as const, status: 'COMPLETED' as const, search: q, page: 1, limit };
      case 'CANCELLED':
        return { view: 'all' as const, status: 'CANCELLED' as const, search: q, page: 1, limit };
      default:
        return { view: 'all' as const, status: 'ALL' as const, search: q, page: 1, limit };
    }
  }, [activeTab, search, limit]);

  const listQuery = useAdminMeetings(listParams);
  const publishMutation = usePublishMeetingMutation(publishTarget?.id ?? '');
  const cancelMutation = useCancelMeetingMutation(cancelTarget?.id ?? '');

  const summaryMetrics = useMemo(() => {
    const all = overviewQuery.data?.meetings ?? [];
    const total = overviewQuery.data?.meta?.total ?? all.length;
    const nowMs = Date.now();
    return {
      total,
      drafts: all.filter(m => m.status === 'DRAFT').length,
      upcoming: all.filter(
        m => m.status === 'SCHEDULED' && new Date(m.endAt).getTime() >= nowMs,
      ).length,
      openForDiscussion: all.filter(
        m => m.status === 'SCHEDULED' && m.submissionStatus === 'OPEN',
      ).length,
      closedWindows: all.filter(
        m => m.submissionStatus === 'CLOSED' && m.status !== 'CANCELLED',
      ).length,
      completed: all.filter(m => m.status === 'COMPLETED').length,
      cancelled: all.filter(m => m.status === 'CANCELLED').length,
      awaitingReview: all.filter(
        m =>
          m.status === 'SCHEDULED' &&
          m.submissionStatus === 'CLOSED' &&
          (m.submissionCount ?? 0) > 0,
      ).length,
    };
  }, [overviewQuery.data]);

  const meetings = listQuery.data?.meetings ?? [];
  const meta = listQuery.data?.meta;

  const handleConfirmPublish = async () => {
    if (!publishTarget) return;
    setActionError(null);
    try {
      await publishMutation.mutateAsync(publishTarget.id);
      setPublishTarget(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to publish draft meeting.',
      );
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setActionError(null);
    try {
      await cancelMutation.mutateAsync(cancelReason.trim() || null);
      setCancelTarget(null);
      setCancelReason('');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to cancel meeting.',
      );
    }
  };

  const renderHeader = () => (
    <View style={styles.headerContent}>
      {/* Summary Cards Grid */}
      <View style={styles.metricsGrid}>
        <AppCard variant="surface" onPress={() => setActiveTab('ALL')} style={styles.metricCard}>
          <AppText variant="micro" color="textSecondary">Total Meetings</AppText>
          <AppText variant="h1" tabularNums>{summaryMetrics.total}</AppText>
          <AppText variant="micro" color="neutral">
            {summaryMetrics.drafts} draft{summaryMetrics.drafts === 1 ? '' : 's'}
          </AppText>
        </AppCard>

        <AppCard variant="surface" onPress={() => setActiveTab('UPCOMING')} style={styles.metricCard}>
          <AppText variant="micro" color="accentPrimary">Upcoming</AppText>
          <AppText variant="h1" color="accentPrimary" tabularNums>
            {summaryMetrics.upcoming}
          </AppText>
          <AppText variant="micro" color="neutral">Scheduled</AppText>
        </AppCard>

        <AppCard variant="surface" onPress={() => setActiveTab('OPEN')} style={styles.metricCard}>
          <AppText variant="micro" color="success">Open for Discussion</AppText>
          <AppText variant="h1" color="success" tabularNums>
            {summaryMetrics.openForDiscussion}
          </AppText>
          <AppText variant="micro" color="neutral">Accepting agendas</AppText>
        </AppCard>

        <AppCard variant="surface" onPress={() => setActiveTab('CLOSED')} style={styles.metricCard}>
          <AppText variant="micro" color="textSecondary">Windows Closed</AppText>
          <AppText variant="h1" tabularNums>{summaryMetrics.closedWindows}</AppText>
          <AppText variant="micro" color="accentPrimary">
            {summaryMetrics.awaitingReview} with submissions
          </AppText>
        </AppCard>

        <AppCard variant="sand" onPress={() => setActiveTab('COMPLETED')} style={styles.metricCard}>
          <AppText variant="micro" color="accentSage">Completed</AppText>
          <AppText variant="h2" color="accentSage" tabularNums>
            {summaryMetrics.completed}
          </AppText>
        </AppCard>

        <AppCard variant="sand" onPress={() => setActiveTab('CANCELLED')} style={styles.metricCard}>
          <AppText variant="micro" color="error">Cancelled</AppText>
          <AppText variant="h2" color="error" tabularNums>
            {summaryMetrics.cancelled}
          </AppText>
        </AppCard>
      </View>

      {/* Filter Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsRow}>
        {TABS.map(tab => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="button"
              onPress={() => setActiveTab(tab.key)}
              style={[styles.tabPill, active && styles.tabPillActive]}>
              <AppText
                variant="caption"
                style={active ? styles.tabTextActive : styles.tabText}>
                {tab.label}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      <SearchInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search by meeting title, objective, or location"
      />

      <View style={styles.listHeaderRow}>
        <AppText variant="title">
          {TABS.find(t => t.key === activeTab)?.label ?? 'Meetings'}
        </AppText>
        <AppText variant="caption" color="textSecondary" tabularNums>
          {meta?.total ?? meetings.length}
        </AppText>
      </View>
    </View>
  );

  const renderMeetingCard = ({ item }: { item: MeetingItem }) => {
    const submissionCount = item.submissionCount ?? 0;
    const canEdit = item.status === 'DRAFT' || item.status === 'SCHEDULED';
    const canCancel = item.status === 'DRAFT' || item.status === 'SCHEDULED';
    const showReport =
      item.status !== 'DRAFT' &&
      (Boolean(item.submissionClosesAt) || submissionCount > 0);

    return (
      <AppCard
        variant="surface"
        onPress={() => navigation.navigate('MeetingDetails', { meetingId: item.id })}
        style={styles.meetingCard}>
        <View style={styles.cardTop}>
          <AppText variant="title" style={styles.cardTitle} numberOfLines={2}>
            {item.title}
          </AppText>
          <MeetingStatusBadge status={item.status} isInProgress={item.isInProgress} />
        </View>

        <View style={styles.badgesRow}>
          {item.submissionClosesAt || item.submissionStatus !== 'NOT_OPEN' ? (
            <MeetingSubmissionStatusBadge status={item.submissionStatus} />
          ) : null}
          {item.department ? (
            <View style={styles.deptChip}>
              <AppText variant="micro" color="textSecondary">
                {item.department.name}
              </AppText>
            </View>
          ) : null}
        </View>

        <View style={styles.metaGrid}>
          <AppText variant="caption" color="textPrimary">
            {formatMeetingDate(item.startAt, item.timeZone)} ·{' '}
            {formatMeetingTimeRange(item.startAt, item.endAt, item.timeZone)} (IST)
          </AppText>
          <AppText variant="micro" color="textSecondary">
            Organizer: {item.createdBy.fullName} · {item.participantCount} participant
            {item.participantCount === 1 ? '' : 's'}
          </AppText>
          {item.submissionClosesAt ? (
            <AppText variant="micro" color="accentPrimary">
              Submission deadline: {formatMeetingDateTime(item.submissionClosesAt, item.timeZone)} ·{' '}
              {submissionCount} submission{submissionCount === 1 ? '' : 's'}
            </AppText>
          ) : null}
        </View>

        <View style={styles.actionsRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('MeetingDetails', { meetingId: item.id })}
            style={styles.actionChip}>
            <AppText variant="micro" color="textPrimary" style={styles.actionText}>
              View Details
            </AppText>
          </Pressable>

          {canEdit ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.navigate('EditMeeting', { meetingId: item.id })}
              style={styles.actionChip}>
              <AppText variant="micro" color="textPrimary" style={styles.actionText}>
                Edit
              </AppText>
            </Pressable>
          ) : null}

          {item.status === 'DRAFT' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setPublishTarget(item)}
              style={[styles.actionChip, styles.publishChip]}>
              <Send size={12} color={colors.surface} strokeWidth={2} />
              <AppText variant="micro" style={styles.publishChipText}>
                Publish Draft
              </AppText>
            </Pressable>
          ) : null}

          {showReport ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.navigate('MeetingReport', { meetingId: item.id })}
              style={[styles.actionChip, styles.reportChip]}>
              <FileBarChart2 size={12} color={colors.accentPrimary} strokeWidth={2} />
              <AppText variant="micro" color="accentPrimary" style={styles.actionText}>
                View Report
              </AppText>
            </Pressable>
          ) : null}

          {canCancel ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setCancelTarget(item)}
              style={styles.actionChip}>
              <XCircle size={12} color={colors.error} strokeWidth={1.8} />
              <AppText variant="micro" color="error" style={styles.actionText}>
                Cancel
              </AppText>
            </Pressable>
          ) : null}
        </View>
      </AppCard>
    );
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title="Meetings Hub"
        subtitle="Manage drafts, schedules & agenda windows"
        onBack={() => navigation.goBack()}
        rightAction={
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Meeting Calendar"
              onPress={() => navigation.navigate('MeetingCalendar')}
              style={styles.iconBtn}>
              <Calendar size={18} color={colors.textPrimary} strokeWidth={1.8} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Create Meeting"
              onPress={() => navigation.navigate('ScheduleMeeting')}
              style={styles.addBtn}>
              <Plus size={18} color={colors.surface} strokeWidth={2.2} />
            </Pressable>
          </View>
        }
      />

      {listQuery.isLoading ? (
        <View style={styles.statePad}>
          {renderHeader()}
          <LoadingState rows={3} />
        </View>
      ) : listQuery.error ? (
        <View style={styles.statePad}>
          <ErrorState
            message={
              listQuery.error instanceof Error
                ? listQuery.error.message
                : 'Unable to load meetings.'
            }
            onRetry={() => {
              overviewQuery.refetch();
              listQuery.refetch();
            }}
          />
        </View>
      ) : (
        <FlatList
          data={meetings}
          keyExtractor={item => item.id}
          ListHeaderComponent={renderHeader}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: insets.bottom + spacing.xxxl },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={listQuery.isFetching || overviewQuery.isFetching}
              onRefresh={() => {
                overviewQuery.refetch();
                listQuery.refetch();
              }}
              tintColor={colors.accentPrimary}
            />
          }
          renderItem={renderMeetingCard}
          ListFooterComponent={
            meta?.hasMore ? (
              <AppButton
                label="Load More Meetings"
                variant="secondary"
                onPress={() => setLimit(prev => prev + 25)}
                style={styles.loadMoreBtn}
              />
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <EmptyState
                title={
                  search.trim()
                    ? 'No matching meetings'
                    : activeTab === 'DRAFT'
                    ? 'No draft meetings'
                    : 'No meetings found'
                }
                description={
                  search.trim()
                    ? 'Try adjusting your search or filter tab.'
                    : 'Create a meeting draft or publish a scheduled meeting to begin collecting agendas.'
                }
              />
              <AppButton
                label="Create Meeting"
                onPress={() => navigation.navigate('ScheduleMeeting')}
                style={styles.emptyCta}
              />
            </View>
          }
        />
      )}

      <ConfirmModal
        visible={Boolean(publishTarget)}
        title="Publish Meeting"
        message={
          publishTarget
            ? `Publish "${publishTarget.title}"? All ${publishTarget.participantCount} invited participant(s) will immediately receive in-app notifications and email invitations.`
            : ''
        }
        confirmLabel="Publish Meeting"
        onConfirm={handleConfirmPublish}
        onCancel={() => setPublishTarget(null)}
      />

      <ConfirmModal
        visible={Boolean(cancelTarget)}
        title="Cancel Meeting"
        message={
          cancelTarget
            ? `Cancel "${cancelTarget.title}"? Submission windows will close and invited participants will be notified while existing submissions remain preserved.`
            : ''
        }
        confirmLabel="Cancel Meeting"
        destructive
        onConfirm={handleConfirmCancel}
        onCancel={() => {
          setCancelTarget(null);
          setCancelReason('');
        }}>
        <AppInput
          label="Cancellation Reason (Optional)"
          placeholder="e.g., Rescheduling to next week"
          value={cancelReason}
          onChangeText={setCancelReason}
        />
      </ConfirmModal>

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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  addBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: { padding: spacing.md },
  statePad: { padding: spacing.md },
  headerContent: { gap: spacing.sm, marginBottom: spacing.sm },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metricCard: {
    width: '48%',
    padding: spacing.sm + 2,
    gap: 2,
  },
  tabsRow: { gap: spacing.xs, paddingVertical: 2 },
  tabPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabPillActive: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  tabText: { color: colors.textSecondary, fontWeight: '500' },
  tabTextActive: { color: colors.surface, fontWeight: '600' },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  meetingCard: { marginBottom: spacing.sm, gap: spacing.xs },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitle: { flex: 1, color: colors.textPrimary },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  deptChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
  },
  metaGrid: { gap: 3, marginTop: 2 },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionText: { fontWeight: '600' },
  publishChip: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  publishChipText: { color: colors.surface, fontWeight: '600' },
  reportChip: {
    backgroundColor: colors.accentSoft,
    borderColor: '#DEC4B5',
  },
  loadMoreBtn: { marginTop: spacing.sm },
  emptyWrap: { marginTop: spacing.md },
  emptyCta: { marginTop: spacing.md },
});
