import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  Bookmark,
  Clock,
  Link2,
  Link2Off,
  Lock,
  Mic,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  ConfirmModal,
  EmptyState,
  ErrorPopupModal,
  ErrorState,
  FilterChips,
  LoadingState,
  SearchInput,
} from '../../../components';
import {
  useUploadVoiceDraftMutation,
  useVoiceNotes,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import {
  LocalVoiceDraft,
  VoiceNoteItem,
  VoiceNoteLinkFilter,
  VoiceNoteUploadStatus,
} from '../../../types/domain';
import {
  discardVoiceDraft,
  formatDurationMs,
  recoverInterruptedDrafts,
} from '../engine/VoiceAudioEngine';

type DateFilterKey = 'ALL' | 'TODAY' | '7D' | '30D';
type UploadStatusFilterKey = 'ALL' | 'UPLOADED' | 'FAILED' | 'PENDING_UPLOAD';

function toDateKey(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getDateRangeParams(filter: DateFilterKey): {
  fromDate?: string;
  toDate?: string;
} {
  if (filter === 'ALL') return {};
  const today = new Date();
  const toDate = toDateKey(today);
  const from = new Date(today);
  if (filter === '7D') {
    from.setDate(today.getDate() - 6);
  } else if (filter === '30D') {
    from.setDate(today.getDate() - 29);
  }
  return {
    fromDate: toDateKey(from),
    toDate,
  };
}

function renderUploadStatusBadge(status: VoiceNoteUploadStatus): {
  label: string;
  bg: string;
  border: string;
  text: string;
} {
  switch (status) {
    case 'UPLOADED':
      return {
        label: 'Saved',
        bg: colors.statusApprovedBg,
        border: colors.statusApprovedBorder,
        text: colors.statusApprovedText,
      };
    case 'UPLOADING':
      return {
        label: 'Uploading',
        bg: colors.statusInProgressBg,
        border: colors.statusInProgressBorder,
        text: colors.statusInProgressText,
      };
    case 'FAILED':
      return {
        label: 'Upload Failed',
        bg: colors.statusRejectedBg,
        border: colors.statusRejectedBorder,
        text: colors.statusRejectedText,
      };
    default:
      return {
        label: 'Local Only',
        bg: colors.statusBreakBg,
        border: colors.statusBreakBorder,
        text: colors.statusBreakText,
      };
  }
}

export const VoiceNotesLibraryScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const user = useAppSelector(state => state.auth.user);
  const uploadMutation = useUploadVoiceDraftMutation();

  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilterKey>('ALL');
  const [statusFilter, setStatusFilter] = useState<UploadStatusFilterKey>('ALL');
  const [linkFilter, setLinkFilter] = useState<VoiceNoteLinkFilter>('ALL');
  const [localDrafts, setLocalDrafts] = useState<LocalVoiceDraft[]>([]);
  const [retryingLocalId, setRetryingLocalId] = useState<string | null>(null);
  const [discardTarget, setDiscardTarget] = useState<LocalVoiceDraft | null>(
    null,
  );
  const [errorPopup, setErrorPopup] = useState<string | null>(null);

  const dateParams = useMemo(() => getDateRangeParams(dateFilter), [dateFilter]);

  const {
    data,
    isLoading,
    isRefetching,
    error,
    refetch,
  } = useVoiceNotes({
    search: search.trim() || undefined,
    fromDate: dateParams.fromDate,
    toDate: dateParams.toDate,
    uploadStatus: statusFilter,
    linkFilter,
    page: 1,
    limit: 50,
  });

  const refreshLocalDrafts = useCallback(async () => {
    const recovered = await recoverInterruptedDrafts(user?.id).catch(() => []);
    setLocalDrafts(recovered);
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      refreshLocalDrafts();
      refetch();
    }, [refreshLocalDrafts, refetch]),
  );

  useEffect(() => {
    refreshLocalDrafts();
  }, [refreshLocalDrafts]);

  const handleRetryDraft = async (draft: LocalVoiceDraft) => {
    setRetryingLocalId(draft.localId);
    try {
      await uploadMutation.mutateAsync(draft);
      await refreshLocalDrafts();
      refetch();
    } catch (err) {
      setErrorPopup(
        err instanceof Error
          ? err.message
          : 'Upload retry failed. Your local recording remains safe.',
      );
      await refreshLocalDrafts();
    } finally {
      setRetryingLocalId(null);
    }
  };

  const handleConfirmDiscard = async () => {
    if (!discardTarget) return;
    const target = discardTarget;
    setDiscardTarget(null);
    await discardVoiceDraft(target);
    await refreshLocalDrafts();
  };

  const notes = data?.voiceNotes ?? [];

  const renderServerItem = ({ item }: { item: VoiceNoteItem }) => {
    const badge = renderUploadStatusBadge(item.uploadStatus);
    const recordedAt = new Date(item.recordingStartedAt);
    const recordedLabel = Number.isNaN(recordedAt.getTime())
      ? item.recordingStartedAt
      : `${recordedAt.toLocaleDateString()} · ${recordedAt.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}`;

    return (
      <AppCard
        onPress={() =>
          navigation.navigate('VoiceNoteDetails', { voiceNoteId: item.id })
        }
        style={styles.noteCard}>
        <View style={styles.noteTopRow}>
          <AppText variant="bodyMedium" numberOfLines={1} style={styles.flexOne}>
            {item.title}
          </AppText>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor: badge.bg,
                borderColor: badge.border,
              },
            ]}>
            <AppText variant="micro" style={{ color: badge.text }}>
              {badge.label}
            </AppText>
          </View>
        </View>

        <AppText variant="caption" color="textSecondary">
          {recordedLabel}
        </AppText>

        <View style={styles.metaRow}>
          <View style={styles.metaChip}>
            <Clock size={13} color={colors.textSecondary} strokeWidth={1.75} />
            <AppText variant="micro" color="textSecondary" tabularNums>
              {formatDurationMs(item.durationMs)}
            </AppText>
          </View>

          <View style={styles.metaChip}>
            <Bookmark size={13} color={colors.accentPrimary} strokeWidth={1.75} />
            <AppText variant="micro" color="textSecondary" tabularNums>
              {item.markerCount} {item.markerCount === 1 ? 'marker' : 'markers'}
            </AppText>
          </View>

          <View style={styles.metaChip}>
            {(item.linkedTasks?.length ?? 0) > 0 ? (
              <>
                <Link2
                  size={13}
                  color={colors.accentPrimary}
                  strokeWidth={1.75}
                />
                <AppText variant="micro" color="accentPrimary">
                  {item.linkedTasks!.length}{' '}
                  {item.linkedTasks!.length === 1 ? 'task' : 'tasks'}
                </AppText>
              </>
            ) : (
              <>
                <Link2Off
                  size={13}
                  color={colors.textSecondary}
                  strokeWidth={1.75}
                />
                <AppText variant="micro" color="textSecondary">
                  Not Linked
                </AppText>
              </>
            )}
          </View>
        </View>

        {(item.linkedTasks?.length ?? 0) > 0 ? (
          <View style={styles.linkedChipsRow}>
            {item.linkedTasks!.map(link => {
              const isShared = link.sharingStatus === 'SHARED';
              return (
                <Pressable
                  key={link.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open task ${link.taskTitle}`}
                  onPress={() =>
                    navigation.navigate(
                      user?.role === 'ADMIN'
                        ? 'AdminTaskDetails'
                        : 'EmployeeTaskDetails',
                      { taskId: link.taskId },
                    )
                  }
                  style={styles.linkedTaskChip}>
                  {isShared ? (
                    <Users
                      size={11}
                      color={colors.statusApprovedText}
                      strokeWidth={1.75}
                    />
                  ) : (
                    <Lock
                      size={11}
                      color={colors.textSecondary}
                      strokeWidth={1.75}
                    />
                  )}
                  <AppText
                    variant="micro"
                    numberOfLines={1}
                    style={{
                      color: isShared
                        ? colors.statusApprovedText
                        : colors.textSecondary,
                    }}>
                    {link.taskTitle} · {isShared ? 'Shared' : 'Private'}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </AppCard>
    );
  };

  return (
    <View style={styles.screen}>
      <AppHeader
        title="My Voice Notes"
        subtitle="Private recordings & markers"
        onBack={() => navigation.goBack()}
        rightAction={
          <AppButton
            label="Record"
            fullWidth={false}
            onPress={() => navigation.navigate('VoiceRecorder')}
            leftIcon={<Mic size={15} color={colors.surface} strokeWidth={1.75} />}
            style={styles.headerRecordBtn}
          />
        }
      />

      <View style={styles.filtersBlock}>
        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search voice notes by title or marker..."
        />
        <FilterChips
          options={[
            { key: 'ALL', label: 'All Dates' },
            { key: 'TODAY', label: 'Today' },
            { key: '7D', label: 'Last 7 Days' },
            { key: '30D', label: 'Last 30 Days' },
          ]}
          selected={dateFilter}
          onSelect={setDateFilter}
        />
        <FilterChips
          options={[
            { key: 'ALL', label: 'All Status' },
            { key: 'UPLOADED', label: 'Saved' },
            { key: 'FAILED', label: 'Upload Failed' },
            { key: 'PENDING_UPLOAD', label: 'Local Only' },
          ]}
          selected={statusFilter}
          onSelect={setStatusFilter}
        />
        <FilterChips
          options={[
            { key: 'ALL', label: 'All' },
            { key: 'UNLINKED', label: 'Not Linked' },
            { key: 'LINKED', label: 'Linked' },
            { key: 'PRIVATE', label: 'Private' },
            { key: 'SHARED', label: 'Shared' },
          ]}
          selected={linkFilter}
          onSelect={setLinkFilter}
        />
      </View>

      {isLoading && notes.length === 0 ? (
        <LoadingState rows={4} style={styles.loadingWrap} />
      ) : error && notes.length === 0 ? (
        <ErrorState
          title="Could Not Load Voice Notes"
          message={
            error instanceof Error
              ? error.message
              : 'Unable to fetch your voice notes.'
          }
          onRetry={() => refetch()}
        />
      ) : (
        <FlatList
          data={notes}
          keyExtractor={item => item.id}
          renderItem={renderServerItem}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => {
                refreshLocalDrafts();
                refetch();
              }}
              tintColor={colors.accentPrimary}
            />
          }
          ListHeaderComponent={
            localDrafts.length > 0 ? (
              <View style={styles.draftsSection}>
                <AppText variant="title" style={styles.draftsHeading}>
                  Local Unsynced Recordings ({localDrafts.length})
                </AppText>
                {localDrafts.map(draft => (
                  <AppCard
                    key={draft.localId}
                    variant="sand"
                    style={styles.draftCard}>
                    <View style={styles.noteTopRow}>
                      <Pressable
                        style={styles.flexOne}
                        onPress={() =>
                          navigation.navigate('VoiceRecorder', {
                            localDraftId: draft.localId,
                          })
                        }>
                        <AppText variant="bodyMedium" numberOfLines={1}>
                          {draft.title}
                        </AppText>
                        <AppText variant="caption" color="textSecondary" tabularNums>
                          Duration: {formatDurationMs(draft.durationMs)} ·{' '}
                          {draft.status === 'UPLOAD_FAILED'
                            ? 'Upload Failed'
                            : 'Local Only'}
                        </AppText>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Discard local draft"
                        onPress={() => setDiscardTarget(draft)}
                        hitSlop={8}>
                        <Trash2
                          size={18}
                          color={colors.error}
                          strokeWidth={1.75}
                        />
                      </Pressable>
                    </View>
                    {draft.uploadError ? (
                      <AppText variant="caption" color="error">
                        {draft.uploadError}
                      </AppText>
                    ) : null}
                    <View style={styles.draftActions}>
                      <AppButton
                        label={
                          retryingLocalId === draft.localId
                            ? 'Uploading...'
                            : 'Retry Upload'
                        }
                        loading={retryingLocalId === draft.localId}
                        fullWidth={false}
                        onPress={() => handleRetryDraft(draft)}
                        leftIcon={
                          <RefreshCw
                            size={15}
                            color={colors.surface}
                            strokeWidth={1.75}
                          />
                        }
                        style={styles.draftActionBtn}
                      />
                      <AppButton
                        label="Open Draft"
                        variant="secondary"
                        fullWidth={false}
                        onPress={() =>
                          navigation.navigate('VoiceRecorder', {
                            localDraftId: draft.localId,
                          })
                        }
                        style={styles.draftActionBtn}
                      />
                    </View>
                  </AppCard>
                ))}
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            localDrafts.length === 0 ? (
              <EmptyState
                title={
                  search.trim() ||
                  dateFilter !== 'ALL' ||
                  statusFilter !== 'ALL'
                    ? 'No Matching Voice Notes'
                    : 'No Voice Notes Yet'
                }
                description={
                  search.trim() ||
                  dateFilter !== 'ALL' ||
                  statusFilter !== 'ALL'
                    ? 'Try clearing your search text or changing the date and status filters.'
                    : 'Record discussions privately, add timestamp markers, and revisit them anytime.'
                }
                actionLabel="Record Discussion"
                onAction={() => navigation.navigate('VoiceRecorder')}
              />
            ) : undefined
          }
        />
      )}

      <ConfirmModal
        visible={Boolean(discardTarget)}
        title="Delete Local Recording?"
        message={`Discard "${discardTarget?.title ?? 'recording'}" from device storage? This cannot be undone.`}
        confirmLabel="Delete Local File"
        destructive
        onConfirm={handleConfirmDiscard}
        onCancel={() => setDiscardTarget(null)}
      />

      <ErrorPopupModal
        visible={Boolean(errorPopup)}
        message={errorPopup ?? ''}
        onClose={() => setErrorPopup(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  loadingWrap: {
    padding: spacing.lg,
  },
  headerRecordBtn: {
    minHeight: 38,
    paddingHorizontal: spacing.sm,
  },
  filtersBlock: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    gap: spacing.xs,
  },
  listContent: {
    padding: spacing.lg,
    gap: spacing.sm,
    paddingBottom: spacing.huge,
  },
  draftsSection: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  draftsHeading: {
    marginBottom: spacing.xxs,
  },
  draftCard: {
    padding: spacing.md,
    gap: spacing.xs,
    borderColor: colors.statusBreakBorder,
  },
  draftActions: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  draftActionBtn: {
    flex: 1,
  },
  noteCard: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  noteTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  statusPill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xxs,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  flexOne: {
    flex: 1,
  },
  linkedChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  linkedTaskChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
