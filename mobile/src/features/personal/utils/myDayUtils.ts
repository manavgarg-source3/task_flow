import { PersonalTaskPriority, PersonalTaskRecord } from '../../../types/domain';
import { formatLocalDateYmd } from './personalTaskUi';

export type MyDayFilter = 'ALL' | 'PENDING' | 'COMPLETED' | 'OVERDUE';

export type MyDayTier = 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'COMPLETED';

export interface MyDayProgress {
  total: number;
  completed: number;
  pending: number;
  percentage: number;
}

const TIER_ORDER: Record<MyDayTier, number> = {
  OVERDUE: 0,
  TODAY: 1,
  UPCOMING: 2,
  COMPLETED: 3,
};

const PRIORITY_WEIGHT: Record<PersonalTaskPriority, number> = {
  URGENT: 0,
  HIGH: 1,
  NORMAL: 2,
  LOW: 3,
};

export function toLocalDateKey(isoOrDate?: string | Date | null): string | null {
  if (!isoOrDate) {
    return null;
  }
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return formatLocalDateYmd(date);
}

export function getLocalTodayDateKey(now: Date = new Date()): string {
  return formatLocalDateYmd(now);
}

export function parseDateKeyToLocalNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const base = parseDateKeyToLocalNoon(dateKey);
  base.setDate(base.getDate() + deltaDays);
  return formatLocalDateYmd(base);
}

export function formatMyDayDateLabel(
  dateKey: string,
  todayKey: string = getLocalTodayDateKey(),
): string {
  const date = parseDateKeyToLocalNoon(dateKey);
  const formatted = date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  if (dateKey === todayKey) {
    return `Today · ${formatted}`;
  }
  if (dateKey === shiftDateKey(todayKey, -1)) {
    return `Yesterday · ${formatted}`;
  }
  if (dateKey === shiftDateKey(todayKey, 1)) {
    return `Tomorrow · ${formatted}`;
  }
  return formatted;
}

export function isTaskOverdueForReference(
  task: PersonalTaskRecord,
  referenceDateKey: string,
): boolean {
  if (task.status === 'COMPLETED' || task.status === 'CANCELLED') {
    return false;
  }
  const dueKey = toLocalDateKey(task.dueAt);
  if (!dueKey) {
    return false;
  }
  if (dueKey < referenceDateKey) {
    return true;
  }
  if (dueKey === referenceDateKey && Boolean(task.isOverdue)) {
    return true;
  }
  return false;
}

export function classifyMyDayTask(
  task: PersonalTaskRecord,
  referenceDateKey: string = getLocalTodayDateKey(),
): MyDayTier {
  if (task.status === 'COMPLETED') {
    return 'COMPLETED';
  }
  if (isTaskOverdueForReference(task, referenceDateKey)) {
    return 'OVERDUE';
  }
  const dueKey = toLocalDateKey(task.dueAt);
  if (dueKey && dueKey > referenceDateKey) {
    return 'UPCOMING';
  }
  return 'TODAY';
}

export function selectMyDayTasksForDate(
  tasks: PersonalTaskRecord[],
  selectedDateKey: string,
  todayKey: string = getLocalTodayDateKey(),
): PersonalTaskRecord[] {
  return tasks.filter(task => {
    if (task.status === 'CANCELLED') {
      return false;
    }
    const dueKey = toLocalDateKey(task.dueAt);
    const completedKey = toLocalDateKey(task.completedAt);

    if (selectedDateKey === todayKey) {
      if (task.status === 'COMPLETED') {
        return dueKey === todayKey || completedKey === todayKey || !dueKey;
      }
      if (!dueKey) {
        return true;
      }
      // Exclude future tasks from Today's view; include overdue + today.
      return dueKey <= todayKey;
    }

    if (selectedDateKey > todayKey) {
      return dueKey === selectedDateKey;
    }

    // Past date: tasks originally due on that date or completed on that date.
    return dueKey === selectedDateKey || completedKey === selectedDateKey;
  });
}

function getDueTimestampOrInfinity(iso?: string | null): number {
  if (!iso) {
    return Number.POSITIVE_INFINITY;
  }
  const ts = new Date(iso).getTime();
  return Number.isNaN(ts) ? Number.POSITIVE_INFINITY : ts;
}

export function sortMyDayTasks(
  tasks: PersonalTaskRecord[],
  referenceDateKey: string = getLocalTodayDateKey(),
): PersonalTaskRecord[] {
  return [...tasks].sort((a, b) => {
    const tierA = classifyMyDayTask(a, referenceDateKey);
    const tierB = classifyMyDayTask(b, referenceDateKey);
    if (tierA !== tierB) {
      return TIER_ORDER[tierA] - TIER_ORDER[tierB];
    }

    const dueA = getDueTimestampOrInfinity(a.dueAt);
    const dueB = getDueTimestampOrInfinity(b.dueAt);
    if (dueA !== dueB) {
      return dueA - dueB;
    }

    const weightA = PRIORITY_WEIGHT[a.priority] ?? 99;
    const weightB = PRIORITY_WEIGHT[b.priority] ?? 99;
    if (weightA !== weightB) {
      return weightA - weightB;
    }

    return a.title.localeCompare(b.title);
  });
}

export function filterMyDayTasks(
  tasks: PersonalTaskRecord[],
  filter: MyDayFilter,
  referenceDateKey: string = getLocalTodayDateKey(),
): PersonalTaskRecord[] {
  switch (filter) {
    case 'PENDING':
      return tasks.filter(
        t => t.status !== 'COMPLETED' && t.status !== 'CANCELLED',
      );
    case 'COMPLETED':
      return tasks.filter(t => t.status === 'COMPLETED');
    case 'OVERDUE':
      return tasks.filter(t =>
        isTaskOverdueForReference(t, referenceDateKey),
      );
    case 'ALL':
    default:
      return tasks;
  }
}

export function computeMyDayProgress(
  tasks: PersonalTaskRecord[],
): MyDayProgress {
  const active = tasks.filter(t => t.status !== 'CANCELLED');
  const total = active.length;
  const completed = active.filter(t => t.status === 'COMPLETED').length;
  const pending = total - completed;
  const percentage = total === 0 ? 0 : Math.round((completed / total) * 100);
  return {
    total,
    completed,
    pending,
    percentage,
  };
}
