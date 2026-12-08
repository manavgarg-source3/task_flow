import { PersonalTaskPriority } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { getDaysInMonth } from '../personalTasks/recurrenceEngine';
import { AnalyticsRangeQuery } from './analytics.schema';
import {
  buildTimeBuckets,
  formatLocalDateKey,
  getLocalCalendarComponents,
  resolveAnalyticsPeriod,
  resolveCompletedMonthForReport,
} from './analyticsDateRange';

export interface PersonalWorkItem {
  id: string;
  title: string;
  isRecurringInstance: boolean;
  priority: PersonalTaskPriority;
  lifecycleState: 'COMPLETED' | 'IN_PROGRESS' | 'NOT_STARTED' | 'SKIPPED' | 'CANCELLED';
  isOverdue: boolean;
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  referenceAt: Date;
  dueAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  plannedMinutes: number | null;
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  // Mitigate spreadsheet formula injection cleanly
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Loads non-recurring PersonalTasks + PersonalTaskOccurrences strictly owned by ownerId.
 * Prevents double-counting recurring parent definitions alongside generated occurrences.
 */
async function loadPersonalWorkItemsInWindow(
  ownerId: string,
  from: Date,
  to: Date,
  now: Date = new Date(),
): Promise<PersonalWorkItem[]> {
  const [standaloneTasks, occurrences] = await Promise.all([
    prisma.personalTask.findMany({
      where: {
        ownerId,
        recurrence: { is: null },
        OR: [
          { completedAt: { gte: from, lte: to } },
          { dueAt: { gte: from, lte: to } },
          { startAt: { gte: from, lte: to } },
          { createdAt: { gte: from, lte: to } },
        ],
      },
      include: {
        category: { select: { id: true, name: true, color: true } },
      },
    }),
    prisma.personalTaskOccurrence.findMany({
      where: {
        ownerId,
        OR: [
          { scheduledFor: { gte: from, lte: to } },
          { completedAt: { gte: from, lte: to } },
        ],
      },
      include: {
        personalTask: {
          select: {
            title: true,
            priority: true,
            estimatedDurationMinutes: true,
            category: { select: { id: true, name: true, color: true } },
          },
        },
      },
    }),
  ]);

  const items: PersonalWorkItem[] = [];

  for (const t of standaloneTasks) {
    const referenceAt = t.dueAt ?? t.startAt ?? t.createdAt;
    const completedInWindow =
      t.completedAt && t.completedAt >= from && t.completedAt <= to;
    const refInWindow = referenceAt >= from && referenceAt <= to;
    if (!completedInWindow && !refInWindow) continue;

    const isOverdue =
      (t.status === 'NOT_STARTED' || t.status === 'IN_PROGRESS') &&
      t.dueAt !== null &&
      t.dueAt.getTime() < now.getTime();

    items.push({
      id: t.id,
      title: t.title,
      isRecurringInstance: false,
      priority: t.priority,
      lifecycleState: t.status,
      isOverdue,
      categoryId: t.category?.id ?? null,
      categoryName: t.category?.name ?? 'Uncategorized',
      categoryColor: t.category?.color ?? '#89877F',
      referenceAt,
      dueAt: t.dueAt,
      completedAt: t.completedAt,
      createdAt: t.createdAt,
      plannedMinutes: t.estimatedDurationMinutes ?? null,
    });
  }

  for (const occ of occurrences) {
    const completedInWindow =
      occ.completedAt && occ.completedAt >= from && occ.completedAt <= to;
    const scheduledInWindow = occ.scheduledFor >= from && occ.scheduledFor <= to;
    if (!completedInWindow && !scheduledInWindow) continue;

    const lifecycleState: PersonalWorkItem['lifecycleState'] =
      occ.status === 'PENDING' ? 'NOT_STARTED' : occ.status;
    const deadline = occ.dueAt ?? occ.scheduledFor;
    const isOverdue =
      (occ.status === 'PENDING' || occ.status === 'IN_PROGRESS') &&
      deadline.getTime() < now.getTime();

    items.push({
      id: occ.id,
      title: occ.titleOverride ?? occ.personalTask.title,
      isRecurringInstance: true,
      priority: occ.priorityOverride ?? occ.personalTask.priority,
      lifecycleState,
      isOverdue,
      categoryId: occ.personalTask.category?.id ?? null,
      categoryName: occ.personalTask.category?.name ?? 'Uncategorized',
      categoryColor: occ.personalTask.category?.color ?? '#89877F',
      referenceAt: occ.scheduledFor,
      dueAt: occ.dueAt,
      completedAt: occ.completedAt,
      createdAt: occ.createdAt,
      plannedMinutes: occ.personalTask.estimatedDurationMinutes ?? null,
    });
  }

  return items;
}

export async function computePersonalCompletionStreak(
  ownerId: string,
  timezoneOffsetMinutes: number = 0,
  now: Date = new Date(),
): Promise<{ currentStreakDays: number; longestStreakDays: number }> {
  const lookbackStart = new Date(now.getTime() - 180 * 86_400_000);
  const [standaloneCompletions, occurrenceCompletions] = await Promise.all([
    prisma.personalTask.findMany({
      where: {
        ownerId,
        status: 'COMPLETED',
        recurrence: { is: null },
        completedAt: { gte: lookbackStart, not: null },
      },
      select: { completedAt: true },
    }),
    prisma.personalTaskOccurrence.findMany({
      where: {
        ownerId,
        status: 'COMPLETED',
        completedAt: { gte: lookbackStart, not: null },
      },
      select: { completedAt: true },
    }),
  ]);

  const completedDayKeys = new Set<string>();
  for (const row of standaloneCompletions) {
    if (row.completedAt) {
      completedDayKeys.add(formatLocalDateKey(row.completedAt, timezoneOffsetMinutes));
    }
  }
  for (const row of occurrenceCompletions) {
    if (row.completedAt) {
      completedDayKeys.add(formatLocalDateKey(row.completedAt, timezoneOffsetMinutes));
    }
  }

  if (completedDayKeys.size === 0) {
    return { currentStreakDays: 0, longestStreakDays: 0 };
  }

  const todayLocal = getLocalCalendarComponents(now, timezoneOffsetMinutes);
  const todayUtcCalMs = Date.UTC(
    todayLocal.year,
    todayLocal.month - 1,
    todayLocal.day,
  );
  const toKey = (calMs: number) => {
    const d = new Date(calMs);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate(),
    ).padStart(2, '0')}`;
  };

  // Never penalize user if today has not ended yet: anchor at today if completed, else yesterday
  let cursorMs = completedDayKeys.has(toKey(todayUtcCalMs))
    ? todayUtcCalMs
    : todayUtcCalMs - 86_400_000;
  let currentStreakDays = 0;
  while (completedDayKeys.has(toKey(cursorMs))) {
    currentStreakDays += 1;
    cursorMs -= 86_400_000;
  }

  // Longest run across sorted unique keys
  const sortedDates = Array.from(completedDayKeys).sort();
  let longestStreakDays = 0;
  let run = 0;
  let prevMs: number | null = null;
  for (const k of sortedDates) {
    const [y, m, d] = k.split('-').map(Number);
    const ms = Date.UTC(y, m - 1, d);
    if (prevMs !== null && ms - prevMs === 86_400_000) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreakDays) longestStreakDays = run;
    prevMs = ms;
  }

  return { currentStreakDays, longestStreakDays };
}

function summarizePersonalItems(items: PersonalWorkItem[], now: Date) {
  let completed = 0;
  let inProgress = 0;
  let notStarted = 0;
  let skipped = 0;
  let cancelled = 0;
  let overdue = 0;
  let futureScheduledPending = 0;
  let completedWithDue = 0;
  let completedOnTime = 0;
  let plannedMinutesCompleted = 0;

  for (const item of items) {
    if (item.lifecycleState === 'COMPLETED') {
      completed += 1;
      if (item.plannedMinutes) plannedMinutesCompleted += item.plannedMinutes;
      if (item.dueAt && item.completedAt) {
        completedWithDue += 1;
        if (item.completedAt.getTime() <= item.dueAt.getTime()) {
          completedOnTime += 1;
        }
      }
    } else if (item.lifecycleState === 'IN_PROGRESS') {
      inProgress += 1;
      if (item.isOverdue) overdue += 1;
      else if (item.isRecurringInstance && item.referenceAt.getTime() > now.getTime()) {
        futureScheduledPending += 1;
      }
    } else if (item.lifecycleState === 'NOT_STARTED') {
      notStarted += 1;
      if (item.isOverdue) overdue += 1;
      else if (item.isRecurringInstance && item.referenceAt.getTime() > now.getTime()) {
        futureScheduledPending += 1;
      }
    } else if (item.lifecycleState === 'SKIPPED') {
      skipped += 1;
    } else if (item.lifecycleState === 'CANCELLED') {
      cancelled += 1;
    }
  }

  const pending = inProgress + notStarted;
  // Eligible excludes cancelled, skipped, and future un-elapsed pending occurrences
  const eligible = Math.max(
    0,
    items.length - cancelled - skipped - futureScheduledPending,
  );
  const completionRate =
    eligible > 0 ? Math.min(100, Math.round((completed / eligible) * 100)) : 0;
  const onTimeCompletionRate =
    completedWithDue > 0 ? Math.round((completedOnTime / completedWithDue) * 100) : null;

  return {
    total: items.length,
    eligible,
    completed,
    pending,
    inProgress,
    notStarted,
    skipped,
    cancelled,
    overdue,
    futureScheduledPending,
    completionRate,
    onTimeCompletionRate,
    completedWithDue,
    plannedMinutesCompleted,
  };
}

export async function getPersonalAnalyticsSummary(
  ownerId: string,
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const offset = query.timezoneOffsetMinutes ?? 0;

  const [currentItems, prevItems, streak] = await Promise.all([
    loadPersonalWorkItemsInWindow(ownerId, period.from, period.to, now),
    loadPersonalWorkItemsInWindow(ownerId, period.prevFrom, period.prevTo, now),
    computePersonalCompletionStreak(ownerId, offset, now),
  ]);

  const current = summarizePersonalItems(currentItems, now);
  const previous = summarizePersonalItems(prevItems, now);

  return {
    period: {
      preset: period.preset,
      label: period.label,
      prevLabel: period.prevLabel,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
      isPartialPeriod: period.isPartialPeriod,
    },
    kpis: {
      totalTasks: current.total,
      eligibleTasks: current.eligible,
      completedTasks: current.completed,
      pendingTasks: current.pending,
      overdueTasks: current.overdue,
      completionRate: current.completionRate,
      onTimeCompletionRate: current.onTimeCompletionRate,
      currentStreakDays: streak.currentStreakDays,
      longestStreakDays: streak.longestStreakDays,
      plannedEstimatedMinutes: current.plannedMinutesCompleted,
    },
    comparison: {
      previousCompleted: previous.completed,
      completedDelta: current.completed - previous.completed,
      previousCompletionRate: previous.completionRate,
      completionRateDelta: current.completionRate - previous.completionRate,
      isPartialPeriodWarning: period.isPartialPeriod
        ? 'Current period is still in progress; comparison reflects completed work so far.'
        : null,
    },
    definitions: {
      completionRateFormula:
        'Completed items divided by eligible items (excludes Cancelled, Skipped, and future un-elapsed recurring occurrences).',
      streakDefinition:
        'Consecutive calendar days with >= 1 completed personal task or occurrence (anchored on today if completed, otherwise yesterday).',
      plannedDurationNote:
        'Sum of estimatedDurationMinutes on completed items (planned estimate only, not tracked actual duration).',
    },
  };
}

export async function getPersonalTrends(
  ownerId: string,
  query: AnalyticsRangeQuery,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const offset = query.timezoneOffsetMinutes ?? 0;
  const granularity = query.granularity ?? 'daily';

  const [currentItems, prevItems] = await Promise.all([
    loadPersonalWorkItemsInWindow(ownerId, period.from, period.to, now),
    loadPersonalWorkItemsInWindow(ownerId, period.prevFrom, period.prevTo, now),
  ]);

  const buckets = buildTimeBuckets(period.from, period.to, granularity, offset);
  const prevBuckets = buildTimeBuckets(period.prevFrom, period.prevTo, granularity, offset);

  const series = buckets.map((b, idx) => {
    const completedCount = currentItems.filter(
      i => i.completedAt && i.completedAt >= b.start && i.completedAt <= b.end,
    ).length;
    const createdOrScheduledCount = currentItems.filter(
      i => i.referenceAt >= b.start && i.referenceAt <= b.end,
    ).length;
    const pb = prevBuckets[idx];
    const previousCompletedCount = pb
      ? prevItems.filter(
          i => i.completedAt && i.completedAt >= pb.start && i.completedAt <= pb.end,
        ).length
      : 0;
    return {
      key: b.key,
      label: b.label,
      start: b.start.toISOString(),
      end: b.end.toISOString(),
      completedCount,
      createdCount: createdOrScheduledCount,
      previousCompletedCount,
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

export async function getPersonalStatusDistribution(
  ownerId: string,
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const items = await loadPersonalWorkItemsInWindow(
    ownerId,
    period.from,
    period.to,
    now,
  );
  const stats = summarizePersonalItems(items, now);
  const total = Math.max(1, stats.total);

  const slices = [
    {
      key: 'COMPLETED',
      label: 'Completed',
      count: stats.completed,
      percentage: stats.total > 0 ? Math.round((stats.completed / total) * 100) : 0,
      color: '#2E6F40',
    },
    {
      key: 'IN_PROGRESS',
      label: 'In Progress',
      count: stats.inProgress,
      percentage: stats.total > 0 ? Math.round((stats.inProgress / total) * 100) : 0,
      color: '#A66B52',
    },
    {
      key: 'NOT_STARTED',
      label: 'Not Started',
      count: stats.notStarted,
      percentage: stats.total > 0 ? Math.round((stats.notStarted / total) * 100) : 0,
      color: '#75816B',
    },
    {
      key: 'SKIPPED',
      label: 'Skipped',
      count: stats.skipped,
      percentage: stats.total > 0 ? Math.round((stats.skipped / total) * 100) : 0,
      color: '#89877F',
    },
    {
      key: 'CANCELLED',
      label: 'Cancelled',
      count: stats.cancelled,
      percentage: stats.total > 0 ? Math.round((stats.cancelled / total) * 100) : 0,
      color: '#B8B2A6',
    },
  ];

  return {
    total: stats.total,
    overdueCount: stats.overdue,
    overdueNote:
      'Overdue count is derived from incomplete active tasks past dueAt and is shown separately so items are never double-counted.',
    slices,
  };
}

export async function getPersonalCategoryBreakdown(
  ownerId: string,
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const items = await loadPersonalWorkItemsInWindow(
    ownerId,
    period.from,
    period.to,
    now,
  );

  const grouped = new Map<
    string,
    {
      categoryId: string | null;
      name: string;
      color: string;
      total: number;
      completed: number;
      cancelled: number;
      skipped: number;
      plannedMinutes: number;
    }
  >();

  for (const item of items) {
    const key = item.categoryId ?? 'uncategorized';
    const existing = grouped.get(key) ?? {
      categoryId: item.categoryId,
      name: item.categoryName,
      color: item.categoryColor,
      total: 0,
      completed: 0,
      cancelled: 0,
      skipped: 0,
      plannedMinutes: 0,
    };
    existing.total += 1;
    if (item.lifecycleState === 'COMPLETED') {
      existing.completed += 1;
      if (item.plannedMinutes) existing.plannedMinutes += item.plannedMinutes;
    } else if (item.lifecycleState === 'CANCELLED') {
      existing.cancelled += 1;
    } else if (item.lifecycleState === 'SKIPPED') {
      existing.skipped += 1;
    }
    grouped.set(key, existing);
  }

  const categories = Array.from(grouped.values())
    .map(c => {
      const eligible = Math.max(0, c.total - c.cancelled - c.skipped);
      return {
        categoryId: c.categoryId,
        name: c.name,
        color: c.color,
        total: c.total,
        completed: c.completed,
        completionRate:
          eligible > 0 ? Math.min(100, Math.round((c.completed / eligible) * 100)) : 0,
        plannedMinutes: c.plannedMinutes,
      };
    })
    .sort((a, b) => b.total - a.total);

  return { categories };
}

export async function getPersonalPriorityBreakdown(
  ownerId: string,
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const items = await loadPersonalWorkItemsInWindow(
    ownerId,
    period.from,
    period.to,
    now,
  );

  const priorities: PersonalTaskPriority[] = ['URGENT', 'HIGH', 'NORMAL', 'LOW'];
  const breakdown = priorities.map(p => {
    const matched = items.filter(i => i.priority === p);
    const completed = matched.filter(i => i.lifecycleState === 'COMPLETED').length;
    const excluded = matched.filter(
      i =>
        i.lifecycleState === 'CANCELLED' ||
        i.lifecycleState === 'SKIPPED' ||
        (i.isRecurringInstance &&
          (i.lifecycleState === 'NOT_STARTED' || i.lifecycleState === 'IN_PROGRESS') &&
          i.referenceAt.getTime() > now.getTime()),
    ).length;
    const eligible = Math.max(0, matched.length - excluded);
    return {
      priority: p,
      total: matched.length,
      completed,
      completionRate:
        eligible > 0 ? Math.min(100, Math.round((completed / eligible) * 100)) : 0,
    };
  });

  return { priorities: breakdown };
}

export async function getPersonalRecurrenceConsistency(
  ownerId: string,
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
) {
  const period = resolveAnalyticsPeriod(query, now);
  const occurrences = await prisma.personalTaskOccurrence.findMany({
    where: {
      ownerId,
      scheduledFor: { gte: period.from, lte: period.to },
    },
    include: {
      personalTask: { select: { id: true, title: true } },
    },
    orderBy: { scheduledFor: 'asc' },
  });

  let completed = 0;
  let skipped = 0;
  let missed = 0;
  let cancelled = 0;
  let futurePending = 0;

  const byTask = new Map<
    string,
    { taskId: string; title: string; scheduledElapsed: number; completed: number; missed: number; skipped: number }
  >();

  for (const occ of occurrences) {
    const deadline = occ.dueAt ?? occ.scheduledFor;
    const isFuture =
      (occ.status === 'PENDING' || occ.status === 'IN_PROGRESS') &&
      occ.scheduledFor.getTime() > now.getTime();
    const isMissed =
      (occ.status === 'PENDING' || occ.status === 'IN_PROGRESS') &&
      deadline.getTime() < now.getTime();

    if (occ.status === 'COMPLETED') completed += 1;
    else if (occ.status === 'SKIPPED') skipped += 1;
    else if (occ.status === 'CANCELLED') cancelled += 1;
    else if (isFuture) futurePending += 1;
    else if (isMissed) missed += 1;

    if (!isFuture && occ.status !== 'CANCELLED') {
      const entry = byTask.get(occ.personalTaskId) ?? {
        taskId: occ.personalTaskId,
        title: occ.titleOverride ?? occ.personalTask.title,
        scheduledElapsed: 0,
        completed: 0,
        missed: 0,
        skipped: 0,
      };
      entry.scheduledElapsed += 1;
      if (occ.status === 'COMPLETED') entry.completed += 1;
      else if (occ.status === 'SKIPPED') entry.skipped += 1;
      else if (isMissed) entry.missed += 1;
      byTask.set(occ.personalTaskId, entry);
    }
  }

  // Elapsed eligible occurrences = completed + missed + skipped (excludes future scheduled & cancelled)
  const elapsedEligible = completed + missed + skipped;
  const consistencyRate =
    elapsedEligible > 0 ? Math.round((completed / elapsedEligible) * 100) : null;

  return {
    scheduledTotal: occurrences.length,
    elapsedEligible,
    completed,
    skipped,
    missed,
    cancelled,
    futurePending,
    consistencyRate,
    ruleNote:
      'Consistency = completed occurrences divided by elapsed eligible occurrences (completed + missed + skipped). Future pending and cancelled occurrences are excluded.',
    series: Array.from(byTask.values()).map(s => ({
      ...s,
      consistencyRate:
        s.scheduledElapsed > 0 ? Math.round((s.completed / s.scheduledElapsed) * 100) : 0,
    })),
  };
}

export async function getPersonalCalendarHeatmap(
  ownerId: string,
  params: { year?: number; month?: number; timezoneOffsetMinutes?: number },
  now: Date = new Date(),
) {
  const offset = params.timezoneOffsetMinutes ?? 0;
  const localNow = getLocalCalendarComponents(now, offset);
  const year = params.year ?? localNow.year;
  const month = params.month ?? localNow.month;
  const daysInMonth = getDaysInMonth(year, month);

  const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0) + offset * 60_000);
  const monthEnd = new Date(
    Date.UTC(year, month - 1, daysInMonth, 23, 59, 59, 999) + offset * 60_000,
  );

  const items = await loadPersonalWorkItemsInWindow(ownerId, monthStart, monthEnd, now);
  const todayKey = formatLocalDateKey(now, offset);

  const completedMap = new Map<string, number>();
  const scheduledMap = new Map<string, number>();

  for (const item of items) {
    if (item.completedAt) {
      const ck = formatLocalDateKey(item.completedAt, offset);
      completedMap.set(ck, (completedMap.get(ck) ?? 0) + 1);
    }
    const sk = formatLocalDateKey(item.referenceAt, offset);
    scheduledMap.set(sk, (scheduledMap.get(sk) ?? 0) + 1);
  }

  const days = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const key = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const completedCount = completedMap.get(key) ?? 0;
    const scheduledCount = scheduledMap.get(key) ?? 0;
    const level: 0 | 1 | 2 | 3 | 4 =
      completedCount === 0
        ? 0
        : completedCount === 1
          ? 1
          : completedCount <= 3
            ? 2
            : completedCount <= 5
              ? 3
              : 4;
    const dayEndMs =
      Date.UTC(year, month - 1, d, 23, 59, 59, 999) + offset * 60_000;
    days.push({
      day: d,
      dateKey: key,
      weekday: new Date(Date.UTC(year, month - 1, d)).getUTCDay(),
      completedCount,
      scheduledCount,
      level,
      isToday: key === todayKey,
      isFuture: dayEndMs > now.getTime() && key !== todayKey,
    });
  }

  return {
    year,
    month,
    daysInMonth,
    firstWeekday: new Date(Date.UTC(year, month - 1, 1)).getUTCDay(),
    note: 'Days with 0 completions indicate no recorded completions on that date, not confirmed inactivity.',
    days,
  };
}

export async function getPersonalMonthlyReport(
  ownerId: string,
  params: {
    year?: number;
    month?: number;
    timezoneOffsetMinutes?: number;
    ianaTimeZone?: string;
  },
  now: Date = new Date(),
) {
  const period = resolveCompletedMonthForReport(params, now);
  const customRange = {
    preset: 'custom' as const,
    from: period.start.toISOString(),
    to: period.end.toISOString(),
    timezoneOffsetMinutes: params.timezoneOffsetMinutes ?? 0,
  };

  const [
    summary,
    statusDist,
    categories,
    priorities,
    recurrence,
    trends,
    heatmap,
    prevItems,
  ] = await Promise.all([
    getPersonalAnalyticsSummary(ownerId, customRange, now),
    getPersonalStatusDistribution(ownerId, customRange, now),
    getPersonalCategoryBreakdown(ownerId, customRange, now),
    getPersonalPriorityBreakdown(ownerId, customRange, now),
    getPersonalRecurrenceConsistency(ownerId, customRange, now),
    getPersonalTrends(ownerId, { ...customRange, granularity: 'daily' }, now),
    getPersonalCalendarHeatmap(
      ownerId,
      {
        year: period.year,
        month: period.month,
        timezoneOffsetMinutes: params.timezoneOffsetMinutes,
      },
      now,
    ),
    loadPersonalWorkItemsInWindow(ownerId, period.prevStart, period.prevEnd, now),
  ]);

  const prevStats = summarizePersonalItems(prevItems, now);

  return {
    reportMeta: {
      year: period.year,
      month: period.month,
      monthLabel: period.monthLabel,
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
      isCompleteMonth: period.isCompleteMonth,
    },
    overview: summary.kpis,
    comparisonWithPreviousMonth: {
      previousCompleted: prevStats.completed,
      completedDelta: summary.kpis.completedTasks - prevStats.completed,
      previousCompletionRate: prevStats.completionRate,
      completionRateDelta: summary.kpis.completionRate - prevStats.completionRate,
    },
    statusDistribution: statusDist,
    categoryBreakdown: categories.categories,
    priorityBreakdown: priorities.priorities,
    recurrenceConsistency: recurrence,
    trendSeries: trends.series,
    calendarHeatmap: heatmap,
  };
}

export async function exportPersonalAnalyticsCsv(
  ownerId: string,
  query: Partial<AnalyticsRangeQuery>,
  now: Date = new Date(),
): Promise<{ filename: string; csv: string }> {
  const period = resolveAnalyticsPeriod(query, now);
  const items = await loadPersonalWorkItemsInWindow(
    ownerId,
    period.from,
    period.to,
    now,
  );

  const header = [
    'ID',
    'Title',
    'Type',
    'Category',
    'Priority',
    'Status',
    'Overdue',
    'ScheduledOrDue',
    'CompletedAt',
    'PlannedEstMinutes',
  ].join(',');

  const rows = items.map(item =>
    [
      escapeCsvCell(item.id),
      escapeCsvCell(item.title),
      escapeCsvCell(item.isRecurringInstance ? 'Recurring Occurrence' : 'Personal Task'),
      escapeCsvCell(item.categoryName),
      escapeCsvCell(item.priority),
      escapeCsvCell(item.lifecycleState),
      escapeCsvCell(item.isOverdue ? 'Yes' : 'No'),
      escapeCsvCell(item.dueAt?.toISOString() ?? item.referenceAt.toISOString()),
      escapeCsvCell(item.completedAt?.toISOString() ?? ''),
      escapeCsvCell(item.plannedMinutes ?? ''),
    ].join(','),
  );

  return {
    filename: `personal-productivity-${period.preset}.csv`,
    csv: [header, ...rows].join('\n'),
  };
}
