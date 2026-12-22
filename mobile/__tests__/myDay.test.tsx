import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppText } from '../src/components';
import { MyDayScreen } from '../src/features/personal/screens/MyDayScreen';
import {
  classifyMyDayTask,
  computeMyDayProgress,
  filterMyDayTasks,
  selectMyDayTasksForDate,
  shiftDateKey,
  sortMyDayTasks,
} from '../src/features/personal/utils/myDayUtils';
import * as personalTasksService from '../src/services/personalTasksService';
import * as tasksService from '../src/services/tasksService';
import { PersonalTaskRecord } from '../src/types/domain';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
  }),
}));

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
}));

jest.mock('../src/services/personalReminderScheduler', () => ({
  reconcilePersonalReminderTriggers: jest.fn(async () => undefined),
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

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function makeLocalIso(dateKey: string, hour: number, minute: number = 0): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).toISOString();
}

function makeTask(
  overrides: Partial<PersonalTaskRecord> & { id: string; title: string },
): PersonalTaskRecord {
  return {
    id: overrides.id,
    title: overrides.title,
    description: overrides.description ?? null,
    categoryId: overrides.categoryId ?? null,
    category: overrides.category ?? null,
    priority: overrides.priority ?? 'NORMAL',
    status: overrides.status ?? 'NOT_STARTED',
    isOverdue: overrides.isOverdue ?? false,
    startAt: overrides.startAt ?? null,
    dueAt: overrides.dueAt ?? null,
    estimatedDurationMinutes: overrides.estimatedDurationMinutes ?? null,
    completedAt: overrides.completedAt ?? null,
    cancelledAt: overrides.cancelledAt ?? null,
    recurrence: overrides.recurrence ?? null,
    createdAt: overrides.createdAt ?? '2026-12-01T08:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-01T08:00:00.000Z',
  };
}

function createTestClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
}

async function flushPromises() {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) {
      await new Promise<void>(resolve => setTimeout(() => resolve(), 0));
    }
  });
}

function getAllText(root: ReactTestRenderer.ReactTestInstance): string[] {
  return root
    .findAllByType(AppText)
    .map(node => {
      const children = node.props.children;
      if (Array.isArray(children)) {
        return children.join('');
      }
      return children === undefined || children === null ? '' : String(children);
    });
}

describe('My Day utilities (myDayUtils)', () => {
  const todayKey = '2026-12-21';
  const yesterdayKey = '2026-12-20';
  const tomorrowKey = '2026-12-22';

  it('orders overdue pending -> today pending -> upcoming pending -> completed and keeps due time order', () => {
    const completedEarly = makeTask({
      id: 'done-1',
      title: 'Completed early',
      status: 'COMPLETED',
      dueAt: makeLocalIso(todayKey, 8, 0),
      completedAt: makeLocalIso(todayKey, 8, 30),
    });
    const upcomingTask = makeTask({
      id: 'upcoming-1',
      title: 'Tomorrow preparation',
      dueAt: makeLocalIso(tomorrowKey, 9, 0),
    });
    const todayLate = makeTask({
      id: 'today-2',
      title: 'Afternoon errands',
      dueAt: makeLocalIso(todayKey, 16, 0),
    });
    const todayEarly = makeTask({
      id: 'today-1',
      title: 'Morning review',
      dueAt: makeLocalIso(todayKey, 10, 0),
    });
    const overdueSecond = makeTask({
      id: 'overdue-2',
      title: 'Yesterday afternoon call',
      dueAt: makeLocalIso(yesterdayKey, 15, 0),
      isOverdue: true,
    });
    const overdueFirst = makeTask({
      id: 'overdue-1',
      title: 'Yesterday morning report',
      dueAt: makeLocalIso(yesterdayKey, 9, 0),
      isOverdue: true,
    });

    const sorted = sortMyDayTasks(
      [
        completedEarly,
        upcomingTask,
        todayLate,
        overdueSecond,
        todayEarly,
        overdueFirst,
      ],
      todayKey,
    );

    expect(sorted.map(t => t.id)).toEqual([
      'overdue-1',
      'overdue-2',
      'today-1',
      'today-2',
      'upcoming-1',
      'done-1',
    ]);
  });

  it('moves completed tasks to Completed and reopened tasks back to their pending tier', () => {
    const overdue = makeTask({
      id: 't1',
      title: 'Overdue note',
      dueAt: makeLocalIso(yesterdayKey, 11, 0),
      isOverdue: true,
    });
    const today = makeTask({
      id: 't2',
      title: 'Today focus',
      dueAt: makeLocalIso(todayKey, 14, 0),
    });

    // Complete t1 -> moves below t2
    const afterComplete = sortMyDayTasks(
      [
        { ...overdue, status: 'COMPLETED', completedAt: makeLocalIso(todayKey, 12, 0) },
        today,
      ],
      todayKey,
    );
    expect(afterComplete.map(t => t.id)).toEqual(['t2', 't1']);
    expect(classifyMyDayTask(afterComplete[1], todayKey)).toBe('COMPLETED');

    // Reopen t1 -> moves back above t2 as overdue
    const afterReopen = sortMyDayTasks(
      [
        { ...overdue, status: 'NOT_STARTED', completedAt: null },
        today,
      ],
      todayKey,
    );
    expect(afterReopen.map(t => t.id)).toEqual(['t1', 't2']);
    expect(classifyMyDayTask(afterReopen[0], todayKey)).toBe('OVERDUE');
  });

  it('handles date selection without leaking future tasks into Today', () => {
    const tasks = [
      makeTask({
        id: 'overdue',
        title: 'Yesterday pending',
        dueAt: makeLocalIso(yesterdayKey, 10, 0),
        isOverdue: true,
      }),
      makeTask({
        id: 'today',
        title: 'Today pending',
        dueAt: makeLocalIso(todayKey, 11, 0),
      }),
      makeTask({
        id: 'future',
        title: 'Tomorrow future',
        dueAt: makeLocalIso(tomorrowKey, 9, 0),
      }),
      makeTask({
        id: 'cancelled',
        title: 'Cancelled task',
        status: 'CANCELLED',
        dueAt: makeLocalIso(todayKey, 12, 0),
      }),
    ];

    const todayList = selectMyDayTasksForDate(tasks, todayKey, todayKey);
    expect(todayList.map(t => t.id)).toEqual(['overdue', 'today']);

    const tomorrowList = selectMyDayTasksForDate(tasks, tomorrowKey, todayKey);
    expect(tomorrowList.map(t => t.id)).toEqual(['future']);

    const yesterdayList = selectMyDayTasksForDate(tasks, yesterdayKey, todayKey);
    expect(yesterdayList.map(t => t.id)).toEqual(['overdue']);
  });

  it('filters All, Pending, Completed, Overdue and calculates progress accurately', () => {
    const list = [
      makeTask({
        id: 'over',
        title: 'Late item',
        dueAt: makeLocalIso(yesterdayKey, 9, 0),
        isOverdue: true,
      }),
      makeTask({
        id: 'pend',
        title: 'Pending today',
        dueAt: makeLocalIso(todayKey, 13, 0),
      }),
      makeTask({
        id: 'done',
        title: 'Done today',
        status: 'COMPLETED',
        dueAt: makeLocalIso(todayKey, 9, 0),
        completedAt: makeLocalIso(todayKey, 10, 0),
      }),
      makeTask({
        id: 'canc',
        title: 'Cancelled',
        status: 'CANCELLED',
        dueAt: makeLocalIso(todayKey, 15, 0),
      }),
    ];

    expect(filterMyDayTasks(list, 'ALL', todayKey)).toHaveLength(4);
    expect(filterMyDayTasks(list, 'PENDING', todayKey).map(t => t.id)).toEqual([
      'over',
      'pend',
    ]);
    expect(
      filterMyDayTasks(list, 'COMPLETED', todayKey).map(t => t.id),
    ).toEqual(['done']);
    expect(filterMyDayTasks(list, 'OVERDUE', todayKey).map(t => t.id)).toEqual([
      'over',
    ]);

    expect(computeMyDayProgress([])).toEqual({
      total: 0,
      completed: 0,
      pending: 0,
      percentage: 0,
    });
    expect(computeMyDayProgress(list)).toEqual({
      total: 3,
      completed: 1,
      pending: 2,
      percentage: 33,
    });
  });
});

describe('MyDayScreen integration', () => {
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    '0',
  )}-${String(now.getDate()).padStart(2, '0')}`;
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const tomorrowKey = shiftDateKey(todayKey, 1);

  const activeRenderers: ReactTestRenderer.ReactTestRenderer[] = [];
  const activeClients: QueryClient[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    for (const r of activeRenderers.splice(0)) {
      act(() => {
        r.unmount();
      });
    }
    for (const c of activeClients.splice(0)) {
      c.clear();
    }
    jest.restoreAllMocks();
  });

  function buildSampleTasks(): PersonalTaskRecord[] {
    return [
      makeTask({
        id: 'done-task',
        title: 'Completed morning reading',
        status: 'COMPLETED',
        priority: 'LOW',
        dueAt: makeLocalIso(todayKey, 8, 0),
        completedAt: makeLocalIso(todayKey, 8, 45),
      }),
      makeTask({
        id: 'today-task',
        title: 'Prepare personal sprint notes',
        status: 'NOT_STARTED',
        priority: 'HIGH',
        dueAt: makeLocalIso(todayKey, 15, 0),
      }),
      makeTask({
        id: 'overdue-task',
        title: 'Follow up gym membership',
        status: 'NOT_STARTED',
        priority: 'URGENT',
        dueAt: makeLocalIso(yesterdayKey, 11, 0),
        isOverdue: true,
      }),
      makeTask({
        id: 'tomorrow-task',
        title: 'Tomorrow dentist visit',
        status: 'NOT_STARTED',
        priority: 'NORMAL',
        dueAt: makeLocalIso(tomorrowKey, 10, 0),
      }),
    ];
  }

  function renderMyDay(client = createTestClient()) {
    activeClients.push(client);
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      renderer = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={client}>
            <MyDayScreen />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });
    activeRenderers.push(renderer);
    return { renderer, client };
  }

  it('renders ordered pending/completed tasks, excludes future tasks on Today, shows live progress, and keeps org tasks separate', async () => {
    const initialTasks = buildSampleTasks();
    const listPersonalSpy = jest
      .spyOn(personalTasksService, 'listPersonalTasks')
      .mockResolvedValue({
        tasks: initialTasks,
        meta: { page: 1, limit: 100, total: 4, hasMore: false },
      });
    const listOrgSpy = jest.spyOn(tasksService, 'listEmployeeTasks');

    const { renderer } = renderMyDay();
    await flushPromises();

    expect(listPersonalSpy).toHaveBeenCalledTimes(1);
    expect(listOrgSpy).not.toHaveBeenCalled();

    const texts = getAllText(renderer.root);
    expect(texts).toContain('1 of 3 completed');
    expect(texts).toContain('33%');
    expect(texts).toContain('Follow up gym membership');
    expect(texts).toContain('Prepare personal sprint notes');
    expect(texts).toContain('Completed morning reading');
    expect(texts).not.toContain('Tomorrow dentist visit');

    // Overdue must appear before Today, and Completed must appear after Today
    const overdueIdx = texts.indexOf('Follow up gym membership');
    const todayIdx = texts.indexOf('Prepare personal sprint notes');
    const doneIdx = texts.indexOf('Completed morning reading');
    expect(overdueIdx).toBeGreaterThan(-1);
    expect(todayIdx).toBeGreaterThan(overdueIdx);
    expect(doneIdx).toBeGreaterThan(todayIdx);
  });

  it('completes a pending task via checkbox, moves it to completed, and reopens a completed task back to pending', async () => {
    let serverTasks = buildSampleTasks();

    jest
      .spyOn(personalTasksService, 'listPersonalTasks')
      .mockImplementation(async () => ({
        tasks: serverTasks.map(t => ({ ...t })),
        meta: {
          page: 1,
          limit: 100,
          total: serverTasks.length,
          hasMore: false,
        },
      }));

    const completeSpy = jest
      .spyOn(personalTasksService, 'completePersonalTask')
      .mockImplementation(async id => {
        serverTasks = serverTasks.map(t =>
          t.id === id
            ? {
                ...t,
                status: 'COMPLETED',
                completedAt: makeLocalIso(todayKey, 16, 0),
                isOverdue: false,
              }
            : t,
        );
        return serverTasks.find(t => t.id === id)!;
      });

    const reopenSpy = jest
      .spyOn(personalTasksService, 'reopenPersonalTask')
      .mockImplementation(async id => {
        serverTasks = serverTasks.map(t =>
          t.id === id
            ? {
                ...t,
                status: 'NOT_STARTED',
                completedAt: null,
              }
            : t,
        );
        return serverTasks.find(t => t.id === id)!;
      });

    const { renderer } = renderMyDay();
    await flushPromises();

    // Check "Prepare personal sprint notes"
    const todayCheckbox = renderer.root.findByProps({
      testID: 'my-day-checkbox-today-task',
    });
    await act(async () => {
      todayCheckbox.props.onPress();
    });
    await flushPromises();

    expect(completeSpy).toHaveBeenCalledWith('today-task');
    let texts = getAllText(renderer.root);
    expect(texts).toContain('2 of 3 completed');
    expect(texts).toContain('67%');

    // Uncheck "Completed morning reading" -> moves back to Pending section before completed task
    const doneCheckbox = renderer.root.findByProps({
      testID: 'my-day-checkbox-done-task',
    });
    await act(async () => {
      doneCheckbox.props.onPress();
    });
    await flushPromises();

    expect(reopenSpy).toHaveBeenCalledWith('done-task');
    texts = getAllText(renderer.root);
    expect(texts).toContain('1 of 3 completed');
    expect(texts).toContain('33%');

    const reopenedIdx = texts.indexOf('Completed morning reading');
    const nowCompletedIdx = texts.indexOf('Prepare personal sprint notes');
    expect(reopenedIdx).toBeGreaterThan(-1);
    expect(nowCompletedIdx).toBeGreaterThan(reopenedIdx);
  });

  it('supports date navigation (next, prev, jump back to Today) and filter tabs', async () => {
    jest.spyOn(personalTasksService, 'listPersonalTasks').mockResolvedValue({
      tasks: buildSampleTasks(),
      meta: { page: 1, limit: 100, total: 4, hasMore: false },
    });

    const { renderer } = renderMyDay();
    await flushPromises();

    // Navigate to Tomorrow
    const nextBtn = renderer.root.findByProps({ testID: 'my-day-next-day' });
    await act(async () => {
      nextBtn.props.onPress();
    });
    let texts = getAllText(renderer.root);
    expect(texts).toContain('Tomorrow dentist visit');
    expect(texts).not.toContain('Prepare personal sprint notes');
    expect(texts).toContain('0 of 1 completed');

    // Navigate back to Today via date label press
    const dateBtn = renderer.root.findByProps({ testID: 'my-day-date-label' });
    await act(async () => {
      dateBtn.props.onPress();
    });
    texts = getAllText(renderer.root);
    expect(texts).toContain('Prepare personal sprint notes');
    expect(texts).not.toContain('Tomorrow dentist visit');

    // Filter to Overdue
    const overdueChip = renderer.root.find(
      node =>
        node.props.accessibilityRole === 'tab' &&
        node.findAllByType(AppText).some(t =>
          String(t.props.children).startsWith('Overdue'),
        ),
    );
    await act(async () => {
      overdueChip.props.onPress();
    });
    texts = getAllText(renderer.root);
    expect(texts).toContain('Follow up gym membership');
    expect(texts).not.toContain('Prepare personal sprint notes');
    expect(texts).not.toContain('Completed morning reading');

    // Filter to Completed
    const completedChip = renderer.root.find(
      node =>
        node.props.accessibilityRole === 'tab' &&
        node.findAllByType(AppText).some(t =>
          String(t.props.children).startsWith('Completed'),
        ),
    );
    await act(async () => {
      completedChip.props.onPress();
    });
    texts = getAllText(renderer.root);
    expect(texts).toContain('Completed morning reading');
    expect(texts).not.toContain('Follow up gym membership');
  });

  it('rolls back optimistic completion and surfaces an inline error banner when API fails', async () => {
    jest.spyOn(personalTasksService, 'listPersonalTasks').mockResolvedValue({
      tasks: buildSampleTasks(),
      meta: { page: 1, limit: 100, total: 4, hasMore: false },
    });
    jest
      .spyOn(personalTasksService, 'completePersonalTask')
      .mockRejectedValue(new Error('Network offline: unable to save'));

    const { renderer } = renderMyDay();
    await flushPromises();

    const todayCheckbox = renderer.root.findByProps({
      testID: 'my-day-checkbox-today-task',
    });
    await act(async () => {
      todayCheckbox.props.onPress();
    });
    await flushPromises();

    const texts = getAllText(renderer.root);
    expect(texts).toContain('Network offline: unable to save');
    // Rolled back progress and checkbox state
    expect(texts).toContain('1 of 3 completed');
    expect(texts).toContain('33%');
    const checkboxAfterRollback = renderer.root.findByProps({
      testID: 'my-day-checkbox-today-task',
    });
    expect(checkboxAfterRollback.props.accessibilityState.checked).toBe(false);
  });

  it('shows ErrorState with retry when initial task loading fails', async () => {
    const listSpy = jest
      .spyOn(personalTasksService, 'listPersonalTasks')
      .mockRejectedValueOnce(new Error('Server timeout'))
      .mockResolvedValueOnce({
        tasks: buildSampleTasks(),
        meta: { page: 1, limit: 100, total: 4, hasMore: false },
      });

    const { renderer } = renderMyDay();
    await flushPromises();

    let texts = getAllText(renderer.root);
    expect(texts).toContain('Could not load My Day');
    expect(texts).toContain('Server timeout');

    const retryBtn = renderer.root.find(
      node =>
        node.props.accessibilityRole === 'button' &&
        node.findAllByType(AppText).some(t => t.props.children === 'Try Again'),
    );
    await act(async () => {
      retryBtn.props.onPress();
    });
    await flushPromises();

    expect(listSpy).toHaveBeenCalledTimes(2);
    texts = getAllText(renderer.root);
    expect(texts).toContain('Prepare personal sprint notes');
  });
});
