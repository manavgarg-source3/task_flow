import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import authReducer from '../src/features/auth/authSlice';
import { AppButton, AppText } from '../src/components';
import { UpcomingMeetingsCard } from '../src/features/meetings/components/UpcomingMeetingsCard';
import { MeetingCalendarScreen } from '../src/features/meetings/screens/MeetingCalendarScreen';
import { MeetingDetailsScreen } from '../src/features/meetings/screens/MeetingDetailsScreen';
import { ScheduleMeetingScreen } from '../src/features/meetings/screens/ScheduleMeetingScreen';
import * as hooks from '../src/services/hooks';
import * as teamsService from '../src/services/teamsService';
import { MeetingItem } from '../src/types/domain';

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

jest.mock('@react-native-community/datetimepicker', () => {
  const ReactLib = require('react');
  return (props: Record<string, unknown>) =>
    ReactLib.createElement('DateTimePicker', props);
});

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

const SAMPLE_MEETING: MeetingItem = {
  id: 'm-1',
  organizationId: 'org-1',
  title: 'CAD Architecture Review',
  description: 'Review mobile calendar module & deployment plan',
  startAt: '2030-05-15T10:00:00.000Z',
  endAt: '2030-05-15T11:00:00.000Z',
  timeZone: 'Asia/Kolkata',
  dateKey: '2030-05-15',
  location: 'CAD Room 204',
  externalUrl: 'https://meet.example.com/cad-review',
  status: 'SCHEDULED',
  isInProgress: false,
  isPast: false,
  createdById: 'admin-1',
  createdBy: {
    id: 'admin-1',
    fullName: 'CAD Admin',
    email: 'admin@cad.test',
    jobTitle: 'Administrator',
    isActive: true,
  },
  cancelledAt: null,
  cancelledBy: null,
  cancellationReason: null,
  completedAt: null,
  completedBy: null,
  participantCount: 2,
  participants: [
    {
      id: 'mp-1',
      employeeId: 'emp-1',
      status: 'INVITED',
      addedAt: '2030-05-01T09:00:00.000Z',
      employee: {
        id: 'emp-1',
        fullName: 'Alice Verma',
        email: 'alice@cad.test',
        jobTitle: 'Backend Engineer',
        isActive: true,
      },
    },
    {
      id: 'mp-2',
      employeeId: 'emp-2',
      status: 'INVITED',
      addedAt: '2030-05-01T09:00:00.000Z',
      employee: {
        id: 'emp-2',
        fullName: 'Bob Sharma',
        email: 'bob@cad.test',
        jobTitle: 'Mobile Developer',
        isActive: true,
      },
    },
  ],
  createdAt: '2030-05-01T09:00:00.000Z',
  updatedAt: '2030-05-01T09:00:00.000Z',
};

function makeStore(role: 'ADMIN' | 'EMPLOYEE') {
  return configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        isAuthenticated: true,
        isHydrated: true,
        sessionNotice: null,
        user: {
          id: role === 'ADMIN' ? 'admin-1' : 'emp-1',
          email: role === 'ADMIN' ? 'admin@cad.test' : 'alice@cad.test',
          fullName: role === 'ADMIN' ? 'CAD Admin' : 'Alice Verma',
          role,
          isActive: true,
          mustChangePassword: false,
          createdAt: '2030-01-01T00:00:00.000Z',
        },
      },
    },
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

async function renderWithRole(
  role: 'ADMIN' | 'EMPLOYEE',
  element: React.ReactElement,
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const store = makeStore(role);
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <Provider store={store}>
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={qc}>{element}</QueryClientProvider>
        </SafeAreaProvider>
      </Provider>,
    );
  });
  return tree;
}

describe('Meetings Management Mobile UI Foundation (Prompt 1)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
  });

  it('renders UpcomingMeetingsCard with Admin schedule shortcuts and hides Schedule button for Employees', async () => {
    const adminTree = await renderWithRole(
      'ADMIN',
      <UpcomingMeetingsCard
        role="ADMIN"
        meetings={[SAMPLE_MEETING]}
        timeZone="Asia/Kolkata"
        onPressCalendar={jest.fn()}
        onPressSchedule={jest.fn()}
        onPressMeeting={jest.fn()}
      />,
    );
    const adminText = collectText(adminTree);
    expect(adminText).toContain('Upcoming Meetings');
    expect(adminText).toContain('Schedule Meeting');
    expect(adminText).toContain('Meeting Calendar');
    expect(adminText).toContain('CAD Architecture Review');

    const empTree = await renderWithRole(
      'EMPLOYEE',
      <UpcomingMeetingsCard
        role="EMPLOYEE"
        meetings={[SAMPLE_MEETING]}
        timeZone="Asia/Kolkata"
        onPressCalendar={jest.fn()}
        onPressMeeting={jest.fn()}
      />,
    );
    const empText = collectText(empTree);
    expect(empText).toContain('CAD Architecture Review');
    expect(empText).not.toContain('Schedule Meeting');
  });

  it('renders MeetingCalendarScreen with calendar date markers and role-aware Schedule action', async () => {
    jest.spyOn(hooks, 'useMeetingCalendar').mockReturnValue({
      data: {
        mode: 'month',
        year: 2030,
        month: 5,
        fromDateKey: '2030-05-01',
        toDateKey: '2030-05-31',
        todayDateKey: '2030-05-15',
        selectedDateKey: '2030-05-15',
        timeZone: 'Asia/Kolkata',
        dayMarkers: {
          '2030-05-15': {
            dateKey: '2030-05-15',
            total: 1,
            scheduled: 1,
            completed: 0,
            cancelled: 0,
          },
        },
        selectedDateMeetings: [SAMPLE_MEETING],
        meetings: [SAMPLE_MEETING],
      },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    jest.spyOn(hooks, 'useAdminMeetings').mockReturnValue({
      data: { meetings: [SAMPLE_MEETING] },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    jest.spyOn(hooks, 'useEmployeeMeetings').mockReturnValue({
      data: { meetings: [SAMPLE_MEETING] },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    } as any);

    mockRouteParams = { initialDate: '2030-05-15' };
    const adminTree = await renderWithRole('ADMIN', <MeetingCalendarScreen />);
    const adminText = collectText(adminTree);
    expect(adminText).toContain('Meeting Calendar');
    expect(adminText).toContain('May 2030');
    expect(adminText).toContain('CAD Architecture Review');
    expect(
      adminTree.root.findAll(
        n => n.props.accessibilityLabel === 'Schedule new meeting',
      ).length,
    ).toBeGreaterThan(0);

    const empTree = await renderWithRole('EMPLOYEE', <MeetingCalendarScreen />);
    expect(
      empTree.root.findAll(
        n => n.props.accessibilityLabel === 'Schedule new meeting',
      ).length,
    ).toBe(0);
  });

  it('renders MeetingDetailsScreen with Admin controls for Admin and hides them for Employee', async () => {
    mockRouteParams = { meetingId: 'm-1' };
    jest.spyOn(hooks, 'useMeetingDetail').mockReturnValue({
      data: { meeting: SAMPLE_MEETING },
      isLoading: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    jest.spyOn(hooks, 'useCancelMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCompleteMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);

    const adminTree = await renderWithRole('ADMIN', <MeetingDetailsScreen />);
    const adminButtons = adminTree.root
      .findAllByType(AppButton)
      .map(b => b.props.label);
    expect(adminButtons).toContain('Edit / Reschedule Meeting');
    expect(adminButtons).toContain('Mark Completed');
    expect(adminButtons).toContain('Cancel Meeting');
    expect(adminButtons).toContain('Open Meeting Link');

    const empTree = await renderWithRole('EMPLOYEE', <MeetingDetailsScreen />);
    const empButtons = empTree.root
      .findAllByType(AppButton)
      .map(b => b.props.label);
    expect(empButtons).toContain('Open Meeting Link');
    expect(empButtons).not.toContain('Edit / Reschedule Meeting');
    expect(empButtons).not.toContain('Mark Completed');
    expect(empButtons).not.toContain('Cancel Meeting');
  });

  it('checks conflicts in ScheduleMeetingScreen and surfaces overlap warning modal before saving', async () => {
    const checkConflictsMock = jest.fn(async () => ({
      hasConflicts: true,
      conflictCount: 1,
      checkedParticipantCount: 2,
      resolvedParticipantIds: ['emp-1', 'emp-2'],
      conflictingEmployees: [
        {
          employeeId: 'emp-1',
          fullName: 'Alice Verma',
          jobTitle: 'Backend Engineer',
          email: 'alice@cad.test',
          conflicts: [
            {
              meetingId: 'm-existing',
              title: 'Existing Design Review',
              startAt: '2030-05-15T10:15:00.000Z',
              endAt: '2030-05-15T10:45:00.000Z',
              timeZone: 'Asia/Kolkata',
              location: null,
            },
          ],
        },
      ],
    }));
    const createMock = jest.fn(async () => ({
      meeting: SAMPLE_MEETING,
      conflicts: {
        hasConflicts: false,
        conflictCount: 0,
        checkedParticipantCount: 2,
        resolvedParticipantIds: ['emp-1', 'emp-2'],
        conflictingEmployees: [],
      },
    }));

    jest.spyOn(hooks, 'useMeetingDetail').mockReturnValue({
      data: undefined,
      isLoading: false,
    } as any);
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({
      data: {
        employees: [
          {
            id: 'emp-1',
            fullName: 'Alice Verma',
            email: 'alice@cad.test',
            jobTitle: 'Backend Engineer',
            role: 'EMPLOYEE',
            phone: null,
            isActive: true,
            mustChangePassword: false,
            lastLoginAt: null,
            createdAt: '2030-01-01T00:00:00.000Z',
          },
          {
            id: 'emp-2',
            fullName: 'Bob Sharma',
            email: 'bob@cad.test',
            jobTitle: 'Mobile Developer',
            role: 'EMPLOYEE',
            phone: null,
            isActive: true,
            mustChangePassword: false,
            lastLoginAt: null,
            createdAt: '2030-01-01T00:00:00.000Z',
          },
        ],
      },
    } as any);
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: {
        teams: [
          {
            id: 'team-1',
            name: 'CAD Core Team',
            description: null,
            status: 'ACTIVE',
            leadEmployeeId: null,
            createdById: 'admin-1',
            deactivatedAt: null,
            createdAt: '2030-01-01T00:00:00.000Z',
            updatedAt: '2030-01-01T00:00:00.000Z',
            activeMemberCount: 2,
            leadEmployee: null,
          },
        ],
      },
    } as any);
    jest.spyOn(teamsService, 'getAdminTeamDetails').mockResolvedValue({
      team: {
        id: 'team-1',
        name: 'CAD Core Team',
        description: null,
        status: 'ACTIVE',
        leadEmployeeId: null,
        createdById: 'admin-1',
        deactivatedAt: null,
        createdAt: '2030-01-01T00:00:00.000Z',
        updatedAt: '2030-01-01T00:00:00.000Z',
        activeMemberCount: 2,
        leadEmployee: null,
      },
      members: [
        {
          id: 'tm-1',
          teamId: 'team-1',
          employeeId: 'emp-1',
          isPrimary: true,
          joinedAt: '2030-01-01T00:00:00.000Z',
          employee: {
            id: 'emp-1',
            fullName: 'Alice Verma',
            email: 'alice@cad.test',
            jobTitle: 'Backend Engineer',
            isActive: true,
          },
        },
        {
          id: 'tm-2',
          teamId: 'team-1',
          employeeId: 'emp-2',
          isPrimary: true,
          joinedAt: '2030-01-01T00:00:00.000Z',
          employee: {
            id: 'emp-2',
            fullName: 'Bob Sharma',
            email: 'bob@cad.test',
            jobTitle: 'Mobile Developer',
            isActive: true,
          },
        },
      ],
    } as any);
    jest.spyOn(hooks, 'useCheckMeetingConflictsMutation').mockReturnValue({
      mutateAsync: checkConflictsMock,
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCreateMeetingMutation').mockReturnValue({
      mutateAsync: createMock,
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useUpdateMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);

    mockRouteParams = { initialDate: '2030-05-15' };
    const tree = await renderWithRole('ADMIN', <ScheduleMeetingScreen />);

    // Enter title
    const titleInput = tree.root.find(
      n => n.props.label === 'Meeting Title / Topic',
    );
    await act(async () => {
      titleInput.props.onChangeText('Architecture Follow-up');
    });

    // Open "+ From Team" modal, then resolve team members
    const openTeamBtn = tree.root.find(
      n => n.props.accessibilityRole === 'button' && collectTextNode(n).includes('+ From Team'),
    );
    await act(async () => {
      openTeamBtn.props.onPress();
    });

    const teamRow = tree.root.find(
      n => n.props.accessibilityRole === 'button' && collectTextNode(n).includes('CAD Core Team'),
    );
    await act(async () => {
      await teamRow.props.onPress();
    });

    // Submit form -> triggers conflict check modal
    const submitBtn = tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Schedule Meeting');
    expect(submitBtn).toBeDefined();

    await act(async () => {
      await submitBtn!.props.onPress();
    });

    expect(checkConflictsMock).toHaveBeenCalledTimes(1);
    expect(createMock).not.toHaveBeenCalled();

    const textAfterConflict = collectText(tree);
    expect(textAfterConflict).toContain('Schedule Overlap Detected');
    expect(textAfterConflict).toContain('Existing Design Review');

    // Confirm "Schedule Anyway" -> calls createMeeting
    const saveAnywayBtn = tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Schedule Anyway');
    expect(saveAnywayBtn).toBeDefined();

    await act(async () => {
      await saveAnywayBtn!.props.onPress();
    });

    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('disables past dates in MeetingMonthCalendar and displays ErrorPopupModal for invalid ScheduleMeeting submissions', async () => {
    const onSelectDate = jest.fn();
    const { MeetingMonthCalendar } = require('../src/features/meetings/components/MeetingMonthCalendar');

    const calTree = await renderWithRole(
      'ADMIN',
      <MeetingMonthCalendar
        mode="month"
        year={2030}
        month={5}
        weekFromDateKey="2030-05-12"
        selectedDateKey="2030-05-15"
        todayDateKey="2030-05-15"
        dayMarkers={{}}
        onSelectDate={onSelectDate}
        onChangeMode={jest.fn()}
        onPrevPeriod={jest.fn()}
        onNextPeriod={jest.fn()}
        onPressToday={jest.fn()}
      />,
    );

    const pastCell = calTree.root.find(
      n =>
        typeof n.props.accessibilityLabel === 'string' &&
        n.props.accessibilityLabel.includes('2030-05-14'),
    );
    expect(pastCell.props.disabled).toBe(true);
    await act(async () => {
      pastCell.props.onPress();
    });
    expect(onSelectDate).not.toHaveBeenCalled();

    const futureCell = calTree.root.find(
      n =>
        typeof n.props.accessibilityLabel === 'string' &&
        n.props.accessibilityLabel.includes('2030-05-16'),
    );
    expect(futureCell.props.disabled).toBe(false);
    await act(async () => {
      futureCell.props.onPress();
    });
    expect(onSelectDate).toHaveBeenCalledWith('2030-05-16');

    // Verify ErrorPopupModal appears on ScheduleMeetingScreen validation error
    jest.spyOn(hooks, 'useMeetingDetail').mockReturnValue({
      data: undefined,
      isLoading: false,
    } as any);
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({
      data: { employees: [] },
    } as any);
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: { teams: [] },
    } as any);
    jest.spyOn(hooks, 'useCheckMeetingConflictsMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCreateMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useUpdateMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);

    const schedTree = await renderWithRole('ADMIN', <ScheduleMeetingScreen />);
    const submitBtn = schedTree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Schedule Meeting');
    await act(async () => {
      await submitBtn!.props.onPress();
    });

    const popupText = collectText(schedTree);
    expect(popupText).toContain('Unable to Schedule Meeting');
    expect(popupText).toContain('Meeting title must be at least 2 characters.');
  });
});

function collectTextNode(node: ReactTestRenderer.ReactTestInstance): string {
  return node
    .findAllByType(AppText)
    .map(n =>
      Array.isArray(n.props.children)
        ? n.props.children.join('')
        : String(n.props.children ?? ''),
    )
    .join(' ');
}
