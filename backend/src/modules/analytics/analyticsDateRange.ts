import { AnalyticsPreset } from './analytics.schema';
import { getDaysInMonth, getZonedDateParts, isValidIanaTimeZone, zonedWallClockToUtc } from '../personalTasks/recurrenceEngine';

export interface ResolvedPeriod {
  preset: AnalyticsPreset;
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
  isPartialPeriod: boolean;
  label: string;
  prevLabel: string;
}

export interface TimeBucket {
  key: string;
  label: string;
  start: Date;
  end: Date;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function startOfUtcCalendarDayWithOffset(
  y: number,
  m: number,
  d: number,
  offsetMinutes: number,
): Date {
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) + offsetMinutes * 60_000);
}

function endOfUtcCalendarDayWithOffset(
  y: number,
  m: number,
  d: number,
  offsetMinutes: number,
): Date {
  return new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) + offsetMinutes * 60_000);
}

export function getLocalCalendarComponents(
  date: Date,
  timezoneOffsetMinutes: number = 0,
): { year: number; month: number; day: number; weekday: number } {
  const shifted = new Date(date.getTime() - timezoneOffsetMinutes * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
}

export function formatLocalDateKey(
  date: Date,
  timezoneOffsetMinutes: number = 0,
): string {
  const { year, month, day } = getLocalCalendarComponents(
    date,
    timezoneOffsetMinutes,
  );
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function resolveAnalyticsPeriod(
  params: {
    preset?: AnalyticsPreset;
    from?: string;
    to?: string;
    timezoneOffsetMinutes?: number;
  },
  now: Date = new Date(),
): ResolvedPeriod {
  const preset = params.preset ?? 'this_month';
  const offsetMin = params.timezoneOffsetMinutes ?? 0;
  const localNow = getLocalCalendarComponents(now, offsetMin);

  if (preset === 'custom' && params.from && params.to) {
    const from = new Date(params.from);
    const to = new Date(params.to);
    const spanMs = Math.max(60_000, to.getTime() - from.getTime());
    const prevTo = new Date(from.getTime() - 1);
    const prevFrom = new Date(prevTo.getTime() - spanMs);
    return {
      preset,
      from,
      to,
      prevFrom,
      prevTo,
      isPartialPeriod: to.getTime() > now.getTime(),
      label: `${formatLocalDateKey(from, offsetMin)} to ${formatLocalDateKey(to, offsetMin)}`,
      prevLabel: 'Previous equivalent range',
    };
  }

  if (preset === 'this_week' || preset === 'last_week') {
    // Monday-anchored week (Mon=1 .. Sun=0 -> diff = (weekday + 6) % 7)
    const daysSinceMon = (localNow.weekday + 6) % 7;
    const mondayCal = new Date(
      Date.UTC(localNow.year, localNow.month - 1, localNow.day - daysSinceMon),
    );
    const shiftWeeks = preset === 'last_week' ? -7 : 0;
    const startCal = new Date(mondayCal.getTime() + shiftWeeks * 86_400_000);
    const endCal = new Date(startCal.getTime() + 6 * 86_400_000);
    const prevStartCal = new Date(startCal.getTime() - 7 * 86_400_000);
    const prevEndCal = new Date(endCal.getTime() - 7 * 86_400_000);

    const from = startOfUtcCalendarDayWithOffset(
      startCal.getUTCFullYear(),
      startCal.getUTCMonth() + 1,
      startCal.getUTCDate(),
      offsetMin,
    );
    const to = endOfUtcCalendarDayWithOffset(
      endCal.getUTCFullYear(),
      endCal.getUTCMonth() + 1,
      endCal.getUTCDate(),
      offsetMin,
    );
    const prevFrom = startOfUtcCalendarDayWithOffset(
      prevStartCal.getUTCFullYear(),
      prevStartCal.getUTCMonth() + 1,
      prevStartCal.getUTCDate(),
      offsetMin,
    );
    const prevTo = endOfUtcCalendarDayWithOffset(
      prevEndCal.getUTCFullYear(),
      prevEndCal.getUTCMonth() + 1,
      prevEndCal.getUTCDate(),
      offsetMin,
    );
    return {
      preset,
      from,
      to,
      prevFrom,
      prevTo,
      isPartialPeriod: to.getTime() > now.getTime(),
      label: preset === 'this_week' ? 'This Week' : 'Last Week',
      prevLabel: preset === 'this_week' ? 'Last Week' : '2 Weeks Ago',
    };
  }

  if (preset === 'this_month' || preset === 'last_month') {
    let targetYear = localNow.year;
    let targetMonth = localNow.month;
    if (preset === 'last_month') {
      targetMonth -= 1;
      if (targetMonth < 1) {
        targetMonth = 12;
        targetYear -= 1;
      }
    }
    let prevMonth = targetMonth - 1;
    let prevYear = targetYear;
    if (prevMonth < 1) {
      prevMonth = 12;
      prevYear -= 1;
    }

    const from = startOfUtcCalendarDayWithOffset(targetYear, targetMonth, 1, offsetMin);
    const to = endOfUtcCalendarDayWithOffset(
      targetYear,
      targetMonth,
      getDaysInMonth(targetYear, targetMonth),
      offsetMin,
    );
    const prevFrom = startOfUtcCalendarDayWithOffset(prevYear, prevMonth, 1, offsetMin);
    const prevTo = endOfUtcCalendarDayWithOffset(
      prevYear,
      prevMonth,
      getDaysInMonth(prevYear, prevMonth),
      offsetMin,
    );
    return {
      preset,
      from,
      to,
      prevFrom,
      prevTo,
      isPartialPeriod: to.getTime() > now.getTime(),
      label: `${MONTH_NAMES[targetMonth - 1]} ${targetYear}`,
      prevLabel: `${MONTH_NAMES[prevMonth - 1]} ${prevYear}`,
    };
  }

  if (preset === 'last_3_months') {
    let startMonth = localNow.month - 2;
    let startYear = localNow.year;
    while (startMonth < 1) {
      startMonth += 12;
      startYear -= 1;
    }
    const from = startOfUtcCalendarDayWithOffset(startYear, startMonth, 1, offsetMin);
    const to = endOfUtcCalendarDayWithOffset(
      localNow.year,
      localNow.month,
      getDaysInMonth(localNow.year, localNow.month),
      offsetMin,
    );
    let prevStartMonth = startMonth - 3;
    let prevStartYear = startYear;
    while (prevStartMonth < 1) {
      prevStartMonth += 12;
      prevStartYear -= 1;
    }
    let prevEndMonth = startMonth - 1;
    let prevEndYear = startYear;
    if (prevEndMonth < 1) {
      prevEndMonth = 12;
      prevEndYear -= 1;
    }
    const prevFrom = startOfUtcCalendarDayWithOffset(prevStartYear, prevStartMonth, 1, offsetMin);
    const prevTo = endOfUtcCalendarDayWithOffset(
      prevEndYear,
      prevEndMonth,
      getDaysInMonth(prevEndYear, prevEndMonth),
      offsetMin,
    );
    return {
      preset,
      from,
      to,
      prevFrom,
      prevTo,
      isPartialPeriod: to.getTime() > now.getTime(),
      label: 'Last 3 Months',
      prevLabel: 'Prior 3 Months',
    };
  }

  // this_year
  const from = startOfUtcCalendarDayWithOffset(localNow.year, 1, 1, offsetMin);
  const to = endOfUtcCalendarDayWithOffset(localNow.year, 12, 31, offsetMin);
  const prevFrom = startOfUtcCalendarDayWithOffset(localNow.year - 1, 1, 1, offsetMin);
  const prevTo = endOfUtcCalendarDayWithOffset(localNow.year - 1, 12, 31, offsetMin);
  return {
    preset: 'this_year',
    from,
    to,
    prevFrom,
    prevTo,
    isPartialPeriod: to.getTime() > now.getTime(),
    label: `Year ${localNow.year}`,
    prevLabel: `Year ${localNow.year - 1}`,
  };
}

export function resolveCompletedMonthForReport(
  params: {
    year?: number;
    month?: number;
    timezoneOffsetMinutes?: number;
    ianaTimeZone?: string;
  },
  now: Date = new Date(),
): {
  year: number;
  month: number;
  monthLabel: string;
  start: Date;
  end: Date;
  prevYear: number;
  prevMonth: number;
  prevStart: Date;
  prevEnd: Date;
  isCompleteMonth: boolean;
} {
  let targetYear = params.year;
  let targetMonth = params.month;

  if (!targetYear || !targetMonth) {
    // Default to previous completed calendar month
    const localParts = params.ianaTimeZone && isValidIanaTimeZone(params.ianaTimeZone)
      ? getZonedDateParts(now, params.ianaTimeZone)
      : getLocalCalendarComponents(now, params.timezoneOffsetMinutes ?? 0);
    targetYear = localParts.year;
    targetMonth = localParts.month - 1;
    if (targetMonth < 1) {
      targetMonth = 12;
      targetYear -= 1;
    }
  }

  let prevMonth = targetMonth - 1;
  let prevYear = targetYear;
  if (prevMonth < 1) {
    prevMonth = 12;
    prevYear -= 1;
  }

  const useIana =
    Boolean(params.ianaTimeZone) && isValidIanaTimeZone(params.ianaTimeZone ?? '');

  let start: Date;
  let end: Date;
  let prevStart: Date;
  let prevEnd: Date;

  if (useIana && params.ianaTimeZone) {
    const tz = params.ianaTimeZone;
    const dim = getDaysInMonth(targetYear, targetMonth);
    const pDim = getDaysInMonth(prevYear, prevMonth);
    start = zonedWallClockToUtc(targetYear, targetMonth, 1, 0, tz);
    end = new Date(
      zonedWallClockToUtc(targetYear, targetMonth, dim, 23 * 60 + 59, tz).getTime() +
        59_999,
    );
    prevStart = zonedWallClockToUtc(prevYear, prevMonth, 1, 0, tz);
    prevEnd = new Date(
      zonedWallClockToUtc(prevYear, prevMonth, pDim, 23 * 60 + 59, tz).getTime() +
        59_999,
    );
  } else {
    const offsetMin = params.timezoneOffsetMinutes ?? 0;
    start = startOfUtcCalendarDayWithOffset(targetYear, targetMonth, 1, offsetMin);
    end = endOfUtcCalendarDayWithOffset(
      targetYear,
      targetMonth,
      getDaysInMonth(targetYear, targetMonth),
      offsetMin,
    );
    prevStart = startOfUtcCalendarDayWithOffset(prevYear, prevMonth, 1, offsetMin);
    prevEnd = endOfUtcCalendarDayWithOffset(
      prevYear,
      prevMonth,
      getDaysInMonth(prevYear, prevMonth),
      offsetMin,
    );
  }

  return {
    year: targetYear,
    month: targetMonth,
    monthLabel: `${MONTH_NAMES[targetMonth - 1]} ${targetYear}`,
    start,
    end,
    prevYear,
    prevMonth,
    prevStart,
    prevEnd,
    isCompleteMonth: end.getTime() < now.getTime(),
  };
}

export function buildTimeBuckets(
  from: Date,
  to: Date,
  granularity: 'daily' | 'weekly' | 'monthly',
  timezoneOffsetMinutes: number = 0,
): TimeBucket[] {
  const startLocal = getLocalCalendarComponents(from, timezoneOffsetMinutes);
  const endLocal = getLocalCalendarComponents(to, timezoneOffsetMinutes);
  const buckets: TimeBucket[] = [];

  if (granularity === 'daily') {
    let cur = new Date(
      Date.UTC(startLocal.year, startLocal.month - 1, startLocal.day),
    );
    const endCalMs = Date.UTC(endLocal.year, endLocal.month - 1, endLocal.day);
    let safety = 0;
    while (cur.getTime() <= endCalMs && safety < 370) {
      const y = cur.getUTCFullYear();
      const m = cur.getUTCMonth() + 1;
      const d = cur.getUTCDate();
      buckets.push({
        key: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        label: `${SHORT_MONTHS[m - 1]} ${d}`,
        start: startOfUtcCalendarDayWithOffset(y, m, d, timezoneOffsetMinutes),
        end: endOfUtcCalendarDayWithOffset(y, m, d, timezoneOffsetMinutes),
      });
      cur = new Date(cur.getTime() + 86_400_000);
      safety += 1;
    }
    return buckets;
  }

  if (granularity === 'weekly') {
    const startCalMs = Date.UTC(
      startLocal.year,
      startLocal.month - 1,
      startLocal.day,
    );
    const endCalMs = Date.UTC(endLocal.year, endLocal.month - 1, endLocal.day);
    let curMs = startCalMs;
    let safety = 0;
    while (curMs <= endCalMs && safety < 60) {
      const sCal = new Date(curMs);
      const eCal = new Date(Math.min(endCalMs, curMs + 6 * 86_400_000));
      const sy = sCal.getUTCFullYear();
      const sm = sCal.getUTCMonth() + 1;
      const sd = sCal.getUTCDate();
      buckets.push({
        key: `${sy}-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`,
        label: `${SHORT_MONTHS[sm - 1]} ${sd}`,
        start: startOfUtcCalendarDayWithOffset(sy, sm, sd, timezoneOffsetMinutes),
        end: endOfUtcCalendarDayWithOffset(
          eCal.getUTCFullYear(),
          eCal.getUTCMonth() + 1,
          eCal.getUTCDate(),
          timezoneOffsetMinutes,
        ),
      });
      curMs += 7 * 86_400_000;
      safety += 1;
    }
    return buckets;
  }

  // monthly
  let mIdx = startLocal.year * 12 + (startLocal.month - 1);
  const endMIdx = endLocal.year * 12 + (endLocal.month - 1);
  let safety = 0;
  while (mIdx <= endMIdx && safety < 24) {
    const y = Math.floor(mIdx / 12);
    const m = (mIdx % 12) + 1;
    const dim = getDaysInMonth(y, m);
    buckets.push({
      key: `${y}-${String(m).padStart(2, '0')}`,
      label: `${SHORT_MONTHS[m - 1]}`,
      start: startOfUtcCalendarDayWithOffset(y, m, 1, timezoneOffsetMinutes),
      end: endOfUtcCalendarDayWithOffset(y, m, dim, timezoneOffsetMinutes),
    });
    mIdx += 1;
    safety += 1;
  }
  return buckets;
}
