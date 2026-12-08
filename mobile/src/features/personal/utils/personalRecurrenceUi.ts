import { colors } from '../../../theme';
import {
  CustomRecurrenceUnit,
  MonthlyRecurrenceRule,
  PersonalOccurrenceStatus,
  PersonalReminderOffsetType,
  PersonalTaskRecurrenceRecord,
  RecurrenceFrequency,
} from '../../../types/domain';

export const WEEKDAY_OPTIONS: Array<{ value: number; short: string; label: string }> = [
  { value: 0, short: 'Sun', label: 'Sunday' },
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
];

export const REMINDER_OFFSET_OPTIONS: Array<{
  value: PersonalReminderOffsetType;
  label: string;
}> = [
  { value: 'AT_TIME', label: 'At time' },
  { value: 'MINUTES_5', label: '5m before' },
  { value: 'MINUTES_10', label: '10m before' },
  { value: 'MINUTES_15', label: '15m before' },
  { value: 'MINUTES_30', label: '30m before' },
  { value: 'HOURS_1', label: '1h before' },
  { value: 'DAYS_1', label: '1d before' },
  { value: 'CUSTOM', label: 'Custom' },
];

export const FREQUENCY_OPTIONS: Array<{
  value: RecurrenceFrequency;
  label: string;
}> = [
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'CUSTOM', label: 'Custom' },
];

export const CUSTOM_UNIT_OPTIONS: Array<{
  value: CustomRecurrenceUnit;
  label: string;
}> = [
  { value: 'DAYS', label: 'Days' },
  { value: 'WEEKS', label: 'Weeks' },
  { value: 'MONTHS', label: 'Months' },
];

export const MONTHLY_RULE_OPTIONS: Array<{
  value: MonthlyRecurrenceRule;
  label: string;
}> = [
  { value: 'CLAMP_TO_MONTH_END', label: 'Use last day of shorter month' },
  { value: 'SKIP_MISSING_DAY', label: 'Skip months without date' },
];

export function formatReminderOffsetLabel(
  offsetType: PersonalReminderOffsetType,
): string {
  return (
    REMINDER_OFFSET_OPTIONS.find(o => o.value === offsetType)?.label ??
    'Reminder'
  );
}

export function formatTimeOfDayMinutes(minutes: number): string {
  const safe = Math.max(0, Math.min(1439, Math.trunc(minutes)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatRecurrenceSummary(
  rec: Pick<
    PersonalTaskRecurrenceRecord,
    | 'frequency'
    | 'interval'
    | 'weekdays'
    | 'dayOfMonth'
    | 'customUnit'
    | 'timeOfDayMinutes'
  >,
): string {
  const timeStr = formatTimeOfDayMinutes(rec.timeOfDayMinutes);
  const every = rec.interval === 1 ? '' : `Every ${rec.interval} `;

  switch (rec.frequency) {
    case 'DAILY':
      return `${every ? `${every}days` : 'Every day'} · ${timeStr}`;
    case 'WEEKLY': {
      const days = rec.weekdays
        .map(w => WEEKDAY_OPTIONS.find(o => o.value === w)?.short)
        .filter(Boolean)
        .join(', ');
      return `${every ? `${every}weeks` : 'Weekly'}${days ? ` (${days})` : ''} · ${timeStr}`;
    }
    case 'MONTHLY':
      return `${every ? `${every}months` : 'Monthly'}${
        rec.dayOfMonth ? ` on day ${rec.dayOfMonth}` : ''
      } · ${timeStr}`;
    case 'CUSTOM': {
      const unitLabel =
        rec.customUnit === 'MONTHS'
          ? 'months'
          : rec.customUnit === 'WEEKS'
            ? 'weeks'
            : 'days';
      return `Every ${rec.interval} ${unitLabel} · ${timeStr}`;
    }
  }
}

export function getOccurrenceStatusStyle(
  status: PersonalOccurrenceStatus,
  isMissed?: boolean,
): { label: string; bg: string; border: string; text: string } {
  if (isMissed && (status === 'PENDING' || status === 'IN_PROGRESS')) {
    return {
      label: 'Missed',
      bg: colors.statusRejectedBg,
      border: colors.statusRejectedBorder,
      text: colors.statusRejectedText,
    };
  }
  switch (status) {
    case 'COMPLETED':
      return {
        label: 'Completed',
        bg: colors.statusApprovedBg,
        border: colors.statusApprovedBorder,
        text: colors.statusApprovedText,
      };
    case 'SKIPPED':
      return {
        label: 'Skipped',
        bg: colors.bgSecondary,
        border: colors.border,
        text: colors.textSecondary,
      };
    case 'CANCELLED':
      return {
        label: 'Cancelled',
        bg: colors.statusCancelledBg,
        border: colors.statusCancelledBorder,
        text: colors.statusCancelledText,
      };
    case 'IN_PROGRESS':
      return {
        label: 'In Progress',
        bg: colors.statusInProgressBg,
        border: colors.statusInProgressBorder,
        text: colors.statusInProgressText,
      };
    case 'PENDING':
    default:
      return {
        label: 'Scheduled',
        bg: colors.statusSubmittedBg,
        border: colors.statusSubmittedBorder,
        text: colors.statusSubmittedText,
      };
  }
}

export function getDeviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function validateRecurrenceFormInput(input: {
  enabled: boolean;
  frequency: RecurrenceFrequency;
  intervalText: string;
  weekdays: number[];
  dayOfMonthText: string;
  startDate: Date | null;
  endDate: Date | null;
}): string | null {
  if (!input.enabled) {
    return null;
  }
  const interval = Number(input.intervalText.trim() || '1');
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
    return 'Recurrence interval must be a whole number between 1 and 365.';
  }
  if (!input.startDate) {
    return 'Recurrence start date is required.';
  }
  if (input.endDate && input.endDate.getTime() < input.startDate.getTime()) {
    return 'Recurrence end date cannot be earlier than the start date.';
  }
  if (input.frequency === 'WEEKLY' && input.weekdays.length === 0) {
    return 'Select at least one weekday for a weekly recurring task.';
  }
  if (input.frequency === 'MONTHLY' && input.dayOfMonthText.trim().length > 0) {
    const dom = Number(input.dayOfMonthText.trim());
    if (!Number.isInteger(dom) || dom < 1 || dom > 31) {
      return 'Day of month must be between 1 and 31.';
    }
  }
  return null;
}
