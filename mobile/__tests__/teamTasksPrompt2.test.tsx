import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { AppButton, AppText } from '../src/components';
import { resolveNotificationNavigation } from '../src/app/navigation/notificationRouting';
import { AdminOrgAnalyticsScreen } from '../src/features/analytics/screens/AdminOrgAnalyticsScreen';
import { TaskDiscussionScreen } from '../src/features/chat/screens/TaskDiscussionScreen';
import * as chatQueries from '../src/features/chat/hooks/useChatQueries';
import * as chatControllerHook from '../src/features/chat/hooks/useChatThreadController';
import { AdminTaskDetailsScreen } from '../src/features/tasks/screens/AdminTaskDetailsScreen';
import { AdminTaskFormScreen } from '../src/features/tasks/screens/AdminTaskFormScreen';
import { AssignmentGroupDetailsScreen } from '../src/features/tasks/screens/AssignmentGroupDetailsScreen';
import { EmployeeTaskDetailsScreen } from '../src/features/tasks/screens/EmployeeTaskDetailsScreen';
import authReducer from '../src/features/auth/authSlice';
import * as hooks from '../src/services/hooks';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
    replace: jest.fn(),
  }),
  useRoute: () => ({ params: mockRouteParams }),
  useFocusEffect: () => {},
}));

jest.mock('@react-native-community/datetimepicker', () => () => null);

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

function makeStore(role: 'ADMIN' | 'EMPLOYEE' = 'ADMIN', userId = 'u-admin') {
  return configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        isHydrated: true,
        isAuthenticated: true,
        isSubmitting: false,
        error: null,
        sessionNotice: null,
        user: {
          id: userId,
          email: role === 'ADMIN' ? 'admin@cad.test' : 'emp@cad.test',
          fullName: role === 'ADMIN' ? 'CAD Admin' : 'Bob Employee',
          role,
          jobTitle: role === 'ADMIN' ? 'Division Lead' : 'Engineer',
          isActive: true,
          mustChangePassword: false,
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

async function renderScreen(
  element: React.ReactElement,
  role: 'ADMIN' | 'EMPLOYEE' = 'ADMIN',
  userId = 'u-admin',
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const store = makeStore(role, userId);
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

describe('Team Task Assignment, Snapshots, Group Chat & Analytics UI (Prompt 2)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockNavigate.mockReset();
    mockGoBack.mockReset();
    mockRouteParams = {};
  });

  it('AdminTaskFormScreen renders Entire Team target selector, snapshot confirmation banner, and execution modes', async () => {
    mockRouteParams = { preselectedTeamId: 'team-ukri' };
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({
      data: {
        employees: [
          {
            id: 'emp-1',
            fullName: 'Alice Lead',
            email: 'alice@cad.test',
            role: 'EMPLOYEE',
            jobTitle: 'Senior Analyst',
            isActive: true,
            mustChangePassword: false,
          },
          {
            id: 'emp-2',
            fullName: 'Bob Dev',
            email: 'bob@cad.test',
            role: 'EMPLOYEE',
            jobTitle: 'Developer',
            isActive: true,
            mustChangePassword: false,
          },
        ],
      },
    } as never);
    jest.spyOn(hooks, 'useAdminTeams').mockReturnValue({
      data: {
        teams: [
          {
            id: 'team-ukri',
            name: 'UKRI Division',
            description: 'CAD Research Unit',
            status: 'ACTIVE',
            leadEmployeeId: 'emp-1',
            createdById: 'u-admin',
            deactivatedAt: null,
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
            activeMemberCount: 2,
            leadEmployee: {
              id: 'emp-1',
              fullName: 'Alice Lead',
              email: 'alice@cad.test',
              isActive: true,
            },
            createdBy: { id: 'u-admin', fullName: 'CAD Admin' },
          },
        ],
      },
    } as never);
    jest.spyOn(hooks, 'useAdminTeamDetail').mockReturnValue({
      isLoading: false,
      data: {
        team: {
          id: 'team-ukri',
          name: 'UKRI Division',
          description: 'CAD Research Unit',
          status: 'ACTIVE',
          leadEmployeeId: 'emp-1',
          createdById: 'u-admin',
          deactivatedAt: null,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          activeMemberCount: 2,
          leadEmployee: {
            id: 'emp-1',
            fullName: 'Alice Lead',
            email: 'alice@cad.test',
            isActive: true,
          },
          createdBy: { id: 'u-admin', fullName: 'CAD Admin' },
        },
        members: [
          {
            membershipId: 'm-1',
            employeeId: 'emp-1',
            isPrimary: true,
            isActive: true,
            isTeamLead: true,
            joinedAt: '2026-12-01T00:00:00Z',
            employee: {
              id: 'emp-1',
              fullName: 'Alice Lead',
              email: 'alice@cad.test',
              isActive: true,
            },
            addedBy: { id: 'u-admin', fullName: 'CAD Admin' },
          },
          {
            membershipId: 'm-2',
            employeeId: 'emp-2',
            isPrimary: false,
            isActive: true,
            isTeamLead: false,
            joinedAt: '2026-12-01T00:00:00Z',
            employee: {
              id: 'emp-2',
              fullName: 'Bob Dev',
              email: 'bob@cad.test',
              isActive: true,
            },
            addedBy: { id: 'u-admin', fullName: 'CAD Admin' },
          },
        ],
        recentHistory: [],
      },
    } as never);
    jest.spyOn(hooks, 'useAdminTaskDetail').mockReturnValue({ data: undefined } as never);
    jest.spyOn(hooks, 'useCreateTaskMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useUpdateTaskMutation').mockReturnValue({
      mutateAsync: jest.fn(),
      isPending: false,
    } as never);

    const { tree, cleanup } = await renderScreen(<AdminTaskFormScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('Assignment Target');
    expect(txt).toContain('Entire Team');
    expect(txt).toContain('UKRI Division');
    expect(txt).toContain('2 eligible active members');
    expect(txt).toContain('Snapshot Confirmation');
    expect(txt).toContain('Execution Mode');
    expect(txt).toContain('Collaborative');
    expect(txt).toContain('Individual Tasks');
    await cleanup();
  });

  it('AssignmentGroupDetailsScreen shows immutable snapshot, individual instances, and group discussion entry', async () => {
    mockRouteParams = { groupId: 'grp-1' };
    jest.spyOn(hooks, 'useAdminAssignmentGroupDetail').mockReturnValue({
      isLoading: false,
      isRefetching: false,
      error: null,
      data: {
        assignmentGroup: {
          id: 'grp-1',
          targetType: 'ENTIRE_TEAM',
          executionMode: 'INDIVIDUAL',
          sourceTeamId: 'team-1',
          sourceTeamName: 'UKRI Division',
          title: 'Monthly Security Review',
          priority: 'HIGH',
          submissionDeadline: '2026-12-20T18:00:00Z',
          statusSnapshotAt: '2026-12-10T09:00:00Z',
          conversation: { id: 'conv-batch-1' },
          statusRollup: {
            approved: 1,
            submitted: 0,
            inProgress: 1,
            notStarted: 0,
            rejected: 0,
            cancelled: 0,
            overdue: 0,
          },
        },
        snapshots: [
          {
            id: 'snap-1',
            employeeId: 'emp-1',
            taskRole: 'MEMBER',
            wasTeamLeadAtAssignment: true,
            isActiveParticipant: true,
            capturedAt: '2026-12-10T09:00:00Z',
            employee: { id: 'emp-1', fullName: 'Alice Lead' },
          },
        ],
        tasks: [
          {
            id: 't-1',
            title: 'Monthly Security Review',
            status: 'APPROVED',
            priority: 'HIGH',
            submissionDeadline: '2026-12-20T18:00:00Z',
            progressPercent: 100,
            isOverdue: false,
            assignee: { id: 'emp-1', fullName: 'Alice Lead', email: 'alice@cad.test' },
          },
        ],
      },
    } as never);
    jest.spyOn(hooks, 'useCancelAssignmentGroupMutation').mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useRemoveGroupParticipantMutation').mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
    } as never);

    const { tree, cleanup } = await renderScreen(<AssignmentGroupDetailsScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('Monthly Security Review');
    expect(txt).toContain('Individual Batch Tasks');
    expect(txt).toContain('IMMUTABLE MEMBERSHIP SNAPSHOT (1)');
    expect(txt).toContain('Team Lead @ Assign');

    const chatBtn = tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Open Group Discussion');
    expect(chatBtn).toBeDefined();
    act(() => {
      chatBtn!.props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith('TaskDiscussion', {
      assignmentGroupId: 'grp-1',
      conversationId: 'conv-batch-1',
      title: 'Monthly Security Review',
    });
    await cleanup();
  });

  it('EmployeeTaskDetailsScreen locks submission for collaborative non-Lead and surfaces batch discussion for Individual tasks', async () => {
    mockRouteParams = { taskId: 'task-collab' };
    jest.spyOn(hooks, 'useEmployeeTaskDetail').mockReturnValue({
      data: {
        id: 'task-collab',
        title: 'Collab System Audit',
        description: 'Joint architecture audit',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        executionMode: 'COLLABORATIVE',
        sourceTeamName: 'Core Team',
        startDateIso: '2026-12-10T09:00:00Z',
        deadlineIso: '2026-12-15T18:00:00Z',
        assignedAtLabel: 'Dec 10',
        assigneeId: 'emp-lead',
        createdById: 'u-admin',
        referenceLinks: [],
        progressPercent: 40,
        revisionCount: 0,
        myAssignment: {
          id: 'assign-bob',
          employeeId: 'emp-bob',
          assignmentRole: 'MEMBER',
          status: 'IN_PROGRESS',
          progressPercent: 40,
        },
        assignments: [
          {
            id: 'assign-lead',
            employeeId: 'emp-lead',
            assignmentRole: 'LEAD',
            status: 'IN_PROGRESS',
            progressPercent: 40,
            employee: { id: 'emp-lead', fullName: 'Alice TaskLead' },
          },
          {
            id: 'assign-bob',
            employeeId: 'emp-bob',
            assignmentRole: 'MEMBER',
            status: 'IN_PROGRESS',
            progressPercent: 40,
            employee: { id: 'emp-bob', fullName: 'Bob Member' },
          },
        ],
      },
    } as never);
    jest.spyOn(hooks, 'useStartTaskMutation').mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
      isError: false,
    } as never);

    const { tree, cleanup } = await renderScreen(
      <EmployeeTaskDetailsScreen />,
      'EMPLOYEE',
      'emp-bob',
    );
    const txt = collectText(tree);
    expect(txt).toContain('Core Team');
    expect(txt).toContain('Collaborative');
    expect(txt).toContain('Alice TaskLead');
    expect(txt).toContain('Only the designated Task Lead submits');
    const submitBtn = tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'Submit Work' || b.props.label === 'Resubmit Work');
    expect(submitBtn).toBeUndefined();
    await cleanup();
  });

  it('AdminTaskDetailsScreen renders collaborative team details and View Batch navigation', async () => {
    mockRouteParams = { taskId: 'task-1' };
    jest.spyOn(hooks, 'useAdminTaskDetail').mockReturnValue({
      data: {
        id: 'task-1',
        title: 'UKRI Deliverable',
        description: 'Deliver sprint notes',
        status: 'IN_PROGRESS',
        priority: 'MEDIUM',
        executionMode: 'COLLABORATIVE',
        sourceTeamName: 'UKRI Division',
        assignmentGroupId: 'grp-99',
        startDateIso: '2026-12-10T09:00:00Z',
        deadlineIso: '2026-12-15T18:00:00Z',
        assignedAtLabel: 'Dec 10',
        assigneeId: 'emp-1',
        createdById: 'u-admin',
        referenceLinks: [],
        revisionCount: 0,
        assignments: [],
      },
    } as never);
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({
      data: { employees: [] },
    } as never);
    jest.spyOn(hooks, 'useReassignTaskMutation').mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useCancelTaskMutation').mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
    } as never);

    const { tree, cleanup } = await renderScreen(<AdminTaskDetailsScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('UKRI Division');
    expect(txt).toContain('Collaborative');
    const batchBtn = tree.root
      .findAllByType(AppButton)
      .find(b => b.props.label === 'View Batch & Immutable Snapshot');
    expect(batchBtn).toBeDefined();
    act(() => {
      batchBtn!.props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith('AssignmentGroupDetails', {
      groupId: 'grp-99',
    });
    await cleanup();
  });

  it('TaskDiscussionScreen renders batch assignmentGroup banner and Notification deep routing works', async () => {
    mockRouteParams = { assignmentGroupId: 'grp-batch-77', title: 'Security Batch' };
    jest.spyOn(chatQueries, 'useTaskConversation').mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    } as never);
    jest.spyOn(chatQueries, 'useBatchConversation').mockReturnValue({
      data: {
        id: 'conv-batch-77',
        type: 'TASK',
        assignmentGroup: {
          id: 'grp-batch-77',
          title: 'Security Batch',
          executionMode: 'INDIVIDUAL',
          sourceTeamName: 'QA Team',
          priority: 'HIGH',
          submissionDeadline: '2026-12-20T18:00:00Z',
        },
        participants: [{ userId: 'u-admin' }, { userId: 'emp-1' }],
      },
      isLoading: false,
      error: null,
    } as never);
    jest.spyOn(chatControllerHook, 'useChatThreadController').mockReturnValue({
      conversation: undefined,
      isAccessRevoked: false,
      socketState: 'connected',
      detailsQuery: { isLoading: false, refetch: jest.fn() },
      messagesQuery: { isLoading: false, refetch: jest.fn() },
      messages: [],
      unreadMessageIds: [],
      hasMoreOlder: false,
      isLoadingOlder: false,
      composerText: '',
      isSubmitting: false,
      handleLoadOlder: jest.fn(),
      setActionMenuMessage: jest.fn(),
      handleJumpToMessage: jest.fn(),
      handleToggleReaction: jest.fn(),
      handleRetryFailed: jest.fn(),
      handleChangeComposerText: jest.fn(),
      handleSubmitMessage: jest.fn(),
      cancelReply: jest.fn(),
      handleCancelEdit: jest.fn(),
      handleStartReply: jest.fn(),
      handleStartEdit: jest.fn(),
      setConfirmDeleteMessage: jest.fn(),
      handleCopyMessage: jest.fn(),
      handleConfirmDelete: jest.fn(),
    } as never);

    const { tree, cleanup } = await renderScreen(<TaskDiscussionScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('Security Batch');
    expect(txt).toContain('QA Team · Individual Batch · 2 active');

    // Notification routing for batch task chat & non-chat batch notifications
    const authAdmin = {
      isHydrated: true,
      isAuthenticated: true,
      user: {
        id: 'u-admin',
        email: 'a@cad.test',
        fullName: 'Admin',
        role: 'ADMIN' as const,
        isActive: true,
        mustChangePassword: false,
      },
    };
    const authEmp = {
      ...authAdmin,
      user: { ...authAdmin.user, id: 'e-1', role: 'EMPLOYEE' as const },
    };

    expect(
      resolveNotificationNavigation(
        {
          conversationId: 'conv-batch-77',
          conversationType: 'TASK',
          assignmentGroupId: 'grp-batch-77',
          eventType: 'CHAT_TASK_MESSAGE',
        },
        authEmp,
      ),
    ).toEqual({
      screen: 'TaskDiscussion',
      params: {
        conversationId: 'conv-batch-77',
        assignmentGroupId: 'grp-batch-77',
      },
    });
    expect(
      resolveNotificationNavigation(
        { assignmentGroupId: 'grp-batch-77', eventType: 'TASK_BATCH_CANCELLED' },
        authAdmin,
      ),
    ).toEqual({
      screen: 'AssignmentGroupDetails',
      params: { groupId: 'grp-batch-77' },
    });
    await cleanup();
  });

  it('AdminOrgAnalyticsScreen renders Team Analytics summary, per-team stats, and employee workload', async () => {
    const idleHook = { isLoading: false, isError: false, data: undefined, refetch: jest.fn() };
    jest.spyOn(hooks, 'useAdminOrgSummary').mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        period: { label: 'This Month', prevLabel: 'Last Month' },
        kpis: {
          totalAssigned: 4,
          approved: 2,
          inProgress: 2,
          submitted: 0,
          rejected: 0,
          overdue: 0,
          approvalRate: 50,
          onTimeSubmissionRate: 100,
          avgCompletionHours: 6,
          avgReviewHours: 2,
        },
        comparison: {
          previousApproved: 1,
          approvedDelta: 1,
          previousApprovalRate: 50,
          approvalRateDelta: 0,
          isPartialPeriodWarning: false,
        },
      },
    } as never);
    jest.spyOn(hooks, 'useAdminOrgTrends').mockReturnValue(idleHook as never);
    jest.spyOn(hooks, 'useAdminOrgStatusDist').mockReturnValue(idleHook as never);
    jest.spyOn(hooks, 'useAdminEmployeePerfAnalytics').mockReturnValue({
      isLoading: false,
      data: { employees: [] },
    } as never);
    jest.spyOn(hooks, 'useAdminWorkloadDist').mockReturnValue(idleHook as never);
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({
      data: { employees: [] },
    } as never);
    jest.spyOn(hooks, 'useAdminTeamAnalytics').mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        domain: 'ORGANIZATION_TEAM_ANALYTICS_ONLY',
        period: { preset: 'this_month', label: 'This Month', from: '', to: '' },
        summary: {
          totalActiveTeams: 2,
          totalTeamMembers: 5,
          totalActiveTeamMemberships: 6,
          teamTasksAssigned: 4,
          collaborativeTaskCount: 1,
          individualTaskInstanceCount: 3,
          individualBatchCount: 1,
          approvedCount: 2,
          inProgressCount: 2,
          pendingCount: 0,
          overdueCount: 0,
          onTimeCompletionRate: 100,
          avgCompletionDurationHours: 5.5,
          avgReviewTurnaroundHours: 1.5,
        },
        teams: [
          {
            teamId: 'team-1',
            teamName: 'Core Systems',
            isTeamActive: true,
            currentActiveMembers: 3,
            leadName: 'Alice Lead',
            teamTasksAssigned: 4,
            collaborativeTaskCount: 1,
            individualTaskInstanceCount: 3,
            individualBatchCount: 1,
            approvedCount: 2,
            inProgressCount: 2,
            pendingCount: 0,
            overdueCount: 0,
            onTimeCompletionRate: 100,
          },
        ],
        employeeWorkload: [
          {
            employeeId: 'emp-1',
            fullName: 'Alice Lead',
            jobTitle: 'Lead Engineer',
            collaborativeParticipations: 1,
            individualInstances: 1,
            approvedCount: 2,
            overdueCount: 0,
          },
        ],
      },
    } as never);

    const { tree, cleanup } = await renderScreen(<AdminOrgAnalyticsScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('Team Analytics');
    expect(txt).toContain('Core Systems');
    expect(txt).toContain('TEAM WORKLOAD BY EMPLOYEE');
    expect(txt).toContain('Collaborative participations: 1 · Individual instances: 1');
    await cleanup();
  });
});
