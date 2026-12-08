import { Prisma, TaskPriority, TaskStatus } from '@prisma/client';
import { prisma } from '../../database/prisma';
import {
  AdminPerformanceFilterQuery,
  AnalyticsRangeQuery,
} from './analytics.schema';
import {
  buildTimeBuckets,
  resolveAnalyticsPeriod,
  resolveCompletedMonthForReport,
} from './analyticsDateRange';

function computeIsOverdue(
  status: TaskStatus,
  deadline: Date,
  now: Date = new Date(),
): boolean {
  if (status !== 'NOT_STARTED' && status !== 'IN_PROGRESS' && status !== 'REJECTED') {
    return false;
  }
  return deadline.getTime() < now.getTime();
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function loadOrganizationTasksInWindow(
  from: Date,
  to: Date,
  filters: {
    employeeId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
  } = {},
) {
  const where: Prisma.TaskWhereInput = {
    OR: [
      { createdAt: { gte: from, lte: to } },
      { submissionDeadline: { gte: from, lte: to } },
      { approvedAt: { gte: from, lte: to } },
    ],
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.employeeId
      ? {
          OR: [
            { assigneeId: filters.employeeId },
            { assignments: { some: { employeeId: filters.employeeId, isActive: true } } },
          ],
        }
      : {}),
  };

  return prisma.task.findMany({
    where,
    include: {
      assignee: { select: { id: true, fullName: true, email: true, jobTitle: true } },
      assignments: {
        where: { isActive: true },
        select: {
          employeeId: true,
          status: true,
          approvedAt: true,
          employee: { select: { id: true, fullName: true, jobTitle: true } },
        },
      },
      submissions: {
        select: {
          submittedById: true,
          isLateSubmission: true,
          submittedAt: true,
          decision: true,
        },
      },
    },
  });
}

export async function getEmployeeOwnOrgAnalytics(
  employeeId: string,
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const offset = query.timezoneOffsetMinutes ?? 0;
  const granularity = query.granularity ?? 'daily';

  const [currentTasks, prevTasks] = await Promise.all([
    loadOrganizationTasksInWindow(period.from, period.to, { employeeId }),
    loadOrganizationTasksInWindow(period.prevFrom, period.prevTo, { employeeId }),
  ]);

  const summarizeOrgForEmployee = (tasks: typeof currentTasks) => {
    const nonCancelled = tasks.filter(t => t.status !== 'CANCELLED');
    const approved = tasks.filter(t => t.status === 'APPROVED').length;
    const submitted = tasks.filter(t => t.status === 'SUBMITTED').length;
    const rejected = tasks.filter(t => t.status === 'REJECTED').length;
    const inProgress = tasks.filter(t => t.status === 'IN_PROGRESS').length;
    const notStarted = tasks.filter(t => t.status === 'NOT_STARTED').length;
    const pending = inProgress + notStarted + rejected;
    const overdue = tasks.filter(t =>
      computeIsOverdue(t.status, t.submissionDeadline, now),
    ).length;

    const mySubmissions = tasks.flatMap(t =>
      t.submissions.filter(s => s.submittedById === employeeId),
    );
    const onTimeSubmissions = mySubmissions.filter(s => !s.isLateSubmission).length;
    const onTimeSubmissionRate =
      mySubmissions.length > 0
        ? Math.round((onTimeSubmissions / mySubmissions.length) * 100)
        : null;
    const approvalRate =
      nonCancelled.length > 0 ? Math.round((approved / nonCancelled.length) * 100) : 0;

    return {
      assigned: nonCancelled.length,
      approved,
      submitted,
      rejected,
      pending,
      inProgress,
      notStarted,
      overdue,
      approvalRate,
      onTimeSubmissionRate,
      totalSubmissions: mySubmissions.length,
    };
  };

  const current = summarizeOrgForEmployee(currentTasks);
  const previous = summarizeOrgForEmployee(prevTasks);
  const buckets = buildTimeBuckets(period.from, period.to, granularity, offset);

  const trendSeries = buckets.map(b => ({
    key: b.key,
    label: b.label,
    approvedCount: currentTasks.filter(
      t => t.approvedAt && t.approvedAt >= b.start && t.approvedAt <= b.end,
    ).length,
    submittedCount: currentTasks.filter(t =>
      t.submissions.some(
        s => s.submittedById === employeeId && s.submittedAt >= b.start && s.submittedAt <= b.end,
      ),
    ).length,
  }));

  return {
    domain: 'ORGANIZATION_ASSIGNED_ONLY',
    period: {
      preset: period.preset,
      label: period.label,
      prevLabel: period.prevLabel,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
      isPartialPeriod: period.isPartialPeriod,
    },
    kpis: current,
    comparison: {
      previousApproved: previous.approved,
      approvedDelta: current.approved - previous.approved,
      previousApprovalRate: previous.approvalRate,
      approvalRateDelta: current.approvalRate - previous.approvalRate,
    },
    trendSeries,
  };
}

export async function getAdminOrgAnalyticsSummary(
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const [tasks, prevTasks] = await Promise.all([
    loadOrganizationTasksInWindow(period.from, period.to),
    loadOrganizationTasksInWindow(period.prevFrom, period.prevTo),
  ]);

  const summarize = (list: typeof tasks) => {
    const active = list.filter(t => t.status !== 'CANCELLED');
    const approved = list.filter(t => t.status === 'APPROVED').length;
    const submitted = list.filter(t => t.status === 'SUBMITTED').length;
    const rejected = list.filter(t => t.status === 'REJECTED').length;
    const inProgress = list.filter(t => t.status === 'IN_PROGRESS').length;
    const notStarted = list.filter(t => t.status === 'NOT_STARTED').length;
    const cancelled = list.filter(t => t.status === 'CANCELLED').length;
    const overdue = list.filter(t =>
      computeIsOverdue(t.status, t.submissionDeadline, now),
    ).length;
    const allSubs = list.flatMap(t => t.submissions);
    const onTimeSubs = allSubs.filter(s => !s.isLateSubmission).length;
    const onTimeSubmissionRate =
      allSubs.length > 0 ? Math.round((onTimeSubs / allSubs.length) * 100) : null;
    const approvalRate =
      active.length > 0 ? Math.round((approved / active.length) * 100) : 0;

    return {
      totalTasks: list.length,
      assignedTasks: active.length,
      approved,
      submitted,
      rejected,
      pending: inProgress + notStarted + rejected,
      inProgress,
      notStarted,
      cancelled,
      overdue,
      approvalRate,
      onTimeSubmissionRate,
    };
  };

  const current = summarize(tasks);
  const previous = summarize(prevTasks);

  return {
    domain: 'ORGANIZATION_ASSIGNED_ONLY',
    period: {
      preset: period.preset,
      label: period.label,
      prevLabel: period.prevLabel,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
      isPartialPeriod: period.isPartialPeriod,
    },
    kpis: current,
    comparison: {
      previousApproved: previous.approved,
      approvedDelta: current.approved - previous.approved,
      previousApprovalRate: previous.approvalRate,
      approvalRateDelta: current.approvalRate - previous.approvalRate,
      isPartialPeriodWarning: period.isPartialPeriod
        ? 'Current period is incomplete; metrics reflect activity through now.'
        : null,
    },
  };
}

export async function getAdminOrgTaskTrends(
  query: AnalyticsRangeQuery,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const offset = query.timezoneOffsetMinutes ?? 0;
  const granularity = query.granularity ?? 'daily';

  const [currentTasks, prevTasks] = await Promise.all([
    loadOrganizationTasksInWindow(period.from, period.to),
    loadOrganizationTasksInWindow(period.prevFrom, period.prevTo),
  ]);

  const buckets = buildTimeBuckets(period.from, period.to, granularity, offset);
  const prevBuckets = buildTimeBuckets(period.prevFrom, period.prevTo, granularity, offset);

  const series = buckets.map((b, idx) => {
    const pb = prevBuckets[idx];
    return {
      key: b.key,
      label: b.label,
      approvedCount: currentTasks.filter(
        t => t.approvedAt && t.approvedAt >= b.start && t.approvedAt <= b.end,
      ).length,
      submittedCount: currentTasks.filter(t =>
        t.submissions.some(s => s.submittedAt >= b.start && s.submittedAt <= b.end),
      ).length,
      createdCount: currentTasks.filter(
        t => t.createdAt >= b.start && t.createdAt <= b.end,
      ).length,
      previousApprovedCount: pb
        ? prevTasks.filter(
            t => t.approvedAt && t.approvedAt >= pb.start && t.approvedAt <= pb.end,
          ).length
        : 0,
    };
  });

  return {
    granularity,
    period: {
      label: period.label,
      prevLabel: period.prevLabel,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
      isPartialPeriod: period.isPartialPeriod,
    },
    series,
  };
}

export async function getAdminOrgStatusDistribution(
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const tasks = await loadOrganizationTasksInWindow(period.from, period.to);
  const total = tasks.length;
  const denom = Math.max(1, total);

  const counts = {
    APPROVED: tasks.filter(t => t.status === 'APPROVED').length,
    SUBMITTED: tasks.filter(t => t.status === 'SUBMITTED').length,
    IN_PROGRESS: tasks.filter(t => t.status === 'IN_PROGRESS').length,
    NOT_STARTED: tasks.filter(t => t.status === 'NOT_STARTED').length,
    REJECTED: tasks.filter(t => t.status === 'REJECTED').length,
    CANCELLED: tasks.filter(t => t.status === 'CANCELLED').length,
  };
  const overdueCount = tasks.filter(t =>
    computeIsOverdue(t.status, t.submissionDeadline, now),
  ).length;

  return {
    total,
    overdueCount,
    slices: [
      { key: 'APPROVED', label: 'Approved', count: counts.APPROVED, percentage: total ? Math.round((counts.APPROVED / denom) * 100) : 0, color: '#2E6F40' },
      { key: 'SUBMITTED', label: 'Submitted', count: counts.SUBMITTED, percentage: total ? Math.round((counts.SUBMITTED / denom) * 100) : 0, color: '#75816B' },
      { key: 'IN_PROGRESS', label: 'In Progress', count: counts.IN_PROGRESS, percentage: total ? Math.round((counts.IN_PROGRESS / denom) * 100) : 0, color: '#A66B52' },
      { key: 'NOT_STARTED', label: 'Not Started', count: counts.NOT_STARTED, percentage: total ? Math.round((counts.NOT_STARTED / denom) * 100) : 0, color: '#77766E' },
      { key: 'REJECTED', label: 'Rejected', count: counts.REJECTED, percentage: total ? Math.round((counts.REJECTED / denom) * 100) : 0, color: '#9F3A2F' },
      { key: 'CANCELLED', label: 'Cancelled', count: counts.CANCELLED, percentage: total ? Math.round((counts.CANCELLED / denom) * 100) : 0, color: '#B8B2A6' },
    ],
  };
}

export async function getAdminEmployeePerformanceBreakdown(
  query: AdminPerformanceFilterQuery,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const [employees, tasks] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: 'EMPLOYEE',
        isActive: true,
        ...(query.employeeId ? { id: query.employeeId } : {}),
      },
      select: { id: true, fullName: true, jobTitle: true },
      orderBy: { fullName: 'asc' },
    }),
    loadOrganizationTasksInWindow(period.from, period.to, {
      employeeId: query.employeeId,
      status: query.status,
      priority: query.priority,
    }),
  ]);

  const rows = employees.map(emp => {
    const empTasks = tasks.filter(
      t =>
        t.assigneeId === emp.id ||
        t.assignments.some(a => a.employeeId === emp.id),
    );
    const active = empTasks.filter(t => t.status !== 'CANCELLED');
    const approved = empTasks.filter(t => t.status === 'APPROVED').length;
    const submitted = empTasks.filter(t => t.status === 'SUBMITTED').length;
    const rejected = empTasks.filter(t => t.status === 'REJECTED').length;
    const pending = empTasks.filter(
      t => t.status === 'NOT_STARTED' || t.status === 'IN_PROGRESS',
    ).length;
    const overdue = empTasks.filter(t =>
      computeIsOverdue(t.status, t.submissionDeadline, now),
    ).length;

    const subs = empTasks.flatMap(t =>
      t.submissions.filter(s => s.submittedById === emp.id),
    );
    const onTimeSubs = subs.filter(s => !s.isLateSubmission).length;

    return {
      employeeId: emp.id,
      fullName: emp.fullName,
      jobTitle: emp.jobTitle ?? null,
      assigned: active.length,
      approved,
      submitted,
      rejected,
      pending,
      overdue,
      approvalRate:
        active.length > 0 ? Math.round((approved / active.length) * 100) : 0,
      onTimeSubmissionRate:
        subs.length > 0 ? Math.round((onTimeSubs / subs.length) * 100) : null,
      lowSampleWarning: active.length > 0 && active.length < 3,
    };
  });

  return {
    domain: 'ORGANIZATION_ASSIGNED_ONLY',
    period: {
      label: period.label,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
    },
    employees: rows,
  };
}

export async function getAdminWorkloadDistribution(
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const perf = await getAdminEmployeePerformanceBreakdown(
    {
      preset: query.preset ?? 'this_month',
      from: query.from,
      to: query.to,
      timezoneOffsetMinutes: query.timezoneOffsetMinutes ?? 0,
    },
    now,
  );

  const totalAssigned = Math.max(
    1,
    perf.employees.reduce((sum, e) => sum + e.assigned, 0),
  );

  return {
    domain: 'ORGANIZATION_ASSIGNED_ONLY',
    workload: perf.employees
      .map(e => ({
        employeeId: e.employeeId,
        fullName: e.fullName,
        assignedCount: e.assigned,
        activeOpenCount: e.pending + e.submitted + e.rejected,
        overdueCount: e.overdue,
        sharePercent: Math.round((e.assigned / totalAssigned) * 100),
      }))
      .sort((a, b) => b.assignedCount - a.assignedCount),
  };
}

export async function getAdminOrgMonthlyReport(
  params: { year?: number; month?: number; timezoneOffsetMinutes?: number; ianaTimeZone?: string },
  now: Date = new Date(),
) {
  const period = resolveCompletedMonthForReport(params, now);
  const customRange = {
    preset: 'custom' as const,
    from: period.start.toISOString(),
    to: period.end.toISOString(),
    timezoneOffsetMinutes: params.timezoneOffsetMinutes ?? 0,
  };

  const [summary, statusDist, trends, empPerf, workload] = await Promise.all([
    getAdminOrgAnalyticsSummary(customRange, now),
    getAdminOrgStatusDistribution(customRange, now),
    getAdminOrgTaskTrends({ ...customRange, granularity: 'daily' }, now),
    getAdminEmployeePerformanceBreakdown(customRange, now),
    getAdminWorkloadDistribution(customRange, now),
  ]);

  return {
    domain: 'ORGANIZATION_ASSIGNED_ONLY',
    reportMeta: {
      year: period.year,
      month: period.month,
      monthLabel: period.monthLabel,
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      isCompleteMonth: period.isCompleteMonth,
    },
    overview: summary.kpis,
    comparisonWithPreviousMonth: summary.comparison,
    statusDistribution: statusDist,
    trendSeries: trends.series,
    employeePerformance: empPerf.employees,
    workloadDistribution: workload.workload,
  };
}

export async function exportAdminOrgAnalyticsCsv(
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
): Promise<{ filename: string; csv: string }> {
  const perf = await getAdminEmployeePerformanceBreakdown(
    {
      preset: query.preset ?? 'this_month',
      from: query.from,
      to: query.to,
      timezoneOffsetMinutes: query.timezoneOffsetMinutes ?? 0,
    },
    now,
  );

  const header = [
    'EmployeeID',
    'FullName',
    'JobTitle',
    'AssignedOrgTasks',
    'Approved',
    'Submitted',
    'Rejected',
    'Pending',
    'Overdue',
    'ApprovalRatePercent',
    'OnTimeSubmissionRatePercent',
  ].join(',');

  const rows = perf.employees.map(e =>
    [
      escapeCsvCell(e.employeeId),
      escapeCsvCell(e.fullName),
      escapeCsvCell(e.jobTitle ?? ''),
      escapeCsvCell(e.assigned),
      escapeCsvCell(e.approved),
      escapeCsvCell(e.submitted),
      escapeCsvCell(e.rejected),
      escapeCsvCell(e.pending),
      escapeCsvCell(e.overdue),
      escapeCsvCell(e.approvalRate),
      escapeCsvCell(e.onTimeSubmissionRate ?? 'N/A'),
    ].join(','),
  );

  return {
    filename: `organization-analytics-${query.preset ?? 'this_month'}.csv`,
    csv: [header, ...rows].join('\n'),
  };
}
