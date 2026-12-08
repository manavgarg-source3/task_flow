import {
  CustomRecurrenceUnit,
  MonthlyRecurrenceRule,
  PersonalReminderOffsetType,
  RecurrenceFrequency,
} from '@prisma/client';

export interface ReminderOffsetConfig {
  offsetType: PersonalReminderOffsetType;
  customReminderAt?: string;
}

export interface RecurrenceRuleSpec {
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays: number[];
  dayOfMonth?: number | null;
  monthlyRule?: MonthlyRecurrenceRule;
  customUnit?: CustomRecurrenceUnit | null;
  timeOfDayMinutes: number;
  durationMinutes?: number | null;
  startDate: Date;
  endDate?: Date | null;
  timezone: string;
}

export interface GeneratedOccurrenceSlot {
  scheduledFor: Date;
  dueAt: Date | null;
}

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
  second: number;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = dtfCache.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  dtfCache.set(timeZone, formatter);
  return formatter;
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function getZonedDateParts(date: Date, timeZone: string): ZonedDateParts {
  const formatter = getFormatter(timeZone);
  const parts = formatter.formatToParts(date);
  const byType: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      byType[part.type] = part.value;
    }
  }
  const hourRaw = Number(byType.hour);
  return {
    year: Number(byType.year),
    month: Number(byType.month),
    day: Number(byType.day),
    weekday: WEEKDAY_MAP[byType.weekday] ?? 0,
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(byType.minute),
    second: Number(byType.second),
  };
}

/**
 * Converts a local wall-clock calendar date + minutes-from-midnight in an IANA
 * timezone to an exact UTC Date, preserving wall-clock time across DST transitions.
 */
export function zonedWallClockToUtc(
  year: number,
  month: number,
  day: number,
  timeOfDayMinutes: number,
  timeZone: string,
): Date {
  const hour = Math.floor(timeOfDayMinutes / 60);
  const minute = timeOfDayMinutes % 60;
  const desiredPseudoUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  let candidateMs = desiredPseudoUtc;
  for (let i = 0; i < 3; i += 1) {
    const actual = getZonedDateParts(new Date(candidateMs), timeZone);
    const actualPseudoUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      0,
      0,
    );
    const diffMs = desiredPseudoUtc - actualPseudoUtc;
    if (diffMs === 0) {
      return new Date(candidateMs);
    }
    candidateMs += diffMs;
  }

  return new Date(candidateMs);
}

export const MAX_GENERATED_OCCURRENCES = 120;

export function generateOccurrenceSlots(
  rule: RecurrenceRuleSpec,
  options: {
    windowEnd: Date;
    minScheduledFor?: Date;
    maxCount?: number;
  },
): GeneratedOccurrenceSlot[] {
  const tz = isValidIanaTimeZone(rule.timezone) ? rule.timezone : 'UTC';
  const interval = Math.max(1, Math.min(365, Math.trunc(rule.interval)));
  const maxCount = Math.min(
    MAX_GENERATED_OCCURRENCES,
    options.maxCount ?? MAX_GENERATED_OCCURRENCES,
  );

  const effectiveLimitMs = rule.endDate
    ? Math.min(rule.endDate.getTime(), options.windowEnd.getTime())
    : options.windowEnd.getTime();

  const lowerBoundMs = Math.max(
    rule.startDate.getTime(),
    options.minScheduledFor ? options.minScheduledFor.getTime() : -Infinity,
  );

  if (effectiveLimitMs < lowerBoundMs) {
    return [];
  }

  const anchor = getZonedDateParts(rule.startDate, tz);
  const monthlyRule = rule.monthlyRule ?? MonthlyRecurrenceRule.CLAMP_TO_MONTH_END;
  const durationMs =
    rule.durationMinutes && rule.durationMinutes > 0
      ? rule.durationMinutes * 60_000
      : null;

  const effectiveFreq: RecurrenceFrequency =
    rule.frequency === RecurrenceFrequency.CUSTOM
      ? rule.customUnit === CustomRecurrenceUnit.MONTHS
        ? RecurrenceFrequency.MONTHLY
        : rule.customUnit === CustomRecurrenceUnit.WEEKS
          ? RecurrenceFrequency.WEEKLY
          : RecurrenceFrequency.DAILY
      : rule.frequency;

  const slots: GeneratedOccurrenceSlot[] = [];

  const pushIfInRange = (scheduledFor: Date): 'BEFORE' | 'ADDED' | 'PAST_END' => {
    const ms = scheduledFor.getTime();
    if (ms > effectiveLimitMs) {
      return 'PAST_END';
    }
    if (ms < lowerBoundMs) {
      return 'BEFORE';
    }
    slots.push({
      scheduledFor,
      dueAt: durationMs ? new Date(ms + durationMs) : null,
    });
    return 'ADDED';
  };

  if (effectiveFreq === RecurrenceFrequency.DAILY) {
    const anchorDayUtc = Date.UTC(anchor.year, anchor.month - 1, anchor.day);
    let step = 0;
    while (slots.length < maxCount && step < 4000) {
      const cal = new Date(anchorDayUtc + step * interval * 86_400_000);
      const dt = zonedWallClockToUtc(
        cal.getUTCFullYear(),
        cal.getUTCMonth() + 1,
        cal.getUTCDate(),
        rule.timeOfDayMinutes,
        tz,
      );
      const state = pushIfInRange(dt);
      if (state === 'PAST_END') break;
      step += 1;
    }
    return slots;
  }

  if (effectiveFreq === RecurrenceFrequency.WEEKLY) {
    const uniqueWeekdays = Array.from(
      new Set(
        (rule.weekdays.length > 0 ? rule.weekdays : [anchor.weekday]).filter(
          d => Number.isInteger(d) && d >= 0 && d <= 6,
        ),
      ),
    ).sort((a, b) => a - b);

    const weekdays = uniqueWeekdays.length > 0 ? uniqueWeekdays : [anchor.weekday];
    const startOfAnchorWeekUtc = Date.UTC(
      anchor.year,
      anchor.month - 1,
      anchor.day - anchor.weekday,
    );

    let weekIdx = 0;
    while (slots.length < maxCount && weekIdx < 600) {
      let stopped = false;
      for (const dow of weekdays) {
        const cal = new Date(
          startOfAnchorWeekUtc + (weekIdx * interval * 7 + dow) * 86_400_000,
        );
        const dt = zonedWallClockToUtc(
          cal.getUTCFullYear(),
          cal.getUTCMonth() + 1,
          cal.getUTCDate(),
          rule.timeOfDayMinutes,
          tz,
        );
        const state = pushIfInRange(dt);
        if (state === 'PAST_END') {
          stopped = true;
          break;
        }
        if (slots.length >= maxCount) {
          stopped = true;
          break;
        }
      }
      if (stopped) break;
      weekIdx += 1;
    }
    return slots;
  }

  // MONTHLY (or CUSTOM MONTHS)
  const targetDom = Math.max(1, Math.min(31, rule.dayOfMonth ?? anchor.day));
  let monthStep = 0;
  while (slots.length < maxCount && monthStep < 240) {
    const totalMonths = anchor.year * 12 + (anchor.month - 1) + monthStep * interval;
    const year = Math.floor(totalMonths / 12);
    const month = (totalMonths % 12) + 1;
    const dim = getDaysInMonth(year, month);

    if (targetDom > dim && monthlyRule === MonthlyRecurrenceRule.SKIP_MISSING_DAY) {
      // Skip shorter months cleanly while checking rough upper limit
      const monthEndApprox = zonedWallClockToUtc(year, month, dim, 23 * 60 + 59, tz);
      if (monthEndApprox.getTime() > effectiveLimitMs) {
        break;
      }
      monthStep += 1;
      continue;
    }

    const day = Math.min(targetDom, dim);
    const dt = zonedWallClockToUtc(year, month, day, rule.timeOfDayMinutes, tz);
    const state = pushIfInRange(dt);
    if (state === 'PAST_END') break;
    monthStep += 1;
  }

  return slots;
}

export function computeOffsetMinutes(offsetType: PersonalReminderOffsetType): number | null {
  switch (offsetType) {
    case PersonalReminderOffsetType.AT_TIME:
      return 0;
    case PersonalReminderOffsetType.MINUTES_5:
      return 5;
    case PersonalReminderOffsetType.MINUTES_10:
      return 10;
    case PersonalReminderOffsetType.MINUTES_15:
      return 15;
    case PersonalReminderOffsetType.MINUTES_30:
      return 30;
    case PersonalReminderOffsetType.HOURS_1:
      return 60;
    case PersonalReminderOffsetType.DAYS_1:
      return 1440;
    case PersonalReminderOffsetType.CUSTOM:
    default:
      return null;
  }
}

export function computeReminderTimestamp(
  baseTime: Date,
  offsetType: PersonalReminderOffsetType,
  customReminderAt?: Date | string | null,
): Date {
  if (offsetType === PersonalReminderOffsetType.CUSTOM) {
    if (!customReminderAt) {
      throw new Error('customReminderAt is required for CUSTOM reminder offset');
    }
    const parsed = customReminderAt instanceof Date ? customReminderAt : new Date(customReminderAt);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error('Invalid customReminderAt timestamp');
    }
    return parsed;
  }
  const offsetMinutes = computeOffsetMinutes(offsetType) ?? 0;
  return new Date(baseTime.getTime() - offsetMinutes * 60_000);
}
