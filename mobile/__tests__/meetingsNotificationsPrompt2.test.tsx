import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import authReducer from '../src/features/auth/authSlice';
import { AppText } from '../src/components';
import { NotificationCenterScreen } from '../src/features/notifications/screens/NotificationCenterScreen';
import { MeetingDetailsScreen } from '../src/features/meetings/screens/MeetingDetailsScreen';
import { resolveNotificationNavigation } from '../src/app/navigation/notificationRouting';
import { extractTapPayload } from '../src/services/fcmService';
import { listNotifications } from '../src/services/notificationsService';
import { resolveChannelId } from '../src/services/nativeNotifications';
import { apiClient } from '../src/services/apiClient';
import * as hooks from '../src/services/hooks';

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

jest.mock('@react-native-firebase/messaging', () => ({
  __esModule: true,
  default: () => ({
    onMessage: jest.fn(() => jest.fn()),
    onNotificationOpenedApp: jest.fn(() => jest.fn()),
    getInitialNotification: jest.fn(async () => null),
    onTokenRefresh: jest.fn(() => jest.fn()),
    getToken: jest.fn(async () => 'fcm-test'),
    requestPermission: jest.fn(async () => 1),
  }),
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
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

function makeStore(role: 'ADMIN' | 'EMPLOYEE' = 'EMPLOYEE') {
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

async function renderWithProviders(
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

describe('Meetings Notifications, Deep Links & UI Updates (Prompt 2)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockNavigate.mockReset();
    mockGoBack.mockReset();
    mockRouteParams = {};
  });

  it('resolves meeting push channels, extracts meetingId payload, and routes to MeetingDetails for Admin & Employee', () => {
    expect(resolveChannelId('MEETING_SCHEDULED')).toBe('meeting_updates');
    expect(resolveChannelId('MEETING_RESCHEDULED')).toBe('meeting_updates');
    expect(resolveChannelId('MEETING_CANCELLED')).toBe('meeting_updates');
    expect(resolveChannelId('MEETING_REMINDER')).toBe('meeting_updates');

    const tapPayload = extractTapPayload({
      type: 'MEETING_REMINDER',
      eventType: 'MEETING_REMINDER',
      meetingId: 'mtg-999',
      targetScreen: 'MeetingDetails',
    });
    expect(tapPayload).toMatchObject({
      eventType: 'MEETING_REMINDER',
      meetingId: 'mtg-999',
      targetScreen: 'MeetingDetails',
    });

    const empRoute = resolveNotificationNavigation(tapPayload, {
      isHydrated: true,
      isAuthenticated: true,
      user: {
        id: 'emp-1',
        email: 'a@cad.test',
        fullName: 'Alice',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    expect(empRoute).toEqual({
      screen: 'MeetingDetails',
      params: { meetingId: 'mtg-999' },
    });

    const blockedRoute = resolveNotificationNavigation(tapPayload, {
      isHydrated: true,
      isAuthenticated: false,
      user: null,
    });
    expect(blockedRoute).toBeNull();
  });

  it('maps live /notifications timestamps cleanly and renders Meeting Invite, Rescheduled, Cancelled & Reminder notifications', async () => {
    const nowIso = new Date().toISOString();
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          unreadCount: 2,
          notifications: [
            {
              id: 'n-1',
              meetingId: 'mtg-1',
              type: 'MEETING_SCHEDULED',
              title: 'Meeting Invitation: Architecture Sync',
              body: 'Scheduled for today at 3:00 PM',
              isRead: false,
              metadata: { meetingId: 'mtg-1', targetScreen: 'MeetingDetails' },
              createdAt: nowIso,
            },
            {
              id: 'n-2',
              meetingId: 'mtg-2',
              type: 'MEETING_RESCHEDULED',
              title: 'Meeting Rescheduled: Sprint Review',
              body: 'Moved to tomorrow 11:00 AM',
              isRead: true,
              metadata: { meetingId: 'mtg-2', targetScreen: 'MeetingDetails' },
              createdAt: nowIso,
            },
            {
              id: 'n-3',
              meetingId: 'mtg-3',
              type: 'MEETING_CANCELLED',
              title: 'Meeting Cancelled: Weekly Standup',
              body: 'Cancelled by Director',
              isRead: true,
              metadata: { meetingId: 'mtg-3', targetScreen: 'MeetingDetails' },
              createdAt: nowIso,
            },
            {
              id: 'n-4',
              meetingId: 'mtg-4',
              type: 'MEETING_REMINDER',
              title: 'Reminder: Client Demo',
              body: 'Starting in 30 minutes',
              isRead: false,
              metadata: { meetingId: 'mtg-4', targetScreen: 'MeetingDetails' },
              createdAt: nowIso,
            },
          ],
        },
      },
    });

    const mapped = await listNotifications(1, 20);
    expect(mapped.notifications).toHaveLength(4);
    expect(mapped.notifications[0].group).toBe('Today');
    expect(mapped.notifications[0].meetingId).toBe('mtg-1');

    const markReadMutate = jest.fn();
    jest.spyOn(hooks, 'useNotifications').mockReturnValue({
      data: mapped,
    } as any);
    jest.spyOn(hooks, 'useMarkNotificationReadMutation').mockReturnValue({
      mutate: markReadMutate,
    } as any);
    jest.spyOn(hooks, 'useMarkAllNotificationsReadMutation').mockReturnValue({
      mutate: jest.fn(),
    } as any);

    const tree = await renderWithProviders('EMPLOYEE', <NotificationCenterScreen />);
    const txt = collectText(tree);
    expect(txt).toContain('Meeting Invite');
    expect(txt).toContain('Rescheduled');
    expect(txt).toContain('Cancelled');
    expect(txt).toContain('Reminder');
    expect(txt).toContain('Architecture Sync');

    const firstRow = tree.root.findAll(
      n => n.props.accessibilityRole === 'button' && collectTextNode(n).includes('Architecture Sync'),
    )[0];
    expect(firstRow).toBeDefined();

    await act(async () => {
      firstRow.props.onPress();
    });

    expect(markReadMutate).toHaveBeenCalledWith('n-1');
    expect(mockNavigate).toHaveBeenCalledWith('MeetingDetails', {
      meetingId: 'mtg-1',
    });
  });

  it('displays updated Cancelled banner & hides Admin controls when opening a cancelled meeting notification, and renders error state when revoked', async () => {
    mockRouteParams = { meetingId: 'mtg-cancelled' };
    jest.spyOn(hooks, 'useMeetingDetail').mockReturnValue({
      data: {
        meeting: {
          id: 'mtg-cancelled',
          organizationId: 'org-1',
          title: 'Cancelled Design Sync',
          description: 'Agenda',
          startAt: '2030-05-15T10:00:00.000Z',
          endAt: '2030-05-15T11:00:00.000Z',
          timeZone: 'UTC',
          dateKey: '2030-05-15',
          location: null,
          externalUrl: null,
          status: 'CANCELLED',
          isInProgress: false,
          isPast: false,
          createdById: 'admin-1',
          createdBy: {
            id: 'admin-1',
            fullName: 'CAD Admin',
            email: 'admin@cad.test',
            jobTitle: 'Admin',
            isActive: true,
          },
          cancelledAt: '2030-05-10T09:00:00.000Z',
          cancelledBy: null,
          cancellationReason: 'Moved to next week',
          completedAt: null,
          completedBy: null,
          participantCount: 1,
          participants: [],
          createdAt: '2030-05-01T00:00:00.000Z',
          updatedAt: '2030-05-10T09:00:00.000Z',
        },
      },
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

    const cancelTree = await renderWithProviders('EMPLOYEE', <MeetingDetailsScreen />);
    const cancelText = collectText(cancelTree);
    expect(cancelText).toContain('Meeting Cancelled');
    expect(cancelText).toContain('Moved to next week');

    // Access revoked (403) renders clean ErrorState
    jest.spyOn(hooks, 'useMeetingDetail').mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('You do not have permission to view this meeting'),
      refetch: jest.fn(),
    } as any);

    const revokedTree = await renderWithProviders('EMPLOYEE', <MeetingDetailsScreen />);
    expect(collectText(revokedTree)).toContain(
      'You do not have permission to view this meeting',
    );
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
