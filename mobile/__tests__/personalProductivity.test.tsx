import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { validatePersonalTaskForm } from '../src/features/personal/utils/personalTaskUi';
import { PersonalTaskListScreen } from '../src/features/personal/screens/PersonalTaskListScreen';
import { apiClient, normalizeApiError } from '../src/services/apiClient';
import {
  completePersonalTask,
  createPersonalTask,
  listPersonalTasks,
  startPersonalTask,
  updatePersonalTask,
} from '../src/services/personalTasksService';
import { queryKeys } from '../src/services/queryKeys';
import * as hooks from '../src/services/hooks';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
  useRoute: () => ({ params: {} }),
}));

jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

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

const INITIAL_SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

describe('Mobile Personal Productivity — Phase 1', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('1. Validates personal task form and sends optional dates cleanly without arbitrary defaults', async () => {
    expect(
      validatePersonalTaskForm({
        title: '   ',
        startAt: null,
        dueAt: null,
        estimatedDurationText: '',
      }),
    ).toBe('Task title is required.');

    expect(
      validatePersonalTaskForm({
        title: 'Valid Task',
        startAt: new Date('2026-12-10T12:00:00.000Z'),
        dueAt: new Date('2026-12-10T10:00:00.000Z'),
        estimatedDurationText: '30',
      }),
    ).toBe('Due date & time cannot be earlier than start date & time.');

    expect(
      validatePersonalTaskForm({
        title: 'Learn React Native',
        startAt: null,
        dueAt: null,
        estimatedDurationText: '45',
      }),
    ).toBeNull();

    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          task: {
            id: 'pt-1',
            title: 'Learn React Native',
            priority: 'URGENT',
            status: 'NOT_STARTED',
            startAt: null,
            dueAt: null,
          },
        },
      },
    });

    const created = await createPersonalTask({
      title: 'Learn React Native',
      priority: 'URGENT',
      startAt: null,
      dueAt: null,
      estimatedDurationMinutes: 45,
      clientRequestId: 'pt-req-1',
    });

    expect(created.id).toBe('pt-1');
    expect(postSpy).toHaveBeenCalledWith(
      '/personal-tasks',
      expect.objectContaining({
        title: 'Learn React Native',
        priority: 'URGENT',
        startAt: null,
        dueAt: null,
      }),
    );
    postSpy.mockRestore();
  });

  it('2. Edits personal task and runs start & complete actions', async () => {
    const patchSpy = jest.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      data: {
        success: true,
        data: { task: { id: 'pt-1', title: 'Updated Goal', priority: 'HIGH' } },
      },
    });
    const postSpy = jest
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { task: { id: 'pt-1', status: 'IN_PROGRESS' } },
        },
      })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            task: {
              id: 'pt-1',
              status: 'COMPLETED',
              completedAt: '2026-12-07T12:00:00.000Z',
            },
          },
        },
      });

    const edited = await updatePersonalTask('pt-1', {
      title: 'Updated Goal',
      priority: 'HIGH',
    });
    expect(edited.title).toBe('Updated Goal');

    const started = await startPersonalTask('pt-1');
    expect(started.status).toBe('IN_PROGRESS');

    const completed = await completePersonalTask('pt-1');
    expect(completed.status).toBe('COMPLETED');
    expect(completed.completedAt).toBeTruthy();

    patchSpy.mockRestore();
    postSpy.mockRestore();
  });

  it('3. Sends filtering and sorting query params cleanly', async () => {
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: { tasks: [] },
        meta: { page: 1, limit: 50, total: 0, hasMore: false },
      },
    });

    await listPersonalTasks({
      view: 'overdue',
      search: 'exercise',
      priority: 'HIGH',
      categoryId: 'cat-1',
      dueDate: '2026-12-07',
      sortBy: 'priority',
      sortOrder: 'desc',
    });

    expect(getSpy).toHaveBeenCalledWith(
      '/personal-tasks',
      expect.objectContaining({
        params: expect.objectContaining({
          view: 'overdue',
          search: 'exercise',
          priority: 'HIGH',
          categoryId: 'cat-1',
          dueDate: '2026-12-07',
          sortBy: 'priority',
          sortOrder: 'desc',
        }),
      }),
    );
    getSpy.mockRestore();
  });

  it('4. Renders Loading, Empty, and API Error states in PersonalTaskListScreen', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const catSpy = jest
      .spyOn(hooks, 'usePersonalCategories')
      .mockReturnValue({ data: [] } as unknown as ReturnType<
        typeof hooks.usePersonalCategories
      >);

    // Loading state
    const tasksSpy = jest
      .spyOn(hooks, 'usePersonalTasks')
      .mockReturnValue({
        data: undefined,
        isLoading: true,
        error: null,
        refetch: jest.fn(),
      } as unknown as ReturnType<typeof hooks.usePersonalTasks>);

    const hasText = (substr: string) =>
      tree.root
        .findAll(
          node =>
            typeof node.props?.accessibilityLabel === 'string' &&
            node.props.accessibilityLabel.includes(substr),
        )
        .length > 0 ||
      tree.root
        .findAll(node =>
          node.children.some(
            c => typeof c === 'string' && c.includes(substr),
          ),
        )
        .length > 0;

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={INITIAL_SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <PersonalTaskListScreen />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });
    expect(hasText('Loading content')).toBe(true);

    // Empty state
    tasksSpy.mockReturnValue({
      data: { tasks: [], meta: { page: 1, limit: 50, total: 0, hasMore: false } },
      isLoading: false,
      error: null,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof hooks.usePersonalTasks>);

    await act(async () => {
      tree.update(
        <SafeAreaProvider initialMetrics={INITIAL_SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <PersonalTaskListScreen />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });
    expect(hasText('No matching personal tasks')).toBe(true);

    // API Error state
    const retryFn = jest.fn();
    tasksSpy.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: normalizeApiError(new Error('Network down')),
      refetch: retryFn,
    } as unknown as ReturnType<typeof hooks.usePersonalTasks>);

    await act(async () => {
      tree.update(
        <SafeAreaProvider initialMetrics={INITIAL_SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <PersonalTaskListScreen />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });
    expect(hasText('Could not load personal tasks')).toBe(true);

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
    catSpy.mockRestore();
    tasksSpy.mockRestore();
  });

  it('5. Invalidates personal cache keys across summary, list, and detail after mutation', async () => {
    const qc = new QueryClient();
    const invalidateSpy = jest.spyOn(qc, 'invalidateQueries');
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: { task: { id: 'pt-sync', status: 'COMPLETED' } },
      },
    });

    const Wrapper: React.FC = () => {
      const m = hooks.useCompletePersonalTaskMutation('pt-sync');
      React.useEffect(() => {
        m.mutate();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return null;
    };

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <QueryClientProvider client={qc}>
          <Wrapper />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise<void>(r => setTimeout(r, 30));
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['personal'] });
    expect(queryKeys.personalSummary[0]).toBe('personal');
    expect(queryKeys.personalTasks()[0]).toBe('personal');

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
    postSpy.mockRestore();
  });
});
