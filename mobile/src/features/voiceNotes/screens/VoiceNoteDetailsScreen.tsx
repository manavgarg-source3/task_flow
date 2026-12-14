import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GestureResponderEvent,
  LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import {
  BookmarkPlus,
  Edit3,
  Link2,
  Link2Off,
  Lock,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
  Unlink,
  Users,
} from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
  ErrorPopupModal,
  ErrorState,
  LoadingState,
  StatusPill,
} from '../../../components';
import {
  useAddVoiceMarkerMutation,
  useDeleteVoiceMarkerMutation,
  useDeleteVoiceNoteMutation,
  useLinkVoiceNoteToTaskMutation,
  useUnlinkVoiceNoteFromTaskMutation,
  useUpdateVoiceMarkerMutation,
  useUpdateVoiceNoteTaskContextMutation,
  useUpdateVoiceNoteTaskSharingMutation,
  useUpdateVoiceNoteTitleMutation,
  useVoiceNoteDetails,
} from '../../../services/hooks';
import { getAccessToken } from '../../../services/tokenStorage';
import { getVoiceNotePlaybackUrl } from '../../../services/voiceNotesService';
import { colors, radius, spacing } from '../../../theme';
import {
  VoiceNoteMarkerItem,
  VoiceNoteTaskLinkItem,
} from '../../../types/domain';
import { LinkTaskModal } from '../components/LinkTaskModal';
import { ShareVoiceNoteModal } from '../components/ShareVoiceNoteModal';
import {
  buildAbsoluteVoiceUrl,
  formatDurationMs,
  getVoiceAudioEmitter,
  getVoiceAudioModule,
  VoicePlaybackProgressEvent,
} from '../engine/VoiceAudioEngine';

type VoiceNoteDetailsRouteParams = {
  VoiceNoteDetails: {
    voiceNoteId: string;
  };
};

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const VoiceNoteDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route =
    useRoute<RouteProp<VoiceNoteDetailsRouteParams, 'VoiceNoteDetails'>>();
  const { voiceNoteId } = route.params;

  const {
    data: note,
    isLoading,
    error,
    refetch,
  } = useVoiceNoteDetails(voiceNoteId);
  const renameNoteMutation = useUpdateVoiceNoteTitleMutation(voiceNoteId);
  const addMarkerMutation = useAddVoiceMarkerMutation(voiceNoteId);
  const updateMarkerMutation = useUpdateVoiceMarkerMutation(voiceNoteId);
  const deleteMarkerMutation = useDeleteVoiceMarkerMutation(voiceNoteId);
  const deleteNoteMutation = useDeleteVoiceNoteMutation(voiceNoteId);
  const linkTaskMutation = useLinkVoiceNoteToTaskMutation(voiceNoteId);
  const updateContextMutation = useUpdateVoiceNoteTaskContextMutation(voiceNoteId);
  const unlinkTaskMutation = useUnlinkVoiceNoteFromTaskMutation(voiceNoteId);
  const updateSharingMutation = useUpdateVoiceNoteTaskSharingMutation(voiceNoteId);

  const [isPrepared, setIsPrepared] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [totalDurationMs, setTotalDurationMs] = useState(0);
  const [seekBarWidth, setSeekBarWidth] = useState(1);

  const [newMarkerLabel, setNewMarkerLabel] = useState('');
  const [renameNoteOpen, setRenameNoteOpen] = useState(false);
  const [renameNoteInput, setRenameNoteInput] = useState('');
  const [editMarkerTarget, setEditMarkerTarget] =
    useState<VoiceNoteMarkerItem | null>(null);
  const [editMarkerLabel, setEditMarkerLabel] = useState('');
  const [deleteMarkerTarget, setDeleteMarkerTarget] =
    useState<VoiceNoteMarkerItem | null>(null);
  const [deleteNoteOpen, setDeleteNoteOpen] = useState(false);
  const [linkTaskOpen, setLinkTaskOpen] = useState(false);
  const [shareModalLink, setShareModalLink] =
    useState<VoiceNoteTaskLinkItem | null>(null);
  const [editContextLink, setEditContextLink] =
    useState<VoiceNoteTaskLinkItem | null>(null);
  const [editContextInput, setEditContextInput] = useState('');
  const [unlinkTarget, setUnlinkTarget] =
    useState<VoiceNoteTaskLinkItem | null>(null);
  const [errorPopup, setErrorPopup] = useState<string | null>(null);

  const isPreparedRef = useRef(isPrepared);
  isPreparedRef.current = isPrepared;

  useEffect(() => {
    if (note?.durationMs && totalDurationMs === 0) {
      setTotalDurationMs(note.durationMs);
    }
  }, [note?.durationMs, totalDurationMs]);

  // Cleanup native player on screen unmount
  useEffect(() => {
    return () => {
      try {
        getVoiceAudioModule().stopPlayer().catch(() => {});
      } catch {}
    };
  }, []);

  // Subscribe to playback progress / completion / errors
  useEffect(() => {
    let emitter: ReturnType<typeof getVoiceAudioEmitter> | null = null;
    try {
      emitter = getVoiceAudioEmitter();
    } catch {
      return;
    }

    const progressSub = emitter.addListener(
      'VoicePlaybackProgress',
      raw => {
        const evt = raw as VoicePlaybackProgressEvent;
        if (typeof evt.positionMs === 'number') {
          setPositionMs(evt.positionMs);
        }
        if (typeof evt.durationMs === 'number' && evt.durationMs > 0) {
          setTotalDurationMs(evt.durationMs);
        }
        if (typeof evt.isPlaying === 'boolean') {
          setIsPlaying(evt.isPlaying);
        }
      },
    );

    const completeSub = emitter.addListener(
      'VoicePlaybackCompleted',
      raw => {
        const evt = raw as VoicePlaybackProgressEvent;
        setIsPlaying(false);
        if (typeof evt.durationMs === 'number' && evt.durationMs > 0) {
          setPositionMs(evt.durationMs);
          setTotalDurationMs(evt.durationMs);
        }
      },
    );

    const errSub = emitter.addListener(
      'VoicePlaybackError',
      raw => {
        const evt = raw as { message?: string };
        setIsPlaying(false);
        setIsPrepared(false);
        setErrorPopup(evt.message || 'Audio playback interrupted.');
      },
    );

    return () => {
      progressSub.remove();
      completeSub.remove();
      errSub.remove();
    };
  }, []);

  const ensurePlayerPrepared = useCallback(async (): Promise<number> => {
    if (isPreparedRef.current) {
      return totalDurationMs;
    }
    setIsPreparing(true);
    try {
      const descriptor = await getVoiceNotePlaybackUrl(voiceNoteId);
      const streamUrl = buildAbsoluteVoiceUrl(descriptor.playbackUrl);
      const token = getAccessToken();
      const res = await getVoiceAudioModule().preparePlayer(streamUrl, token);
      const resolvedDuration =
        res.durationMs > 0 ? res.durationMs : descriptor.durationMs;
      setTotalDurationMs(resolvedDuration);
      setIsPrepared(true);
      return resolvedDuration;
    } finally {
      setIsPreparing(false);
    }
  }, [totalDurationMs, voiceNoteId]);

  const handleTogglePlayback = async () => {
    try {
      if (isPlaying) {
        await getVoiceAudioModule().pausePlayer();
        setIsPlaying(false);
        return;
      }
      await ensurePlayerPrepared();
      await getVoiceAudioModule().playPlayer();
      setIsPlaying(true);
    } catch (err) {
      setIsPrepared(false);
      setIsPlaying(false);
      setErrorPopup(
        err instanceof Error ? err.message : 'Unable to play voice note audio.',
      );
    }
  };

  const handleSeekToMs = async (targetMs: number) => {
    const bound = totalDurationMs > 0 ? totalDurationMs : note?.durationMs ?? 0;
    const clamped = Math.max(0, Math.min(Math.round(targetMs), bound));
    try {
      await ensurePlayerPrepared();
      const actual = await getVoiceAudioModule().seekPlayer(clamped);
      setPositionMs(actual);
    } catch (err) {
      setErrorPopup(
        err instanceof Error ? err.message : 'Unable to seek audio position.',
      );
    }
  };

  const handleSeekBarLayout = (e: LayoutChangeEvent) => {
    setSeekBarWidth(Math.max(1, e.nativeEvent.layout.width));
  };

  const handleSeekBarPress = (e: GestureResponderEvent) => {
    const ratio = Math.max(
      0,
      Math.min(1, e.nativeEvent.locationX / seekBarWidth),
    );
    const dur = totalDurationMs > 0 ? totalDurationMs : note?.durationMs ?? 0;
    handleSeekToMs(dur * ratio);
  };

  const handleAddMarker = async () => {
    const clean = newMarkerLabel.trim();
    if (!clean) {
      setErrorPopup('Please enter a label for this timestamp marker.');
      return;
    }
    const maxBound = note?.durationMs ?? totalDurationMs ?? 0;
    const targetPos = Math.max(0, Math.min(Math.round(positionMs), maxBound));
    try {
      await addMarkerMutation.mutateAsync({
        positionMs: targetPos,
        label: clean,
      });
      setNewMarkerLabel('');
    } catch (err) {
      setErrorPopup(
        err instanceof Error ? err.message : 'Unable to add timestamp marker.',
      );
    }
  };

  const handleConfirmRenameNote = async () => {
    const clean = renameNoteInput.trim();
    if (!clean) {
      setErrorPopup('Title cannot be empty.');
      return;
    }
    setRenameNoteOpen(false);
    try {
      await renameNoteMutation.mutateAsync(clean);
    } catch (err) {
      setErrorPopup(
        err instanceof Error ? err.message : 'Unable to rename voice note.',
      );
    }
  };

  const handleConfirmEditMarker = async () => {
    if (!editMarkerTarget) return;
    const clean = editMarkerLabel.trim();
    if (!clean) {
      setErrorPopup('Marker label cannot be empty.');
      return;
    }
    const targetId = editMarkerTarget.id;
    setEditMarkerTarget(null);
    try {
      await updateMarkerMutation.mutateAsync({
        markerId: targetId,
        label: clean,
      });
    } catch (err) {
      setErrorPopup(
        err instanceof Error ? err.message : 'Unable to rename marker.',
      );
    }
  };

  const handleConfirmDeleteMarker = async () => {
    if (!deleteMarkerTarget) return;
    const markerId = deleteMarkerTarget.id;
    setDeleteMarkerTarget(null);
    try {
      await deleteMarkerMutation.mutateAsync(markerId);
    } catch (err) {
      setErrorPopup(
        err instanceof Error ? err.message : 'Unable to delete marker.',
      );
    }
  };

  const handleConfirmDeleteNote = async () => {
    setDeleteNoteOpen(false);
    try {
      await getVoiceAudioModule().stopPlayer().catch(() => {});
      await deleteNoteMutation.mutateAsync();
      navigation.goBack();
    } catch (err) {
      setErrorPopup(
        err instanceof Error ? err.message : 'Unable to delete voice note.',
      );
    }
  };

  const orderedMarkers = useMemo(
    () =>
      [...(note?.markers ?? [])].sort((a, b) => a.positionMs - b.positionMs),
    [note?.markers],
  );

  const effectiveDuration =
    totalDurationMs > 0 ? totalDurationMs : note?.durationMs ?? 0;
  const progressPercent =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (positionMs / effectiveDuration) * 100))
      : 0;

  if (isLoading && !note) {
    return (
      <View style={styles.screen}>
        <AppHeader title="Voice Note" onBack={() => navigation.goBack()} />
        <LoadingState rows={3} style={styles.loadingWrap} />
      </View>
    );
  }

  if (error || !note) {
    return (
      <View style={styles.screen}>
        <AppHeader title="Voice Note" onBack={() => navigation.goBack()} />
        <ErrorState
          title="Voice Note Unavailable"
          message={
            error instanceof Error
              ? error.message
              : 'This voice note could not be found.'
          }
          onRetry={() => refetch()}
        />
      </View>
    );
  }

  const isOwner = note.isOwner !== false;
  const linkedTasks = note.linkedTasks ?? [];
  const recordedAt = new Date(note.recordingStartedAt);
  const recordedDisplay = Number.isNaN(recordedAt.getTime())
    ? note.recordingStartedAt
    : `${recordedAt.toLocaleDateString()} at ${recordedAt.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`;

  return (
    <View style={styles.screen}>
      <AppHeader
        title="Voice Note"
        subtitle={
          isOwner
            ? 'Private audio & timestamp markers'
            : `Shared by ${note.ownerName ?? 'Task Participant'}`
        }
        onBack={() => navigation.goBack()}
        rightAction={
          isOwner ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete voice note"
              onPress={() => setDeleteNoteOpen(true)}
              hitSlop={8}>
              <Trash2 size={20} color={colors.error} strokeWidth={1.75} />
            </Pressable>
          ) : undefined
        }
      />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        {/* Title & Metadata Card */}
        <AppCard style={styles.card}>
          <View style={styles.titleRow}>
            <AppText variant="h2" style={styles.flexOne}>
              {note.title}
            </AppText>
            {isOwner ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Rename voice note"
                onPress={() => {
                  setRenameNoteInput(note.title);
                  setRenameNoteOpen(true);
                }}
                hitSlop={8}>
                <Edit3 size={18} color={colors.accentPrimary} strokeWidth={1.75} />
              </Pressable>
            ) : null}
          </View>

          <AppText variant="caption" color="textSecondary">
            Recorded {recordedDisplay}
            {!isOwner && note.ownerName ? ` · By ${note.ownerName}` : ''}
          </AppText>

          <View style={styles.metaGrid}>
            <View style={styles.metaBadge}>
              <AppText variant="micro" color="textSecondary" tabularNums>
                Duration: {formatDurationMs(note.durationMs)}
              </AppText>
            </View>
            <View style={styles.metaBadge}>
              <AppText variant="micro" color="textSecondary" tabularNums>
                Size: {formatFileSize(note.fileSizeBytes)}
              </AppText>
            </View>
            <View style={styles.metaBadge}>
              {linkedTasks.length > 0 ? (
                <Link2 size={12} color={colors.accentPrimary} strokeWidth={1.75} />
              ) : (
                <Link2Off size={12} color={colors.textSecondary} strokeWidth={1.75} />
              )}
              <AppText variant="micro" color="textSecondary">
                {linkedTasks.length > 0
                  ? `${linkedTasks.length} ${linkedTasks.length === 1 ? 'Linked Task' : 'Linked Tasks'}`
                  : 'Not Linked'}
              </AppText>
            </View>
          </View>
        </AppCard>

        {/* Playback Card */}
        <AppCard style={styles.card}>
          <AppText variant="title" style={styles.sectionTitle}>
            Audio Playback
          </AppText>

          {note.uploadStatus !== 'UPLOADED' ? (
            <AppText variant="caption" color="statusBreakText">
              Audio file upload status is {note.uploadStatus}. Retry upload from My
              Voice Notes before streaming playback.
            </AppText>
          ) : (
            <>
              <View style={styles.timeRow}>
                <AppText variant="caption" color="textPrimary" tabularNums>
                  {formatDurationMs(positionMs)}
                </AppText>
                <AppText variant="caption" color="textSecondary" tabularNums>
                  {formatDurationMs(effectiveDuration)}
                </AppText>
              </View>

              <Pressable
                accessibilityRole="adjustable"
                accessibilityLabel="Audio seek bar"
                onLayout={handleSeekBarLayout}
                onPress={handleSeekBarPress}
                style={styles.seekTrack}>
                <View
                  style={[styles.seekFill, { width: `${progressPercent}%` }]}
                />
              </Pressable>

              <View style={styles.playerButtons}>
                <AppButton
                  label="-15s"
                  variant="secondary"
                  fullWidth={false}
                  onPress={() => handleSeekToMs(positionMs - 15000)}
                  leftIcon={
                    <RotateCcw
                      size={15}
                      color={colors.textPrimary}
                      strokeWidth={1.75}
                    />
                  }
                  style={styles.skipBtn}
                />
                <AppButton
                  label={isPlaying ? 'Pause' : isPreparing ? 'Loading...' : 'Play'}
                  loading={isPreparing}
                  fullWidth={false}
                  onPress={handleTogglePlayback}
                  leftIcon={
                    isPlaying ? (
                      <Pause size={16} color={colors.surface} strokeWidth={1.75} />
                    ) : (
                      <Play size={16} color={colors.surface} strokeWidth={1.75} />
                    )
                  }
                  style={styles.playBtn}
                />
                <AppButton
                  label="+15s"
                  variant="secondary"
                  fullWidth={false}
                  onPress={() => handleSeekToMs(positionMs + 15000)}
                  leftIcon={
                    <RotateCw
                      size={15}
                      color={colors.textPrimary}
                      strokeWidth={1.75}
                    />
                  }
                  style={styles.skipBtn}
                />
              </View>
            </>
          )}
        </AppCard>

        {/* Linked Tasks & Controlled Sharing Card */}
        <AppCard style={styles.card}>
          <View style={styles.linkedHeaderRow}>
            <AppText variant="title">
              Linked Tasks ({linkedTasks.length})
            </AppText>
            {isOwner ? (
              <AppButton
                label="Link to Task"
                variant="secondary"
                fullWidth={false}
                onPress={() => setLinkTaskOpen(true)}
                leftIcon={
                  <Link2 size={15} color={colors.textPrimary} strokeWidth={1.75} />
                }
                style={styles.linkBtn}
              />
            ) : null}
          </View>

          {linkedTasks.length === 0 ? (
            <AppText variant="caption" color="textSecondary">
              Not linked to any organization task. Your recording stays
              completely private to you.
            </AppText>
          ) : (
            <View style={styles.linkedList}>
              {linkedTasks.map(link => {
                const isShared = link.sharingStatus === 'SHARED';
                return (
                  <View key={link.id} style={styles.linkedItemCard}>
                    <View style={styles.linkedTopRow}>
                      <View style={styles.flexOne}>
                        <AppText variant="bodyMedium" numberOfLines={1}>
                          {link.taskTitle}
                        </AppText>
                        <AppText variant="micro" color="textSecondary">
                          Ref #{link.taskId.slice(0, 8)} · Linked{' '}
                          {new Date(link.linkedAt).toLocaleDateString()}
                        </AppText>
                      </View>
                      <StatusPill status={link.taskStatus} />
                    </View>

                    {link.contextNote ? (
                      <AppText variant="caption" color="textPrimary">
                        Context: {link.contextNote}
                      </AppText>
                    ) : null}

                    <View
                      style={[
                        styles.privacyBadge,
                        isShared ? styles.sharedBadge : styles.privateBadge,
                      ]}>
                      {isShared ? (
                        <Users
                          size={12}
                          color={colors.statusApprovedText}
                          strokeWidth={1.75}
                        />
                      ) : (
                        <Lock
                          size={12}
                          color={colors.textSecondary}
                          strokeWidth={1.75}
                        />
                      )}
                      <AppText
                        variant="micro"
                        style={{
                          color: isShared
                            ? colors.statusApprovedText
                            : colors.textSecondary,
                        }}>
                        {isShared
                          ? 'Shared with task participants'
                          : 'Private — Only you can access'}
                      </AppText>
                    </View>

                    {isOwner ? (
                      <View style={styles.linkedActionsRow}>
                        <AppButton
                          label="Change Privacy"
                          variant="secondary"
                          fullWidth={false}
                          onPress={() => setShareModalLink(link)}
                          style={styles.linkedActionBtn}
                        />
                        <AppButton
                          label="Edit Context"
                          variant="secondary"
                          fullWidth={false}
                          onPress={() => {
                            setEditContextLink(link);
                            setEditContextInput(link.contextNote ?? '');
                          }}
                          style={styles.linkedActionBtn}
                        />
                        <AppButton
                          label="Unlink"
                          variant="destructive"
                          fullWidth={false}
                          onPress={() => setUnlinkTarget(link)}
                          leftIcon={
                            <Unlink
                              size={14}
                              color={colors.statusRejectedText}
                              strokeWidth={1.75}
                            />
                          }
                          style={styles.linkedActionBtn}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </AppCard>

        {/* Timestamp Markers Card */}
        <AppCard style={styles.card}>
          <AppText variant="title" style={styles.sectionTitle}>
            Timestamp Markers ({orderedMarkers.length})
          </AppText>

          {isOwner ? (
            <View style={styles.addMarkerBox}>
              <AppInput
                value={newMarkerLabel}
                onChangeText={setNewMarkerLabel}
                placeholder="Add marker label (e.g., Action items)"
                containerStyle={styles.markerInput}
              />
              <AppButton
                label={`Add Marker at ${formatDurationMs(positionMs)}`}
                variant="secondary"
                loading={addMarkerMutation.isPending}
                onPress={handleAddMarker}
                leftIcon={
                  <BookmarkPlus
                    size={16}
                    color={colors.textPrimary}
                    strokeWidth={1.75}
                  />
                }
              />
            </View>
          ) : null}

          {orderedMarkers.length === 0 ? (
            <AppText variant="caption" color="textSecondary">
              No timestamp markers yet. Play the recording and add markers to
              bookmark key points.
            </AppText>
          ) : (
            <View style={styles.markerList}>
              {orderedMarkers.map(marker => (
                <View key={marker.id} style={styles.markerRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Jump to ${marker.label} at ${formatDurationMs(marker.positionMs)}`}
                    onPress={() => handleSeekToMs(marker.positionMs)}
                    style={styles.markerMainPress}>
                    <View style={styles.markerTimePill}>
                      <AppText variant="micro" color="accentPrimary" tabularNums>
                        {formatDurationMs(marker.positionMs)}
                      </AppText>
                    </View>
                    <AppText variant="body" style={styles.flexOne}>
                      {marker.label}
                    </AppText>
                  </Pressable>

                  {isOwner ? (
                    <View style={styles.markerIcons}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Rename marker ${marker.label}`}
                        onPress={() => {
                          setEditMarkerTarget(marker);
                          setEditMarkerLabel(marker.label);
                        }}
                        hitSlop={8}>
                        <Edit3
                          size={16}
                          color={colors.textSecondary}
                          strokeWidth={1.75}
                        />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Delete marker ${marker.label}`}
                        onPress={() => setDeleteMarkerTarget(marker)}
                        hitSlop={8}>
                        <Trash2
                          size={16}
                          color={colors.error}
                          strokeWidth={1.75}
                        />
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          )}
        </AppCard>
      </ScrollView>

      {/* Rename Voice Note Modal */}
      <ConfirmModal
        visible={renameNoteOpen}
        title="Rename Voice Note"
        confirmLabel="Save Title"
        onConfirm={handleConfirmRenameNote}
        onCancel={() => setRenameNoteOpen(false)}>
        <AppInput
          value={renameNoteInput}
          onChangeText={setRenameNoteInput}
          placeholder="Voice note title"
        />
      </ConfirmModal>

      {/* Rename Marker Modal */}
      <ConfirmModal
        visible={Boolean(editMarkerTarget)}
        title="Edit Timestamp Marker"
        confirmLabel="Save Label"
        onConfirm={handleConfirmEditMarker}
        onCancel={() => setEditMarkerTarget(null)}>
        <AppInput
          value={editMarkerLabel}
          onChangeText={setEditMarkerLabel}
          placeholder="Marker label"
        />
      </ConfirmModal>

      {/* Delete Marker Confirmation */}
      <ConfirmModal
        visible={Boolean(deleteMarkerTarget)}
        title="Delete Timestamp Marker?"
        message={`Remove marker "${deleteMarkerTarget?.label ?? ''}" at ${formatDurationMs(
          deleteMarkerTarget?.positionMs ?? 0,
        )}?`}
        confirmLabel="Delete Marker"
        destructive
        onConfirm={handleConfirmDeleteMarker}
        onCancel={() => setDeleteMarkerTarget(null)}
      />

      {/* Delete Voice Note Confirmation */}
      <ConfirmModal
        visible={deleteNoteOpen}
        title="Delete Voice Note?"
        message="This will remove the voice note and its stored private audio recording."
        confirmLabel="Delete Voice Note"
        destructive
        onConfirm={handleConfirmDeleteNote}
        onCancel={() => setDeleteNoteOpen(false)}
      />

      {/* Link to Task Modal */}
      <LinkTaskModal
        visible={linkTaskOpen}
        voiceNoteId={voiceNoteId}
        isSubmitting={linkTaskMutation.isPending}
        onClose={() => setLinkTaskOpen(false)}
        onConfirmLink={async ({ task, contextNote }) => {
          try {
            const createdLink = await linkTaskMutation.mutateAsync({
              taskId: task.id,
              contextNote,
            });
            setLinkTaskOpen(false);
            setShareModalLink(createdLink);
          } catch (err) {
            setErrorPopup(
              err instanceof Error
                ? err.message
                : 'Unable to link this voice note to the selected task.',
            );
          }
        }}
      />

      {/* Explicit Controlled Sharing Modal */}
      <ShareVoiceNoteModal
        visible={Boolean(shareModalLink)}
        taskTitle={shareModalLink?.taskTitle ?? ''}
        currentStatus={shareModalLink?.sharingStatus ?? 'PRIVATE'}
        isSubmitting={updateSharingMutation.isPending}
        onClose={() => setShareModalLink(null)}
        onConfirmChoice={async nextStatus => {
          if (!shareModalLink) return;
          try {
            await updateSharingMutation.mutateAsync({
              taskId: shareModalLink.taskId,
              sharingStatus: nextStatus,
            });
            setShareModalLink(null);
          } catch (err) {
            setErrorPopup(
              err instanceof Error
                ? err.message
                : 'Unable to update sharing privacy.',
            );
          }
        }}
      />

      {/* Edit Context Note Modal */}
      <ConfirmModal
        visible={Boolean(editContextLink)}
        title="Edit Task Context Note"
        confirmLabel="Save Context"
        onConfirm={async () => {
          if (!editContextLink) return;
          const targetTaskId = editContextLink.taskId;
          const clean = editContextInput.trim();
          setEditContextLink(null);
          try {
            await updateContextMutation.mutateAsync({
              taskId: targetTaskId,
              contextNote: clean.length > 0 ? clean : null,
            });
          } catch (err) {
            setErrorPopup(
              err instanceof Error
                ? err.message
                : 'Unable to update context note.',
            );
          }
        }}
        onCancel={() => setEditContextLink(null)}>
        <AppInput
          value={editContextInput}
          onChangeText={setEditContextInput}
          placeholder="Optional context note"
          maxLength={300}
        />
      </ConfirmModal>

      {/* Unlink Task Confirmation */}
      <ConfirmModal
        visible={Boolean(unlinkTarget)}
        title="Unlink Voice Note from Task?"
        message={`Remove link to "${unlinkTarget?.taskTitle ?? ''}"? Task participants will immediately lose any shared access, while your original recording stays safely preserved.`}
        confirmLabel="Unlink Task"
        destructive
        onConfirm={async () => {
          if (!unlinkTarget) return;
          const targetTaskId = unlinkTarget.taskId;
          setUnlinkTarget(null);
          try {
            await unlinkTaskMutation.mutateAsync(targetTaskId);
          } catch (err) {
            setErrorPopup(
              err instanceof Error
                ? err.message
                : 'Unable to unlink task right now.',
            );
          }
        }}
        onCancel={() => setUnlinkTarget(null)}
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
  content: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.huge,
  },
  card: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
  },
  sectionTitle: {
    marginBottom: spacing.xxs,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  seekTrack: {
    height: 12,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  seekFill: {
    height: '100%',
    backgroundColor: colors.accentPrimary,
    borderRadius: radius.full,
  },
  playerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  skipBtn: {
    flex: 1,
  },
  playBtn: {
    flex: 1.4,
  },
  addMarkerBox: {
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  markerInput: {
    marginBottom: 0,
  },
  markerList: {
    gap: spacing.xs,
  },
  markerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  markerMainPress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  markerTimePill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
  },
  markerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  flexOne: {
    flex: 1,
  },
  linkedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  linkBtn: {
    minHeight: 36,
    paddingHorizontal: spacing.sm,
  },
  linkedList: {
    gap: spacing.sm,
  },
  linkedItemCard: {
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  linkedTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  privacyBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  sharedBadge: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  privateBadge: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  linkedActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  linkedActionBtn: {
    minHeight: 34,
    paddingHorizontal: spacing.sm,
  },
});
