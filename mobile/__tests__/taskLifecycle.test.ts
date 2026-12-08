import {
  canAdminReview,
  canEmployeeStart,
  canEmployeeSubmit,
  canEmployeeUpdateProgress,
  computeIsOverdue,
} from '../src/utils/taskLifecycle';
import { TaskRecord } from '../src/types/domain';

describe('Task Lifecycle & Business Rules', () => {
  const pastDeadline = '2026-11-20T18:00:00.000Z';
  const now = new Date('2026-11-26T12:00:00.000Z');

  const baseTask: TaskRecord = {
    id: 't1',
    title: 'Test',
    description: 'Desc',
    status: 'NOT_STARTED',
    priority: 'MEDIUM',
    startDateIso: '2026-11-25T09:00:00.000Z',
    deadlineIso: '2026-11-28T18:00:00.000Z',
    assignedAtLabel: 'Now',
    assigneeId: 'emp-1',
    createdById: 'admin-1',
    referenceLinks: [],
    revisionCount: 0,
  };

  it('calculates overdue only for NOT_STARTED, IN_PROGRESS, and REJECTED', () => {
    expect(computeIsOverdue({ status: 'NOT_STARTED', deadlineIso: pastDeadline }, now)).toBe(true);
    expect(computeIsOverdue({ status: 'IN_PROGRESS', deadlineIso: pastDeadline }, now)).toBe(true);
    expect(computeIsOverdue({ status: 'REJECTED', deadlineIso: pastDeadline }, now)).toBe(true);

    expect(computeIsOverdue({ status: 'SUBMITTED', deadlineIso: pastDeadline }, now)).toBe(false);
    expect(computeIsOverdue({ status: 'APPROVED', deadlineIso: pastDeadline }, now)).toBe(false);
    expect(computeIsOverdue({ status: 'CANCELLED', deadlineIso: pastDeadline }, now)).toBe(false);
  });

  it('enforces role and ownership guards across lifecycle states', () => {
    expect(canEmployeeStart(baseTask, 'emp-1')).toBe(true);
    expect(canEmployeeStart(baseTask, 'emp-2')).toBe(false);
    expect(canEmployeeSubmit(baseTask, 'emp-1')).toBe(false);
    expect(canAdminReview(baseTask)).toBe(false);

    const inProgressTask: TaskRecord = { ...baseTask, status: 'IN_PROGRESS' };
    expect(canEmployeeUpdateProgress(inProgressTask, 'emp-1')).toBe(true);
    expect(canEmployeeSubmit(inProgressTask, 'emp-1')).toBe(true);
    expect(canEmployeeSubmit(inProgressTask, 'emp-2')).toBe(false);

    const submittedTask: TaskRecord = { ...baseTask, status: 'SUBMITTED' };
    expect(canAdminReview(submittedTask)).toBe(true);
    expect(canEmployeeSubmit(submittedTask, 'emp-1')).toBe(false);

    const rejectedTask: TaskRecord = { ...baseTask, status: 'REJECTED' };
    expect(canEmployeeSubmit(rejectedTask, 'emp-1')).toBe(true);
  });
});
