import {
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import { getSocketBaseUrl } from '../../../config/env';
import { refreshAccessTokenShared } from '../../../services/apiClient';
import { getAccessToken } from '../../../services/tokenStorage';
import {
  completeVoiceNoteUpload,
  createVoiceNoteMetadata,
  initiateVoiceNoteUpload,
} from '../../../services/voiceNotesService';
import { LocalVoiceDraft, VoiceNoteItem } from '../../../types/domain';

export interface VoiceRecorderProgressEvent {
  durationMs: number;
  amplitude: number;
  isPaused: boolean;
}

export interface VoiceRecorderInterruptedEvent {
  reason: string;
  durationMs: number;
  isPaused: boolean;
  filePath: string;
}

export interface VoicePlaybackProgressEvent {
  positionMs: number;
  durationMs: number;
  isPlaying: boolean;
}

export interface NativeVoiceAudioInterface {
  startRecording(localId: string): Promise<{ filePath: string; mimeType: string }>;
  pauseRecording(): Promise<number>;
  resumeRecording(): Promise<number>;
  stopRecording(): Promise<{
    filePath: string;
    fileSizeBytes: number;
    durationMs: number;
    mimeType: string;
  }>;
  preparePlayer(
    sourceUrl: string,
    authToken: string | null,
  ): Promise<{ durationMs: number }>;
  playPlayer(): Promise<boolean>;
  pausePlayer(): Promise<boolean>;
  seekPlayer(positionMs: number): Promise<number>;
  stopPlayer(): Promise<boolean>;
  uploadLocalFile(
    uploadUrl: string,
    filePath: string,
    mimeType: string,
    authToken: string,
    uploadToken: string | null,
  ): Promise<{ statusCode: number; body: string }>;
  statLocalFile(
    filePath: string,
  ): Promise<{ exists: boolean; fileSizeBytes: number } | null>;
  deleteLocalFile(filePath: string): Promise<boolean>;
  readRecoveryIndex(): Promise<string>;
  writeRecoveryIndex(jsonString: string): Promise<boolean>;
}

function getOptionalNativeVoiceAudio(): NativeVoiceAudioInterface | undefined {
  return NativeModules.VoiceAudioModule as
    | NativeVoiceAudioInterface
    | undefined;
}

let cachedEmitter: NativeEventEmitter | null = null;

export function getVoiceAudioModule(): NativeVoiceAudioInterface {
  const mod = getOptionalNativeVoiceAudio();
  if (!mod) {
    throw new Error(
      'VoiceAudioModule native module is unavailable on this platform build.',
    );
  }
  return mod;
}

export function getVoiceAudioEmitter(): NativeEventEmitter {
  if (!cachedEmitter) {
    cachedEmitter = new NativeEventEmitter(NativeModules.VoiceAudioModule);
  }
  return cachedEmitter;
}

export type MicPermissionResult = 'GRANTED' | 'DENIED' | 'BLOCKED';

export async function requestMicrophonePermissionExplicit(): Promise<MicPermissionResult> {
  if (Platform.OS !== 'android') {
    // iOS prompts via AVAudioSession.requestRecordPermission inside native startRecording
    return 'GRANTED';
  }
  const already = await PermissionsAndroid.check(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );
  if (already) {
    return 'GRANTED';
  }
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    {
      title: 'Microphone Permission Required',
      message:
        'CAD TaskFlow needs microphone access only when you explicitly start a voice note recording.',
      buttonPositive: 'Allow Microphone',
      buttonNegative: 'Cancel',
    },
  );
  if (result === PermissionsAndroid.RESULTS.GRANTED) {
    return 'GRANTED';
  }
  if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
    return 'BLOCKED';
  }
  return 'DENIED';
}

export function formatDurationMs(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms || 0));
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function createClientRequestId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `vn_${Date.now()}_${rand}`;
}

export function buildAbsoluteVoiceUrl(relativeOrAbsolute: string): string {
  if (/^https?:\/\//i.test(relativeOrAbsolute)) {
    return relativeOrAbsolute;
  }
  const base = getSocketBaseUrl().replace(/\/+$/, '');
  const rel = relativeOrAbsolute.startsWith('/')
    ? relativeOrAbsolute
    : `/${relativeOrAbsolute}`;
  return `${base}${rel}`;
}

export async function loadVoiceDrafts(
  ownerId?: string | null,
): Promise<LocalVoiceDraft[]> {
  const native = getOptionalNativeVoiceAudio();
  if (!native) return [];
  try {
    const raw = await native.readRecoveryIndex();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as LocalVoiceDraft[]).filter((item) => {
      if (!item || typeof item.localId !== 'string') return false;
      if (ownerId && item.ownerId && item.ownerId !== ownerId) return false;
      return true;
    });
  } catch {
    return [];
  }
}

async function readAllDraftsRaw(): Promise<LocalVoiceDraft[]> {
  const native = getOptionalNativeVoiceAudio();
  if (!native) return [];
  try {
    const raw = await native.readRecoveryIndex();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalVoiceDraft[]) : [];
  } catch {
    return [];
  }
}

export async function upsertVoiceDraft(draft: LocalVoiceDraft): Promise<void> {
  const native = getOptionalNativeVoiceAudio();
  if (!native) return;
  const existing = await readAllDraftsRaw();
  const next = existing.filter((item) => item.localId !== draft.localId);
  next.unshift({ ...draft, updatedAt: new Date().toISOString() });
  await native.writeRecoveryIndex(JSON.stringify(next));
}

export async function removeVoiceDraft(localId: string): Promise<void> {
  const native = getOptionalNativeVoiceAudio();
  if (!native) return;
  const existing = await readAllDraftsRaw();
  const next = existing.filter((item) => item.localId !== localId);
  await native.writeRecoveryIndex(JSON.stringify(next));
}

export async function recoverInterruptedDrafts(
  ownerId?: string | null,
): Promise<LocalVoiceDraft[]> {
  const native = getOptionalNativeVoiceAudio();
  if (!native) return [];
  const drafts = await loadVoiceDrafts(ownerId);
  const valid: LocalVoiceDraft[] = [];

  for (const draft of drafts) {
    const stat = await native.statLocalFile(draft.filePath).catch(
      () => null,
    );
    if (!stat?.exists || stat.fileSizeBytes <= 0) {
      await removeVoiceDraft(draft.localId).catch(() => {});
      continue;
    }

    const normalized: LocalVoiceDraft =
      draft.status === 'RECORDING' ||
      draft.status === 'PAUSED' ||
      draft.status === 'FINALIZING' ||
      draft.status === 'UPLOADING'
        ? {
            ...draft,
            status: 'SAVED',
            fileSizeBytes: stat.fileSizeBytes,
            uploadError:
              draft.status === 'UPLOADING'
                ? 'Previous upload did not finish. Ready to retry.'
                : 'Recovered local recording after app restart.',
          }
        : { ...draft, fileSizeBytes: stat.fileSizeBytes };

    if (normalized.status !== draft.status) {
      await upsertVoiceDraft(normalized).catch(() => {});
    }
    valid.push(normalized);
  }

  return valid;
}

export async function discardVoiceDraft(draft: LocalVoiceDraft): Promise<void> {
  const native = getOptionalNativeVoiceAudio();
  if (native && draft.filePath) {
    await native.deleteLocalFile(draft.filePath).catch(() => {});
  }
  await removeVoiceDraft(draft.localId);
}

export async function uploadVoiceDraftWithRetry(
  draft: LocalVoiceDraft,
): Promise<VoiceNoteItem> {
  const native = getVoiceAudioModule();

  const stat = await native.statLocalFile(draft.filePath);
  if (!stat?.exists || stat.fileSizeBytes <= 0) {
    throw new Error(
      'Local audio recording file is missing or empty and cannot be uploaded.',
    );
  }

  let workingDraft: LocalVoiceDraft = {
    ...draft,
    status: 'UPLOADING',
    uploadError: null,
    fileSizeBytes: stat.fileSizeBytes,
  };
  await upsertVoiceDraft(workingDraft);

  try {
    let voiceNoteId = workingDraft.serverId;
    let uploadDescriptor: { uploadToken: string; uploadUrl: string };

    if (!voiceNoteId) {
      const created = await createVoiceNoteMetadata({
        title: workingDraft.title.trim() || 'Voice Discussion',
        mimeType: workingDraft.mimeType || 'audio/mp4',
        originalFilename: `${workingDraft.localId}.m4a`,
        durationMs: Math.max(1, Math.round(workingDraft.durationMs)),
        recordingStartedAt: workingDraft.recordingStartedAt,
        recordingEndedAt:
          workingDraft.recordingEndedAt ?? new Date().toISOString(),
        clientRequestId: workingDraft.clientRequestId,
      });
      voiceNoteId = created.voiceNote.id;
      uploadDescriptor = created.upload;
      workingDraft = {
        ...workingDraft,
        serverId: voiceNoteId,
        status: 'UPLOADING',
        uploadError: null,
        fileSizeBytes: stat.fileSizeBytes,
      };
      await upsertVoiceDraft(workingDraft);
    } else {
      const initiated = await initiateVoiceNoteUpload(voiceNoteId);
      uploadDescriptor = initiated.upload;
    }

    let token = getAccessToken();
    if (!token) {
      token = await refreshAccessTokenShared();
    }
    if (!token) {
      throw new Error('Authentication session expired. Please sign in again.');
    }

    const fullUploadUrl = buildAbsoluteVoiceUrl(uploadDescriptor.uploadUrl);
    let uploadRes = await native.uploadLocalFile(
      fullUploadUrl,
      workingDraft.filePath,
      workingDraft.mimeType || 'audio/mp4',
      token,
      uploadDescriptor.uploadToken,
    );

    if (uploadRes.statusCode === 401) {
      const refreshed = await refreshAccessTokenShared();
      if (refreshed) {
        uploadRes = await native.uploadLocalFile(
          fullUploadUrl,
          workingDraft.filePath,
          workingDraft.mimeType || 'audio/mp4',
          refreshed,
          uploadDescriptor.uploadToken,
        );
      }
    }

    if (uploadRes.statusCode < 200 || uploadRes.statusCode >= 300) {
      let msg = `Audio upload failed (HTTP ${uploadRes.statusCode})`;
      try {
        const parsed = JSON.parse(uploadRes.body);
        if (parsed?.error?.message) {
          msg = parsed.error.message;
        }
      } catch {}
      throw new Error(msg);
    }

    const safeMarkers = workingDraft.markers
      .filter((m) => m.label.trim().length > 0 && m.positionMs >= 0)
      .map((m) => ({
        positionMs: Math.min(
          Math.max(0, Math.round(m.positionMs)),
          Math.max(1, Math.round(workingDraft.durationMs)),
        ),
        label: m.label.trim(),
      }));

    const completed = await completeVoiceNoteUpload(voiceNoteId, {
      durationMs: Math.max(1, Math.round(workingDraft.durationMs)),
      recordingEndedAt:
        workingDraft.recordingEndedAt ?? new Date().toISOString(),
      title: workingDraft.title.trim() || 'Voice Discussion',
      markers: safeMarkers,
    });

    // Only delete local recording AFTER server confirmation!
    await native.deleteLocalFile(workingDraft.filePath).catch(() => {});
    await removeVoiceDraft(workingDraft.localId);

    return completed;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to upload voice note';
    await upsertVoiceDraft({
      ...workingDraft,
      status: 'UPLOAD_FAILED',
      uploadError: message,
      fileSizeBytes: stat.fileSizeBytes,
    }).catch(() => {});
    throw err;
  }
}
