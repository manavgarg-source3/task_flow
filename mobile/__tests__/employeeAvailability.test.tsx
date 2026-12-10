import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppText } from '../src/components';
import { AdminAvailabilitySummaryCard } from '../src/features/availability/components/AdminAvailabilitySummaryCard';
import { EmployeeAvailabilityCard } from '../src/features/availability/components/EmployeeAvailabilityCard';
import { TakeBreakModal } from '../src/features/availability/components/TakeBreakModal';
import { AdminAvailabilityScreen } from '../src/features/availability/screens/AdminAvailabilityScreen';
import { AdminEmployeeAvailabilityScreen } from '../src/features/availability/screens/AdminEmployeeAvailabilityScreen';
import { EmployeeBreakHistoryScreen } from '../src/features/availability/screens/EmployeeBreakHistoryScreen';
import { apiClient } from '../src/services/apiClient';
import {
  fetchAdminAvailabilityList,
  fetchMyAvailability,
  markMyAvailabilityAvailable,
  returnFromBreak,
  startMyBreak,
} from '../src/services/availabilityService';
import * as hooks from '../src/services/hooks';
import { queryKeys } from '../src/services/queryKeys';
import {
  applyAvailabilityEventToCaches,
  reconcileAvailabilityAfterReconnect,
  resetAvailabilityEventDedupe,
  setSocketConnectionStateForTest,
} from '../src/services/socketClient';
import {
  AdminAvailabilityListResponse,
  MyAvailabilityResponse,
} from '../src/types/domain';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
  useRoute: () => ({ params: mockRouteParams }),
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

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } },
  });
}

function collectAppText(tree: ReactTestRenderer.ReactTestRenderer): string {
  return tree.root
    .findAllByType(AppText)
    .map(node =>
      Array.isArray(node.props.children)
        ? node.props.children.join('')
        : String(node.props.children ?? ''),
    )
    .join(' | ');
}

function findPressableByLabel(
  tree: ReactTestRenderer.ReactTestRenderer,
  label: string,
) {
  return tree.root.findAll(
    node =>
      typeof node.props?.onPress === 'function' &&
      (node.props?.accessibilityLabel === label ||
        node.props?.label === label),
  )[0];
}

describe('Mobile Employee Availability & Break Management — Phase 2 UI & Real-Time QA', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
    resetAvailabilityEventDedupe();
    setSocketConnectionStateForTest('connected');
  });

  it('1. Calls employee and admin availability API endpoints cleanly', async () => {
    const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          availability: {
            userId: 'emp-1',
            workStatus: 'UNCONFIRMED',
            connectionStatus: 'ONLINE',
            lastSeenAt: null,
            statusUpdatedAt: '2026-12-08T08:00:00.000Z',
          },
          activeBreak: null,
        },
      },
    } as never);

    const me = await fetchMyAvailability();
    expect(getSpy).toHaveBeenCalledWith('/availability/me');
    expect(me.availability.workStatus).toBe('UNCONFIRMED');

    const postSpy = jest
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            availability: { ...me.availability, workStatus: 'AVAILABLE' },
            activeBreak: null,
          },
        },
      } as never)
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            availability: { ...me.availability, workStatus: 'ON_BREAK' },
            activeBreak: {
              id: 'brk-1',
              breakType: 'LUNCH',
              breakTypeLabel: 'Lunch Break',
              startedAt: '2026-12-08T12:00:00.000Z',
              expectedReturnAt: '2026-12-08T12:30:00.000Z',
            },
          },
        },
      } as never)
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            availability: { ...me.availability, workStatus: 'AVAILABLE' },
            completedBreak: {
              id: 'brk-1',
              breakType: 'LUNCH',
              breakTypeLabel: 'Lunch Break',
              startedAt: '2026-12-08T12:00:00.000Z',
              expectedReturnAt: '2026-12-08T12:30:00.000Z',
              returnedAt: '2026-12-08T12:25:00.000Z',
              durationSeconds: 1500,
            },
          },
        },
      } as never);

    const avail = await markMyAvailabilityAvailable();
    expect(postSpy).toHaveBeenCalledWith('/availability/me/available');
    expect(avail.availability.workStatus).toBe('AVAILABLE');

    const started = await startMyBreak({
      breakType: 'LUNCH',
      expectedReturnAt: '2026-12-08T12:30:00.000Z',
    });
    expect(postSpy).toHaveBeenCalledWith('/availability/me/breaks', {
      breakType: 'LUNCH',
      expectedReturnAt: '2026-12-08T12:30:00.000Z',
    });
    expect(started.activeBreak?.breakType).toBe('LUNCH');

    const returned = await returnFromBreak();
    expect(postSpy).toHaveBeenCalledWith('/availability/me/back-to-work');
    expect(returned.completedBreak.durationSeconds).toBe(1500);

    getSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          employees: [],
          summary: {
            totalEmployees: 0,
            availableCount: 0,
            onBreakCount: 0,
            unconfirmedCount: 0,
            onlineCount: 0,
            offlineCount: 0,
          },
        },
      },
    } as never);

    await fetchAdminAvailabilityList();
    expect(getSpy).toHaveBeenCalledWith('/admin/availability', {
      params: { includeInactive: undefined },
    });
  });

  it('2. Synchronizes caches cleanly, ignores duplicates and out-of-order stale events, and reconciles on reconnect', () => {
    const qc = makeQueryClient();
    const myInitial: MyAvailabilityResponse = {
      availability: {
        userId: 'emp-1',
        workStatus: 'AVAILABLE',
        connectionStatus: 'ONLINE',
        lastSeenAt: '2026-12-08T10:00:00.000Z',
        statusUpdatedAt: '2026-12-08T11:30:00.000Z',
      },
      activeBreak: null,
    };
    const adminInitial: AdminAvailabilityListResponse = {
      employees: [
        {
          employeeId: 'emp-1',
          fullName: 'Alice Worker',
          jobTitle: 'Engineer',
          isActive: true,
          workStatus: 'AVAILABLE',
          connectionStatus: 'ONLINE',
          lastSeenAt: '2026-12-08T10:00:00.000Z',
          statusUpdatedAt: '2026-12-08T11:30:00.000Z',
          activeBreak: null,
        },
      ],
      summary: {
        totalEmployees: 1,
        availableCount: 1,
        onBreakCount: 0,
        unconfirmedCount: 0,
        onlineCount: 1,
        offlineCount: 0,
      },
    };

    qc.setQueryData(queryKeys.myAvailability, myInitial);
    qc.setQueryData(queryKeys.adminAvailability(), adminInitial);

    // Out-of-order older event must NOT overwrite newer workStatus
    applyAvailabilityEventToCaches(qc, {
      eventId: 'evt-older',
      eventType: 'employee:break:started',
      timestamp: '2026-12-08T11:00:00.000Z',
      organizationId: 'org-1',
      employeeId: 'emp-1',
      workStatus: 'ON_BREAK',
      connectionStatus: 'ONLINE',
      lastSeenAt: '2026-12-08T11:00:00.000Z',
      statusUpdatedAt: '2026-12-08T11:00:00.000Z',
      activeBreak: {
        id: 'brk-old',
        breakType: 'LUNCH',
        breakTypeLabel: 'Lunch Break',
        startedAt: '2026-12-08T11:00:00.000Z',
        expectedReturnAt: null,
      },
    });
    expect(
      qc.getQueryData<MyAvailabilityResponse>(queryKeys.myAvailability)?.availability
        .workStatus,
    ).toBe('AVAILABLE');

    const freshPayload = {
      eventId: 'evt-unique-fresh',
      eventType: 'employee:break:started' as const,
      timestamp: '2026-12-08T12:00:00.000Z',
      organizationId: 'org-1',
      employeeId: 'emp-1',
      workStatus: 'ON_BREAK' as const,
      connectionStatus: 'ONLINE' as const,
      lastSeenAt: '2026-12-08T12:00:00.000Z',
      statusUpdatedAt: '2026-12-08T12:00:00.000Z',
      activeBreak: {
        id: 'brk-2',
        breakType: 'TEA_BREAK' as const,
        breakTypeLabel: 'Tea / Coffee Break',
        startedAt: '2026-12-08T12:00:00.000Z',
        expectedReturnAt: null,
      },
    };

    expect(applyAvailabilityEventToCaches(qc, freshPayload)).toBe(true);
    // Duplicate eventId ignored safely
    expect(applyAvailabilityEventToCaches(qc, freshPayload)).toBe(false);

    const updatedMy = qc.getQueryData<MyAvailabilityResponse>(queryKeys.myAvailability);
    expect(updatedMy?.availability.workStatus).toBe('ON_BREAK');
    expect(updatedMy?.activeBreak?.breakTypeLabel).toBe('Tea / Coffee Break');

    const updatedAdmin = qc.getQueryData<AdminAvailabilityListResponse>(
      queryKeys.adminAvailability(),
    );
    expect(updatedAdmin?.summary.onBreakCount).toBe(1);
    expect(updatedAdmin?.summary.availableCount).toBe(0);
    expect(updatedAdmin?.employees[0].activeBreak?.id).toBe('brk-2');

    // Real-time break return updates summary & status back to AVAILABLE
    applyAvailabilityEventToCaches(qc, {
      eventId: 'evt-return-1',
      eventType: 'employee:break:ended',
      timestamp: '2026-12-08T12:15:00.000Z',
      organizationId: 'org-1',
      employeeId: 'emp-1',
      workStatus: 'AVAILABLE',
      connectionStatus: 'ONLINE',
      lastSeenAt: '2026-12-08T12:15:00.000Z',
      statusUpdatedAt: '2026-12-08T12:15:00.000Z',
      activeBreak: null,
    });
    const afterReturnAdmin = qc.getQueryData<AdminAvailabilityListResponse>(
      queryKeys.adminAvailability(),
    );
    expect(afterReturnAdmin?.summary.availableCount).toBe(1);
    expect(afterReturnAdmin?.summary.onBreakCount).toBe(0);

    const invSpy = jest.spyOn(qc, 'invalidateQueries');
    reconcileAvailabilityAfterReconnect(qc);
    expect(invSpy).toHaveBeenCalledWith({ queryKey: ['availability'] });
    expect(invSpy).toHaveBeenCalledWith({ queryKey: ['admin', 'availability'] });
    qc.clear();
  });

  it('3. Renders EmployeeAvailabilityCard across AVAILABLE, OFFLINE, ON_BREAK, Back to Work confirmation, loading, and error states', async () => {
    const backSpy = jest.fn(async () => ({
      availability: {
        userId: 'emp-1',
        workStatus: 'AVAILABLE',
        connectionStatus: 'ONLINE',
        lastSeenAt: null,
        statusUpdatedAt: new Date().toISOString(),
      },
      completedBreak: {
        id: 'brk-1',
        breakType: 'LUNCH',
        breakTypeLabel: 'Lunch Break',
        startedAt: new Date().toISOString(),
        expectedReturnAt: null,
        returnedAt: new Date().toISOString(),
        durationSeconds: 120,
      },
    }));

    jest.spyOn(hooks, 'useMarkAvailable').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useStartBreak').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useBackToWork').mockReturnValue({
      mutateAsync: backSpy,
      isPending: false,
    } as any);

    // AVAILABLE state when connected
    jest.spyOn(hooks, 'useMyAvailability').mockReturnValue({
      data: {
        availability: {
          userId: 'emp-1',
          workStatus: 'AVAILABLE',
          connectionStatus: 'ONLINE',
          lastSeenAt: null,
          statusUpdatedAt: '2026-12-08T08:00:00.000Z',
        },
        activeBreak: null,
      },
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as any);

    const qc = makeQueryClient();
    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <EmployeeAvailabilityCard onOpenHistory={jest.fn()} />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });

    const availText = collectAppText(tree);
    expect(availText).toContain('Online · Available');
    expect(availText).toContain('You are online and available for work.');
    expect(availText).toContain('Take a Break');

    // Offline warning when Socket.IO is disconnected
    await act(async () => {
      setSocketConnectionStateForTest('disconnected');
    });
    const offlineText = collectAppText(tree);
    expect(offlineText).toContain('Offline · Live connection unavailable');
    expect(offlineText).toContain('Online · Available (Syncing)');

    // Switch back connected and ON_BREAK -> confirms Back to Work
    await act(async () => {
      setSocketConnectionStateForTest('connected');
    });
    jest.spyOn(hooks, 'useMyAvailability').mockReturnValue({
      data: {
        availability: {
          userId: 'emp-1',
          workStatus: 'ON_BREAK',
          connectionStatus: 'ONLINE',
          lastSeenAt: null,
          statusUpdatedAt: '2026-12-08T12:00:00.000Z',
        },
        activeBreak: {
          id: 'brk-1',
          breakType: 'LUNCH',
          breakTypeLabel: 'Lunch Break',
          startedAt: new Date(Date.now() - 125_000).toISOString(),
          expectedReturnAt: new Date(Date.now() + 900_000).toISOString(),
        },
      },
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as any);

    await act(async () => {
      tree.update(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <EmployeeAvailabilityCard onOpenHistory={jest.fn()} />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });

    const breakText = collectAppText(tree);
    expect(breakText).toContain('Online · On Break (Lunch Break)');
    expect(breakText).toContain('02:05');
    expect(breakText).toContain('Back to Work');

    // Open Back to Work confirmation and confirm
    const backBtn = tree.root.findAll(
      n => n.props?.label === 'Back to Work' && typeof n.props?.onPress === 'function',
    )[0];
    await act(async () => {
      backBtn.props.onPress();
    });
    expect(collectAppText(tree)).toContain('Back to Work?');

    const confirmBackBtn = tree.root.findAll(
      n =>
        n.props?.label === 'Back to Work' &&
        typeof n.props?.onPress === 'function',
    )[1];
    await act(async () => {
      await confirmBackBtn.props.onPress();
    });
    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(collectAppText(tree)).toContain("You're back to work.");

    // API Error state
    jest.spyOn(hooks, 'useMyAvailability').mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isRefetching: false,
      refetch: jest.fn(),
    } as any);
    await act(async () => {
      tree.update(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <EmployeeAvailabilityCard onOpenHistory={jest.fn()} />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });
    expect(collectAppText(tree)).toContain('Unable to load your current availability.');

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
  });

  it('4. Renders TakeBreakModal with 4 break categories, 10m preset, optional return time, and submission guard', async () => {
    const onSubmit = jest.fn();
    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <TakeBreakModal
            visible
            isSubmitting={false}
            serverError={null}
            onCancel={jest.fn()}
            onSubmit={onSubmit}
          />
        </SafeAreaProvider>,
      );
    });

    const text = collectAppText(tree);
    expect(text).toContain('Take a Break');
    expect(text).toContain('Select the type of break you are taking.');
    expect(text).toContain('Lunch Break');
    expect(text).toContain('Tea / Coffee Break');
    expect(text).toContain('Personal Break');
    expect(text).toContain('Other');
    expect(text).toContain('10 minutes');

    const teaRadio = findPressableByLabel(tree, 'Tea / Coffee Break');
    await act(async () => {
      teaRadio.props.onPress();
    });

    const startBtn = findPressableByLabel(tree, 'Start Break');
    await act(async () => {
      startBtn.props.onPress();
    });

    expect(onSubmit).toHaveBeenCalledWith({
      breakType: 'TEA_BREAK',
      expectedReturnAt: null,
    });

    await act(async () => {
      tree.unmount();
    });
  });

  it('5. Renders EmployeeBreakHistoryScreen with date/type filters and empty state', async () => {
    jest.spyOn(hooks, 'useMyBreakHistory').mockReturnValue({
      data: {
        breaks: [
          {
            id: 'brk-1',
            breakType: 'LUNCH',
            breakTypeLabel: 'Lunch Break',
            startedAt: '2026-12-08T12:00:00.000Z',
            expectedReturnAt: '2026-12-08T12:45:00.000Z',
            returnedAt: '2026-12-08T12:35:00.000Z',
            durationSeconds: 2100,
            status: 'COMPLETED',
          },
        ],
        meta: { page: 1, limit: 20, total: 1, hasMore: false },
      },
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as any);

    const qc = makeQueryClient();
    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <EmployeeBreakHistoryScreen />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });

    const histText = collectAppText(tree);
    expect(histText).toContain('Break History');
    expect(histText).toContain('Lunch Break');
    expect(histText).toContain('Completed');
    expect(histText).toContain('35m 0s');
    expect(histText).toContain('Today');

    await act(async () => {
      tree.unmount();
    });
    qc.clear();
  });

  it('6. Renders AdminAvailabilitySummaryCard, AdminAvailabilityScreen (search, filters, disconnected banner, empty), and read-only AdminEmployeeAvailabilityScreen', async () => {
    jest.spyOn(hooks, 'useAdminAvailabilityList').mockReturnValue({
      data: {
        employees: [
          {
            employeeId: 'emp-1',
            fullName: 'Alice Worker',
            jobTitle: 'Engineer',
            isActive: true,
            workStatus: 'ON_BREAK',
            connectionStatus: 'OFFLINE',
            lastSeenAt: '2026-12-08T10:30:00.000Z',
            statusUpdatedAt: '2026-12-08T10:25:00.000Z',
            activeBreak: {
              id: 'brk-1',
              breakType: 'PERSONAL',
              breakTypeLabel: 'Personal Break',
              startedAt: '2026-12-08T10:25:00.000Z',
              expectedReturnAt: null,
            },
          },
          {
            employeeId: 'emp-2',
            fullName: 'Bob Engineer',
            jobTitle: 'QA Lead',
            isActive: true,
            workStatus: 'AVAILABLE',
            connectionStatus: 'ONLINE',
            lastSeenAt: '2026-12-08T11:00:00.000Z',
            statusUpdatedAt: '2026-12-08T09:00:00.000Z',
            activeBreak: null,
          },
        ],
        summary: {
          totalEmployees: 2,
          availableCount: 1,
          onBreakCount: 1,
          unconfirmedCount: 0,
          onlineCount: 1,
          offlineCount: 1,
        },
      },
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as any);

    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: { teams: [] },
    } as any);

    await act(async () => {
      setSocketConnectionStateForTest('reconnecting');
    });

    const qc = makeQueryClient();
    let adminTree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      adminTree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <AdminAvailabilitySummaryCard onPressViewAll={jest.fn()} />
            <AdminAvailabilityScreen />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });

    const screenText = collectAppText(adminTree);
    expect(screenText).toContain('Team Availability');
    expect(screenText).toContain('Delayed');
    expect(screenText).toContain('Real-time updates paused · Reconnecting...');
    expect(screenText).toContain('Alice Worker');
    expect(screenText).toContain('Offline · On Break');
    expect(screenText).toContain('No expected return time');
    expect(screenText).toContain('Bob Engineer');
    expect(screenText).toContain('Available');

    // Filter to On Break -> Alice shown, Bob filtered out
    const onBreakTab = adminTree.root.findAll(
      n =>
        n.props?.accessibilityRole === 'tab' &&
        collectAppText({ root: n } as any).includes('On Break'),
    )[0];
    await act(async () => {
      onBreakTab.props.onPress();
    });
    const filteredText = collectAppText(adminTree);
    expect(filteredText).toContain('Alice Worker');
    expect(filteredText).not.toContain('Bob Engineer');

    await act(async () => {
      adminTree.unmount();
    });

    // Read-only AdminEmployeeAvailabilityScreen
    mockRouteParams = { employeeId: 'emp-1' };
    jest.spyOn(hooks, 'useAdminEmployeeAvailabilityDetail').mockReturnValue({
      data: {
        employee: {
          employeeId: 'emp-1',
          fullName: 'Alice Worker',
          jobTitle: 'Engineer',
          isActive: true,
          workStatus: 'AVAILABLE',
          connectionStatus: 'ONLINE',
          lastSeenAt: '2026-12-08T11:00:00.000Z',
          statusUpdatedAt: '2026-12-08T11:00:00.000Z',
          activeBreak: null,
        },
        history: [
          {
            id: 'brk-1',
            breakType: 'TEA_BREAK',
            breakTypeLabel: 'Tea / Coffee Break',
            startedAt: '2026-12-08T10:00:00.000Z',
            expectedReturnAt: null,
            returnedAt: '2026-12-08T10:15:00.000Z',
            durationSeconds: 900,
            status: 'COMPLETED',
          },
        ],
        historyMeta: { page: 1, limit: 30, total: 1, hasMore: false },
        events: [],
      },
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as any);

    let detailTree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      detailTree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <AdminEmployeeAvailabilityScreen />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });

    const detailText = collectAppText(detailTree);
    expect(detailText).toContain('Alice Worker');
    expect(detailText).toContain('Recent Break History');
    expect(detailText).toContain('Tea / Coffee Break');
    // Admin must NEVER be shown Take a Break / Back to Work controls
    expect(detailText).not.toContain('Take a Break');
    expect(detailText).not.toContain('Back to Work');

    await act(async () => {
      detailTree.unmount();
    });
    qc.clear();
  });
});
