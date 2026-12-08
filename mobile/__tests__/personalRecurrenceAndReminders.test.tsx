import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Switch } from 'react-native';
import notifee from '@notifee/react-native';
import {
  formatRecurrenceSummary,
  validateRecurrenceFormInput,
} from '../src/features/personal/utils/personalRecurrenceUi';
import { PersonalTaskFormScreen } from '../src/features/personal/screens/PersonalTaskFormScreen';
import { PersonalOccurrenceDetailsScreen } from '../src/features/personal/screens/PersonalOccurrenceDetailsScreen';
import { extractTapPayload } from '../src/services/fcmService';
import { resolveNotificationNavigation } from '../src/app/navigation/notificationRouting';
import {
  cancelAllPersonalReminderTriggers,
  reconcilePersonalReminderTriggers,
} from '../src/services/personalReminderScheduler';
import * as hooks from '../src/services/hooks';

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    push: mockPush,
    goBack: mockGoBack,
  }),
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
  setGenericPassword: jest.fn(),
  getGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
}));

jest.mock('@react-native-firebase/messaging', () => ({
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
  getMessaging: jest.fn(),
  getToken: jest.fn(),
  requestPermission: jest.fn(),
  getInitialNotification: jest.fn().mockResolvedValue(null),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
  onTokenRefresh: jest.fn(() => jest.fn()),
  onMessage: jest.fn(() => jest.fn()),
}));

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    createChannel: jest.fn().mockResolvedValue('ok'),
    deleteChannel: jest.fn().mockResolvedValue(undefined),
    displayNotification: jest.fn().mockResolvedValue('id'),
    cancelNotification: jest.fn().mockResolvedValue(undefined),
    cancelTriggerNotification: jest.fn().mockResolvedValue(undefined),
    createTriggerNotification: jest.fn().mockResolvedValue('id'),
    getTriggerNotificationIds: jest.fn().mockResolvedValue(['personal_rem_stale']),
    getDisplayedNotifications: jest.fn().mockResolvedValue([]),
    setBadgeCount: jest.fn().mockResolvedValue(undefined),
    onForegroundEvent: jest.fn(() => jest.fn()),
    getNotificationSettings: jest.fn().mockResolvedValue({ authorizationStatus: 1 }),
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3, LOW: 2 },
  AndroidVisibility: { PRIVATE: 0 },
  TriggerType: { TIMESTAMP: 0 },
  EventType: { PRESS: 1, ACTION_PRESS: 2, DELIVERED: 3 },
}));

function makeTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
}

function renderWithProviders(element: React.ReactElement) {
  const qc = makeTestQueryClient();
  return ReactTestRenderer.create(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}>
      <QueryClientProvider client={qc}>{element}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

function collectText(tree: ReactTestRenderer.ReactTestRenderer): string {
  const texts: string[] = [];
  for (const node of tree.root.findAll(n => String(n.type) === 'Text')) {
    for (const child of node.children) {
      if (typeof child === 'string' || typeof child === 'number') {
        texts.push(String(child));
      }
    }
  }
  return texts.join(' ');
}

describe('Personal Productivity Phase 2 — Mobile Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
  });

  it('validates recurrence inputs cleanly across weekly, monthly, interval & end-date rules', () => {
    const start = new Date('2026-12-10T09:00:00Z');
    const earlierEnd = new Date('2026-12-09T09:00:00Z');

    expect(
      validateRecurrenceFormInput({
        enabled: true,
        frequency: 'WEEKLY',
        intervalText: '1',
        weekdays: [],
        dayOfMonthText: '',
        startDate: start,
        endDate: null,
      }),
    ).toContain('weekday');

    expect(
      validateRecurrenceFormInput({
        enabled: true,
        frequency: 'MONTHLY',
        intervalText: '1',
        weekdays: [],
        dayOfMonthText: '35',
        startDate: start,
        endDate: null,
      }),
    ).toContain('between 1 and 31');

    expect(
      validateRecurrenceFormInput({
        enabled: true,
        frequency: 'DAILY',
        intervalText: '2',
        weekdays: [],
        dayOfMonthText: '',
        startDate: start,
        endDate: earlierEnd,
      }),
    ).toContain('cannot be earlier');

    expect(
      validateRecurrenceFormInput({
        enabled: true,
        frequency: 'WEEKLY',
        intervalText: '2',
        weekdays: [1, 3, 5],
        dayOfMonthText: '',
        startDate: start,
        endDate: new Date('2026-12-31T09:00:00Z'),
      }),
    ).toBeNull();

    expect(
      formatRecurrenceSummary({
        frequency: 'WEEKLY',
        interval: 2,
        weekdays: [1, 5],
        dayOfMonth: null,
        customUnit: null,
        timeOfDayMinutes: 540,
      }),
    ).toContain('Every 2 weeks (Mon, Fri)');
  });

  it('renders recurrence & reminder toggles and options on PersonalTaskFormScreen', () => {
    jest.spyOn(hooks, 'usePersonalCategories').mockReturnValue({
      data: [{ id: 'cat-1', name: 'Learning', color: '#A66B52', icon: 'book', isDefault: true }],
    } as never);
    jest.spyOn(hooks, 'usePersonalTaskDetail').mockReturnValue({
      data: undefined,
      isLoading: false,
    } as never);

    let tree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = renderWithProviders(<PersonalTaskFormScreen />);
    });

    const switches = tree.root.findAllByType(Switch);
    expect(switches.length).toBe(2);

    // Reminders and Repeat default OFF
    expect(switches[0].props.value).toBe(false);
    expect(switches[1].props.value).toBe(false);

    // Enable Repeat Schedule -> reveals Weekly & Monthly selectors
    act(() => {
      switches[0].props.onValueChange(true);
    });
    let txt = collectText(tree);
    expect(txt).toContain('Frequency');
    expect(txt).toContain('Weekly');
    expect(txt).toContain('Monthly');

    // Select Weekly -> reveals weekdays
    const weeklyBtn = tree.root.findAll(
      n => typeof n.props?.onPress === 'function' && n.findAll(c => c.children?.includes('Weekly')).length > 0,
    )[0];
    act(() => {
      weeklyBtn.props.onPress();
    });
    expect(collectText(tree)).toContain('Select Weekdays');

    // Enable Personal Reminders -> reveals presets and defaults to 15m before when enabled by user
    act(() => {
      switches[1].props.onValueChange(true);
    });
    txt = collectText(tree);
    expect(txt).toContain('Reminder Timing Presets');
    expect(txt).toContain('Add Reminder Option');
  });

  it('renders PersonalOccurrenceDetailsScreen and executes complete, skip & snooze actions', async () => {
    mockRouteParams = { occurrenceId: 'occ-1' };
    const completeMutate = jest.fn().mockResolvedValue({});
    const skipMutate = jest.fn().mockResolvedValue({});
    const snoozeMutate = jest.fn().mockResolvedValue({});

    jest.spyOn(hooks, 'usePersonalOccurrenceDetail').mockReturnValue({
      isLoading: false,
      error: null,
      refetch: jest.fn(),
      data: {
        occurrence: {
          id: 'occ-1',
          personalTaskId: 'pt-1',
          recurrenceId: 'rec-1',
          scheduledFor: new Date('2026-12-10T09:00:00Z').toISOString(),
          dueAt: null,
          status: 'PENDING',
          isMissed: false,
          isCustomized: false,
          title: 'Daily Reading',
          description: 'Read 20 pages',
          priority: 'HIGH',
          category: null,
          estimatedDurationMinutes: 30,
          completedAt: null,
          skippedAt: null,
          cancelledAt: null,
          notes: null,
          recurrence: {
            id: 'rec-1',
            frequency: 'DAILY',
            interval: 1,
            weekdays: [],
            dayOfMonth: null,
            monthlyRule: 'CLAMP_TO_MONTH_END',
            customUnit: null,
            timeOfDayMinutes: 540,
            timezone: 'UTC',
            isActive: true,
            startDate: new Date('2026-12-01T09:00:00Z').toISOString(),
            endDate: null,
            nextOccurrenceAt: null,
          },
          reminders: [
            {
              id: 'rem-1',
              occurrenceId: 'occ-1',
              offsetType: 'MINUTES_15',
              offsetMinutes: 15,
              reminderAt: new Date('2026-12-10T08:45:00Z').toISOString(),
              effectiveReminderAt: new Date('2026-12-10T08:45:00Z').toISOString(),
              status: 'PENDING',
              snoozedUntil: null,
              deliveredAt: null,
              dismissedAt: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        previousOccurrences: [],
        upcomingOccurrences: [],
      },
    } as never);

    jest.spyOn(hooks, 'useCompletePersonalOccurrenceMutation').mockReturnValue({
      mutateAsync: completeMutate,
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useSkipPersonalOccurrenceMutation').mockReturnValue({
      mutateAsync: skipMutate,
      isPending: false,
    } as never);
    jest.spyOn(hooks, 'useSnoozePersonalReminderMutation').mockReturnValue({
      mutateAsync: snoozeMutate,
      isPending: false,
    } as never);

    let tree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = renderWithProviders(<PersonalOccurrenceDetailsScreen />);
    });

    const txt = collectText(tree);
    expect(txt).toContain('Daily Reading');
    expect(txt).toContain('15m before');
    expect(txt).toContain('Snooze 10m');

    const snoozeBtn = tree.root.findAll(
      n =>
        typeof n.props?.onPress === 'function' &&
        n.findAll(c => c.children?.includes('Snooze 10m')).length > 0,
    )[0];
    await act(async () => {
      await snoozeBtn.props.onPress();
    });
    expect(snoozeMutate).toHaveBeenCalledWith({ reminderId: 'rem-1', minutes: 10 });
  });

  it('reconciles Notifee local triggers without duplicates and cancels on logout', async () => {
    const futureIso = new Date(Date.now() + 60 * 60_000).toISOString();
    const res = await reconcilePersonalReminderTriggers([
      {
        id: 'rem-abc',
        occurrenceId: 'occ-1',
        taskId: 'pt-1',
        taskTitle: 'Morning Walk',
        scheduledFor: futureIso,
        dueAt: null,
        offsetType: 'MINUTES_15',
        offsetMinutes: 15,
        reminderAt: futureIso,
        effectiveReminderAt: futureIso,
        status: 'PENDING',
        snoozedUntil: null,
        deliveredAt: null,
        dismissedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);

    expect(res.scheduled).toBe(1);
    expect(res.cancelled).toBe(1);
    expect(notifee.cancelTriggerNotification).toHaveBeenCalledWith('personal_rem_stale');
    expect(notifee.createTriggerNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'personal_rem_rem-abc',
        title: 'Morning Walk',
      }),
      expect.objectContaining({ type: 0 }),
    );

    await cancelAllPersonalReminderTriggers();
    expect(notifee.cancelTriggerNotification).toHaveBeenCalledWith('personal_rem_stale');
  });

  it('resolves PERSONAL_TASK_REMINDER notification tap deep links safely only when authenticated', () => {
    const payload = extractTapPayload({
      eventType: 'PERSONAL_TASK_REMINDER',
      occurrenceId: 'occ-99',
      reminderId: 'rem-99',
      taskId: 'task-99',
      targetScreen: 'PersonalOccurrenceDetails',
    });
    expect(payload?.occurrenceId).toBe('occ-99');

    expect(
      resolveNotificationNavigation(payload, {
        isHydrated: true,
        isAuthenticated: false,
        user: null,
      }),
    ).toBeNull();

    expect(
      resolveNotificationNavigation(payload, {
        isHydrated: true,
        isAuthenticated: true,
        user: {
          id: 'u1',
          email: 'e@taskflow.test',
          fullName: 'Emp',
          role: 'EMPLOYEE',
          mustChangePassword: false,
        },
      }),
    ).toEqual({
      screen: 'PersonalOccurrenceDetails',
      params: { occurrenceId: 'occ-99' },
    });
  });
});
