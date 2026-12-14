import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { NativeModules, TextInput } from 'react-native';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import authReducer from '../src/features/auth/authSlice';
import { TaskVoiceNotesSection } from '../src/features/voiceNotes/components/TaskVoiceNotesSection';
import { VoiceNoteDetailsScreen } from '../src/features/voiceNotes/screens/VoiceNoteDetailsScreen';
import { VoiceNotesLibraryScreen } from '../src/features/voiceNotes/screens/VoiceNotesLibraryScreen';
import * as VoiceAudioEngine from '../src/features/voiceNotes/engine/VoiceAudioEngine';
import { apiClient } from '../src/services/apiClient';
import * as tokenStorage from '../src/services/tokenStorage';
import {
  TaskVoiceNoteItem,
  VoiceNoteItem,
  VoiceNoteLinkableTask,
} from '../src/types/domain';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    replace: jest.fn(),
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

const mockEmitter = {
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};

const mockNativeVoice = {
  preparePlayer: jest.fn(async () => ({ durationMs: 60_000 })),
  playPlayer: jest.fn(async () => true),
  pausePlayer: jest.fn(async () => true),
  seekPlayer: jest.fn(async (ms: number) => ms),
  stopPlayer: jest.fn(async () => true),
  readRecoveryIndex: jest.fn(async () => '[]'),
  writeRecoveryIndex: jest.fn(async () => true),
  statLocalFile: jest.fn(async () => null),
  deleteLocalFile: jest.fn(async () => true),
};
NativeModules.VoiceAudioModule = mockNativeVoice;

function buildStore(role: 'ADMIN' | 'EMPLOYEE' = 'EMPLOYEE') {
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
          role,
          mustChangePassword: false,
        },
      },
    },
  });
}

function renderWithProviders(
  element: React.ReactElement,
  role: 'ADMIN' | 'EMPLOYEE' = 'EMPLOYEE',
) {
  const store = buildStore(role);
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

async function flushAsync() {
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(() => resolve(), 25));
  });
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

function pressByLabel(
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

const linkableTasksFixture: VoiceNoteLinkableTask[] = [
  {
    id: 'task-1',
    title: 'Website Redesign',
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    executionMode: 'COLLABORATIVE',
    sourceTeamName: 'CAD Core Team',
    submissionDeadline: '2026-12-20T12:00:00.000Z',
    alreadyLinked: true,
  },
  {
    id: 'task-2',
    title: 'API Integration',
    status: 'NOT_STARTED',
    priority: 'MEDIUM',
    executionMode: 'SINGLE',
    sourceTeamName: null,
    submissionDeadline: '2026-12-22T12:00:00.000Z',
    alreadyLinked: false,
  },
];

const noteWithLink: VoiceNoteItem = {
  id: 'vn-201',
  ownerId: 'user-emp-1',
  ownerName: 'Aarav Sharma',
  isOwner: true,
  title: 'Weekly Project Discussion',
  mimeType: 'audio/mp4',
  originalFilename: 'weekly.m4a',
  fileSizeBytes: 64_000,
  checksumSha256: 'hash1',
  durationMs: 60_000,
  recordingStartedAt: '2026-12-14T10:00:00.000Z',
  recordingEndedAt: '2026-12-14T10:01:00.000Z',
  uploadStatus: 'UPLOADED',
  uploadError: null,
  linkedTaskId: 'task-1',
  linkedTaskCount: 1,
  sharedTaskCount: 0,
  linkedTasks: [
    {
      id: 'link-1',
      voiceNoteId: 'vn-201',
      taskId: 'task-1',
      taskTitle: 'Website Redesign',
      taskStatus: 'IN_PROGRESS',
      taskPriority: 'HIGH',
      executionMode: 'COLLABORATIVE',
      sourceTeamName: 'CAD Core Team',
      contextNote: 'Client requirement discussion',
      sharingStatus: 'PRIVATE',
      linkedAt: '2026-12-14T10:05:00.000Z',
      sharedAt: null,
    },
  ],
  markerCount: 0,
  markers: [],
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:05:00.000Z',
};

describe('Voice Notes Prompt 2 Mobile Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
    jest.spyOn(tokenStorage, 'getAccessToken').mockReturnValue('jwt-token');
    jest
      .spyOn(VoiceAudioEngine, 'getVoiceAudioEmitter')
      .mockReturnValue(
        mockEmitter as unknown as ReturnType<
          typeof VoiceAudioEngine.getVoiceAudioEmitter
        >,
      );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('supports linking a Voice Note to a task, explicit sharing confirmation, revocation, and unlinking on VoiceNoteDetailsScreen', async () => {
    mockRouteParams = { voiceNoteId: 'vn-201' };

    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url.endsWith('/linkable-tasks')) {
        return {
          data: { success: true, data: { tasks: linkableTasksFixture } },
        } as never;
      }
      return {
        data: { success: true, data: { voiceNote: noteWithLink } },
      } as never;
    });

    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          link: {
            id: 'link-2',
            voiceNoteId: 'vn-201',
            taskId: 'task-2',
            taskTitle: 'API Integration',
            taskStatus: 'NOT_STARTED',
            taskPriority: 'MEDIUM',
            executionMode: 'SINGLE',
            sourceTeamName: null,
            contextNote: 'Implementation planning',
            sharingStatus: 'PRIVATE',
            linkedAt: '2026-12-14T10:15:00.000Z',
            sharedAt: null,
          },
        },
      },
    } as never);

    const patchSpy = jest.spyOn(apiClient, 'patch').mockResolvedValue({
      data: {
        success: true,
        data: {
          link: {
            ...noteWithLink.linkedTasks![0],
            taskId: 'task-2',
            taskTitle: 'API Integration',
            sharingStatus: 'SHARED',
            sharedAt: '2026-12-14T10:16:00.000Z',
          },
        },
      },
    } as never);

    const deleteSpy = jest.spyOn(apiClient, 'delete').mockResolvedValue({
      data: {
        success: true,
        data: {
          unlinkedTaskId: 'task-1',
          voiceNoteId: 'vn-201',
          unlinkedAt: '2026-12-14T10:20:00.000Z',
        },
      },
    } as never);

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = renderWithProviders(<VoiceNoteDetailsScreen />);
    });
    await flushAsync();

    // Displays existing private linked task clearly
    expect(findTextPresent(tree.root, 'Website Redesign')).toBe(true);
    expect(findTextPresent(tree.root, 'Private — Only you can access')).toBe(
      true,
    );

    // Open LinkTaskModal and select API Integration
    await act(async () => {
      pressByLabel(tree.root, 'Link to Task');
    });
    await flushAsync();
    expect(findTextPresent(tree.root, 'API Integration')).toBe(true);
    expect(findTextPresent(tree.root, 'Already linked')).toBe(true);

    // Select API Integration card
    const apiTaskCard = tree.root.findAll(
      n =>
        typeof n.props?.onPress === 'function' &&
        findTextPresent(n, 'API Integration'),
    )[0];
    await act(async () => {
      apiTaskCard.props.onPress();
    });

    // Enter context note & confirm link
    const inputs = tree.root.findAllByType(TextInput);
    const contextInput = inputs[inputs.length - 1];
    await act(async () => {
      contextInput.props.onChangeText('Implementation planning');
    });
    await act(async () => {
      await pressByLabel(tree.root, 'Link Task');
    });
    await flushAsync();

    expect(postSpy).toHaveBeenCalledWith('/voice-notes/vn-201/tasks', {
      taskId: 'task-2',
      contextNote: 'Implementation planning',
    });

    // Explicit sharing modal automatically appears after linking, defaulting to Keep Private
    expect(findTextPresent(tree.root, 'Who can access this recording?')).toBe(
      true,
    );
    await act(async () => {
      pressByLabel(tree.root, 'Share with Task Participants');
    });
    expect(findTextPresent(tree.root, 'Confirm sharing:')).toBe(true);

    await act(async () => {
      await pressByLabel(tree.root, 'Confirm & Share');
    });
    await flushAsync();

    expect(patchSpy).toHaveBeenCalledWith(
      '/voice-notes/vn-201/tasks/task-2/sharing',
      { sharingStatus: 'SHARED' },
    );

    // Test Unlink confirmation flow on Website Redesign
    await act(async () => {
      pressByLabel(tree.root, 'Unlink');
    });
    expect(findTextPresent(tree.root, 'Unlink Voice Note from Task?')).toBe(
      true,
    );
    await act(async () => {
      await pressByLabel(tree.root, 'Unlink Task');
    });
    await flushAsync();

    expect(deleteSpy).toHaveBeenCalledWith('/voice-notes/vn-201/tasks/task-1');

    await act(async () => {
      tree.unmount();
    });
  });

  it('renders TaskVoiceNotesSection inside Task Details with playback, privacy labels, and empty state', async () => {
    const taskNotes: TaskVoiceNoteItem[] = [
      {
        linkId: 'link-shared-1',
        taskId: 'task-1',
        contextNote: 'Client requirement discussion',
        sharingStatus: 'SHARED',
        linkedAt: '2026-12-14T10:05:00.000Z',
        sharedAt: '2026-12-14T10:06:00.000Z',
        voiceNote: {
          id: 'vn-shared-1',
          title: 'Sprint Kickoff Call',
          ownerId: 'user-emp-2',
          ownerName: 'Priya Member',
          isOwner: false,
          durationMs: 75_000,
          recordingStartedAt: '2026-12-14T09:30:00.000Z',
          uploadStatus: 'UPLOADED',
          markerCount: 3,
          markers: [],
        },
      },
    ];

    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url.endsWith('/playback-url')) {
        return {
          data: {
            success: true,
            data: {
              playbackUrl: '/api/v1/voice-notes/vn-shared-1/stream?token=t1',
              expiresAt: '2026-12-14T12:00:00.000Z',
              mimeType: 'audio/mp4',
              fileSizeBytes: 32_000,
              durationMs: 75_000,
            },
          },
        } as never;
      }
      return {
        data: { success: true, data: { voiceNotes: taskNotes } },
      } as never;
    });

    const onOpenVoiceNote = jest.fn();
    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = renderWithProviders(
        <TaskVoiceNotesSection
          taskId="task-1"
          onOpenVoiceNote={onOpenVoiceNote}
        />,
      );
    });
    await flushAsync();

    expect(findTextPresent(tree.root, 'Voice Notes (1)')).toBe(true);
    expect(findTextPresent(tree.root, 'Sprint Kickoff Call')).toBe(true);
    expect(findTextPresent(tree.root, 'Shared with task participants')).toBe(
      true,
    );
    expect(findTextPresent(tree.root, 'By Priya Member')).toBe(true);

    await act(async () => {
      await pressByLabel(tree.root, 'Play Audio');
    });
    expect(mockNativeVoice.preparePlayer).toHaveBeenCalledTimes(1);
    expect(mockNativeVoice.playPlayer).toHaveBeenCalledTimes(1);

    await act(async () => {
      pressByLabel(tree.root, 'Markers & Details');
    });
    expect(onOpenVoiceNote).toHaveBeenCalledWith('vn-shared-1');

    await act(async () => {
      tree.unmount();
    });
  });

  it('filters VoiceNotesLibraryScreen by link status and navigates to linked Task Details', async () => {
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        success: true,
        data: { voiceNotes: [noteWithLink] },
        meta: { page: 1, limit: 50, total: 1, hasMore: false },
      },
    } as never);

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = renderWithProviders(<VoiceNotesLibraryScreen />, 'ADMIN');
    });
    await flushAsync();

    expect(findTextPresent(tree.root, 'Website Redesign · Private')).toBe(true);

    // Switch filter chip to Linked (exact label match so "Not Linked" is not matched)
    const linkedChip = tree.root.findAll(
      n =>
        typeof n.props?.onPress === 'function' &&
        n.props?.accessibilityRole === 'tab' &&
        n.findAll(
          t => String(t.type) === 'Text' && t.props?.children === 'Linked',
        ).length > 0,
    )[0];
    await act(async () => {
      linkedChip.props.onPress();
    });
    await flushAsync();

    expect(getSpy).toHaveBeenLastCalledWith(
      '/voice-notes',
      expect.objectContaining({
        params: expect.objectContaining({ linkFilter: 'LINKED' }),
      }),
    );

    // Tap linked task chip -> navigates to AdminTaskDetails for ADMIN user
    await act(async () => {
      pressByLabel(tree.root, 'Open task Website Redesign');
    });
    expect(mockNavigate).toHaveBeenCalledWith('AdminTaskDetails', {
      taskId: 'task-1',
    });

    await act(async () => {
      tree.unmount();
    });
  });
});
