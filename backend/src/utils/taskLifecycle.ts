import { TaskStatus } from '@prisma/client';

export const ALLOWED_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  NOT_STARTED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  REJECTED: ['SUBMITTED', 'CANCELLED'],
  APPROVED: [],
  CANCELLED: [],
};

export const OVERDUE_ELIGIBLE_STATUSES: TaskStatus[] = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'REJECTED',
];

export function computeIsOverdue(
  status: TaskStatus,
  submissionDeadline: Date,
  now: Date = new Date(),
): boolean {
  if (!OVERDUE_ELIGIBLE_STATUSES.includes(status)) {
    return false;
  }
  return now.getTime() > submissionDeadline.getTime();
}

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}
