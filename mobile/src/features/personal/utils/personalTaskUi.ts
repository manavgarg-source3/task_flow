import { colors } from '../../../theme';
import {
  PersonalTaskActivityType,
  PersonalTaskPriority,
  PersonalTaskStatus,
} from '../../../types/domain';

export function getPersonalStatusStyle(status: PersonalTaskStatus): {
  label: string;
  bg: string;
  border: string;
  text: string;
} {
  switch (status) {
    case 'IN_PROGRESS':
      return {
        label: 'In Progress',
        bg: colors.statusInProgressBg,
        border: colors.statusInProgressBorder,
        text: colors.statusInProgressText,
      };
    case 'COMPLETED':
      return {
        label: 'Completed',
        bg: colors.statusApprovedBg,
        border: colors.statusApprovedBorder,
        text: colors.statusApprovedText,
      };
    case 'CANCELLED':
      return {
        label: 'Cancelled',
        bg: colors.statusCancelledBg,
        border: colors.statusCancelledBorder,
        text: colors.statusCancelledText,
      };
    case 'NOT_STARTED':
    default:
      return {
        label: 'Not Started',
        bg: colors.statusNotStartedBg,
        border: colors.statusNotStartedBorder,
        text: colors.statusNotStartedText,
      };
  }
}

export function getPersonalPriorityStyle(priority: PersonalTaskPriority): {
  label: string;
  color: string;
  bg: string;
} {
  switch (priority) {
    case 'URGENT':
      return {
        label: 'Urgent',
        color: colors.statusRejectedText,
        bg: colors.statusRejectedBg,
      };
    case 'HIGH':
      return {
        label: 'High',
        color: colors.statusInProgressText,
        bg: colors.statusInProgressBg,
      };
    case 'LOW':
      return {
        label: 'Low',
        color: colors.textSecondary,
        bg: colors.bgSecondary,
      };
    case 'NORMAL':
    default:
      return {
        label: 'Normal',
        color: colors.statusSubmittedText,
        bg: colors.statusSubmittedBg,
      };
  }
}

export function formatPersonalDateTime(iso?: string | null): string {
  if (!iso) return 'Not set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Invalid date';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatLocalDateYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDurationLabel(minutes?: number | null): string {
  if (!minutes || minutes <= 0) return 'Not specified';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function formatActivityLabel(type: PersonalTaskActivityType): string {
  switch (type) {
    case 'TASK_CREATED':
      return 'Task created';
    case 'TASK_UPDATED':
      return 'Details updated';
    case 'TASK_STARTED':
      return 'Started task';
    case 'TASK_COMPLETED':
      return 'Marked complete';
    case 'TASK_REOPENED':
      return 'Task reopened';
    case 'TASK_CANCELLED':
      return 'Task cancelled';
    case 'TASK_RESCHEDULED':
      return 'Schedule updated';
    case 'RECURRENCE_CREATED':
      return 'Recurrence schedule set';
    case 'RECURRENCE_UPDATED':
      return 'Recurrence schedule updated';
    case 'RECURRENCE_PAUSED':
      return 'Recurrence paused';
    case 'RECURRENCE_RESUMED':
      return 'Recurrence resumed';
    case 'RECURRENCE_STOPPED':
      return 'Recurrence stopped';
    case 'OCCURRENCE_COMPLETED':
      return 'Occurrence completed';
    case 'OCCURRENCE_SKIPPED':
      return 'Occurrence skipped';
    case 'OCCURRENCE_RESCHEDULED':
      return 'Occurrence rescheduled';
    case 'REMINDER_SNOOZED':
      return 'Reminder snoozed';
    case 'REMINDER_DISMISSED':
      return 'Reminder dismissed';
  }
}

export function validatePersonalTaskForm(input: {
  title: string;
  startAt: Date | null;
  dueAt: Date | null;
  estimatedDurationText: string;
}): string | null {
  if (!input.title.trim()) {
    return 'Task title is required.';
  }
  if (input.title.trim().length > 180) {
    return 'Task title must be 180 characters or less.';
  }
  if (
    input.startAt &&
    input.dueAt &&
    input.dueAt.getTime() < input.startAt.getTime()
  ) {
    return 'Due date & time cannot be earlier than start date & time.';
  }
  const dur = input.estimatedDurationText.trim();
  if (dur.length > 0) {
    const parsed = Number(dur);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1440) {
      return 'Estimated duration must be a whole number between 1 and 1440 minutes.';
    }
  }
  return null;
}
