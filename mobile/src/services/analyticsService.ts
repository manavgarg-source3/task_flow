import { apiClient } from './apiClient';
import {
  AdminEmployeePerformanceRow,
  AdminOrgAnalyticsSummaryResponse,
  AdminOrgMonthlyReportResponse,
  AdminOrgTrendPoint,
  AdminTeamAnalyticsResponse,
  AdminWorkloadItem,
  AnalyticsGranularity,
  AnalyticsPreset,
  EmployeeOrgAnalyticsResponse,
  PersonalAnalyticsSummaryResponse,
  PersonalCalendarHeatmapResponse,
  PersonalCategoryAnalyticsItem,
  PersonalMonthlyReportResponse,
  PersonalPriorityAnalyticsItem,
  PersonalRecurrenceConsistencyResponse,
  PersonalTrendPoint,
  StatusDistributionSlice,
  TaskPriority,
  TaskStatus,
} from '../types/domain';

export interface AnalyticsRangeParams {
  preset?: AnalyticsPreset;
  from?: string;
  to?: string;
  granularity?: AnalyticsGranularity;
}

function withTz(params: AnalyticsRangeParams = {}) {
  return {
    ...params,
    timezoneOffsetMinutes: new Date().getTimezoneOffset(),
  };
}

// Owner-Private Personal Analytics Services
export async function getPersonalAnalyticsSummary(
  params: AnalyticsRangeParams = {},
): Promise<PersonalAnalyticsSummaryResponse> {
  const res = await apiClient.get<{
    success: boolean;
    data: PersonalAnalyticsSummaryResponse;
  }>('/personal-productivity/summary', { params: withTz(params) });
  return res.data.data;
}

export async function getPersonalTrends(params: AnalyticsRangeParams = {}): Promise<{
  granularity: AnalyticsGranularity;
  period: {
    label: string;
    prevLabel: string;
    from: string;
    to: string;
    isPartialPeriod: boolean;
  };
  series: PersonalTrendPoint[];
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      granularity: AnalyticsGranularity;
      period: {
        label: string;
        prevLabel: string;
        from: string;
        to: string;
        isPartialPeriod: boolean;
      };
      series: PersonalTrendPoint[];
    };
  }>('/personal-productivity/trends', { params: withTz(params) });
  return res.data.data;
}

export async function getPersonalStatusDistribution(
  params: AnalyticsRangeParams = {},
): Promise<{
  total: number;
  overdueCount: number;
  overdueNote: string;
  slices: StatusDistributionSlice[];
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      total: number;
      overdueCount: number;
      overdueNote: string;
      slices: StatusDistributionSlice[];
    };
  }>('/personal-productivity/status-distribution', { params: withTz(params) });
  return res.data.data;
}

export async function getPersonalCategoryBreakdown(
  params: AnalyticsRangeParams = {},
): Promise<PersonalCategoryAnalyticsItem[]> {
  const res = await apiClient.get<{
    success: boolean;
    data: { categories: PersonalCategoryAnalyticsItem[] };
  }>('/personal-productivity/category-breakdown', { params: withTz(params) });
  return res.data.data.categories;
}

export async function getPersonalPriorityBreakdown(
  params: AnalyticsRangeParams = {},
): Promise<PersonalPriorityAnalyticsItem[]> {
  const res = await apiClient.get<{
    success: boolean;
    data: { priorities: PersonalPriorityAnalyticsItem[] };
  }>('/personal-productivity/priority-breakdown', { params: withTz(params) });
  return res.data.data.priorities;
}

export async function getPersonalRecurrenceConsistency(
  params: AnalyticsRangeParams = {},
): Promise<PersonalRecurrenceConsistencyResponse> {
  const res = await apiClient.get<{
    success: boolean;
    data: PersonalRecurrenceConsistencyResponse;
  }>('/personal-productivity/recurrence-consistency', { params: withTz(params) });
  return res.data.data;
}

export async function getPersonalCalendarHeatmap(params: {
  year?: number;
  month?: number;
} = {}): Promise<PersonalCalendarHeatmapResponse> {
  const res = await apiClient.get<{
    success: boolean;
    data: PersonalCalendarHeatmapResponse;
  }>('/personal-productivity/calendar-heatmap', {
    params: { ...params, timezoneOffsetMinutes: new Date().getTimezoneOffset() },
  });
  return res.data.data;
}

export async function getPersonalMonthlyReport(params: {
  year?: number;
  month?: number;
} = {}): Promise<PersonalMonthlyReportResponse> {
  const res = await apiClient.get<{
    success: boolean;
    data: PersonalMonthlyReportResponse;
  }>('/personal-productivity/monthly-report', {
    params: { ...params, timezoneOffsetMinutes: new Date().getTimezoneOffset() },
  });
  return res.data.data;
}

export async function exportPersonalAnalyticsCsv(
  params: AnalyticsRangeParams = {},
): Promise<string> {
  const res = await apiClient.get<string>('/personal-productivity/export', {
    params: withTz(params),
    responseType: 'text' as any,
  });
  return res.data;
}

// Employee's Own Organization Performance Analytics
export async function getEmployeeOwnOrgAnalytics(
  params: AnalyticsRangeParams = {},
): Promise<EmployeeOrgAnalyticsResponse> {
  const res = await apiClient.get<{
    success: boolean;
    data: EmployeeOrgAnalyticsResponse;
  }>('/employee/org-analytics', { params: withTz(params) });
  return res.data.data;
}

// Admin Organization Analytics (Strictly Organization-Assigned Tasks Only)
export async function getAdminOrgAnalyticsSummary(
  params: AnalyticsRangeParams = {},
): Promise<AdminOrgAnalyticsSummaryResponse> {
  const res = await apiClient.get<{
    success: boolean;
    data: AdminOrgAnalyticsSummaryResponse;
  }>('/admin/analytics/summary', { params: withTz(params) });
  return res.data.data;
}

export async function getAdminOrgTaskTrends(
  params: AnalyticsRangeParams = {},
): Promise<{
  granularity: AnalyticsGranularity;
  period: {
    label: string;
    prevLabel: string;
    from: string;
    to: string;
    isPartialPeriod: boolean;
  };
  series: AdminOrgTrendPoint[];
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      granularity: AnalyticsGranularity;
      period: {
        label: string;
        prevLabel: string;
        from: string;
        to: string;
        isPartialPeriod: boolean;
      };
      series: AdminOrgTrendPoint[];
    };
  }>('/admin/analytics/task-trends', { params: withTz(params) });
  return res.data.data;
}

export async function getAdminOrgStatusDistribution(
  params: AnalyticsRangeParams = {},
): Promise<{
  total: number;
  overdueCount: number;
  slices: StatusDistributionSlice[];
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      total: number;
      overdueCount: number;
      slices: StatusDistributionSlice[];
    };
  }>('/admin/analytics/status-distribution', { params: withTz(params) });
  return res.data.data;
}

export async function getAdminEmployeePerformanceAnalytics(
  params: AnalyticsRangeParams & {
    employeeId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
  } = {},
): Promise<{
  period: { label: string; from: string; to: string };
  employees: AdminEmployeePerformanceRow[];
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      period: { label: string; from: string; to: string };
      employees: AdminEmployeePerformanceRow[];
    };
  }>('/admin/analytics/employee-performance', { params: withTz(params) });
  return res.data.data;
}

export async function getAdminWorkloadDistribution(
  params: AnalyticsRangeParams = {},
): Promise<AdminWorkloadItem[]> {
  const res = await apiClient.get<{
    success: boolean;
    data: { workload: AdminWorkloadItem[] };
  }>('/admin/analytics/workload-distribution', { params: withTz(params) });
  return res.data.data.workload;
}

export async function getAdminTeamAnalytics(
  params: AnalyticsRangeParams & { teamId?: string } = {},
): Promise<AdminTeamAnalyticsResponse> {
  const res = await apiClient.get<{
    success: boolean;
    data: AdminTeamAnalyticsResponse;
  }>('/admin/analytics/teams', { params: withTz(params) });
  return res.data.data;
}

export async function getAdminOrgMonthlyReport(params: {
  year?: number;
  month?: number;
} = {}): Promise<AdminOrgMonthlyReportResponse> {
  const res = await apiClient.get<{
    success: boolean;
    data: AdminOrgMonthlyReportResponse;
  }>('/admin/analytics/monthly-report', {
    params: { ...params, timezoneOffsetMinutes: new Date().getTimezoneOffset() },
  });
  return res.data.data;
}

export async function exportAdminOrgAnalyticsCsv(
  params: AnalyticsRangeParams = {},
): Promise<string> {
  const res = await apiClient.get<string>('/admin/analytics/export', {
    params: withTz(params),
    responseType: 'text' as any,
  });
  return res.data;
}
