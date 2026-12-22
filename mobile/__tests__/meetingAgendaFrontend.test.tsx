import React from 'react';
import { Share } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import authReducer from '../src/features/auth/authSlice';
import { AppButton, AppText } from '../src/components';
import { AdminMeetingsScreen } from '../src/features/meetings/screens/AdminMeetingsScreen';
import { EmployeeMeetingsScreen } from '../src/features/meetings/screens/EmployeeMeetingsScreen';
import { MeetingDetailsScreen } from '../src/features/meetings/screens/MeetingDetailsScreen';
import { MeetingReportScreen } from '../src/features/meetings/screens/MeetingReportScreen';
import { MeetingSubmissionFormScreen } from '../src/features/meetings/screens/MeetingSubmissionFormScreen';
import { MyMeetingSubmissionsScreen } from '../src/features/meetings/screens/MyMeetingSubmissionsScreen';
import { ScheduleMeetingScreen } from '../src/features/meetings/screens/ScheduleMeetingScreen';
import { resolveNotificationNavigation } from '../src/app/navigation/notificationRouting';
import { resolveChannelId } from '../src/services/nativeNotifications';
import * as hooks from '../src/services/hooks';
import * as meetingsService from '../src/services/meetingsService';
import {
  MeetingConsolidatedReport,
  MeetingItem,
  MeetingSubmissionItem,
} from '../src/types/domain';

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

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    createChannel: jest.fn(async () => 'ch'),
    deleteChannel: jest.fn(async () => {}),
    displayNotification: jest.fn(async () => 'n'),
    getInitialNotification: jest.fn(async () => null),
    setBadgeCount: jest.fn(async () => {}),
    onForegroundEvent: jest.fn(() => jest.fn()),
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3, LOW: 2 },
  AndroidVisibility: { PRIVATE: 0 },
  EventType: { PRESS: 1 },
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

const FUTURE_START = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
const FUTURE_END = new Date(Date.now() + 73 * 60 * 60 * 1000).toISOString();
const WINDOW_OPENS = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const WINDOW_CLOSES = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

const DRAFT_MEETING: MeetingItem = {
  id: 'm-draft-1',
  organizationId: 'org-1',
  title: 'Draft Roadmap Planning',
  description: 'Initial draft notes',
  objective: 'Align Q1 priorities',
  departmentId: 'team-1',
  department: { id: 'team-1', name: 'Engineering', status: 'ACTIVE' },
  startAt: FUTURE_START,
  endAt: FUTURE_END,
  submissionOpensAt: WINDOW_OPENS,
  submissionClosesAt: WINDOW_CLOSES,
  timeZone: 'Asia/Kolkata',
  dateKey: '2030-05-15',
  location: 'Boardroom A',
  externalUrl: null,
  status: 'DRAFT',
  submissionStatus: 'NOT_OPEN',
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
  submissionCount: 0,
  participantCount: 2,
  participants: [
    {
      id: 'mp-1',
      employeeId: 'emp-1',
      status: 'INVITED',
      addedAt: WINDOW_OPENS,
      employee: {
        id: 'emp-1',
        fullName: 'Alice Verma',
        email: 'alice@cad.test',
        jobTitle: 'Senior Engineer',
        isActive: true,
      },
    },
    {
      id: 'mp-2',
      employeeId: 'emp-2',
      status: 'INVITED',
      addedAt: WINDOW_OPENS,
      employee: {
        id: 'emp-2',
        fullName: 'Bob Sharma',
        email: 'bob@cad.test',
        jobTitle: 'QA Lead',
        isActive: true,
      },
    },
  ],
  createdAt: WINDOW_OPENS,
  updatedAt: WINDOW_OPENS,
};

const OPEN_MEETING: MeetingItem = {
  ...DRAFT_MEETING,
  id: 'm-open-1',
  title: 'Quarterly Engineering Sync',
  status: 'SCHEDULED',
  submissionStatus: 'OPEN',
  submissionCount: 2,
  mySubmissionCount: 1,
};

const CLOSED_MEETING: MeetingItem = {
  ...OPEN_MEETING,
  id: 'm-closed-1',
  title: 'Closed Agenda Review',
  submissionStatus: 'CLOSED',
};

const SAMPLE_SUBMISSION: MeetingSubmissionItem = {
  id: 'sub-1',
  meetingId: 'm-open-1',
  employeeId: 'emp-1',
  employee: {
    id: 'emp-1',
    fullName: 'Alice Verma',
    jobTitle: 'Senior Engineer',
    employeeCode: 'EMP001',
    isActive: true,
    departments: [{ id: 'team-1', name: 'Engineering', isPrimary: true }],
  },
  submissionType: 'AGENDA',
  title: 'API Caching Strategy',
  description: 'Review Redis TTL and query invalidation patterns',
  category: 'Performance',
  attachments: [
    { url: 'https://docs.example.com/caching', label: 'Architecture Doc', domain: 'docs.example.com' },
  ],
  reviewStatus: 'SUBMITTED',
  reviewRemarks: null,
  reviewedBy: null,
  reviewedAt: null,
  submittedAt: WINDOW_OPENS,
  createdAt: WINDOW_OPENS,
  updatedAt: WINDOW_OPENS,
  reviewHistory: [],
};

const SAMPLE_REPORT: MeetingConsolidatedReport = {
  meeting: {
    id: 'm-open-1',
    title: 'Quarterly Engineering Sync',
    objective: 'Align Q1 priorities',
    description: 'Initial draft notes',
    department: { id: 'team-1', name: 'Engineering' },
    location: 'Boardroom A',
    externalUrl: null,
    meetingLink: null,
    startAt: FUTURE_START,
    endAt: FUTURE_END,
    submissionOpensAt: WINDOW_OPENS,
    submissionClosesAt: WINDOW_CLOSES,
    timeZone: 'Asia/Kolkata',
    status: 'SCHEDULED',
    submissionStatus: 'OPEN',
    publishedAt: WINDOW_OPENS,
    closedAt: null,
    closedBy: null,
    closureReason: null,
    reportGeneratedAt: null,
    organizer: OPEN_MEETING.createdBy,
  },
  summary: {
    totalInvitedParticipants: 2,
    employeesSubmittedCount: 1,
    employeesNotSubmittedCount: 1,
    totalSubmissions: 1,
    countsByType: { AGENDA: 1, SUGGESTION: 0, DISCUSSION_POINT: 0 },
    countsByReviewStatus: {
      SUBMITTED: 1,
      UNDER_REVIEW: 0,
      SHORTLISTED: 0,
      NOT_SELECTED: 0,
    },
    submittedEmployees: [
      {
        employeeId: 'emp-1',
        fullName: 'Alice Verma',
        jobTitle: 'Senior Engineer',
        employeeCode: 'EMP001',
        isActive: true,
        departments: [{ id: 'team-1', name: 'Engineering', isPrimary: true }],
      },
    ],
    notSubmittedEmployees: [
      {
        employeeId: 'emp-2',
        fullName: 'Bob Sharma',
        jobTitle: 'QA Lead',
        employeeCode: 'EMP002',
        isActive: true,
        departments: [{ id: 'team-1', name: 'Engineering', isPrimary: true }],
      },
    ],
  },
  submissions: [SAMPLE_SUBMISSION],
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

async function renderWithRole(
  role: 'ADMIN' | 'EMPLOYEE',
  element: React.ReactElement,
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={SAFE_AREA}>
        <Provider store={makeStore(role)}>
          <QueryClientProvider client={qc}>{element}</QueryClientProvider>
        </Provider>
      </SafeAreaProvider>,
    );
  });
  return tree;
}

describe('Meeting Agenda Collection & Admin/Mobile Integration (Prompt 2)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockNavigate.mockReset();
    mockGoBack.mockReset();
    mockRouteParams = {};
  });

  it('renders AdminMeetingsScreen with summary cards, drafts tab, and publish confirmation flow', async () => {
    const publishMock = jest.fn(async () => ({ meeting: OPEN_MEETING }));
    jest.spyOn(hooks, 'useAdminMeetings').mockReturnValue({
      data: {
        meetings: [DRAFT_MEETING, OPEN_MEETING],
        meta: { page: 1, limit: 25, total: 2, hasMore: false },
      },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    jest.spyOn(hooks, 'usePublishMeetingMutation').mockReturnValue({
      mutateAsync: publishMock,
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCancelMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);

    const tree = await renderWithRole('ADMIN', <AdminMeetingsScreen />);
    const text = collectText(tree);
    expect(text).toContain('Meetings Hub');
    expect(text).toContain('Total Meetings');
    expect(text).toContain('Open for Discussion');
    expect(text).toContain('Draft Roadmap Planning');
    expect(text).toContain('Quarterly Engineering Sync');

    // Trigger Publish Draft button -> opens confirmation modal -> confirms publish
    const publishChip = tree.root
      .findAll(
        n =>
          n.props.accessibilityRole === 'button' &&
          typeof n.props.onPress === 'function' &&
          collectTextNode(n).trim() === 'Publish Draft',
      )
      .pop();
    expect(publishChip).toBeDefined();
    await act(async () => {
      publishChip!.props.onPress();
    });

    expect(collectText(tree)).toContain('Publish Meeting');

    const confirmPublishBtn = tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Publish Meeting');
    expect(confirmPublishBtn).toBeDefined();
    await act(async () => {
      await confirmPublishBtn!.props.onPress();
    });
    expect(publishMock).toHaveBeenCalledWith('m-draft-1');
  });

  it('supports Open for Discussion toggle and Save as Draft in ScheduleMeetingScreen', async () => {
    const createDraftMock = jest.fn(async () => ({ meeting: DRAFT_MEETING }));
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
    jest.spyOn(hooks, 'useCreateDraftMeetingMutation').mockReturnValue({
      mutateAsync: createDraftMock,
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCreateMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCheckMeetingConflictsMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useUpdateMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'usePublishMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);

    const tree = await renderWithRole('ADMIN', <ScheduleMeetingScreen />);

    const titleInput = tree.root.find(
      n => n.props.label === 'Meeting Title / Topic',
    );
    await act(async () => {
      titleInput.props.onChangeText('Q1 Strategy Draft');
    });

    const discussionSwitch = tree.root.find(
      n => n.props.accessibilityLabel === 'Open for Discussion',
    );
    await act(async () => {
      discussionSwitch.props.onValueChange(true);
    });

    expect(collectText(tree)).toContain('Submission Deadline (Closes)');

    const saveDraftBtn = tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Save as Draft');
    expect(saveDraftBtn).toBeDefined();

    await act(async () => {
      await saveDraftBtn!.props.onPress();
    });

    expect(createDraftMock).toHaveBeenCalledTimes(1);
    const callArg = (createDraftMock.mock.calls as any)[0][0];
    expect(callArg.title).toBe('Q1 Strategy Draft');
    expect(callArg.submissionOpensAt).toBeTruthy();
    expect(callArg.submissionClosesAt).toBeTruthy();
  });

  it('renders Admin MeetingDetailsScreen review queue, early closure confirmation, and MeetingReportScreen CSV export', async () => {
    mockRouteParams = { meetingId: 'm-open-1' };
    const reviewMock = jest.fn(async () => ({ submission: SAMPLE_SUBMISSION }));
    const closeEarlyMock = jest.fn(async () => ({ meeting: CLOSED_MEETING }));

    jest.spyOn(hooks, 'useMeetingDetail').mockReturnValue({
      data: {
        meeting: OPEN_MEETING,
        submissionSummary: {
          totalInvited: 2,
          submittedEmployees: 1,
          notSubmittedEmployees: 1,
          totalSubmissions: 1,
          agendaCount: 1,
          suggestionCount: 0,
          discussionPointCount: 0,
        },
      },
      isLoading: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    jest.spyOn(hooks, 'useAdminMeetingReport').mockReturnValue({
      data: {
        report: SAMPLE_REPORT,
        meta: { page: 1, limit: 50, total: 1, hasMore: false },
      },
      isLoading: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    jest.spyOn(hooks, 'useAdminMeetingSubmissions').mockReturnValue({
      data: {
        submissionStatus: 'OPEN',
        submissions: [SAMPLE_SUBMISSION],
        meta: { page: 1, limit: 50, total: 1, hasMore: false },
      },
      isLoading: false,
    } as any);
    jest.spyOn(hooks, 'useReviewMeetingSubmissionMutation').mockReturnValue({
      mutateAsync: reviewMock,
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCloseMeetingSubmissionsMutation').mockReturnValue({
      mutateAsync: closeEarlyMock,
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useReopenMeetingSubmissionsMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'usePublishMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCancelMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useCompleteMeetingMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);

    const detailTree = await renderWithRole('ADMIN', <MeetingDetailsScreen />);
    const detailText = collectText(detailTree);
    expect(detailText).toContain('Submission Overview');
    expect(detailText).toContain('Employee Participation (1/2)');
    expect(detailText).toContain('API Caching Strategy');

    // Shortlist submission
    const shortlistBtn = detailTree.root
      .findAll(
        n =>
          n.props.accessibilityRole === 'button' &&
          typeof n.props.onPress === 'function' &&
          collectTextNode(n).trim() === 'Shortlist',
      )
      .pop();
    expect(shortlistBtn).toBeDefined();
    await act(async () => {
      shortlistBtn!.props.onPress();
    });
    const saveReviewBtn = detailTree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Save Review');
    await act(async () => {
      await saveReviewBtn!.props.onPress();
    });
    expect(reviewMock).toHaveBeenCalledWith({
      submissionId: 'sub-1',
      payload: { reviewStatus: 'SHORTLISTED', remarks: null },
    });

    // Close early confirmation
    const closeEarlyBtn = detailTree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Close Early');
    await act(async () => {
      closeEarlyBtn!.props.onPress();
    });
    const confirmCloseBtn = detailTree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Close Submissions');
    await act(async () => {
      await confirmCloseBtn!.props.onPress();
    });
    expect(closeEarlyMock).toHaveBeenCalledTimes(1);

    // Report screen + CSV export
    const exportCsvMock = jest
      .spyOn(meetingsService, 'exportAdminMeetingReportCsv')
      .mockResolvedValue('Submission ID,Title\n"sub-1","API Caching Strategy"');
    const shareSpy = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: Share.sharedAction } as any);

    const reportTree = await renderWithRole('ADMIN', <MeetingReportScreen />);
    const reportText = collectText(reportTree);
    expect(reportText).toContain('Consolidated Report');
    expect(reportText).toContain('1 of 2 invited employees submitted (50%)');
    expect(reportText).toContain('Did not submit (1): Bob Sharma');

    const csvBtn = reportTree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Download CSV');
    await act(async () => {
      await csvBtn!.props.onPress();
    });
    expect(exportCsvMock).toHaveBeenCalledWith('m-open-1', expect.any(Object));
    expect(shareSpy).toHaveBeenCalled();
  });

  it('renders EmployeeMeetingsScreen, MeetingSubmissionFormScreen, MyMeetingSubmissionsScreen, and Closed submission state', async () => {
    jest.spyOn(hooks, 'useMyMeetings').mockReturnValue({
      data: {
        meetings: [OPEN_MEETING],
        meta: { page: 1, limit: 25, total: 1, hasMore: false },
      },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    } as any);

    const listTree = await renderWithRole('EMPLOYEE', <EmployeeMeetingsScreen />);
    const listText = collectText(listTree);
    expect(listText).toContain('My Meetings');
    expect(listText).toContain('Open for Discussion');
    expect(listText).toContain('Quarterly Engineering Sync');
    expect(listText).toContain('left to submit');
    expect(listText).toContain('1 submitted');

    // Submission Form (3 type cards + confirmation + submit)
    mockRouteParams = { meetingId: 'm-open-1' };
    const createSubMock = jest.fn(async () => ({ submission: SAMPLE_SUBMISSION }));
    jest.spyOn(hooks, 'useMyMeetingDetail').mockReturnValue({
      data: {
        meeting: OPEN_MEETING,
        submissionWindow: {
          opensAt: WINDOW_OPENS,
          closesAt: WINDOW_CLOSES,
          status: 'OPEN',
        },
        mySubmissions: [SAMPLE_SUBMISSION],
      },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    } as any);
    jest.spyOn(hooks, 'useCreateMyMeetingSubmissionMutation').mockReturnValue({
      mutateAsync: createSubMock,
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useUpdateMyMeetingSubmissionMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);
    jest.spyOn(hooks, 'useDeleteMyMeetingSubmissionMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as any);

    const formTree = await renderWithRole('EMPLOYEE', <MeetingSubmissionFormScreen />);
    const formText = collectText(formTree);
    expect(formText).toContain('Agenda Item');
    expect(formText).toContain('Suggestion');
    expect(formText).toContain('Discussion Point');

    const titleField = formTree.root.find(
      n => typeof n.props.label === 'string' && n.props.label.startsWith('Title ('),
    );
    const descField = formTree.root.find(
      n =>
        typeof n.props.label === 'string' &&
        n.props.label.startsWith('Detailed Description ('),
    );
    await act(async () => {
      titleField.props.onChangeText('Automated Regression Checks');
      descField.props.onChangeText('Add smoke verification after migrations');
    });

    const submitBtn = formTree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Submit to Meeting');
    await act(async () => {
      submitBtn!.props.onPress();
    });
    const confirmSubmitBtn = formTree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Submit');
    await act(async () => {
      await confirmSubmitBtn!.props.onPress();
    });
    expect(createSubMock).toHaveBeenCalledTimes(1);

    // My Submissions screen (edit/delete while open)
    const mySubsTree = await renderWithRole('EMPLOYEE', <MyMeetingSubmissionsScreen />);
    expect(collectText(mySubsTree)).toContain('API Caching Strategy');
    expect(collectText(mySubsTree)).toContain('Edit');
    expect(collectText(mySubsTree)).toContain('Delete');

    // Closed state on Employee MeetingDetailsScreen hides submission button
    jest.spyOn(hooks, 'useMeetingDetail').mockReturnValue({
      data: {
        meeting: CLOSED_MEETING,
        mySubmissions: [SAMPLE_SUBMISSION],
      },
      isLoading: false,
      error: null,
      refetch: jest.fn(),
    } as any);

    const closedDetailTree = await renderWithRole('EMPLOYEE', <MeetingDetailsScreen />);
    const closedText = collectText(closedDetailTree);
    expect(closedText).toContain('Agenda submissions are now closed.');
    const closedButtons = closedDetailTree.root
      .findAllByType(AppButton)
      .map(b => b.props.label);
    expect(closedButtons).not.toContain('Submit Your Agenda / Suggestion');
  });

  it('routes agenda submission and report notifications accurately and validates meeting IDs', () => {
    const adminAuth = {
      isHydrated: true,
      isAuthenticated: true,
      user: {
        id: 'admin-1',
        email: 'admin@cad.test',
        fullName: 'CAD Admin',
        role: 'ADMIN' as const,
        isActive: true,
        mustChangePassword: false,
        createdAt: '2030-01-01T00:00:00.000Z',
      },
    };
    const empAuth = {
      isHydrated: true,
      isAuthenticated: true,
      user: {
        ...adminAuth.user,
        id: 'emp-1',
        role: 'EMPLOYEE' as const,
      },
    };

    expect(
      resolveNotificationNavigation(
        {
          eventType: 'MEETING_SUBMISSION_REMINDER',
          meetingId: 'm-open-1',
          targetScreen: 'MeetingDetails',
        },
        empAuth,
      ),
    ).toEqual({
      screen: 'MeetingDetails',
      params: { meetingId: 'm-open-1' },
    });

    expect(
      resolveNotificationNavigation(
        {
          eventType: 'MEETING_REPORT_READY',
          meetingId: 'm-open-1',
          targetScreen: 'MeetingReport',
        },
        adminAuth,
      ),
    ).toEqual({
      screen: 'MeetingReport',
      params: { meetingId: 'm-open-1' },
    });

    expect(
      resolveNotificationNavigation(
        {
          eventType: 'MEETING_SUBMISSION_CLOSED',
          meetingId: 'bad id with spaces!',
        },
        empAuth,
      ),
    ).toBeNull();

    expect(resolveChannelId('MEETING_SUBMISSION_REMINDER')).toBe('meeting_updates');
    expect(resolveChannelId('MEETING_SUBMISSION_CLOSED')).toBe('meeting_updates');
    expect(resolveChannelId('MEETING_SUBMISSION_REOPENED')).toBe('meeting_updates');
    expect(resolveChannelId('MEETING_REPORT_READY')).toBe('meeting_updates');
  });
});
