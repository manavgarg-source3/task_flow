import { TaskRecord, TaskStatus, TaskSummary } from '../types/domain';

export const ALLOWED_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  NOT_STARTED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  REJECTED: ['SUBMITTED', 'CANCELLED'],
  APPROVED: [],
  CANCELLED: [],
};

const OVERDUE_ELIGIBLE_STATUSES: TaskStatus[] = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'REJECTED',
];

export function computeIsOverdue(
  task: Pick<TaskRecord, 'status' | 'deadlineIso'>,
  now: Date = new Date(),
): boolean {
  if (!OVERDUE_ELIGIBLE_STATUSES.includes(task.status)) {
    return false;
  }
  const deadlineMs = new Date(task.deadlineIso).getTime();
  if (Number.isNaN(deadlineMs)) {
    return false;
  }
  return now.getTime() > deadlineMs;
}

export function formatOverdueLabel(
  deadlineIso: string,
  now: Date = new Date(),
): string {
  const diffMs = Math.max(0, now.getTime() - new Date(deadlineIso).getTime());
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours < 24) {
    return `Overdue · ${Math.max(1, diffHours)}h`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return `Overdue · ${diffDays}d`;
}

export function formatShortDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-US', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString('en-US', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
  });
}

function isEmployeeAssigned(task: TaskRecord, employeeId: string): boolean {
  if (task.myAssignment && task.myAssignment.employeeId === employeeId) {
    return true;
  }
  if (task.assigneeId === employeeId) {
    return true;
  }
  return Boolean(task.assignments?.some(a => a.employeeId === employeeId));
}

function getEffectiveEmployeeStatus(task: TaskRecord): TaskStatus {
  if (task.status === 'CANCELLED') {
    return 'CANCELLED';
  }
  return task.myAssignment?.status ?? task.status;
}

export function canEmployeeStart(task: TaskRecord, employeeId: string): boolean {
  return isEmployeeAssigned(task, employeeId) && getEffectiveEmployeeStatus(task) === 'NOT_STARTED';
}

export function canEmployeeUpdateProgress(
  task: TaskRecord,
  employeeId: string,
): boolean {
  const status = getEffectiveEmployeeStatus(task);
  return (
    isEmployeeAssigned(task, employeeId) &&
    (status === 'IN_PROGRESS' || status === 'REJECTED')
  );
}

export function getCollaborativeLeadId(task: TaskRecord): string | null {
  const lead = task.assignments?.find(a => a.assignmentRole === 'LEAD');
  return lead?.employeeId ?? null;
}

export function isCollaborativeNonLead(
  task: TaskRecord,
  employeeId: string,
): boolean {
  if (task.executionMode !== 'COLLABORATIVE') {
    return false;
  }
  const leadId = getCollaborativeLeadId(task);
  if (!leadId) {
    return task.myAssignment ? task.myAssignment.assignmentRole !== 'LEAD' : false;
  }
  return leadId !== employeeId;
}

export function canEmployeeSubmit(task: TaskRecord, employeeId: string): boolean {
  if (isCollaborativeNonLead(task, employeeId)) {
    return false;
  }
  const status = getEffectiveEmployeeStatus(task);
  return (
    isEmployeeAssigned(task, employeeId) &&
    (status === 'IN_PROGRESS' || status === 'REJECTED')
  );
}

export function canAdminEdit(task: TaskRecord): boolean {
  return task.status !== 'APPROVED' && task.status !== 'CANCELLED';
}

export function canAdminReview(task: TaskRecord): boolean {
  return task.status === 'SUBMITTED';
}

export function canAdminCancel(task: TaskRecord): boolean {
  return task.status !== 'APPROVED' && task.status !== 'CANCELLED';
}

export function toTaskSummary(
  task: TaskRecord,
  assigneeName: string,
  assigneeTitle?: string,
  now: Date = new Date(),
): TaskSummary {
  const isOverdue = computeIsOverdue(task, now);
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    startDate: formatShortDate(task.startDateIso),
    submissionDeadline: formatShortDateTime(task.deadlineIso),
    isOverdue,
    overdueLabel: isOverdue ? formatOverdueLabel(task.deadlineIso, now) : undefined,
    assigneeName,
    assigneeTitle,
    referenceLinksCount: task.referenceLinks.length,
  };
}
