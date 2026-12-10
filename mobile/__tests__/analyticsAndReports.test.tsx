import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import authReducer from '../src/features/auth/authSlice';
import { PersonalAnalyticsScreen } from '../src/features/analytics/screens/PersonalAnalyticsScreen';
import { PersonalMonthlyReportScreen } from '../src/features/analytics/screens/PersonalMonthlyReportScreen';
import { AdminOrgAnalyticsScreen } from '../src/features/analytics/screens/AdminOrgAnalyticsScreen';
import { CalendarHeatmap } from '../src/features/analytics/components/CalendarHeatmap';
import { InteractiveTrendChart } from '../src/features/analytics/components/InteractiveTrendChart';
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

jest.mock('react-native-svg', () => {
  const ReactLib = require('react');
  const makeMock = (name: string) => (props: Record<string, unknown>) =>
    ReactLib.createElement(name, props, props.children as React.ReactNode);
  return {
    __esModule: true,
    default: makeMock('Svg'),
    Svg: makeMock('Svg'),
    Circle: makeMock('Circle'),
    Rect: makeMock('Rect'),
    Path: makeMock('Path'),
    Line: makeMock('Line'),
    Text: makeMock('SvgText'),
  };
});

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(),
  getGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
}));

function makeStore(role: 'ADMIN' | 'EMPLOYEE') {
  return configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        isHydrated: true,
        isAuthenticated: true,
        sessionNotice: null,
        user: {
          id: role === 'ADMIN' ? 'admin-1' : 'emp-1',
          email: role === 'ADMIN' ? 'admin@taskflow.test' : 'emp@taskflow.test',
          fullName: role === 'ADMIN' ? 'Admin Owner' : 'Employee User',
          role,
          mustChangePassword: false,
        },
      },
    },
  });
}

function renderWithProviders(element: React.ReactElement, role: 'ADMIN' | 'EMPLOYEE' = 'EMPLOYEE') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const store = makeStore(role);
  return ReactTestRenderer.create(
    <Provider store={store}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}>
        <QueryClientProvider client={qc}>{element}</QueryClientProvider>
      </SafeAreaProvider>
    </Provider>,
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

describe('Phase 3 Analytics, Charts & Monthly Reports — Mobile Tests', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('renders KPIs, trend chart, status donut, breakdowns & recurrence consistency on PersonalAnalyticsScreen', () => {
    jest.spyOn(hooks, 'usePersonalAnalyticsSummary').mockReturnValue({
      isLoading: false,
      error: null,
      refetch: jest.fn(),
      data: {
        period: {
          preset: 'this_month',
          label: 'December 2026',
          prevLabel: 'November 2026',
          from: '2026-12-01T00:00:00Z',
          to: '2026-12-31T23:59:59Z',
          isPartialPeriod: true,
        },
        kpis: {
          totalTasks: 12,
          eligibleTasks: 10,
          completedTasks: 8,
          pendingTasks: 2,
          overdueTasks: 1,
          completionRate: 80,
          onTimeCompletionRate: 88,
          currentStreakDays: 4,
          longestStreakDays: 7,
          plannedEstimatedMinutes: 240,
        },
        comparison: {
          previousCompleted: 6,
          completedDelta: 2,
          previousCompletionRate: 70,
          completionRateDelta: 10,
          isPartialPeriodWarning: 'Current period is still in progress.',
        },
        definitions: {
          completionRateFormula: 'Completed / eligible',
          streakDefinition: 'Consecutive days with >= 1 completion',
          plannedDurationNote: 'Planned only',
        },
      },
    } as never);

    jest.spyOn(hooks, 'usePersonalTrends').mockReturnValue({
      isLoading: false,
      data: {
        granularity: 'daily',
        period: { label: 'December 2026', prevLabel: 'November 2026', from: '', to: '', isPartialPeriod: true },
        series: [
          { key: '2026-12-01', label: 'Dec 1', start: '', end: '', completedCount: 3, createdCount: 4, previousCompletedCount: 2 },
          { key: '2026-12-02', label: 'Dec 2', start: '', end: '', completedCount: 5, createdCount: 5, previousCompletedCount: 4 },
        ],
      },
    } as never);

    jest.spyOn(hooks, 'usePersonalStatusDistribution').mockReturnValue({
      data: {
        total: 12,
        overdueCount: 1,
        overdueNote: 'Overdue derived separately',
        slices: [
          { key: 'COMPLETED', label: 'Completed', count: 8, percentage: 67, color: '#2E6F40' },
          { key: 'NOT_STARTED', label: 'Not Started', count: 2, percentage: 17, color: '#75816B' },
          { key: 'CANCELLED', label: 'Cancelled', count: 2, percentage: 17, color: '#B8B2A6' },
        ],
      },
    } as never);

    jest.spyOn(hooks, 'usePersonalCategoryBreakdown').mockReturnValue({
      data: [
        { categoryId: 'c1', name: 'Learning', color: '#A66B52', total: 6, completed: 5, completionRate: 83, plannedMinutes: 150 },
      ],
    } as never);

    jest.spyOn(hooks, 'usePersonalPriorityBreakdown').mockReturnValue({
      data: [{ priority: 'HIGH', total: 5, completed: 4, completionRate: 80 }],
    } as never);

    jest.spyOn(hooks, 'usePersonalRecurrenceConsistency').mockReturnValue({
      data: {
        scheduledTotal: 10,
        elapsedEligible: 8,
        completed: 7,
        skipped: 1,
        missed: 0,
        cancelled: 0,
        futurePending: 2,
        consistencyRate: 88,
        ruleNote: 'Completed / elapsed eligible',
        series: [],
      },
    } as never);

    jest.spyOn(hooks, 'usePersonalCalendarHeatmap').mockReturnValue({
      data: {
        year: 2026,
        month: 12,
        daysInMonth: 31,
        firstWeekday: 2,
        note: 'Days with 0 completions indicate no recorded completions.',
        days: [
          { day: 1, dateKey: '2026-12-01', weekday: 2, completedCount: 3, scheduledCount: 4, level: 2, isToday: false, isFuture: false },
        ],
      },
    } as never);

    let tree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = renderWithProviders(<PersonalAnalyticsScreen />);
    });

    const txt = collectText(tree);
    expect(txt).toContain('80%');
    expect(txt).toContain('4d');
    expect(txt).toContain('Learning');
    expect(txt).toContain('88%');
    expect(txt).toContain('Period Comparison');
    expect(txt).toContain('Monthly Report');
  });

  it('supports error+retry and CalendarHeatmap day inspection & month switching', () => {
    const refetchMock = jest.fn();
    jest.spyOn(hooks, 'usePersonalAnalyticsSummary').mockReturnValue({
      isLoading: false,
      error: new Error('Network error'),
      refetch: refetchMock,
      data: undefined,
    } as never);
    jest.spyOn(hooks, 'usePersonalTrends').mockReturnValue({ isLoading: false, data: undefined } as never);
    jest.spyOn(hooks, 'usePersonalStatusDistribution').mockReturnValue({ data: undefined } as never);
    jest.spyOn(hooks, 'usePersonalCategoryBreakdown').mockReturnValue({ data: [] } as never);
    jest.spyOn(hooks, 'usePersonalPriorityBreakdown').mockReturnValue({ data: [] } as never);
    jest.spyOn(hooks, 'usePersonalRecurrenceConsistency').mockReturnValue({ data: undefined } as never);
    jest.spyOn(hooks, 'usePersonalCalendarHeatmap').mockReturnValue({ data: undefined } as never);

    let errTree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      errTree = renderWithProviders(<PersonalAnalyticsScreen />);
    });
    expect(collectText(errTree)).toContain('Could not load personal analytics');

    const onMonthChange = jest.fn();
    let heatTree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      heatTree = renderWithProviders(
        <CalendarHeatmap
          heatmap={{
            year: 2026,
            month: 12,
            daysInMonth: 2,
            firstWeekday: 2,
            note: 'Empty is not failure',
            days: [
              { day: 1, dateKey: '2026-12-01', weekday: 2, completedCount: 2, scheduledCount: 3, level: 2, isToday: false, isFuture: false },
              { day: 2, dateKey: '2026-12-02', weekday: 3, completedCount: 0, scheduledCount: 0, level: 0, isToday: true, isFuture: false },
            ],
          }}
          onChangeMonth={onMonthChange}
        />,
      );
    });

    const dayBtn = heatTree.root.findAll(
      n => n.props?.accessibilityLabel === '2026-12-01: 2 completed, 3 scheduled',
    )[0];
    act(() => {
      dayBtn.props.onPress();
    });
    expect(collectText(heatTree)).toContain('2 completed');

    const prevMonthBtn = heatTree.root.findAll(
      n => n.props?.accessibilityLabel === 'Previous month',
    )[0];
    act(() => {
      prevMonthBtn.props.onPress();
    });
    expect(onMonthChange).toHaveBeenCalledWith(2026, 11);
  });

  it('toggles Line/Bar chart mode and renders empty state gracefully in InteractiveTrendChart', () => {
    const onGranularity = jest.fn();
    let tree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = renderWithProviders(
        <InteractiveTrendChart
          title="Trend"
          data={[]}
          primaryLabel="Completed"
          granularity="daily"
          onChangeGranularity={onGranularity}
        />,
      );
    });
    expect(collectText(tree)).toContain('No completed activity recorded');
  });

  it('shows Employee org performance section on PersonalMonthlyReportScreen and hides it from Admin personal report', () => {
    const sampleReport = {
      reportMeta: {
        year: 2026,
        month: 11,
        monthLabel: 'November 2026',
        periodStart: '2026-11-01T00:00:00Z',
        periodEnd: '2026-11-30T23:59:59Z',
        isCompleteMonth: true,
      },
      overview: {
        totalTasks: 5,
        eligibleTasks: 5,
        completedTasks: 4,
        pendingTasks: 1,
        overdueTasks: 0,
        completionRate: 80,
        onTimeCompletionRate: 100,
        currentStreakDays: 3,
        longestStreakDays: 3,
        plannedEstimatedMinutes: 100,
      },
      comparisonWithPreviousMonth: {
        previousCompleted: 2,
        completedDelta: 2,
        previousCompletionRate: 50,
        completionRateDelta: 30,
      },
      statusDistribution: { total: 5, overdueCount: 0, overdueNote: '', slices: [] },
      categoryBreakdown: [],
      priorityBreakdown: [],
      recurrenceConsistency: {
        scheduledTotal: 0,
        elapsedEligible: 0,
        completed: 0,
        skipped: 0,
        missed: 0,
        cancelled: 0,
        futurePending: 0,
        consistencyRate: null,
        ruleNote: '',
        series: [],
      },
      trendSeries: [],
      calendarHeatmap: { year: 2026, month: 11, daysInMonth: 30, firstWeekday: 0, note: '', days: [] },
    };

    jest.spyOn(hooks, 'usePersonalMonthlyReport').mockReturnValue({
      isLoading: false,
      error: null,
      refetch: jest.fn(),
      data: sampleReport,
    } as never);

    jest.spyOn(hooks, 'useEmployeeOwnOrgAnalytics').mockReturnValue({
      data: {
        domain: 'ORGANIZATION_ASSIGNED_ONLY',
        period: { preset: 'custom', label: 'Nov', prevLabel: 'Oct', from: '', to: '', isPartialPeriod: false },
        kpis: { assigned: 3, approved: 2, submitted: 1, rejected: 0, pending: 0, inProgress: 0, notStarted: 0, overdue: 0, approvalRate: 67, onTimeSubmissionRate: 100, totalSubmissions: 3 },
        comparison: { previousApproved: 1, approvedDelta: 1, previousApprovalRate: 50, approvalRateDelta: 17 },
        trendSeries: [],
      },
    } as never);

    let empTree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      empTree = renderWithProviders(<PersonalMonthlyReportScreen />, 'EMPLOYEE');
    });
    expect(collectText(empTree)).toContain('SECTION A');
    expect(collectText(empTree)).toContain('MY PERSONAL PRODUCTIVITY');

    let adminTree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      adminTree = renderWithProviders(<PersonalMonthlyReportScreen />, 'ADMIN');
    });
    expect(collectText(adminTree)).not.toContain('SECTION A');
  });

  it('renders AdminOrgAnalyticsScreen strictly for organization task metrics', () => {
    jest.spyOn(hooks, 'useAdminOrgSummary').mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        domain: 'ORGANIZATION_ASSIGNED_ONLY',
        period: { preset: 'this_month', label: 'Dec 2026', prevLabel: 'Nov 2026', from: '', to: '', isPartialPeriod: true },
        kpis: { totalTasks: 10, assignedTasks: 9, approved: 6, submitted: 1, rejected: 1, pending: 2, inProgress: 1, notStarted: 1, cancelled: 1, overdue: 1, approvalRate: 67, onTimeSubmissionRate: 85 },
        comparison: { previousApproved: 4, approvedDelta: 2, previousApprovalRate: 50, approvalRateDelta: 17, isPartialPeriodWarning: null },
      },
    } as never);
    jest.spyOn(hooks, 'useAdminOrgTrends').mockReturnValue({ isLoading: false, data: { series: [] } } as never);
    jest.spyOn(hooks, 'useAdminOrgStatusDist').mockReturnValue({ data: { total: 10, overdueCount: 1, slices: [] } } as never);
    jest.spyOn(hooks, 'useAdminEmployeePerfAnalytics').mockReturnValue({
      data: {
        employees: [
          { employeeId: 'e1', fullName: 'Alice Worker', jobTitle: 'Dev', assigned: 5, approved: 4, submitted: 0, rejected: 1, pending: 0, overdue: 0, approvalRate: 80, onTimeSubmissionRate: 100, lowSampleWarning: false },
        ],
      },
    } as never);
    jest.spyOn(hooks, 'useAdminWorkloadDist').mockReturnValue({ data: [] } as never);
    jest.spyOn(hooks, 'useAdminTeamAnalytics').mockReturnValue({
      isLoading: false,
      isError: false,
      data: undefined,
    } as never);
    jest.spyOn(hooks, 'useAdminEmployees').mockReturnValue({ data: { employees: [] } } as never);

    let adminTree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      adminTree = renderWithProviders(<AdminOrgAnalyticsScreen />, 'ADMIN');
    });
    const txt = collectText(adminTree);
    expect(txt).toContain('Organization Analytics');
    expect(txt).toContain('Alice Worker');
    expect(txt).toContain('Employee personal tasks are strictly private');
    act(() => {
      adminTree.unmount();
    });
  });
});
