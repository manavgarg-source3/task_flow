import { TaskStatus } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { publishRevokeConversationParticipants } from '../../realtime/chatEvents';
import { AppError } from '../../utils/errors';
import { computeIsOverdue } from '../../utils/taskLifecycle';
import {
  createTaskSystemMessageInTx,
  publishPersistedTaskSystemMessages,
  syncBatchConversationParticipantsInTx,
  syncTaskConversationParticipantsInTx,
} from '../chat/chat.service';
import { enqueueNotification } from '../notifications/outbox.service';

export async function listAdminAssignmentGroups(
  query: {
    teamId?: string;
    executionMode?: 'COLLABORATIVE' | 'INDIVIDUAL';
    page: number;
    limit: number;
  },
  adminId: string,
) {
  const admin = await prisma.user.findUnique({
    where: { id: adminId },
    select: { organizationId: true },
  });
  const orgId = admin?.organizationId ?? '00000000-0000-0000-0000-000000000001';

  const where = {
    organizationId: orgId,
    ...(query.teamId ? { sourceTeamId: query.teamId } : {}),
    ...(query.executionMode ? { executionMode: query.executionMode } : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, groups] = await Promise.all([
    prisma.taskAssignmentGroup.count({ where }),
    prisma.taskAssignmentGroup.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: query.limit,
      select: {
        id: true,
        targetType: true,
        executionMode: true,
        sourceTeamId: true,
        sourceTeamName: true,
        title: true,
        priority: true,
        startDate: true,
        submissionDeadline: true,
        statusSnapshotAt: true,
        cancelledAt: true,
        createdAt: true,
        taskLead: { select: { id: true, fullName: true } },
        createdBy: { select: { id: true, fullName: true } },
        conversation: { select: { id: true } },
        _count: {
          select: {
            snapshots: true,
            tasks: true,
          },
        },
        tasks: {
          select: { id: true, status: true, submissionDeadline: true },
        },
      },
    }),
  ]);

  const now = new Date();
  return {
    items: groups.map(({ _count, tasks, conversation, ...g }) => ({
      ...g,
      conversationId: conversation?.id ?? null,
      snapshotCount: _count.snapshots,
      tasksCount: _count.tasks,
      statusRollup: {
        approved: tasks.filter(t => t.status === 'APPROVED').length,
        submitted: tasks.filter(t => t.status === 'SUBMITTED').length,
        inProgress: tasks.filter(t => t.status === 'IN_PROGRESS').length,
        notStarted: tasks.filter(t => t.status === 'NOT_STARTED').length,
        rejected: tasks.filter(t => t.status === 'REJECTED').length,
        cancelled: tasks.filter(t => t.status === 'CANCELLED').length,
        overdue: tasks.filter(t =>
          computeIsOverdue(t.status, t.submissionDeadline, now),
        ).length,
      },
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + groups.length < total,
    },
  };
}

export async function getAdminAssignmentGroupDetails(
  groupId: string,
  adminId: string,
) {
  const admin = await prisma.user.findUnique({
    where: { id: adminId },
    select: { organizationId: true },
  });
  const orgId = admin?.organizationId ?? '00000000-0000-0000-0000-000000000001';

  const group = await prisma.taskAssignmentGroup.findFirst({
    where: { id: groupId, organizationId: orgId },
    include: {
      sourceTeam: { select: { id: true, name: true, status: true } },
      taskLead: { select: { id: true, fullName: true, email: true, jobTitle: true } },
      createdBy: { select: { id: true, fullName: true, email: true } },
      conversation: { select: { id: true } },
      snapshots: {
        orderBy: [{ taskRole: 'asc' }, { capturedAt: 'asc' }],
        include: {
          employee: {
            select: {
              id: true,
              fullName: true,
              email: true,
              jobTitle: true,
              isActive: true,
            },
          },
          removedFromTaskBy: { select: { id: true, fullName: true } },
          task: {
            select: {
              id: true,
              title: true,
              status: true,
              progressPercent: true,
              submissionDeadline: true,
              lastSubmittedAt: true,
              approvedAt: true,
              revisionCount: true,
            },
          },
        },
      },
      tasks: {
        orderBy: { createdAt: 'asc' },
        include: {
          assignee: {
            select: { id: true, fullName: true, email: true, jobTitle: true },
          },
          submissions: {
            orderBy: { version: 'desc' },
            take: 1,
            select: {
              id: true,
              version: true,
              decision: true,
              submittedAt: true,
              isLateSubmission: true,
            },
          },
        },
      },
    },
  });

  if (!group) {
    throw new AppError(404, 'NOT_FOUND', 'Assignment batch not found');
  }

  const now = new Date();
  return {
    assignmentGroup: {
      id: group.id,
      targetType: group.targetType,
      executionMode: group.executionMode,
      sourceTeamId: group.sourceTeamId,
      sourceTeamName: group.sourceTeamName,
      currentTeam: group.sourceTeam,
      title: group.title,
      description: group.description,
      priority: group.priority,
      startDate: group.startDate,
      submissionDeadline: group.submissionDeadline,
      statusSnapshotAt: group.statusSnapshotAt,
      cancelledAt: group.cancelledAt,
      cancellationReason: group.cancellationReason,
      taskLeadId: group.taskLeadId,
      taskLead: group.taskLead,
      createdBy: group.createdBy,
      conversationId: group.conversation?.id ?? null,
      createdAt: group.createdAt,
    },
    snapshots: group.snapshots.map(s => ({
      id: s.id,
      employeeId: s.employeeId,
      employee: s.employee,
      teamId: s.teamId,
      teamNameAtAssignment: s.teamNameAtAssignment,
      membershipId: s.membershipId,
      taskId: s.taskId,
      taskRole: s.taskRole,
      wasTeamLeadAtAssignment: s.wasTeamLeadAtAssignment,
      isActiveParticipant: s.isActiveParticipant,
      removedFromTaskAt: s.removedFromTaskAt,
      removedFromTaskBy: s.removedFromTaskBy,
      capturedAt: s.capturedAt,
      task: s.task
        ? {
            ...s.task,
            isOverdue: computeIsOverdue(
              s.task.status,
              s.task.submissionDeadline,
              now,
            ),
          }
        : null,
    })),
    tasks: group.tasks.map(t => ({
      ...t,
      isOverdue: computeIsOverdue(t.status, t.submissionDeadline, now),
    })),
  };
}

export async function getEmployeeAssignmentGroupDetails(
  groupId: string,
  employeeId: string,
) {
  const group = await prisma.taskAssignmentGroup.findFirst({
    where: {
      id: groupId,
      snapshots: { some: { employeeId, isActiveParticipant: true } },
    },
    include: {
      taskLead: { select: { id: true, fullName: true } },
      conversation: { select: { id: true } },
      snapshots: {
        where: { isActiveParticipant: true },
        orderBy: [{ taskRole: 'asc' }, { capturedAt: 'asc' }],
        select: {
          id: true,
          employeeId: true,
          taskId: true,
          taskRole: true,
          wasTeamLeadAtAssignment: true,
          employee: { select: { id: true, fullName: true, jobTitle: true } },
        },
      },
      tasks: {
        where: {
          OR: [
            { assigneeId: employeeId },
            { assignments: { some: { employeeId, isActive: true } } },
          ],
        },
        select: {
          id: true,
          title: true,
          status: true,
          progressPercent: true,
          submissionDeadline: true,
        },
      },
    },
  });

  if (!group) {
    throw new AppError(404, 'NOT_FOUND', 'Assignment group not found');
  }

  return {
    assignmentGroup: {
      id: group.id,
      targetType: group.targetType,
      executionMode: group.executionMode,
      sourceTeamId: group.sourceTeamId,
      sourceTeamName: group.sourceTeamName,
      title: group.title,
      description: group.description,
      priority: group.priority,
      startDate: group.startDate,
      submissionDeadline: group.submissionDeadline,
      statusSnapshotAt: group.statusSnapshotAt,
      cancelledAt: group.cancelledAt,
      taskLead: group.taskLead,
      conversationId: group.conversation?.id ?? null,
    },
    participants: group.snapshots,
    myTask: group.tasks[0] ?? null,
  };
}

export async function cancelAssignmentGroup(
  groupId: string,
  reason: string | undefined,
  adminId: string,
) {
  const now = new Date();
  const cleanReason = reason?.trim() || null;

  const result = await prisma.$transaction(async tx => {
    const group = await tx.taskAssignmentGroup.findUnique({
      where: { id: groupId },
      include: {
        tasks: {
          select: { id: true, title: true, status: true, assigneeId: true },
        },
        snapshots: {
          where: { isActiveParticipant: true },
          select: { employeeId: true, taskId: true },
        },
      },
    });

    if (!group) {
      throw new AppError(404, 'NOT_FOUND', 'Assignment batch not found');
    }

    if (group.cancelledAt) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'This assignment batch has already been cancelled',
      );
    }

    const cancellableTaskIds = group.tasks
      .filter(t => t.status !== 'APPROVED' && t.status !== 'CANCELLED')
      .map(t => t.id);

    if (cancellableTaskIds.length > 0) {
      await tx.task.updateMany({
        where: { id: { in: cancellableTaskIds } },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancellationReason: cleanReason,
        },
      });
      await tx.taskAssignment.updateMany({
        where: {
          taskId: { in: cancellableTaskIds },
          status: { notIn: ['APPROVED', 'CANCELLED'] },
        },
        data: { status: 'CANCELLED' },
      });
    }

    await tx.taskAssignmentGroup.update({
      where: { id: groupId },
      data: {
        cancelledAt: now,
        cancellationReason: cleanReason,
      },
    });

    await tx.taskActivity.create({
      data: {
        assignmentGroupId: groupId,
        teamId: group.sourceTeamId,
        actorId: adminId,
        type: 'TEAM_TASK_BATCH_CANCELLED',
        summary: cleanReason
          ? `cancelled assignment batch "${group.title}" (${cleanReason})`
          : `cancelled assignment batch "${group.title}"`,
        metadata: {
          assignmentGroupId: groupId,
          cancelledTaskCount: cancellableTaskIds.length,
          reason: cleanReason,
        },
      },
    });

    const notifiedUsers = new Set<string>();
    for (const snap of group.snapshots) {
      if (notifiedUsers.has(snap.employeeId)) continue;
      notifiedUsers.add(snap.employeeId);
      const targetTaskId =
        snap.taskId && cancellableTaskIds.includes(snap.taskId)
          ? snap.taskId
          : undefined;
      await enqueueNotification(tx, {
        userId: snap.employeeId,
        taskId: targetTaskId,
        teamId: group.sourceTeamId ?? undefined,
        assignmentGroupId: groupId,
        type: 'TASK_BATCH_CANCELLED',
        title: `Assignment Cancelled: ${group.title}`,
        body: cleanReason
          ? `"${group.title}" was cancelled: ${cleanReason}`
          : `"${group.title}" was cancelled by Admin.`,
        dedupKey: `batch-cancelled:${groupId}:${snap.employeeId}`,
        taskTitle: group.title,
        targetScreen: 'TaskDetails',
        sendEmail: false,
      });
    }

    const actor = await tx.user.findUnique({
      where: { id: adminId },
      select: { fullName: true },
    });
    const actorName = actor?.fullName ?? 'Admin';

    const sysEvents = [];
    if (group.executionMode === 'INDIVIDUAL') {
      const batchSys = await createTaskSystemMessageInTx(tx, {
        assignmentGroupId: groupId,
        dedupKey: `sys:BATCH_CANCELLED:${groupId}`,
        content: cleanReason
          ? `${actorName} cancelled this assignment batch (${cleanReason}).`
          : `${actorName} cancelled this assignment batch.`,
        metadata: {
          eventType: 'TASK_CANCELLED',
          taskId: group.tasks[0]?.id ?? groupId,
          actorId: adminId,
          actorName,
          actorRole: 'ADMIN',
        },
      });
      if (batchSys) sysEvents.push(batchSys);
    } else if (cancellableTaskIds[0]) {
      const taskSys = await createTaskSystemMessageInTx(tx, {
        taskId: cancellableTaskIds[0],
        dedupKey: `sys:TASK_CANCELLED:${cancellableTaskIds[0]}`,
        content: cleanReason
          ? `${actorName} cancelled this task (${cleanReason}).`
          : `${actorName} cancelled this task.`,
        metadata: {
          eventType: 'TASK_CANCELLED',
          taskId: cancellableTaskIds[0],
          actorId: adminId,
          actorName,
          actorRole: 'ADMIN',
        },
      });
      if (taskSys) sysEvents.push(taskSys);
    }

    return { sysEvents, cancelledCount: cancellableTaskIds.length };
  });

  await publishPersistedTaskSystemMessages(result.sysEvents);
  return getAdminAssignmentGroupDetails(groupId, adminId);
}

export async function removeAssignmentGroupParticipant(
  groupId: string,
  employeeId: string,
  adminId: string,
) {
  const now = new Date();

  const txOut = await prisma.$transaction(async tx => {
    const group = await tx.taskAssignmentGroup.findUnique({
      where: { id: groupId },
      select: {
        id: true,
        title: true,
        executionMode: true,
        sourceTeamId: true,
        taskLeadId: true,
      },
    });
    if (!group) {
      throw new AppError(404, 'NOT_FOUND', 'Assignment batch not found');
    }

    const snap = await tx.teamMembershipSnapshot.findUnique({
      where: {
        assignmentGroupId_employeeId: { assignmentGroupId: groupId, employeeId },
      },
      include: { employee: { select: { fullName: true } } },
    });

    if (!snap || !snap.isActiveParticipant) {
      throw new AppError(
        404,
        'NOT_FOUND',
        'Employee is not an active participant in this assignment',
      );
    }

    await tx.teamMembershipSnapshot.update({
      where: { id: snap.id },
      data: {
        isActiveParticipant: false,
        removedFromTaskAt: now,
        removedFromTaskById: adminId,
      },
    });

    if (snap.taskId) {
      await tx.taskAssignment.updateMany({
        where: { taskId: snap.taskId, employeeId, isActive: true },
        data: { isActive: false },
      });

      if (group.executionMode === 'INDIVIDUAL') {
        await tx.task.updateMany({
          where: {
            id: snap.taskId,
            status: { notIn: ['APPROVED', 'CANCELLED'] },
          },
          data: {
            status: 'CANCELLED',
            cancelledAt: now,
            cancellationReason: 'Removed from assignment batch by Admin',
          },
        });
      }
    }

    await tx.taskActivity.create({
      data: {
        taskId: snap.taskId,
        assignmentGroupId: groupId,
        teamId: group.sourceTeamId,
        targetUserId: employeeId,
        actorId: adminId,
        type: 'TASK_PARTICIPANT_REMOVED',
        summary: `removed ${snap.employee.fullName} from assignment "${group.title}"`,
        metadata: {
          assignmentGroupId: groupId,
          employeeId,
          snapshotId: snap.id,
        },
      },
    });

    let convIdToRevoke: string | null = null;
    if (group.executionMode === 'INDIVIDUAL') {
      convIdToRevoke = await syncBatchConversationParticipantsInTx(tx, groupId, {
        deactivateUserIds: [employeeId],
      });
    } else if (snap.taskId) {
      convIdToRevoke = await syncTaskConversationParticipantsInTx(tx, snap.taskId, {
        deactivateUserIds: [employeeId],
      });
    }

    return { convIdToRevoke };
  });

  if (txOut.convIdToRevoke) {
    publishRevokeConversationParticipants({
      conversationId: txOut.convIdToRevoke,
      userIds: [employeeId],
    });
  }

  return getAdminAssignmentGroupDetails(groupId, adminId);
}
