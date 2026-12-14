import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
} from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
  ErrorPopupModal,
} from '../../../components';
import { useUploadVoiceDraftMutation } from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';
import {
  LocalVoiceDraft,
  VoiceRecorderLifecycleState,
} from '../../../types/domain';
import {
  createClientRequestId,
  discardVoiceDraft,
  formatDurationMs,
  getVoiceAudioEmitter,
  getVoiceAudioModule,
  loadVoiceDrafts,
  MicPermissionResult,
  requestMicrophonePermissionExplicit,
  upsertVoiceDraft,
  VoiceRecorderInterruptedEvent,
  VoiceRecorderProgressEvent,
} from '../engine/VoiceAudioEngine';

type VoiceRecorderRouteParams = {
  VoiceRecorder?: {
    localDraftId?: string;
  };
};

const LEVEL_BAR_MULTIPLIERS = [0.35, 0.55, 0.8, 1.0, 0.72, 0.9, 0.6, 0.4];

export const VoiceRecorderScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route =
    useRoute<RouteProp<VoiceRecorderRouteParams, 'VoiceRecorder'>>();
  const user = useAppSelector(state => state.auth.user);
  const uploadMutation = useUploadVoiceDraftMutation();

  const [lifecycleState, setLifecycleState] =
    useState<VoiceRecorderLifecycleState>('IDLE');
  const [title, setTitle] = useState(
    () => `Discussion ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
  );
  const [consentChecked, setConsentChecked] = useState(false);
  const [permissionState, setPermissionState] =
    useState<MicPermissionResult>('GRANTED');
  const [durationMs, setDurationMs] = useState(0);
  const [amplitude, setAmplitude] = useState(0);
  const [markerLabel, setMarkerLabel] = useState('');
  const [draft, setDraft] = useState<LocalVoiceDraft | null>(null);
  const [interruptionNotice, setInterruptionNotice] = useState<string | null>(
    null,
  );
  const [errorPopup, setErrorPopup] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [savedVoiceNoteId, setSavedVoiceNoteId] = useState<string | null>(null);

  const draftRef = useRef<LocalVoiceDraft | null>(null);
  draftRef.current = draft;

  const lifecycleRef = useRef<VoiceRecorderLifecycleState>(lifecycleState);
  lifecycleRef.current = lifecycleState;

  // Load an existing local draft if user navigated from Library recovery banner
  useEffect(() => {
    const localDraftId = route.params?.localDraftId;
    if (!localDraftId) return;
    let active = true;
    loadVoiceDrafts(user?.id)
      .then(list => {
        if (!active) return;
        const found = list.find(d => d.localId === localDraftId);
        if (found) {
          setDraft(found);
          setTitle(found.title);
          setDurationMs(found.durationMs);
          setLifecycleState(
            found.status === 'UPLOAD_FAILED' ? 'UPLOAD_FAILED' : 'SAVED',
          );
          if (found.uploadError) {
            setInterruptionNotice(found.uploadError);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [route.params?.localDraftId, user?.id]);

  // Subscribe to native recorder progress & interruption events
  useEffect(() => {
    let emitter: ReturnType<typeof getVoiceAudioEmitter> | null = null;
    try {
      emitter = getVoiceAudioEmitter();
    } catch {
      return;
    }

    const progressSub = emitter.addListener(
      'VoiceRecorderProgress',
      raw => {
        const evt = raw as VoiceRecorderProgressEvent;
        if (typeof evt.durationMs === 'number') {
          setDurationMs(evt.durationMs);
        }
        if (typeof evt.amplitude === 'number') {
          setAmplitude(evt.amplitude);
        }
        if (draftRef.current) {
          const updated: LocalVoiceDraft = {
            ...draftRef.current,
            durationMs: evt.durationMs ?? draftRef.current.durationMs,
            status: evt.isPaused ? 'PAUSED' : 'RECORDING',
            updatedAt: new Date().toISOString(),
          };
          draftRef.current = updated;
          setDraft(updated);
        }
      },
    );

    const interruptSub = emitter.addListener(
      'VoiceRecorderInterrupted',
      raw => {
        const evt = raw as VoiceRecorderInterruptedEvent;
        setLifecycleState('PAUSED');
        setAmplitude(0);
        if (typeof evt.durationMs === 'number') {
          setDurationMs(evt.durationMs);
        }
        setInterruptionNotice(
          `${evt.reason}. Your recording up to ${formatDurationMs(
            evt.durationMs ?? 0,
          )} has been preserved safely.`,
        );
        if (draftRef.current) {
          const updated: LocalVoiceDraft = {
            ...draftRef.current,
            durationMs: evt.durationMs ?? draftRef.current.durationMs,
            status: 'PAUSED',
            updatedAt: new Date().toISOString(),
          };
          setDraft(updated);
          upsertVoiceDraft(updated).catch(() => {});
        }
      },
    );

    return () => {
      progressSub.remove();
      interruptSub.remove();
    };
  }, []);

  const handleStartRecording = async () => {
    if (!consentChecked) {
      setErrorPopup(
        'Please confirm that you have informed discussion participants and obtained required consent before recording.',
      );
      return;
    }

    const perm = await requestMicrophonePermissionExplicit();
    setPermissionState(perm);
    if (perm !== 'GRANTED') {
      return;
    }

    setInterruptionNotice(null);
    setSavedVoiceNoteId(null);

    try {
      const native = getVoiceAudioModule();
      const localId = `rec_${Date.now()}`;
      const startedAt = new Date().toISOString();
      const started = await native.startRecording(localId);

      const initialDraft: LocalVoiceDraft = {
        localId,
        ownerId: user?.id ?? null,
        clientRequestId: createClientRequestId(),
        title: title.trim() || 'Discussion Recording',
        filePath: started.filePath,
        mimeType: started.mimeType || 'audio/mp4',
        durationMs: 0,
        recordingStartedAt: startedAt,
        status: 'RECORDING',
        markers: [],
        updatedAt: startedAt,
      };
      await upsertVoiceDraft(initialDraft);
      setDraft(initialDraft);
      setDurationMs(0);
      setLifecycleState('RECORDING');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to start audio recording';
      if (msg.toLowerCase().includes('permission')) {
        setPermissionState('DENIED');
      } else {
        setErrorPopup(msg);
      }
    }
  };

  const handlePauseRecording = async () => {
    try {
      const ms = await getVoiceAudioModule().pauseRecording();
      setDurationMs(ms);
      setAmplitude(0);
      setLifecycleState('PAUSED');
      if (draftRef.current) {
        const updated: LocalVoiceDraft = {
          ...draftRef.current,
          durationMs: ms,
          status: 'PAUSED',
          updatedAt: new Date().toISOString(),
        };
        setDraft(updated);
        await upsertVoiceDraft(updated);
      }
    } catch (err) {
      setErrorPopup(
        err instanceof Error ? err.message : 'Failed to pause recording',
      );
    }
  };

  const handleResumeRecording = async () => {
    try {
      const ms = await getVoiceAudioModule().resumeRecording();
      setDurationMs(ms);
      setInterruptionNotice(null);
      setLifecycleState('RECORDING');
      if (draftRef.current) {
        const updated: LocalVoiceDraft = {
          ...draftRef.current,
          durationMs: ms,
          status: 'RECORDING',
          updatedAt: new Date().toISOString(),
        };
        setDraft(updated);
        await upsertVoiceDraft(updated);
      }
    } catch (err) {
      setErrorPopup(
        err instanceof Error ? err.message : 'Failed to resume recording',
      );
    }
  };

  const handleAddLiveMarker = async () => {
    const clean = markerLabel.trim();
    if (!clean) {
      setErrorPopup('Enter a short label before adding a timestamp marker.');
      return;
    }
    if (!draftRef.current) return;

    const currentPos = Math.max(0, Math.round(durationMs));
    const nextMarker = {
      localMarkerId: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      positionMs: currentPos,
      label: clean,
      createdAt: new Date().toISOString(),
    };
    const updated: LocalVoiceDraft = {
      ...draftRef.current,
      markers: [...draftRef.current.markers, nextMarker].sort(
        (a, b) => a.positionMs - b.positionMs,
      ),
      updatedAt: new Date().toISOString(),
    };
    setDraft(updated);
    setMarkerLabel('');
    await upsertVoiceDraft(updated).catch(() => {});
  };

  const handleUploadDraft = async (targetDraft: LocalVoiceDraft) => {
    setLifecycleState('UPLOADING');
    setInterruptionNotice(null);
    try {
      const completed = await uploadMutation.mutateAsync({
        ...targetDraft,
        title: title.trim() || targetDraft.title || 'Discussion Recording',
      });
      setLifecycleState('SAVED');
      setSavedVoiceNoteId(completed.id);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Upload failed. Local recording is preserved for retry.';
      setLifecycleState('UPLOAD_FAILED');
      setInterruptionNotice(message);
      // Reload draft from recovery index so latest serverId / uploadError stays in sync
      const reloaded = await loadVoiceDrafts(user?.id);
      const match = reloaded.find(d => d.localId === targetDraft.localId);
      if (match) {
        setDraft(match);
      }
    }
  };

  const handleStopAndSave = async () => {
    if (!draftRef.current) return;
    setLifecycleState('FINALIZING');
    setAmplitude(0);

    try {
      const finalized = await getVoiceAudioModule().stopRecording();
      const finishedDraft: LocalVoiceDraft = {
        ...draftRef.current,
        title: title.trim() || draftRef.current.title || 'Discussion Recording',
        filePath: finalized.filePath,
        fileSizeBytes: finalized.fileSizeBytes,
        durationMs: Math.max(1, Math.round(finalized.durationMs)),
        mimeType: finalized.mimeType || 'audio/mp4',
        recordingEndedAt: new Date().toISOString(),
        status: 'SAVED',
        updatedAt: new Date().toISOString(),
      };
      setDurationMs(finishedDraft.durationMs);
      setDraft(finishedDraft);
      await upsertVoiceDraft(finishedDraft);
      await handleUploadDraft(finishedDraft);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to finalize recording';
      setLifecycleState('SAVED');
      setErrorPopup(msg);
    }
  };

  const handleConfirmDiscard = async () => {
    setConfirmDiscardOpen(false);
    try {
      if (
        lifecycleRef.current === 'RECORDING' ||
        lifecycleRef.current === 'PAUSED'
      ) {
        await getVoiceAudioModule().stopRecording().catch(() => {});
      }
      if (draftRef.current) {
        await discardVoiceDraft(draftRef.current);
      }
    } finally {
      navigation.goBack();
    }
  };

  const handleBackPress = () => {
    if (
      lifecycleState === 'RECORDING' ||
      lifecycleState === 'PAUSED' ||
      lifecycleState === 'FINALIZING'
    ) {
      setErrorPopup(
        'Stop recording before leaving this screen so your audio file finalizes cleanly.',
      );
      return;
    }
    navigation.goBack();
  };

  const sortedMarkers = useMemo(
    () =>
      [...(draft?.markers ?? [])].sort((a, b) => a.positionMs - b.positionMs),
    [draft?.markers],
  );

  const isActiveSession =
    lifecycleState === 'RECORDING' || lifecycleState === 'PAUSED';

  return (
    <View style={styles.screen}>
      <AppHeader
        title="Voice Recorder"
        subtitle="Explicit personal discussion capture"
        onBack={handleBackPress}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        {/* Recording Title */}
        <AppCard style={styles.card}>
          <AppInput
            label="Recording Title"
            value={title}
            onChangeText={setTitle}
            placeholder="e.g., Sprint Review Discussion"
            editable={lifecycleState !== 'FINALIZING' && lifecycleState !== 'UPLOADING'}
          />
        </AppCard>

        {/* Permission Denied / Blocked Notice */}
        {permissionState !== 'GRANTED' ? (
          <AppCard variant="sand" style={styles.permissionCard}>
            <View style={styles.rowGapSm}>
              <ShieldAlert size={20} color={colors.error} strokeWidth={1.75} />
              <View style={styles.flexOne}>
                <AppText variant="bodyMedium" color="error">
                  {permissionState === 'BLOCKED'
                    ? 'Microphone Permission Blocked'
                    : 'Microphone Permission Needed'}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Recording requires explicit microphone access. Nothing is recorded
                  until you enable permission and press Start Recording.
                </AppText>
              </View>
            </View>
            {permissionState === 'BLOCKED' ? (
              <AppButton
                label="Open Device Settings"
                variant="secondary"
                onPress={() => Linking.openSettings()}
              />
            ) : (
              <AppButton
                label="Request Microphone Access"
                variant="secondary"
                onPress={async () => {
                  const res = await requestMicrophonePermissionExplicit();
                  setPermissionState(res);
                }}
              />
            )}
          </AppCard>
        ) : null}

        {/* Explicit Consent & Disclosure Card before recording starts */}
        {lifecycleState === 'IDLE' ? (
          <AppCard variant="sand" style={styles.disclosureCard}>
            <View style={styles.rowGapSm}>
              <AlertTriangle
                size={18}
                color={colors.warning}
                strokeWidth={1.75}
              />
              <AppText variant="bodyMedium">Recording Disclosure & Consent</AppText>
            </View>
            <AppText variant="caption" color="textSecondary" style={styles.disclosureCopy}>
              Voice Notes are private to your account by default. Please inform all
              discussion participants and obtain any consent required by law and CAD
              organizational policy before starting.
            </AppText>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: consentChecked }}
              onPress={() => setConsentChecked(prev => !prev)}
              style={styles.checkboxRow}>
              <View
                style={[
                  styles.checkboxBox,
                  consentChecked && styles.checkboxBoxChecked,
                ]}>
                {consentChecked ? (
                  <Check size={14} color={colors.surface} strokeWidth={2.5} />
                ) : null}
              </View>
              <AppText variant="caption" style={styles.flexOne}>
                I have informed discussion participants and explicitly choose to record
              </AppText>
            </Pressable>
          </AppCard>
        ) : null}

        {/* Active Recording Status Banner + Timer + Level Meter */}
        <AppCard style={styles.timerCard}>
          <View style={styles.stateBadgeRow}>
            <View
              style={[
                styles.statePill,
                lifecycleState === 'RECORDING'
                  ? styles.stateRecordingPill
                  : lifecycleState === 'PAUSED'
                    ? styles.statePausedPill
                    : lifecycleState === 'UPLOAD_FAILED'
                      ? styles.stateErrorPill
                      : styles.stateNeutralPill,
              ]}>
              {lifecycleState === 'RECORDING' ? (
                <View style={styles.liveDot} />
              ) : null}
              <AppText
                variant="micro"
                style={{
                  color:
                    lifecycleState === 'RECORDING'
                      ? colors.statusRejectedText
                      : lifecycleState === 'PAUSED'
                        ? colors.statusBreakText
                        : lifecycleState === 'UPLOAD_FAILED'
                          ? colors.error
                          : colors.textSecondary,
                }}>
                {lifecycleState === 'IDLE'
                  ? 'READY • MICROPHONE OFF'
                  : lifecycleState === 'RECORDING'
                    ? 'RECORDING ACTIVE'
                    : lifecycleState === 'PAUSED'
                      ? 'RECORDING PAUSED'
                      : lifecycleState === 'FINALIZING'
                        ? 'FINALIZING AUDIO...'
                        : lifecycleState === 'UPLOADING'
                          ? 'UPLOADING TO PRIVATE STORAGE...'
                          : lifecycleState === 'UPLOAD_FAILED'
                            ? 'UPLOAD FAILED • PRESERVED LOCALLY'
                            : savedVoiceNoteId
                              ? 'SAVED & AVAILABLE'
                              : 'LOCAL DRAFT READY'}
              </AppText>
            </View>
          </View>

          <AppText variant="display" tabularNums style={styles.timerDigits}>
            {formatDurationMs(durationMs)}
          </AppText>

          {/* Lightweight level indicator */}
          <View style={styles.levelRow}>
            {LEVEL_BAR_MULTIPLIERS.map((mult, idx) => {
              const activeHeight =
                lifecycleState === 'RECORDING'
                  ? Math.max(8, Math.round((amplitude || 0.2) * 34 * mult))
                  : 8;
              return (
                <View
                  key={idx}
                  style={[
                    styles.levelBar,
                    {
                      height: activeHeight,
                      backgroundColor:
                        lifecycleState === 'RECORDING'
                          ? colors.accentPrimary
                          : colors.border,
                    },
                  ]}
                />
              );
            })}
          </View>

          {interruptionNotice ? (
            <View style={styles.interruptionBox}>
              <AppText variant="caption" color="statusBreakText">
                {interruptionNotice}
              </AppText>
            </View>
          ) : null}

          {/* Main Recorder Controls */}
          <View style={styles.controlsRow}>
            {lifecycleState === 'IDLE' ? (
              <AppButton
                label="Start Recording"
                onPress={handleStartRecording}
                leftIcon={<Mic size={18} color={colors.surface} strokeWidth={1.75} />}
              />
            ) : null}

            {isActiveSession ? (
              <View style={styles.activeButtonsRow}>
                <AppButton
                  label={lifecycleState === 'PAUSED' ? 'Resume' : 'Pause'}
                  variant="secondary"
                  fullWidth={false}
                  style={styles.halfBtn}
                  onPress={
                    lifecycleState === 'PAUSED'
                      ? handleResumeRecording
                      : handlePauseRecording
                  }
                  leftIcon={
                    lifecycleState === 'PAUSED' ? (
                      <Play size={16} color={colors.textPrimary} strokeWidth={1.75} />
                    ) : (
                      <Pause size={16} color={colors.textPrimary} strokeWidth={1.75} />
                    )
                  }
                />
                <AppButton
                  label="Stop & Save"
                  fullWidth={false}
                  style={styles.halfBtn}
                  onPress={handleStopAndSave}
                  leftIcon={<Square size={16} color={colors.surface} strokeWidth={1.75} />}
                />
              </View>
            ) : null}

            {lifecycleState === 'FINALIZING' || lifecycleState === 'UPLOADING' ? (
              <AppButton
                label={
                  lifecycleState === 'FINALIZING'
                    ? 'Finalizing Local File...'
                    : 'Uploading Securely...'
                }
                loading
                disabled
              />
            ) : null}

            {(lifecycleState === 'UPLOAD_FAILED' ||
              (lifecycleState === 'SAVED' && !savedVoiceNoteId)) &&
            draft ? (
              <View style={styles.recoveryActions}>
                <AppButton
                  label="Retry Upload"
                  onPress={() => handleUploadDraft(draft)}
                  leftIcon={
                    <RefreshCw size={16} color={colors.surface} strokeWidth={1.75} />
                  }
                />
                <AppButton
                  label="Discard Local Draft"
                  variant="destructive"
                  onPress={() => setConfirmDiscardOpen(true)}
                  leftIcon={
                    <Trash2
                      size={16}
                      color={colors.statusRejectedText}
                      strokeWidth={1.75}
                    />
                  }
                />
              </View>
            ) : null}

            {savedVoiceNoteId ? (
              <View style={styles.recoveryActions}>
                <View style={styles.savedRow}>
                  <CheckCircle2 size={18} color={colors.success} strokeWidth={1.75} />
                  <AppText variant="bodyMedium" color="success">
                    Voice note saved securely
                  </AppText>
                </View>
                <AppButton
                  label="Open Playback & Markers"
                  onPress={() =>
                    navigation.replace('VoiceNoteDetails', {
                      voiceNoteId: savedVoiceNoteId,
                    })
                  }
                />
              </View>
            ) : null}
          </View>
        </AppCard>

        {/* Timestamp Markers during live recording */}
        {isActiveSession || sortedMarkers.length > 0 ? (
          <AppCard style={styles.card}>
            <AppText variant="title" style={styles.sectionTitle}>
              Timestamp Markers ({sortedMarkers.length})
            </AppText>
            {isActiveSession ? (
              <View style={styles.markerComposer}>
                <AppInput
                  value={markerLabel}
                  onChangeText={setMarkerLabel}
                  placeholder="e.g., Deadline discussion"
                  containerStyle={styles.markerInputWrap}
                />
                <AppButton
                  label={`Mark ${formatDurationMs(durationMs)}`}
                  variant="secondary"
                  fullWidth={false}
                  onPress={handleAddLiveMarker}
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

            {sortedMarkers.length === 0 ? (
              <AppText variant="caption" color="textSecondary">
                Add markers at important moments so you can jump straight back to
                them during playback.
              </AppText>
            ) : (
              <View style={styles.markersList}>
                {sortedMarkers.map(m => (
                  <View key={m.localMarkerId} style={styles.markerRow}>
                    <View style={styles.markerTimePill}>
                      <AppText variant="micro" color="accentPrimary" tabularNums>
                        {formatDurationMs(m.positionMs)}
                      </AppText>
                    </View>
                    <AppText variant="body" style={styles.flexOne}>
                      {m.label}
                    </AppText>
                  </View>
                ))}
              </View>
            )}
          </AppCard>
        ) : null}
      </ScrollView>

      <ConfirmModal
        visible={confirmDiscardOpen}
        title="Discard Unuploaded Recording?"
        message="This will permanently delete the local audio file from your device."
        confirmLabel="Discard"
        destructive
        onConfirm={handleConfirmDiscard}
        onCancel={() => setConfirmDiscardOpen(false)}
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
  content: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.huge,
  },
  card: {
    padding: spacing.md,
  },
  permissionCard: {
    padding: spacing.md,
    gap: spacing.sm,
    borderColor: colors.statusRejectedBorder,
  },
  disclosureCard: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  disclosureCopy: {
    lineHeight: 19,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  checkboxBoxChecked: {
    backgroundColor: colors.accentPrimary,
  },
  timerCard: {
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.md,
  },
  stateBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  statePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  stateNeutralPill: {
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  stateRecordingPill: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
  },
  statePausedPill: {
    backgroundColor: colors.statusBreakBg,
    borderColor: colors.statusBreakBorder,
  },
  stateErrorPill: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.error,
  },
  timerDigits: {
    letterSpacing: 1,
    color: colors.textPrimary,
  },
  levelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
  },
  levelBar: {
    width: 6,
    borderRadius: 3,
  },
  interruptionBox: {
    width: '100%',
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.statusBreakBg,
    borderWidth: 1,
    borderColor: colors.statusBreakBorder,
  },
  controlsRow: {
    width: '100%',
    gap: spacing.sm,
  },
  activeButtonsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfBtn: {
    flex: 1,
  },
  recoveryActions: {
    gap: spacing.sm,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  sectionTitle: {
    marginBottom: spacing.sm,
  },
  markerComposer: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  markerInputWrap: {
    marginBottom: 0,
  },
  markersList: {
    gap: spacing.xs,
  },
  markerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  markerTimePill: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
  },
  rowGapSm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  flexOne: {
    flex: 1,
  },
});
