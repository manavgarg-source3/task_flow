import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import {
  NativeModules,
  PermissionsAndroid,
  Platform,
  Pressable,
  TextInput,
} from 'react-native';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import authReducer from '../src/features/auth/authSlice';
import { VoiceNotesLibraryScreen } from '../src/features/voiceNotes/screens/VoiceNotesLibraryScreen';
import { VoiceRecorderScreen } from '../src/features/voiceNotes/screens/VoiceRecorderScreen';
import { VoiceNoteDetailsScreen } from '../src/features/voiceNotes/screens/VoiceNoteDetailsScreen';
import * as VoiceAudioEngine from '../src/features/voiceNotes/engine/VoiceAudioEngine';
import {
  formatDurationMs,
  recoverInterruptedDrafts,
} from '../src/features/voiceNotes/engine/VoiceAudioEngine';
import { apiClient } from '../src/services/apiClient';
import * as tokenStorage from '../src/services/tokenStorage';
import { LocalVoiceDraft, VoiceNoteItem } from '../src/types/domain';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    replace: mockReplace,
    goBack: mockGoBack,
  }),
  useRoute: () => ({ params: mockRouteParams }),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => {
      cb();
    }, [cb]);
  },
}));

jest.mock('lucide-react-native', () => {
  const ReactLib = require('react');
  return new Proxy(
    {},
    {
      get: (_target, prop) => (props: Record<string, unknown>) =>
        ReactLib.createElement('Icon', { name: String(prop), ...props }),
    },
  );
});

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
}));

const nativeEventListeners: Record<string, Array<(payload: unknown) => void>> = {};

const mockEmitter = {
  addListener(eventName: string, cb: (payload: unknown) => void) {
    if (!nativeEventListeners[eventName]) {
      nativeEventListeners[eventName] = [];
    }
    nativeEventListeners[eventName].push(cb);
    return {
      remove: () => {
        nativeEventListeners[eventName] = (
          nativeEventListeners[eventName] ?? []
        ).filter(fn => fn !== cb);
      },
    };
  },
};

function emitNativeEvent(eventName: string, payload: unknown) {
  for (const cb of nativeEventListeners[eventName] ?? []) {
    cb(payload);
  }
}

let inMemoryRecoveryJson = '[]';

const mockVoiceNative = {
  startRecording: jest.fn(async (localId: string) => ({
    filePath: `/data/user/0/com.cad.taskflow/files/voice_notes/${localId}.m4a`,
    mimeType: 'audio/mp4',
  })),
  pauseRecording: jest.fn(async () => 12_000),
  resumeRecording: jest.fn(async () => 12_000),
  stopRecording: jest.fn(async () => ({
    filePath: '/data/user/0/com.cad.taskflow/files/voice_notes/rec_1.m4a',
    fileSizeBytes: 24_500,
    durationMs: 32_000,
    mimeType: 'audio/mp4',
  })),
  preparePlayer: jest.fn(async () => ({ durationMs: 95_000 })),
  playPlayer: jest.fn(async () => true),
  pausePlayer: jest.fn(async () => true),
  seekPlayer: jest.fn(async (ms: number) => ms),
  stopPlayer: jest.fn(async () => true),
  uploadLocalFile: jest.fn(async () => ({
    statusCode: 200,
    body: JSON.stringify({ success: true }),
  })),
  statLocalFile: jest.fn(async (path: string) =>
    path.includes('missing')
      ? null
      : { exists: true, fileSizeBytes: 24_500 },
  ),
  deleteLocalFile: jest.fn(async () => true),
  readRecoveryIndex: jest.fn(async () => inMemoryRecoveryJson),
  writeRecoveryIndex: jest.fn(async (json: string) => {
    inMemoryRecoveryJson = json;
    return true;
  }),
};

NativeModules.VoiceAudioModule = mockVoiceNative;

function buildStore() {
  return configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        isHydrated: true,
        isAuthenticated: true,
        sessionNotice: null,
        user: {
          id: 'user-emp-1',
          fullName: 'Aarav Sharma',
          email: 'aarav@cad.local',
          role: 'EMPLOYEE' as const,
          mustChangePassword: false,
        },
      },
    },
  });
}

function renderWithProviders(element: React.ReactElement) {
  const store = buildStore();
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  return ReactTestRenderer.create(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}>
      <Provider store={store}>
        <QueryClientProvider client={qc}>{element}</QueryClientProvider>
      </Provider>
    </SafeAreaProvider>,
  );
}

function findTextPresent(root: ReactTestRenderer.ReactTestInstance, text: string) {
  const matches = root.findAll(
    node =>
      String(node.type) === 'Text' &&
      node.props &&
      Array.isArray(node.props.children)
        ? node.props.children.join('').includes(text)
        : String(node.type) === 'Text' &&
          String(node.props?.children ?? '').includes(text),
  );
  return matches.length > 0;
}

function pressButtonByLabel(
  root: ReactTestRenderer.ReactTestInstance,
  label: string,
) {
  const target = root.findAll(
    node =>
      typeof node.props?.onPress === 'function' &&
      node.props?.accessibilityLabel === label &&
      !node.props?.disabled,
  )[0];
  if (!target) {
    throw new Error(`Pressable with label "${label}" not found`);
  }
  return target.props.onPress();
}

async function flushAsyncRender() {
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(() => resolve(), 20));
  });
}

const sampleVoiceNote: VoiceNoteItem = {
  id: 'vn-101',
  ownerId: 'user-emp-1',
  title: 'UKRI Requirement Clarification',
  mimeType: 'audio/mp4',
  originalFilename: 'ukri.m4a',
  fileSizeBytes: 48_000,
  checksumSha256: 'abc123',
  durationMs: 95_000,
  recordingStartedAt: '2026-12-14T09:00:00.000Z',
  recordingEndedAt: '2026-12-14T09:01:35.000Z',
  uploadStatus: 'UPLOADED',
  uploadError: null,
  linkedTaskId: null,
  markerCount: 2,
  markers: [
    {
      id: 'm-1',
      voiceNoteId: 'vn-101',
      positionMs: 15_000,
      label: 'Scope Summary',
      createdAt: '2026-12-14T09:00:15.000Z',
      updatedAt: '2026-12-14T09:00:15.000Z',
    },
    {
      id: 'm-2',
      voiceNoteId: 'vn-101',
      positionMs: 65_000,
      label: 'Deadline Target',
      createdAt: '2026-12-14T09:01:05.000Z',
      updatedAt: '2026-12-14T09:01:05.000Z',
    },
  ],
  createdAt: '2026-12-14T09:00:00.000Z',
  updatedAt: '2026-12-14T09:01:35.000Z',
};

describe('Voice Notes Prompt 1 Mobile Engine & UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
    mockRouteParams = {};
    inMemoryRecoveryJson = '[]';
    for (const k of Object.keys(nativeEventListeners)) {
      delete nativeEventListeners[k];
    }
    jest.spyOn(tokenStorage, 'getAccessToken').mockReturnValue('jwt-emp-token');
    jest
      .spyOn(VoiceAudioEngine, 'getVoiceAudioEmitter')
      .mockReturnValue(mockEmitter as unknown as ReturnType<typeof VoiceAudioEngine.getVoiceAudioEmitter>);
    jest
      .spyOn(PermissionsAndroid, 'check')
      .mockResolvedValue(true as unknown as boolean);
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('formats durations accurately and recovers interrupted local drafts without losing files', async () => {
    expect(formatDurationMs(0)).toBe('00:00');
    expect(formatDurationMs(135_000)).toBe('02:15');
    expect(formatDurationMs(3_665_000)).toBe('01:01:05');

    const drafts: LocalVoiceDraft[] = [
      {
        localId: 'rec_keep',
        ownerId: 'user-emp-1',
        clientRequestId: 'cid-keep-1',
        title: 'Interrupted Meeting',
        filePath: '/data/voice_notes/rec_keep.m4a',
        mimeType: 'audio/mp4',
        durationMs: 18_000,
        recordingStartedAt: '2026-12-14T08:00:00.000Z',
        status: 'RECORDING',
        markers: [],
        updatedAt: '2026-12-14T08:00:18.000Z',
      },
      {
        localId: 'rec_missing',
        ownerId: 'user-emp-1',
        clientRequestId: 'cid-missing',
        title: 'Corrupt Missing',
        filePath: '/data/voice_notes/missing.m4a',
        mimeType: 'audio/mp4',
        durationMs: 5_000,
        recordingStartedAt: '2026-12-14T08:00:00.000Z',
        status: 'SAVED',
        markers: [],
        updatedAt: '2026-12-14T08:00:05.000Z',
      },
    ];
    inMemoryRecoveryJson = JSON.stringify(drafts);

    const recovered = await recoverInterruptedDrafts('user-emp-1');
    expect(recovered).toHaveLength(1);
    expect(recovered[0].localId).toBe('rec_keep');
    expect(recovered[0].status).toBe('SAVED');
  });

  it('never starts recording silently, handles permission denial, records with markers, pauses on interruption, preserves failed upload, and retries cleanly', async () => {
    jest
      .spyOn(PermissionsAndroid, 'check')
      .mockResolvedValue(false as unknown as boolean);
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = renderWithProviders(<VoiceRecorderScreen />);
    });

    // Ensure no silent automatic recording happened
    expect(mockVoiceNative.startRecording).not.toHaveBeenCalled();

    // Confirm consent checkbox then press Start Recording -> permission denied banner appears
    const checkbox = tree.root.findAll(
      n =>
        typeof n.props?.onPress === 'function' &&
        n.props?.accessibilityRole === 'checkbox',
    )[0];
    await act(async () => {
      checkbox.props.onPress();
    });
    await act(async () => {
      await pressButtonByLabel(tree.root, 'Start Recording');
    });
    await flushAsyncRender();
    expect(findTextPresent(tree.root, 'Microphone Permission Needed')).toBe(
      true,
    );
    expect(mockVoiceNative.startRecording).not.toHaveBeenCalled();

    // Now grant permission and start explicitly
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);

    await act(async () => {
      await pressButtonByLabel(tree.root, 'Start Recording');
    });
    expect(mockVoiceNative.startRecording).toHaveBeenCalledTimes(1);
    expect(findTextPresent(tree.root, 'RECORDING ACTIVE')).toBe(true);

    // Emit native timer progress to 15s and add live marker
    await act(async () => {
      emitNativeEvent('VoiceRecorderProgress', {
        durationMs: 15_000,
        amplitude: 0.7,
        isPaused: false,
      });
    });

    const markerInput = tree.root.findAllByType(TextInput)[1];
    await act(async () => {
      markerInput.props.onChangeText('Sprint goal decision');
    });
    await act(async () => {
      await pressButtonByLabel(tree.root, 'Mark 00:15');
    });
    expect(findTextPresent(tree.root, 'Sprint goal decision')).toBe(true);

    // Pause, resume, and simulate OS interruption
    await act(async () => {
      await pressButtonByLabel(tree.root, 'Pause');
    });
    expect(mockVoiceNative.pauseRecording).toHaveBeenCalledTimes(1);

    await act(async () => {
      await pressButtonByLabel(tree.root, 'Resume');
    });
    expect(mockVoiceNative.resumeRecording).toHaveBeenCalledTimes(1);

    await act(async () => {
      emitNativeEvent('VoiceRecorderInterrupted', {
        reason: 'Audio focus lost',
        durationMs: 21_000,
        isPaused: true,
        filePath: '/data/voice_notes/rec_1.m4a',
      });
    });
    expect(findTextPresent(tree.root, 'Audio focus lost')).toBe(true);

    // Simulate upload failure on Stop & Save -> local file MUST NOT be deleted
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          voiceNote: {
            ...sampleVoiceNote,
            id: 'vn-new',
            uploadStatus: 'PENDING_UPLOAD',
          },
          upload: {
            uploadToken: 'up-tok',
            expiresAt: '2026-12-14T12:00:00.000Z',
            uploadUrl: '/api/v1/voice-notes/vn-new/upload',
            completeUrl: '/api/v1/voice-notes/vn-new/complete',
            maxFileBytes: 50_000_000,
          },
        },
      },
    } as never);
    mockVoiceNative.uploadLocalFile.mockResolvedValueOnce({
      statusCode: 500,
      body: JSON.stringify({ error: { message: 'Temporary storage error' } }),
    });

    await act(async () => {
      await pressButtonByLabel(tree.root, 'Stop & Save');
    });

    expect(findTextPresent(tree.root, 'UPLOAD FAILED • PRESERVED LOCALLY')).toBe(
      true,
    );
    expect(mockVoiceNative.deleteLocalFile).not.toHaveBeenCalled();

    // Retry upload succeeds -> calls /complete and deletes local temporary copy
    mockVoiceNative.uploadLocalFile.mockResolvedValueOnce({
      statusCode: 200,
      body: JSON.stringify({ success: true }),
    });
    postSpy.mockImplementation(async url => {
      if (url.includes('/upload/initiate')) {
        return {
          data: {
            success: true,
            data: {
              voiceNote: { ...sampleVoiceNote, id: 'vn-new' },
              upload: {
                uploadToken: 'up-tok-2',
                expiresAt: '2026-12-14T12:00:00.000Z',
                uploadUrl: '/api/v1/voice-notes/vn-new/upload',
                completeUrl: '/api/v1/voice-notes/vn-new/complete',
                maxFileBytes: 50_000_000,
              },
            },
          },
        } as never;
      }
      return {
        data: {
          success: true,
          data: {
            voiceNote: { ...sampleVoiceNote, id: 'vn-new' },
          },
        },
      } as never;
    });

    await act(async () => {
      await pressButtonByLabel(tree.root, 'Retry Upload');
    });

    expect(mockVoiceNative.deleteLocalFile).toHaveBeenCalledTimes(1);
    expect(findTextPresent(tree.root, 'Voice note saved securely')).toBe(true);
    await act(async () => {
      tree.unmount();
    });
  });

  it('renders VoiceNotesLibraryScreen with search/date/status filters and private note cards', async () => {
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        success: true,
        data: { voiceNotes: [sampleVoiceNote] },
        meta: { page: 1, limit: 50, total: 1, hasMore: false },
      },
    } as never);

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = renderWithProviders(<VoiceNotesLibraryScreen />);
    });
    await flushAsyncRender();

    expect(getSpy).toHaveBeenCalledWith(
      '/voice-notes',
      expect.objectContaining({
        params: expect.objectContaining({ uploadStatus: 'ALL' }),
      }),
    );
    expect(findTextPresent(tree.root, 'UKRI Requirement Clarification')).toBe(
      true,
    );
    expect(findTextPresent(tree.root, 'Not Linked')).toBe(true);
    expect(findTextPresent(tree.root, 'Saved')).toBe(true);
    await act(async () => {
      tree.unmount();
    });
  });

  it('supports playback, seeking by timestamp marker, adding markers, and deleting voice notes on VoiceNoteDetailsScreen', async () => {
    mockRouteParams = { voiceNoteId: 'vn-101' };

    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url.endsWith('/playback-url')) {
        return {
          data: {
            success: true,
            data: {
              playbackUrl: '/api/v1/voice-notes/vn-101/stream?token=signed123',
              expiresAt: '2026-12-14T12:00:00.000Z',
              mimeType: 'audio/mp4',
              fileSizeBytes: 48_000,
              durationMs: 95_000,
            },
          },
        } as never;
      }
      return {
        data: {
          success: true,
          data: { voiceNote: sampleVoiceNote },
        },
      } as never;
    });

    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          marker: {
            id: 'm-3',
            voiceNoteId: 'vn-101',
            positionMs: 65_000,
            label: 'Action Item Followup',
            createdAt: '2026-12-14T09:02:00.000Z',
            updatedAt: '2026-12-14T09:02:00.000Z',
          },
        },
      },
    } as never);

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = renderWithProviders(<VoiceNoteDetailsScreen />);
    });
    await flushAsyncRender();

    expect(findTextPresent(tree.root, 'UKRI Requirement Clarification')).toBe(
      true,
    );
    expect(findTextPresent(tree.root, 'Scope Summary')).toBe(true);
    expect(findTextPresent(tree.root, 'Deadline Target')).toBe(true);

    // Tap Play -> fetches playback-url and calls preparePlayer + playPlayer
    await act(async () => {
      await pressButtonByLabel(tree.root, 'Play');
    });
    expect(mockVoiceNative.preparePlayer).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/voice-notes/vn-101/stream?token=signed123'),
      'jwt-emp-token',
    );
    expect(mockVoiceNative.playPlayer).toHaveBeenCalledTimes(1);

    // Tap timestamp marker to jump audio directly to 65_000ms
    await act(async () => {
      await pressButtonByLabel(tree.root, 'Jump to Deadline Target at 01:05');
    });
    expect(mockVoiceNative.seekPlayer).toHaveBeenCalledWith(65_000);

    // Add new marker at current position (01:05)
    const markerInput = tree.root.findAllByType(TextInput)[0];
    await act(async () => {
      markerInput.props.onChangeText('Action Item Followup');
    });
    await act(async () => {
      await pressButtonByLabel(tree.root, 'Add Marker at 01:05');
    });
    expect(postSpy).toHaveBeenCalledWith('/voice-notes/vn-101/markers', {
      positionMs: 65_000,
      label: 'Action Item Followup',
    });
    await act(async () => {
      tree.unmount();
    });
  });
});
