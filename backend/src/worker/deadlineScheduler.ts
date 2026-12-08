import { prisma } from '../database/prisma';
import {
  enqueueAdminNotifications,
  enqueueNotification,
} from '../modules/notifications/outbox.service';

export interface DeadlineScanResult {
  remindersEnqueued: number;
  overdueAlertsEnqueued: number;
}

export async function runDeadlineScan(
  reminderHours: number = 24,
  now: Date = new Date(),
): Promise<DeadlineScanResult> {
  const windowEnd = new Date(now.getTime() + reminderHours * 60 * 60 * 1000);
  let remindersEnqueued = 0;
  let overdueAlertsEnqueued = 0;

  // 1. Upcoming deadline reminders (re-check status & active assignee)
  const upcomingTasks = await prisma.task.findMany({
    where: {
      status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
      submissionDeadline: { gt: now, lte: windowEnd },
      reminderSentAt: null,
      assignee: { isActive: true },
    },
    select: {
      id: true,
      title: true,
      assigneeId: true,
      submissionDeadline: true,
    },
  });

  for (const task of upcomingTasks) {
    const claimed = await prisma.$transaction(async tx => {
      const res = await tx.task.updateMany({
        where: {
          id: task.id,
          status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
          reminderSentAt: null,
        },
        data: { reminderSentAt: now },
      });
      if (res.count !== 1) {
        return false;
      }

      await enqueueNotification(tx, {
        userId: task.assigneeId,
        taskId: task.id,
        type: 'DEADLINE_APPROACHING',
        title: 'Deadline approaching',
        body: `Reminder: ${task.title} is due within ${reminderHours} hours.`,
        taskTitle: task.title,
        targetScreen: 'TaskDetails',
        dedupKey: `DEADLINE_APPROACHING:${task.submissionDeadline.toISOString()}`,
        isDeadlineEvent: true,
      });
      return true;
    });

    if (claimed) {
      remindersEnqueued += 1;
    }
  }

  // 2. Overdue task alerts for Admins (never mutates task.status to OVERDUE)
  const overdueTasks = await prisma.task.findMany({
    where: {
      status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
      submissionDeadline: { lt: now },
      overdueAlertSentAt: null,
    },
    select: {
      id: true,
      title: true,
      submissionDeadline: true,
      assignee: { select: { fullName: true } },
    },
  });

  for (const task of overdueTasks) {
    const claimed = await prisma.$transaction(async tx => {
      const res = await tx.task.updateMany({
        where: {
          id: task.id,
          status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
          overdueAlertSentAt: null,
        },
        data: { overdueAlertSentAt: now },
      });
      if (res.count !== 1) {
        return false;
      }

      await enqueueAdminNotifications(tx, {
        taskId: task.id,
        type: 'DEADLINE_MISSED',
        title: 'Task overdue',
        body: `${task.title} (${task.assignee.fullName}) passed its submission deadline.`,
        taskTitle: task.title,
        targetScreen: 'TaskDetails',
        dedupKey: `DEADLINE_MISSED:${task.submissionDeadline.toISOString()}`,
        isDeadlineEvent: true,
      });
      return true;
    });

    if (claimed) {
      overdueAlertsEnqueued += 1;
    }
  }

  return { remindersEnqueued, overdueAlertsEnqueued };
}
