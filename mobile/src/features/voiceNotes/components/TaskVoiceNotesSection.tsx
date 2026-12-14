import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Bookmark,
  Clock,
  Lock,
  Pause,
  Play,
  Users,
} from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppText,
  ErrorPopupModal,
  LoadingState,
} from '../../../components';
import { useTaskVoiceNotes } from '../../../services/hooks';
import { getAccessToken } from '../../../services/tokenStorage';
import { getVoiceNotePlaybackUrl } from '../../../services/voiceNotesService';
import { colors, radius, spacing } from '../../../theme';
import {
  buildAbsoluteVoiceUrl,
  formatDurationMs,
  getVoiceAudioEmitter,
  getVoiceAudioModule,
} from '../engine/VoiceAudioEngine';

export interface TaskVoiceNotesSectionProps {
  taskId: string;
  onOpenVoiceNote: (voiceNoteId: string) => void;
}

export const TaskVoiceNotesSection: React.FC<TaskVoiceNotesSectionProps> = ({
  taskId,
  onOpenVoiceNote,
}) => {
  const { data: items = [], isLoading } = useTaskVoiceNotes(taskId);
  const [playingNoteId, setPlayingNoteId] = useState<string | null>(null);
  const [preparingNoteId, setPreparingNoteId] = useState<string | null>(null);
  const [errorPopup, setErrorPopup] = useState<string | null>(null);

  useEffect(() => {
    let emitter: ReturnType<typeof getVoiceAudioEmitter> | null = null;
    try {
      emitter = getVoiceAudioEmitter();
    } catch {
      return;
    }
    const completeSub = emitter.addListener('VoicePlaybackCompleted', () => {
      setPlayingNoteId(null);
    });
    const errorSub = emitter.addListener('VoicePlaybackError', () => {
      setPlayingNoteId(null);
    });
    return () => {
      completeSub.remove();
      errorSub.remove();
      try {
        getVoiceAudioModule().stopPlayer().catch(() => {});
      } catch {}
    };
  }, []);

  const handleTogglePlay = async (voiceNoteId: string) => {
    try {
      if (playingNoteId === voiceNoteId) {
        await getVoiceAudioModule().pausePlayer();
        setPlayingNoteId(null);
        return;
      }
      setPreparingNoteId(voiceNoteId);
      const desc = await getVoiceNotePlaybackUrl(voiceNoteId);
      const streamUrl = buildAbsoluteVoiceUrl(desc.playbackUrl);
      await getVoiceAudioModule().preparePlayer(streamUrl, getAccessToken());
      await getVoiceAudioModule().playPlayer();
      setPlayingNoteId(voiceNoteId);
    } catch (err) {
      setPlayingNoteId(null);
      setErrorPopup(
        err instanceof Error
          ? err.message
          : 'Unable to play this voice note right now.',
      );
    } finally {
      setPreparingNoteId(null);
    }
  };

  return (
    <View style={styles.section}>
      <AppText variant="h2" style={styles.sectionTitle}>
        Voice Notes ({items.length})
      </AppText>

      {isLoading ? (
        <LoadingState rows={2} />
      ) : items.length === 0 ? (
        <AppText variant="caption" color="textSecondary">
          No shared or personal voice notes linked to this task yet.
        </AppText>
      ) : (
        <View style={styles.list}>
          {items.map(item => {
            const { voiceNote } = item;
            const isShared = item.sharingStatus === 'SHARED';
            const isPlaying = playingNoteId === voiceNote.id;
            const isPreparing = preparingNoteId === voiceNote.id;
            const recordedDate = new Date(
              voiceNote.recordingStartedAt,
            ).toLocaleDateString();

            return (
              <AppCard key={item.linkId} variant="surface" style={styles.card}>
                <View style={styles.topRow}>
                  <AppText
                    variant="bodyMedium"
                    numberOfLines={1}
                    style={styles.flexOne}>
                    {voiceNote.title}
                  </AppText>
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
                </View>

                <AppText variant="caption" color="textSecondary">
                  By {voiceNote.ownerName} · {recordedDate}
                </AppText>

                {item.contextNote ? (
                  <AppText variant="caption" color="textPrimary">
                    Context: {item.contextNote}
                  </AppText>
                ) : null}

                <View style={styles.metaRow}>
                  <View style={styles.metaChip}>
                    <Clock
                      size={13}
                      color={colors.textSecondary}
                      strokeWidth={1.75}
                    />
                    <AppText variant="micro" color="textSecondary" tabularNums>
                      {formatDurationMs(voiceNote.durationMs)}
                    </AppText>
                  </View>
                  <View style={styles.metaChip}>
                    <Bookmark
                      size={13}
                      color={colors.accentPrimary}
                      strokeWidth={1.75}
                    />
                    <AppText variant="micro" color="textSecondary" tabularNums>
                      {voiceNote.markerCount}{' '}
                      {voiceNote.markerCount === 1 ? 'marker' : 'markers'}
                    </AppText>
                  </View>
                </View>

                <View style={styles.actionsRow}>
                  <AppButton
                    label={
                      isPlaying
                        ? 'Pause'
                        : isPreparing
                          ? 'Loading...'
                          : 'Play Audio'
                    }
                    loading={isPreparing}
                    disabled={voiceNote.uploadStatus !== 'UPLOADED'}
                    fullWidth={false}
                    onPress={() => handleTogglePlay(voiceNote.id)}
                    leftIcon={
                      isPlaying ? (
                        <Pause
                          size={15}
                          color={colors.surface}
                          strokeWidth={1.75}
                        />
                      ) : (
                        <Play
                          size={15}
                          color={colors.surface}
                          strokeWidth={1.75}
                        />
                      )
                    }
                    style={styles.actionBtn}
                  />
                  <AppButton
                    label="Markers & Details"
                    variant="secondary"
                    fullWidth={false}
                    onPress={() => onOpenVoiceNote(voiceNote.id)}
                    style={styles.actionBtn}
                  />
                </View>
              </AppCard>
            );
          })}
        </View>
      )}

      <ErrorPopupModal
        visible={Boolean(errorPopup)}
        message={errorPopup ?? ''}
        onClose={() => setErrorPopup(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    marginTop: spacing.xl,
  },
  sectionTitle: {
    marginBottom: spacing.sm,
  },
  list: {
    gap: spacing.sm,
  },
  card: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  privacyBadge: {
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
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  metaRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  actionBtn: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
});
