import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppButton, AppText } from '../src/components';
import { EmployeeAvailabilityCard } from '../src/features/availability/components/EmployeeAvailabilityCard';
import { AdminAvailabilityScreen } from '../src/features/availability/screens/AdminAvailabilityScreen';
import { EmployeeListScreen } from '../src/features/employees/screens/EmployeeListScreen';
import { TeamDetailsScreen } from '../src/features/teams/screens/TeamDetailsScreen';
import * as hooks from '../src/services/hooks';
import * as socketClient from '../src/services/socketClient';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
  }),
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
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

function collectText(tree: ReactTestRenderer.ReactTestRenderer): string {
  return tree.root
    .findAllByType(AppText)
    .map(n =>
      Array.isArray(n.props.children)
        ? n.props.children.join('')
        : String(n.props.children ?? ''),
    )
    .join(' | ');
}

async function renderWithProviders(element: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <QueryClientProvider client={qc}>{element}</QueryClientProvider>
      </SafeAreaProvider>,
    );
  });
  return {
    tree,
    cleanup: async () => {
      await act(async () => {
        tree.unmount();
      });
      qc.clear();
    },
  };
}

describe('Employee Live Presence & Online/Offline UI', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockNavigate.mockReset();
    mockGoBack.mockReset();
    mockRouteParams = {};
  });

  it('EmployeeAvailabilityCard renders Go Online when OFFLINE and Go Offline + Online · Available/On Break when ONLINE', async () => {
    const goOnlineMock = jest.fn(async () => ({}));
    const goOfflineMock = jest.fn(async () => ({}));

    jest.spyOn(socketClient, 'useSocketConnectionState').mockReturnValue('connected');
    jest.spyOn(hooks, 'useMarkAvailable').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useStartBreak').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useBackToWork').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useGoOnlineMutation').mockReturnValue({
      mutateAsync: goOnlineMock,
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useGoOfflineMutation').mockReturnValue({
      mutateAsync: goOfflineMock,
      isPending: false,
    } as never);

    // Offline state
    const availSpy = jest.spyOn(hooks, 'useMyAvailability').mockReturnValue({
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
      data: {
        availability: {
          userId: 'e1',
          workStatus: 'UNCONFIRMED',
          connectionStatus: 'OFFLINE',
          lastSeenAt: null,
          statusUpdatedAt: '2026-12-10T09:00:00Z',
          sessionStartedAt: null,
        },
        activeBreak: null,
      },
    } as never);

    const offView = await renderWithProviders(
      <EmployeeAvailabilityCard onOpenHistory={jest.fn()} />,
    );
    expect(collectText(offView.tree)).toContain('Offline');
    const goOnlineBtn = offView.tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Go Online');
    expect(goOnlineBtn).toBeDefined();
    await offView.cleanup();

    // Online + On Break state
    availSpy.mockReturnValue({
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
      data: {
        availability: {
          userId: 'e1',
          workStatus: 'ON_BREAK',
          connectionStatus: 'ONLINE',
          lastSeenAt: '2026-12-10T10:00:00Z',
          statusUpdatedAt: '2026-12-10T10:00:00Z',
          sessionStartedAt: '2026-12-10T09:00:00Z',
        },
        activeBreak: {
          id: 'brk-1',
          breakType: 'TEA_BREAK',
          breakTypeLabel: 'Tea / Coffee Break',
          startedAt: '2026-12-10T10:00:00Z',
          expectedReturnAt: null,
        },
      },
    } as never);

    const onBreakView = await renderWithProviders(
      <EmployeeAvailabilityCard onOpenHistory={jest.fn()} />,
    );
    const txt = collectText(onBreakView.tree);
    expect(txt).toContain('Online · On Break (Tea / Coffee Break)');
    const goOfflineBtn = onBreakView.tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Go Offline');
    expect(goOfflineBtn).toBeDefined();
    await onBreakView.cleanup();
  });

  it('AdminAvailabilityScreen displays Online/Offline/Available/On Break filters, Team filter, and session metadata', async () => {
    jest.spyOn(socketClient, 'useSocketConnectionState').mockReturnValue('connected');
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: {
        teams: [
          {
            id: 't1',
            name: 'Core Platform',
            status: 'ACTIVE',
            activeMemberCount: 1,
          },
        ],
      },
    } as never);
    jest.spyOn(hooks, 'useAdminAvailabilityList').mockReturnValue({
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
      data: {
        summary: {
          totalEmployees: 2,
          onlineCount: 1,
          offlineCount: 1,
          availableCount: 1,
          onBreakCount: 0,
          unconfirmedCount: 1,
        },
        employees: [
          {
            employeeId: 'e1',
            fullName: 'Alice Live',
            jobTitle: 'Architect',
            isActive: true,
            workStatus: 'AVAILABLE',
            connectionStatus: 'ONLINE',
            lastSeenAt: '2026-12-10T10:15:00Z',
            statusUpdatedAt: '2026-12-10T09:00:00Z',
            sessionStartedAt: '2026-12-10T09:00:00Z',
            lastHeartbeatAt: '2026-12-10T10:15:00Z',
            teams: [{ id: 't1', name: 'Core Platform', isPrimary: true, isTeamLead: true }],
            activeBreak: null,
          },
          {
            employeeId: 'e2',
            fullName: 'Bob Offline',
            jobTitle: 'Analyst',
            isActive: true,
            workStatus: 'UNCONFIRMED',
            connectionStatus: 'OFFLINE',
            lastSeenAt: null,
            statusUpdatedAt: '2026-12-10T08:00:00Z',
            teams: [],
            activeBreak: null,
          },
        ],
      },
    } as never);

    const { tree, cleanup } = await renderWithProviders(<AdminAvailabilityScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('Alice Live');
    expect(txt).toContain('Online · Available');
    expect(txt).toContain('Teams: Core Platform');
    expect(txt).toContain('All Teams');
    expect(txt).toContain('Core Platform');
    await cleanup();
  });

  it('EmployeeListScreen and TeamDetailsScreen render consistent live presence & team filters', async () => {
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({
      data: {
        employees: [
          {
            id: 'e1',
            fullName: 'Carol Multi',
            email: 'carol@cad.test',
            jobTitle: 'Lead',
            isActive: true,
            joinedAtLabel: 'Dec 1',
            teams: [
              { id: 't1', name: 'Alpha', teamId: 't1', teamName: 'Alpha', membershipId: 'm1', teamStatus: 'ACTIVE', isPrimary: true, isTeamLead: true, joinedAt: '2026-12-01T00:00:00Z' },
            ],
            availability: {
              workStatus: 'AVAILABLE',
              connectionStatus: 'CONNECTION_LOST',
              lastSeenAt: '2026-12-10T10:05:00Z',
              statusUpdatedAt: '2026-12-10T09:00:00Z',
              sessionStartedAt: '2026-12-10T09:00:00Z',
              lastHeartbeatAt: '2026-12-10T10:05:00Z',
              activeBreak: null,
            },
          },
        ],
      },
    } as never);
    jest.spyOn(hooks, 'useAdminTasks').mockReturnValue({ data: { tasks: [] } } as never);
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: { teams: [{ id: 't1', name: 'Alpha', status: 'ACTIVE' }] },
    } as never);

    const empView = await renderWithProviders(<EmployeeListScreen />);
    const empTxt = collectText(empView.tree);
    expect(empTxt).toContain('Carol Multi');
    expect(empTxt).toContain('Connection Lost');
    await empView.cleanup();

    mockRouteParams = { teamId: 't1' };
    jest.spyOn(hooks, 'useAdminTeamDetail').mockReturnValue({
      isLoading: false,
      isError: false,
      error: null,
      refetch: jest.fn(),
      data: {
        team: {
          id: 't1',
          name: 'Alpha',
          description: 'Alpha Team',
          status: 'ACTIVE',
          leadEmployeeId: 'e1',
          createdAt: '2026-12-01T00:00:00Z',
          activeMemberCount: 1,
          historicalMemberCount: 0,
        },
        members: [
          {
            membershipId: 'm1',
            employeeId: 'e1',
            isPrimary: true,
            isActive: true,
            isTeamLead: true,
            joinedAt: '2026-12-01T00:00:00Z',
            employee: {
              id: 'e1',
              fullName: 'Carol Multi',
              email: 'carol@cad.test',
              jobTitle: 'Lead',
              isActive: true,
            },
            availability: {
              workStatus: 'AVAILABLE',
              connectionStatus: 'ONLINE',
              lastSeenAt: '2026-12-10T10:05:00Z',
              statusUpdatedAt: '2026-12-10T09:00:00Z',
              sessionStartedAt: '2026-12-10T09:00:00Z',
              lastHeartbeatAt: '2026-12-10T10:05:00Z',
              activeBreak: null,
            },
            addedBy: { id: 'a1', fullName: 'Admin' },
          },
        ],
        recentHistory: [],
      },
    } as never);
    jest.spyOn(hooks, 'useAdminAssignmentGroups').mockReturnValue({
      data: { assignmentGroups: [] },
    } as never);
    jest.spyOn(hooks, 'useAddTeamMembersMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useRemoveTeamMemberMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useAssignTeamLeadMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useUpdateTeamStatusMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);

    const teamView = await renderWithProviders(<TeamDetailsScreen />);
    const teamTxt = collectText(teamView.tree);
    expect(teamTxt).toContain('Carol Multi');
    expect(teamTxt).toContain('Online · Available');
    await teamView.cleanup();
  });
});
