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

const FULL_MONTHS = [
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

export const APP_TIME_ZONE = 'Asia/Kolkata';
const IST_OFFSET_MINUTES = 330;

/** Serialize a date-picker wall-clock value as the matching IST instant. */
export function toIstIso(value: Date): string {
  const wallClockAsUtc = Date.UTC(
    value.getFullYear(),
    value.getMonth(),
    value.getDate(),
    value.getHours(),
    value.getMinutes(),
    value.getSeconds(),
    value.getMilliseconds(),
  );
  return new Date(wallClockAsUtc - IST_OFFSET_MINUTES * 60_000).toISOString();
}

/** Build a date-picker value whose local fields match an instant's IST fields. */
export function toIstPickerDate(iso: string): Date {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(part => part.type === type)?.value ?? 0);
  return new Date(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
}

export function formatMonthYearTitle(year: number, month: number): string {
  const mName = FULL_MONTHS[(month - 1) % 12] ?? 'Month';
  return `${mName} ${year}`;
}

export function formatMeetingDate(iso: string, _timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: APP_TIME_ZONE,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toDateString();
  }
}

export function formatMeetingTime(iso: string, _timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: APP_TIME_ZONE,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

export function formatMeetingTimeRange(
  startIso: string,
  endIso: string,
  timeZone?: string,
): string {
  return `${formatMeetingTime(startIso, timeZone)} - ${formatMeetingTime(endIso, timeZone)}`;
}

export function formatDateKeyLabel(dateKey: string): string {
  const [yStr, mStr, dStr] = dateKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    return dateKey;
  }
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const wd = weekdays[dt.getUTCDay()] ?? '';
  const mon = SHORT_MONTHS[m - 1] ?? mStr;
  return `${wd}, ${d} ${mon} ${y}`;
}

export function addMonthsToYearMonth(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + delta;
  return {
    year: Math.floor(idx / 12),
    month: (idx % 12) + 1,
  };
}

export function addDaysToDateKey(dateKey: string, delta: number): string {
  const [yStr, mStr, dStr] = dateKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getDaysInMonthLocal(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatDateKeyFromParts(
  year: number,
  month: number,
  day: number,
): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getLocalTodayDateKey(): string {
  const now = new Date();
  return formatDateKeyFromParts(
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate(),
  );
}

export function formatMeetingDateTime(iso: string, timeZone?: string): string {
  return `${formatMeetingDate(iso, timeZone)} · ${formatMeetingTime(iso, timeZone)} (IST)`;
}

export function formatSubmissionCountdown(
  closesAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): string | null {
  if (!closesAtIso) return null;
  const targetMs = new Date(closesAtIso).getTime();
  if (!Number.isFinite(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return 'Submission deadline passed';

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days >= 2) return `${days} days left to submit`;
  if (days === 1) return hours > 0 ? `1 day ${hours}h left to submit` : '1 day left to submit';
  if (hours >= 1) return minutes > 0 ? `${hours}h ${minutes}m left to submit` : `${hours}h left to submit`;
  if (minutes >= 1) return `${minutes} min left to submit`;
  return 'Less than 1 min left to submit';
}
