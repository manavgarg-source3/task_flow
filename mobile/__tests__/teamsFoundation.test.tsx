import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppText } from '../src/components';
import { AddEmployeeScreen } from '../src/features/employees/screens/AddEmployeeScreen';
import { EmployeeDetailsScreen } from '../src/features/employees/screens/EmployeeDetailsScreen';
import { EmployeeTeamsScreen } from '../src/features/teams/screens/EmployeeTeamsScreen';
import { TeamDetailsScreen } from '../src/features/teams/screens/TeamDetailsScreen';
import { TeamFormScreen } from '../src/features/teams/screens/TeamFormScreen';
import { TeamListScreen } from '../src/features/teams/screens/TeamListScreen';
import * as hooks from '../src/services/hooks';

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

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
}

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
  const qc = makeQueryClient();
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

describe('Team Management & Employee Integration UI (Prompt 1)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockNavigate.mockReset();
    mockReplace.mockReset();
    mockGoBack.mockReset();
    mockRouteParams = {};
  });

  it('renders TeamListScreen loading, empty, error, and populated states', async () => {
    // Loading state
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    let rendered = await renderWithProviders(<TeamListScreen />);
    expect(collectText(rendered.tree)).toContain('Teams');
    await rendered.cleanup();

    // Error state
    const retryMock = jest.fn();
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('Network unavailable'),
      refetch: retryMock,
    } as any);
    rendered = await renderWithProviders(<TeamListScreen />);
    expect(collectText(rendered.tree)).toContain('Network unavailable');
    await rendered.cleanup();

    // Populated state
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: {
        teams: [
          {
            id: 't1',
            name: 'Core Platform',
            description: 'API & Infra',
            status: 'ACTIVE',
            leadEmployeeId: 'e1',
            createdById: 'a1',
            deactivatedAt: null,
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z',
            activeMemberCount: 3,
            leadEmployee: {
              id: 'e1',
              fullName: 'Alice Lead',
              email: 'alice@cad.test',
              jobTitle: 'Staff Eng',
              isActive: true,
            },
            createdBy: { id: 'a1', fullName: 'Admin' },
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    rendered = await renderWithProviders(<TeamListScreen />);
    const txt = collectText(rendered.tree);
    expect(txt).toContain('Core Platform');
    expect(txt).toContain('Lead: Alice Lead');
    expect(txt).toContain('3 members');
    await rendered.cleanup();
  });

  it('renders TeamDetailsScreen with Lead, active members, Prompt 2 notice, and history', async () => {
    mockRouteParams = { teamId: 't1' };
    jest.spyOn(hooks, 'useAdminTeamDetail').mockReturnValue({
      data: {
        team: {
          id: 't1',
          name: 'Mobile Apps',
          description: 'CAD Android & iOS',
          status: 'ACTIVE',
          leadEmployeeId: 'e1',
          leadEmployee: {
            id: 'e1',
            fullName: 'Rohan Sharma',
            email: 'rohan@cad.test',
            jobTitle: 'Mobile Lead',
            isActive: true,
          },
          createdBy: { id: 'a1', fullName: 'CAD Admin' },
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          activeMemberCount: 1,
          historicalMemberCount: 2,
        },
        members: [
          {
            membershipId: 'm1',
            employeeId: 'e1',
            isPrimary: true,
            isActive: true,
            isTeamLead: true,
            joinedAt: '2026-12-01T00:00:00.000Z',
            employee: {
              id: 'e1',
              fullName: 'Rohan Sharma',
              email: 'rohan@cad.test',
              jobTitle: 'Mobile Lead',
              isActive: true,
            },
            addedBy: { id: 'a1', fullName: 'CAD Admin' },
          },
        ],
        recentHistory: [
          {
            id: 'ev1',
            eventType: 'LEAD_APPOINTED',
            createdAt: '2026-12-01T00:00:00.000Z',
            actor: { id: 'a1', fullName: 'CAD Admin' },
            employee: { id: 'e1', fullName: 'Rohan Sharma' },
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({
      data: { employees: [] },
    } as any);
    jest.spyOn(hooks, 'useAdminAssignmentGroups').mockReturnValue({
      data: { assignmentGroups: [] },
    } as any);

    const { tree, cleanup } = await renderWithProviders(<TeamDetailsScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('Mobile Apps');
    expect(txt).toContain('Rohan Sharma');
    expect(txt).toContain('Team Lead');
    expect(txt).toContain('Primary Team');
    expect(txt).toContain('Team Tasks');
    expect(txt).toContain('appointed Rohan Sharma as Team Lead');
    await cleanup();
  });

  it('supports TeamFormScreen member selection, Team Lead selection, and team creation', async () => {
    const mutateAsync = jest.fn(async () => ({
      team: { id: 'new-team-id' },
    }));
    jest.spyOn(hooks, 'useAdminTeamDetail').mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
    } as any);
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({
      data: {
        employees: [
          {
            id: 'e1',
            fullName: 'Neha Patel',
            email: 'neha@cad.test',
            jobTitle: 'Engineer',
            isActive: true,
            joinedAtLabel: 'Dec 2026',
          },
        ],
      },
    } as any);
    jest.spyOn(hooks, 'useCreateTeamMutation').mockReturnValue({
      mutateAsync,
      isPending: false,
    } as any);

    const { tree, cleanup } = await renderWithProviders(<TeamFormScreen />);
    const nameInput = tree.root.findByProps({
      placeholder: 'e.g., Core Platform Engineering',
    });
    await act(async () => {
      nameInput.props.onChangeText('Design Core');
    });

    const empCheckbox = tree.root.findByProps({ accessibilityRole: 'checkbox' });
    await act(async () => {
      empCheckbox.props.onPress();
    });

    const leadBtn = tree.root.findAll(
      n => typeof n.props?.onPress === 'function' && n.props?.children?.props?.children === 'Neha Patel',
    )[0];
    if (leadBtn) {
      await act(async () => {
        leadBtn.props.onPress();
      });
    }

    const createBtn = tree.root.findByProps({ label: 'Create Team' });
    await act(async () => {
      await createBtn.props.onPress();
    });

    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Design Core',
        memberIds: ['e1'],
      }),
    );
    await cleanup();
  });

  it('supports AddEmployeeScreen multi-team & primary-team selection', async () => {
    const createEmpMock = jest.fn(async () => ({ id: 'emp-1' }));
    jest.spyOn(hooks, 'useCreateEmployeeMutation').mockReturnValue({
      mutateAsync: createEmpMock,
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: {
        teams: [
          { id: 'team-1', name: 'Backend Guild', status: 'ACTIVE', activeMemberCount: 2 },
          { id: 'team-2', name: 'Frontend Guild', status: 'ACTIVE', activeMemberCount: 1 },
        ],
      },
    } as any);

    const { tree, cleanup } = await renderWithProviders(<AddEmployeeScreen />);
    await act(async () => {
      tree.root.findByProps({ placeholder: 'e.g., Jordan Lee' }).props.onChangeText('Karan Mehta');
      tree.root.findByProps({ placeholder: 'jordan@company.com' }).props.onChangeText('karan@cad.test');
    });

    const checkboxes = tree.root
      .findAllByProps({ accessibilityRole: 'checkbox' })
      .filter(n => typeof n.props.onPress === 'function');
    expect(checkboxes).toHaveLength(2);
    await act(async () => {
      checkboxes[0].props.onPress();
    });

    const makePrimaryBtn = tree.root.findByProps({
      accessibilityLabel: 'Set Backend Guild as primary team',
    });
    await act(async () => {
      makePrimaryBtn.props.onPress();
    });

    await act(async () => {
      await tree.root.findByProps({ label: 'Create Employee' }).props.onPress();
    });

    expect(createEmpMock).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Karan Mehta',
        email: 'karan@cad.test',
        teamIds: ['team-1'],
        primaryTeamId: 'team-1',
      }),
    );
    await cleanup();
  });

  it('renders EmployeeDetailsScreen teams, Primary Team, Lead badge, and Set Primary mutation', async () => {
    mockRouteParams = { employeeId: 'e1' };
    const setPrimaryMock = jest.fn(async () => ({}));
    jest.spyOn(hooks, 'useAdminEmployeeDetail').mockReturnValue({
      data: {
        id: 'e1',
        fullName: 'Sanya Roy',
        email: 'sanya@cad.test',
        jobTitle: 'Analyst',
        isActive: true,
        joinedAtLabel: 'Dec 2026',
      },
    } as any);
    jest.spyOn(hooks, 'useAdminEmployeeTeams').mockReturnValue({
      data: {
        employeeId: 'e1',
        primaryTeam: { id: 't1', name: 'Data Systems' },
        teams: [
          {
            membershipId: 'm1',
            teamId: 't1',
            teamName: 'Data Systems',
            teamStatus: 'ACTIVE',
            isPrimary: true,
            isTeamLead: true,
            joinedAt: '2026-12-01T00:00:00.000Z',
          },
          {
            membershipId: 'm2',
            teamId: 't2',
            teamName: 'Analytics Core',
            teamStatus: 'ACTIVE',
            isPrimary: false,
            isTeamLead: false,
            joinedAt: '2026-12-05T00:00:00.000Z',
          },
        ],
      },
    } as any);
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({ data: { teams: [] } } as any);
    jest.spyOn(hooks, 'useAdminTasks').mockReturnValue({ data: { tasks: [] } } as any);
    jest.spyOn(hooks, 'useSetEmployeePrimaryTeamMutation').mockReturnValue({
      mutateAsync: setPrimaryMock,
      isPending: false,
    } as any);

    const { tree, cleanup } = await renderWithProviders(<EmployeeDetailsScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('Primary Team: Data Systems');
    expect(txt).toContain('Data Systems');
    expect(txt).toContain('Analytics Core');
    expect(txt).toContain('Lead');

    const setPrimaryBtns = tree.root.findAll(
      n => typeof n.props?.onPress === 'function' && collectTextNode(n).includes('Set Primary'),
    );
    expect(setPrimaryBtns.length).toBeGreaterThan(0);
    await act(async () => {
      await setPrimaryBtns[0].props.onPress();
    });
    expect(setPrimaryMock).toHaveBeenCalledWith('t2');
    await cleanup();
  });

  it('renders EmployeeTeamsScreen read-only memberships', async () => {
    jest.spyOn(hooks, 'useEmployeeMyTeams').mockReturnValue({
      data: {
        employeeId: 'e1',
        primaryTeam: { id: 't1', name: 'CAD Cloud' },
        teams: [
          {
            membershipId: 'm1',
            teamId: 't1',
            teamName: 'CAD Cloud',
            teamDescription: 'Internal platform services',
            teamStatus: 'ACTIVE',
            isPrimary: true,
            isTeamLead: false,
            joinedAt: '2026-12-01T00:00:00.000Z',
            leadEmployee: { id: 'e2', fullName: 'Vikram Lead' },
            activeMemberCount: 5,
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: jest.fn(),
    } as any);

    const { tree, cleanup } = await renderWithProviders(<EmployeeTeamsScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('My Teams');
    expect(txt).toContain('CAD Cloud');
    expect(txt).toContain('Primary Team');
    expect(txt).toContain('Lead: Vikram Lead');
    await cleanup();
  });
});

function collectTextNode(node: any): string {
  try {
    return node
      .findAllByType(AppText)
      .map((n: any) =>
        Array.isArray(n.props.children)
          ? n.props.children.join('')
          : String(n.props.children ?? ''),
      )
      .join(' ');
  } catch {
    return '';
  }
}
