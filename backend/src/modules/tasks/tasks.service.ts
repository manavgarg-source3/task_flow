import { ActivityType, Prisma, TaskStatus } from '@prisma/client';
import { AppEnv } from '../../config/env';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import { computeIsOverdue } from '../../utils/taskLifecycle';
import { validateExternalUrl } from '../../utils/urlValidator';
import {
  enqueueAdminNotifications,
  enqueueNotification,
} from '../notifications/outbox.service';
import {
  PersistedTaskSystemEvent,
  createTaskSystemMessageInTx,
  publishPersistedTaskSystemMessages,
  syncBatchConversationParticipantsInTx,
  syncTaskConversationParticipantsInTx,
} from '../chat/chat.service';
import { publishRevokeConversationParticipants } from '../../realtime/chatEvents';

function formatSystemEventDate(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatPriorityLabel(priority: string): string {
  return priority.charAt(0).toUpperCase() + priority.slice(1).toLowerCase();
}
import {
  AdminListTasksQuery,
  CreateTaskInput,
  EditTaskInput,
  EmployeeListTasksQuery,
  ManageAssignmentsInput,
  ProgressUpdateInput,
  SubmitWorkInput,
} from './tasks.schema';

interface NormalizedLink {
  url: string;
  label: string | null;
  domain: string;
}

function validateLinks(
  links: Array<{ url: string; label?: string }>,
  env: AppEnv,
): NormalizedLink[] {
  return links.map((item, idx) => {
    const check = validateExternalUrl(item.url, env);
    if (!check.isValid || !check.normalizedUrl || !check.domain) {
      throw new AppError(400, 'VALIDATION_ERROR', check.error ?? 'Invalid URL', [
        { field: `links[${idx}].url`, issue: check.error ?? 'Invalid URL' },
      ]);
    }
    return {
      url: check.normalizedUrl,
      label: item.label?.trim() || null,
      domain: check.domain,
    };
  });
}

function buildTeamOverview(
  assignments?: Array<{ status: TaskStatus; isActive?: boolean }>,
) {
  if (!assignments) return undefined;
  const active = assignments.filter(a => a.isActive !== false);
  return {
    totalAssigned: active.length,
    notStarted: active.filter(a => a.status === 'NOT_STARTED').length,
    inProgress: active.filter(a => a.status === 'IN_PROGRESS').length,
    submitted: active.filter(a => a.status === 'SUBMITTED').length,
    rejected: active.filter(a => a.status === 'REJECTED').length,
    approved: active.filter(a => a.status === 'APPROVED').length,
  };
}

function formatTaskSummaryDto<
  T extends {
    status: TaskStatus;
    submissionDeadline: Date;
    assignments?: Array<{ status: TaskStatus; isActive?: boolean }>;
  },
>(task: T, now: Date = new Date()) {
  const teamOverview = buildTeamOverview(task.assignments);
  return {
    ...task,
    isOverdue: computeIsOverdue(task.status, task.submissionDeadline, now),
    ...(teamOverview ? { teamOverview } : {}),
  };
}

const TASK_DETAIL_INCLUDE = {
  assignee: {
    select: { id: true, fullName: true, email: true, jobTitle: true, isActive: true },
  },
  createdBy: {
    select: { id: true, fullName: true, email: true },
  },
  sourceTeam: {
    select: { id: true, name: true, status: true },
  },
  assignmentGroup: {
    select: {
      id: true,
      targetType: true,
      executionMode: true,
      sourceTeamId: true,
      sourceTeamName: true,
      statusSnapshotAt: true,
      cancelledAt: true,
      cancellationReason: true,
      taskLeadId: true,
      conversation: { select: { id: true } },
      _count: { select: { snapshots: true, tasks: true } },
    },
  },
  snapshots: {
    orderBy: [{ taskRole: 'asc' as const }, { capturedAt: 'asc' as const }],
    select: {
      id: true,
      employeeId: true,
      teamId: true,
      teamNameAtAssignment: true,
      membershipId: true,
      taskRole: true,
      wasTeamLeadAtAssignment: true,
      isActiveParticipant: true,
      removedFromTaskAt: true,
      capturedAt: true,
      employee: {
        select: { id: true, fullName: true, email: true, jobTitle: true, isActive: true },
      },
    },
  },
  assignments: {
    where: { isActive: true },
    orderBy: [{ assignmentRole: 'asc' as const }, { assignedAt: 'asc' as const }],
    include: {
      employee: {
        select: { id: true, fullName: true, email: true, jobTitle: true, isActive: true },
      },
    },
  },
  referenceLinks: {
    where: { kind: 'REFERENCE' as const },
    orderBy: { createdAt: 'asc' as const },
    select: { id: true, url: true, label: true, domain: true, createdAt: true },
  },
  submissions: {
    orderBy: { version: 'desc' as const },
    select: {
      id: true,
      version: true,
      completionDescription: true,
      progressRemarks: true,
      isLateSubmission: true,
      decision: true,
      adminFeedback: true,
      submittedAt: true,
      reviewedAt: true,
      submittedBy: { select: { id: true, fullName: true } },
      reviewedBy: { select: { id: true, fullName: true } },
      links: {
        where: { kind: 'SUBMISSION' as const },
        orderBy: { createdAt: 'asc' as const },
        select: { id: true, url: true, label: true, domain: true },
      },
    },
  },
  activities: {
    orderBy: { createdAt: 'desc' as const },
    select: {
      id: true,
      type: true,
      summary: true,
      metadata: true,
      createdAt: true,
      actor: { select: { id: true, fullName: true, role: true } },
    },
  },
};

export async function getAdminDashboard() {
  const now = new Date();
  const [
    totalEmployees,
    totalTasks,
    completed,
    inProgress,
    notStarted,
    awaitingApproval,
    overdue,
    recentActivities,
  ] = await Promise.all([
    prisma.user.count({ where: { role: 'EMPLOYEE', isActive: true } }),
    prisma.task.count({ where: { status: { not: 'CANCELLED' } } }),
    prisma.task.count({ where: { status: 'APPROVED' } }),
    prisma.task.count({ where: { status: 'IN_PROGRESS' } }),
    prisma.task.count({ where: { status: 'NOT_STARTED' } }),
    prisma.task.count({ where: { status: 'SUBMITTED' } }),
    prisma.task.count({
      where: {
        status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
        submissionDeadline: { lt: now },
      },
    }),
    prisma.taskActivity.findMany({
      take: 10,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        type: true,
        summary: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true, role: true } },
        task: { select: { id: true, title: true, status: true } },
      },
    }),
  ]);

  return {
    metrics: {
      totalEmployees,
      totalTasks,
      completed,
      inProgress,
      notStarted,
      awaitingApproval,
      overdue,
    },
    recentActivities,
  };
}

export async function listAdminActivity(query: {
  type: 'ALL' | 'SUBMISSIONS' | 'PROGRESS' | 'ASSIGNMENTS' | 'EMPLOYEES';
  page: number;
  limit: number;
}) {
  const typeMap: Record<string, ActivityType[] | undefined> = {
    ALL: undefined,
    SUBMISSIONS: [
      'WORK_SUBMITTED',
      'WORK_RESUBMITTED',
      'SUBMISSION_APPROVED',
      'SUBMISSION_REJECTED',
    ],
    PROGRESS: ['TASK_STARTED', 'PROGRESS_UPDATED'],
    ASSIGNMENTS: [
      'TASK_CREATED',
      'TASK_UPDATED',
      'DEADLINE_CHANGED',
      'TASK_REASSIGNED',
      'TASK_CANCELLED',
      'TEAM_TASK_BATCH_CREATED',
      'TEAM_TASK_BATCH_CANCELLED',
      'TASK_PARTICIPANT_REMOVED',
    ],
    EMPLOYEES: [
      'EMPLOYEE_CREATED',
      'EMPLOYEE_ACTIVATED',
      'EMPLOYEE_DEACTIVATED',
      'EMPLOYEE_PROFILE_UPDATED',
    ],
  };

  const types = typeMap[query.type];
  const where: Prisma.TaskActivityWhereInput = types
    ? { type: { in: types } }
    : {};

  const skip = (query.page - 1) * query.limit;
  const [total, items] = await Promise.all([
    prisma.taskActivity.count({ where }),
    prisma.taskActivity.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: query.limit,
      select: {
        id: true,
        type: true,
        summary: true,
        metadata: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true, role: true } },
        task: { select: { id: true, title: true, status: true } },
        targetUser: { select: { id: true, fullName: true, email: true } },
      },
    }),
  ]);

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function listAdminTasks(query: AdminListTasksQuery) {
  const now = new Date();
  const where: Prisma.TaskWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.priority ? { priority: query.priority } : {}),
    ...(query.assigneeId ? { assigneeId: query.assigneeId } : {}),
    ...(query.overdue === 'true'
      ? {
          status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
          submissionDeadline: { lt: now },
        }
      : query.overdue === 'false'
        ? {
            OR: [
              { status: { in: ['SUBMITTED', 'APPROVED', 'CANCELLED'] } },
              { submissionDeadline: { gte: now } },
            ],
          }
        : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: 'insensitive' } },
            { description: { contains: query.search, mode: 'insensitive' } },
            {
              assignee: {
                fullName: { contains: query.search, mode: 'insensitive' },
              },
            },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, items] = await Promise.all([
    prisma.task.count({ where }),
    prisma.task.findMany({
      where,
      orderBy: { [query.sortBy]: query.sortOrder },
      skip,
      take: query.limit,
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        startDate: true,
        submissionDeadline: true,
        assignedAt: true,
        revisionCount: true,
        progressPercent: true,
        executionMode: true,
        sourceTeamId: true,
        sourceTeamName: true,
        assignmentGroupId: true,
        assignee: { select: { id: true, fullName: true, jobTitle: true } },
        _count: { select: { referenceLinks: true, submissions: true } },
      },
    }),
  ]);

  return {
    items: items.map(({ _count, ...t }) => ({
      ...formatTaskSummaryDto(t, now),
      referenceLinksCount: _count.referenceLinks,
      submissionsCount: _count.submissions,
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function createAdminTask(
  input: CreateTaskInput,
  adminId: string,
  env: AppEnv,
) {
  const startDate = new Date(input.startDate);
  const submissionDeadline = new Date(input.submissionDeadline);
  if (submissionDeadline.getTime() < startDate.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Submission deadline must be on or after the start date',
      [{ field: 'submissionDeadline', issue: 'Must be >= startDate' }],
    );
  }

  const normalizedLinks = validateLinks(input.referenceLinks, env);

  if (input.clientRequestId) {
    const existingGroup = await prisma.taskAssignmentGroup.findUnique({
      where: { clientRequestId: input.clientRequestId },
      include: {
        tasks: { include: TASK_DETAIL_INCLUDE },
      },
    });
    if (existingGroup && existingGroup.tasks.length > 0) {
      return formatTaskSummaryDto(existingGroup.tasks[0]);
    }
    const existing = await prisma.task.findUnique({
      where: { clientRequestId: input.clientRequestId },
      include: TASK_DETAIL_INCLUDE,
    });
    if (existing) {
      return formatTaskSummaryDto(existing);
    }
  }

  const adminUser = await prisma.user.findUnique({
    where: { id: adminId },
    select: { organizationId: true, fullName: true },
  });
  const orgId = adminUser?.organizationId ?? '00000000-0000-0000-0000-000000000001';
  const actorName = adminUser?.fullName ?? 'Admin';

  const inferredTarget =
    input.targetType ??
    (input.teamId
      ? 'ENTIRE_TEAM'
      : input.assigneeIds && input.assigneeIds.length > 1
        ? 'MULTIPLE_EMPLOYEES'
        : 'INDIVIDUAL_EMPLOYEE');

  const resolvedExecutionMode =
    input.executionMode ??
    (inferredTarget === 'ENTIRE_TEAM' ? 'COLLABORATIVE' : 'SINGLE');

  let sourceTeam: {
    id: string;
    name: string;
    status: 'ACTIVE' | 'INACTIVE';
    leadEmployeeId: string | null;
  } | null = null;

  let participantEntries: Array<{
    employeeId: string;
    fullName: string;
    membershipId: string | null;
    wasTeamLeadAtAssignment: boolean;
  }> = [];

  if (inferredTarget === 'ENTIRE_TEAM') {
    if (!input.teamId) {
      throw new AppError(400, 'VALIDATION_ERROR', 'teamId is required when assigning a team');
    }

    const team = await prisma.team.findFirst({
      where: { id: input.teamId, organizationId: orgId },
      select: {
        id: true,
        name: true,
        status: true,
        leadEmployeeId: true,
        memberships: {
          where: {
            isActive: true,
            employee: { isActive: true, role: 'EMPLOYEE' },
          },
          orderBy: [{ isPrimary: 'desc' }, { joinedAt: 'asc' }],
          select: {
            id: true,
            employeeId: true,
            employee: { select: { id: true, fullName: true } },
          },
        },
      },
    });

    if (!team) {
      throw new AppError(404, 'NOT_FOUND', 'Selected team not found');
    }
    if (team.status !== 'ACTIVE') {
      throw new AppError(
        409,
        'TEAM_INACTIVE',
        'Inactive teams cannot be assigned new tasks',
      );
    }
    if (team.memberships.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Selected team has no eligible active employees to assign',
      );
    }

    sourceTeam = {
      id: team.id,
      name: team.name,
      status: team.status,
      leadEmployeeId: team.leadEmployeeId,
    };

    participantEntries = team.memberships.map(m => ({
      employeeId: m.employeeId,
      fullName: m.employee.fullName,
      membershipId: m.id,
      wasTeamLeadAtAssignment: team.leadEmployeeId === m.employeeId,
    }));
  } else {
    const requestedIds = Array.from(
      new Set(
        input.assigneeIds && input.assigneeIds.length > 0
          ? input.assigneeIds
          : input.assigneeId
            ? [input.assigneeId]
            : [],
      ),
    );
    if (requestedIds.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'At least one assignee is required');
    }

    const assignees = await prisma.user.findMany({
      where: { id: { in: requestedIds }, role: 'EMPLOYEE', isActive: true },
      select: { id: true, fullName: true },
    });
    if (assignees.length !== requestedIds.length) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'All assignees must be active employee accounts',
        [{ field: 'assigneeIds', issue: 'Invalid or deactivated employee' }],
      );
    }

    const nameMap = new Map(assignees.map(a => [a.id, a.fullName]));
    participantEntries = requestedIds.map(id => ({
      employeeId: id,
      fullName: nameMap.get(id) ?? 'Employee',
      membershipId: null,
      wasTeamLeadAtAssignment: false,
    }));
  }

  const participantIdSet = new Set(participantEntries.map(p => p.employeeId));
  let resolvedTaskLeadId = input.taskLeadId ?? input.teamLeadId ?? null;

  if (resolvedTaskLeadId && !participantIdSet.has(resolvedTaskLeadId)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Task Lead must belong to the assigned participant snapshot',
      [{ field: 'taskLeadId', issue: 'Must be an eligible participant' }],
    );
  }

  if (
    resolvedExecutionMode === 'COLLABORATIVE' &&
    !resolvedTaskLeadId &&
    inferredTarget === 'ENTIRE_TEAM'
  ) {
    if (sourceTeam?.leadEmployeeId && participantIdSet.has(sourceTeam.leadEmployeeId)) {
      resolvedTaskLeadId = sourceTeam.leadEmployeeId;
    } else {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Select one Task Lead from the eligible team participants for Collaborative mode',
        [{ field: 'taskLeadId', issue: 'Task Lead is required' }],
      );
    }
  }

  const isGroupTracked =
    inferredTarget === 'ENTIRE_TEAM' ||
    resolvedExecutionMode === 'COLLABORATIVE' ||
    resolvedExecutionMode === 'INDIVIDUAL';

  const now = new Date();

  // ---------------- Mode B: Individual Tasks (one independent Task per snapshot member + shared batch discussion) ----------------
  if (resolvedExecutionMode === 'INDIVIDUAL') {
    const createdBatch = await prisma.$transaction(async tx => {
      const group = await tx.taskAssignmentGroup.create({
        data: {
          organizationId: orgId,
          targetType: inferredTarget,
          executionMode: 'INDIVIDUAL',
          sourceTeamId: sourceTeam?.id ?? null,
          sourceTeamName: sourceTeam?.name ?? null,
          title: input.title,
          description: input.description,
          priority: input.priority,
          startDate,
          submissionDeadline,
          taskLeadId: null,
          createdById: adminId,
          statusSnapshotAt: now,
          clientRequestId: input.clientRequestId ?? null,
        },
      });

      const createdTasks = [];
      for (const participant of participantEntries) {
        const indTask = await tx.task.create({
          data: {
            title: input.title,
            description: input.description,
            instructions: input.instructions ?? null,
            priority: input.priority,
            status: 'NOT_STARTED',
            startDate,
            submissionDeadline,
            assigneeId: participant.employeeId,
            createdById: adminId,
            assignmentGroupId: group.id,
            executionMode: 'INDIVIDUAL',
            sourceTeamId: sourceTeam?.id ?? null,
            sourceTeamName: sourceTeam?.name ?? null,
            assignments: {
              create: {
                employeeId: participant.employeeId,
                assignmentRole: 'MEMBER',
                status: 'NOT_STARTED',
                progressPercent: 0,
              },
            },
            ...(normalizedLinks.length > 0
              ? {
                  referenceLinks: {
                    create: normalizedLinks.map(l => ({
                      kind: 'REFERENCE',
                      url: l.url,
                      label: l.label,
                      domain: l.domain,
                    })),
                  },
                }
              : {}),
          },
        });

        await tx.teamMembershipSnapshot.create({
          data: {
            organizationId: orgId,
            assignmentGroupId: group.id,
            teamId: sourceTeam?.id ?? null,
            teamNameAtAssignment: sourceTeam?.name ?? null,
            membershipId: participant.membershipId,
            employeeId: participant.employeeId,
            taskId: indTask.id,
            taskRole: 'MEMBER',
            wasTeamLeadAtAssignment: participant.wasTeamLeadAtAssignment,
            isActiveParticipant: true,
            createdById: adminId,
            capturedAt: now,
          },
        });

        await tx.taskActivity.create({
          data: {
            taskId: indTask.id,
            teamId: sourceTeam?.id ?? null,
            assignmentGroupId: group.id,
            targetUserId: participant.employeeId,
            actorId: adminId,
            type: 'TASK_CREATED',
            summary: sourceTeam
              ? `assigned individual task from team "${sourceTeam.name}" to ${participant.fullName}`
              : `assigned individual task to ${participant.fullName}`,
            metadata: {
              assignmentGroupId: group.id,
              executionMode: 'INDIVIDUAL',
              sourceTeamId: sourceTeam?.id ?? null,
              sourceTeamName: sourceTeam?.name ?? null,
              employeeId: participant.employeeId,
            },
          },
        });

        await enqueueNotification(tx, {
          userId: participant.employeeId,
          taskId: indTask.id,
          teamId: sourceTeam?.id ?? undefined,
          assignmentGroupId: group.id,
          type: 'INDIVIDUAL_TASK_ASSIGNED',
          title: `New Individual Task: ${indTask.title}`,
          body: sourceTeam
            ? `Assigned individually via "${sourceTeam.name}" (due ${submissionDeadline.toISOString().slice(0, 10)}).`
            : `You have an individual task assignment "${indTask.title}".`,
          dedupKey: `ind-task-assigned:${group.id}:${participant.employeeId}`,
          taskTitle: indTask.title,
          targetScreen: 'TaskDetails',
          sendEmail: true,
        });

        createdTasks.push(indTask);
      }

      await tx.taskActivity.create({
        data: {
          teamId: sourceTeam?.id ?? null,
          assignmentGroupId: group.id,
          actorId: adminId,
          type: 'TEAM_TASK_BATCH_CREATED',
          summary: sourceTeam
            ? `assigned "${input.title}" individually to ${participantEntries.length} snapshot members of ${sourceTeam.name}`
            : `created individual task batch "${input.title}" for ${participantEntries.length} employees`,
          metadata: {
            assignmentGroupId: group.id,
            executionMode: 'INDIVIDUAL',
            sourceTeamId: sourceTeam?.id ?? null,
            sourceTeamName: sourceTeam?.name ?? null,
            snapshotCount: participantEntries.length,
          },
        },
      });

      const sysEvent = await createTaskSystemMessageInTx(tx, {
        assignmentGroupId: group.id,
        dedupKey: `sys:BATCH_CREATED:${group.id}`,
        content: sourceTeam
          ? `${actorName} assigned "${input.title}" in Individual mode to ${participantEntries.length} members of ${sourceTeam.name}.`
          : `${actorName} assigned "${input.title}" in Individual mode to ${participantEntries.map(p => p.fullName).join(', ')}.`,
        metadata: {
          eventType: 'TASK_ASSIGNED',
          taskId: createdTasks[0]?.id ?? group.id,
          actorId: adminId,
          actorName,
          actorRole: 'ADMIN',
          newValue: participantEntries.map(p => p.fullName).join(', '),
        },
      });

      const primaryTaskDetail = await tx.task.findUniqueOrThrow({
        where: { id: createdTasks[0].id },
        include: TASK_DETAIL_INCLUDE,
      });

      return {
        primaryTaskDetail,
        assignmentGroup: group,
        createdTaskIds: createdTasks.map(t => t.id),
        sysEvent,
      };
    });

    await publishPersistedTaskSystemMessages([createdBatch.sysEvent]);

    return {
      ...formatTaskSummaryDto(createdBatch.primaryTaskDetail),
      assignmentGroup: createdBatch.assignmentGroup,
      createdTaskIds: createdBatch.createdTaskIds,
      tasksCreatedCount: createdBatch.createdTaskIds.length,
    };
  }

  // ---------------- Mode A (Collaborative) or Legacy Single/Multi ----------------
  const primaryAssigneeId = resolvedTaskLeadId ?? participantEntries[0].employeeId;
  const primaryParticipant =
    participantEntries.find(p => p.employeeId === primaryAssigneeId) ??
    participantEntries[0];

  const created = await prisma.$transaction(async tx => {
    let groupId: string | null = null;
    if (isGroupTracked) {
      const group = await tx.taskAssignmentGroup.create({
        data: {
          organizationId: orgId,
          targetType: inferredTarget,
          executionMode: resolvedExecutionMode,
          sourceTeamId: sourceTeam?.id ?? null,
          sourceTeamName: sourceTeam?.name ?? null,
          title: input.title,
          description: input.description,
          priority: input.priority,
          startDate,
          submissionDeadline,
          taskLeadId: resolvedTaskLeadId,
          createdById: adminId,
          statusSnapshotAt: now,
          clientRequestId: input.clientRequestId ?? null,
        },
      });
      groupId = group.id;
    }

    const task = await tx.task.create({
      data: {
        title: input.title,
        description: input.description,
        instructions: input.instructions ?? null,
        priority: input.priority,
        status: 'NOT_STARTED',
        startDate,
        submissionDeadline,
        assigneeId: primaryParticipant.employeeId,
        createdById: adminId,
        assignmentGroupId: groupId,
        executionMode: resolvedExecutionMode,
        sourceTeamId: sourceTeam?.id ?? null,
        sourceTeamName: sourceTeam?.name ?? null,
        clientRequestId: !isGroupTracked ? (input.clientRequestId ?? null) : null,
        assignments: {
          create: participantEntries.map(p => ({
            employeeId: p.employeeId,
            assignmentRole: resolvedTaskLeadId === p.employeeId ? 'LEAD' : 'MEMBER',
            status: 'NOT_STARTED',
            progressPercent: 0,
          })),
        },
        ...(normalizedLinks.length > 0
          ? {
              referenceLinks: {
                create: normalizedLinks.map(l => ({
                  kind: 'REFERENCE',
                  url: l.url,
                  label: l.label,
                  domain: l.domain,
                })),
              },
            }
          : {}),
      },
    });

    if (groupId) {
      for (const participant of participantEntries) {
        await tx.teamMembershipSnapshot.create({
          data: {
            organizationId: orgId,
            assignmentGroupId: groupId,
            teamId: sourceTeam?.id ?? null,
            teamNameAtAssignment: sourceTeam?.name ?? null,
            membershipId: participant.membershipId,
            employeeId: participant.employeeId,
            taskId: task.id,
            taskRole:
              resolvedTaskLeadId === participant.employeeId ? 'LEAD' : 'MEMBER',
            wasTeamLeadAtAssignment: participant.wasTeamLeadAtAssignment,
            isActiveParticipant: true,
            createdById: adminId,
            capturedAt: now,
          },
        });
      }
    }

    await tx.taskActivity.create({
      data: {
        taskId: task.id,
        teamId: sourceTeam?.id ?? null,
        assignmentGroupId: groupId,
        actorId: adminId,
        type: 'TASK_CREATED',
        summary: sourceTeam
          ? `assigned collaborative task "${task.title}" to team "${sourceTeam.name}" (${participantEntries.length} members)`
          : participantEntries.length > 1
            ? `assigned task to ${participantEntries.length} employees`
            : `assigned task to ${primaryParticipant.fullName}`,
        metadata: {
          assigneeIds: participantEntries.map(p => p.employeeId),
          teamLeadId: resolvedTaskLeadId,
          taskLeadId: resolvedTaskLeadId,
          executionMode: resolvedExecutionMode,
          sourceTeamId: sourceTeam?.id ?? null,
          sourceTeamName: sourceTeam?.name ?? null,
          assignmentGroupId: groupId,
          priority: input.priority,
          submissionDeadline: submissionDeadline.toISOString(),
        },
      },
    });

    const leadUser = resolvedTaskLeadId
      ? participantEntries.find(p => p.employeeId === resolvedTaskLeadId)
      : undefined;
    const memberNames = participantEntries
      .filter(p => p.employeeId !== resolvedTaskLeadId)
      .map(p => p.fullName);

    const notifType =
      resolvedExecutionMode === 'COLLABORATIVE'
        ? 'COLLABORATIVE_TASK_ASSIGNED'
        : 'TASK_ASSIGNED';

    for (const member of participantEntries) {
      await enqueueNotification(tx, {
        userId: member.employeeId,
        taskId: task.id,
        teamId: sourceTeam?.id ?? undefined,
        assignmentGroupId: groupId ?? undefined,
        type: notifType,
        title:
          resolvedExecutionMode === 'COLLABORATIVE'
            ? `New Team Task: ${task.title}`
            : `New Task Assigned: ${task.title}`,
        body: sourceTeam
          ? `Assigned via "${sourceTeam.name}" (${resolvedExecutionMode === 'COLLABORATIVE' ? 'Collaborative' : 'Shared'}) — due ${submissionDeadline.toISOString().slice(0, 10)}.`
          : `You have been assigned to "${task.title}" (due ${submissionDeadline.toISOString().slice(0, 10)}).`,
        dedupKey: `task-assigned:${task.id}:${member.employeeId}`,
        taskTitle: task.title,
        teamLeadName: leadUser?.fullName,
        teamMembers: memberNames,
        targetScreen: 'TaskDetails',
        sendEmail: true,
      });
    }

    const sysEvent = await createTaskSystemMessageInTx(tx, {
      taskId: task.id,
      dedupKey: `sys:TASK_ASSIGNED:${task.id}`,
      content: sourceTeam
        ? `${actorName} assigned this collaborative task to ${sourceTeam.name} (${participantEntries.length} members).`
        : participantEntries.length > 1
          ? `${actorName} assigned this task to ${participantEntries.map(a => a.fullName).join(', ')}.`
          : `${actorName} assigned this task to ${primaryParticipant.fullName}.`,
      metadata: {
        eventType: 'TASK_ASSIGNED',
        taskId: task.id,
        actorId: adminId,
        actorName,
        actorRole: 'ADMIN',
        newValue: participantEntries.map(a => a.fullName).join(', '),
        targetUserId: primaryParticipant.employeeId,
        targetUserName: primaryParticipant.fullName,
      },
    });

    const taskDetail = await tx.task.findUniqueOrThrow({
      where: { id: task.id },
      include: TASK_DETAIL_INCLUDE,
    });
    return { taskDetail, sysEvent };
  });

  await publishPersistedTaskSystemMessages([created.sysEvent]);

  return formatTaskSummaryDto(created.taskDetail);
}

export async function getAdminTaskDetails(taskId: string) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: TASK_DETAIL_INCLUDE,
  });
  if (!task) {
    throw new AppError(404, 'NOT_FOUND', 'Task not found');
  }
  return formatTaskSummaryDto(task);
}

export async function editAdminTask(
  taskId: string,
  input: EditTaskInput,
  adminId: string,
  env: AppEnv,
) {
  const normalizedLinks = input.referenceLinks
    ? validateLinks(input.referenceLinks, env)
    : undefined;

  const updated = await prisma.$transaction(async tx => {
    const existing = await tx.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        priority: true,
        status: true,
        startDate: true,
        submissionDeadline: true,
      },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found');
    }
    if (existing.status === 'APPROVED' || existing.status === 'CANCELLED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot edit a task with status ${existing.status}`,
      );
    }

    const nextStart = input.startDate
      ? new Date(input.startDate)
      : existing.startDate;
    const nextDeadline = input.submissionDeadline
      ? new Date(input.submissionDeadline)
      : existing.submissionDeadline;

    if (nextDeadline.getTime() < nextStart.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Submission deadline must be on or after the start date',
      );
    }

    const deadlineChanged =
      nextDeadline.getTime() !== existing.submissionDeadline.getTime();
    const priorityChanged =
      input.priority !== undefined && input.priority !== existing.priority;

    await tx.task.update({
      where: { id: taskId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.instructions !== undefined
          ? { instructions: input.instructions }
          : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.startDate !== undefined ? { startDate: nextStart } : {}),
        ...(input.submissionDeadline !== undefined
          ? { submissionDeadline: nextDeadline }
          : {}),
        ...(deadlineChanged
          ? { reminderSentAt: null, overdueAlertSentAt: null }
          : {}),
      },
    });

    if (normalizedLinks !== undefined) {
      await tx.taskLink.deleteMany({
        where: { taskId, kind: 'REFERENCE' },
      });
      if (normalizedLinks.length > 0) {
        await tx.taskLink.createMany({
          data: normalizedLinks.map(l => ({
            kind: 'REFERENCE',
            taskId,
            url: l.url,
            label: l.label,
            domain: l.domain,
          })),
        });
      }
    }

    const changedFields = Object.keys(input);
    const activity = await tx.taskActivity.create({
      data: {
        taskId,
        actorId: adminId,
        type: 'TASK_UPDATED',
        summary: 'updated task details',
        metadata: { changedFields },
      },
      select: { id: true },
    });

    const systemEvents: Array<PersistedTaskSystemEvent | null> = [];
    if (deadlineChanged || priorityChanged) {
      const actor = await tx.user.findUnique({
        where: { id: adminId },
        select: { fullName: true },
      });
      const actorName = actor?.fullName ?? 'Admin';

      if (deadlineChanged) {
        systemEvents.push(
          await createTaskSystemMessageInTx(tx, {
            taskId,
            dedupKey: `sys:DEADLINE_CHANGED:${taskId}:${activity.id}`,
            content: `Deadline updated from ${formatSystemEventDate(existing.submissionDeadline)} to ${formatSystemEventDate(nextDeadline)}.`,
            metadata: {
              eventType: 'DEADLINE_CHANGED',
              taskId,
              actorId: adminId,
              actorName,
              actorRole: 'ADMIN',
              previousValue: existing.submissionDeadline.toISOString(),
              newValue: nextDeadline.toISOString(),
            },
          }),
        );
      }

      if (priorityChanged && input.priority) {
        systemEvents.push(
          await createTaskSystemMessageInTx(tx, {
            taskId,
            dedupKey: `sys:PRIORITY_CHANGED:${taskId}:${activity.id}`,
            content: `Priority changed from ${formatPriorityLabel(existing.priority)} to ${formatPriorityLabel(input.priority)}.`,
            metadata: {
              eventType: 'PRIORITY_CHANGED',
              taskId,
              actorId: adminId,
              actorName,
              actorRole: 'ADMIN',
              previousValue: existing.priority,
              newValue: input.priority,
            },
          }),
        );
      }
    }

    const taskDetail = await tx.task.findUniqueOrThrow({
      where: { id: taskId },
      include: TASK_DETAIL_INCLUDE,
    });
    return { taskDetail, systemEvents };
  });

  await publishPersistedTaskSystemMessages(updated.systemEvents);

  return formatTaskSummaryDto(updated.taskDetail);
}

export async function changeAdminTaskDeadline(
  taskId: string,
  newDeadlineIso: string,
  adminId: string,
) {
  const newDeadline = new Date(newDeadlineIso);

  const updated = await prisma.$transaction(async tx => {
    const existing = await tx.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        title: true,
        assigneeId: true,
        status: true,
        startDate: true,
        submissionDeadline: true,
      },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found');
    }
    if (existing.status === 'APPROVED' || existing.status === 'CANCELLED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot change deadline on a ${existing.status} task`,
      );
    }
    if (newDeadline.getTime() < existing.startDate.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Submission deadline must be on or after the start date',
      );
    }

    const deadlineChanged =
      newDeadline.getTime() !== existing.submissionDeadline.getTime();

    await tx.task.update({
      where: { id: taskId },
      data: {
        submissionDeadline: newDeadline,
        reminderSentAt: null,
        overdueAlertSentAt: null,
      },
    });

    const activity = await tx.taskActivity.create({
      data: {
        taskId,
        actorId: adminId,
        type: 'DEADLINE_CHANGED',
        summary: 'updated submission deadline',
        metadata: {
          oldDeadline: existing.submissionDeadline.toISOString(),
          newDeadline: newDeadline.toISOString(),
        },
      },
      select: { id: true },
    });

    const activeAssignments = await tx.taskAssignment.findMany({
      where: { taskId, isActive: true },
      select: { employeeId: true },
    });
    const notifyIds =
      activeAssignments.length > 0
        ? activeAssignments.map(a => a.employeeId)
        : [existing.assigneeId];

    for (const empId of notifyIds) {
      await enqueueNotification(tx, {
        userId: empId,
        taskId,
        type: 'TASK_UPDATED',
        title: 'Task deadline updated',
        body: `The deadline for "${existing.title}" has been updated to ${newDeadline.toISOString().slice(0, 10)}.`,
        dedupKey: `deadline-changed:${taskId}:${newDeadline.toISOString()}:${empId}`,
        taskTitle: existing.title,
        targetScreen: 'TaskDetails',
        sendEmail: true,
      });
    }

    let sysEvent: PersistedTaskSystemEvent | null = null;
    if (deadlineChanged) {
      const actor = await tx.user.findUnique({
        where: { id: adminId },
        select: { fullName: true },
      });
      const actorName = actor?.fullName ?? 'Admin';
      sysEvent = await createTaskSystemMessageInTx(tx, {
        taskId,
        dedupKey: `sys:DEADLINE_CHANGED:${taskId}:${activity.id}`,
        content: `Deadline updated from ${formatSystemEventDate(existing.submissionDeadline)} to ${formatSystemEventDate(newDeadline)}.`,
        metadata: {
          eventType: 'DEADLINE_CHANGED',
          taskId,
          actorId: adminId,
          actorName,
          actorRole: 'ADMIN',
          previousValue: existing.submissionDeadline.toISOString(),
          newValue: newDeadline.toISOString(),
        },
      });
    }

    const taskDetail = await tx.task.findUniqueOrThrow({
      where: { id: taskId },
      include: TASK_DETAIL_INCLUDE,
    });
    return { taskDetail, sysEvent };
  });

  await publishPersistedTaskSystemMessages([updated.sysEvent]);

  return formatTaskSummaryDto(updated.taskDetail);
}

export async function reassignAdminTask(
  taskId: string,
  newAssigneeId: string,
  adminId: string,
) {
  const updated = await prisma.$transaction(async tx => {
    const existing = await tx.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        title: true,
        status: true,
        assigneeId: true,
        assignee: { select: { fullName: true } },
      },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found');
    }
    if (
      existing.status !== 'NOT_STARTED' &&
      existing.status !== 'IN_PROGRESS' &&
      existing.status !== 'REJECTED'
    ) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot reassign a task in status ${existing.status}`,
      );
    }

    const target = await tx.user.findFirst({
      where: { id: newAssigneeId, role: 'EMPLOYEE', isActive: true },
      select: { id: true, fullName: true },
    });
    if (!target) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Target assignee must be an active employee',
      );
    }

    const resetToNotStarted =
      existing.status === 'IN_PROGRESS' || existing.status === 'REJECTED';

    await tx.task.update({
      where: { id: taskId },
      data: {
        assigneeId: target.id,
        ...(resetToNotStarted ? { status: 'NOT_STARTED', startedAt: null } : {}),
      },
    });

    const activity = await tx.taskActivity.create({
      data: {
        taskId,
        actorId: adminId,
        type: 'TASK_REASSIGNED',
        summary: `reassigned task to ${target.fullName}`,
        metadata: {
          fromAssigneeId: existing.assigneeId,
          fromName: existing.assignee.fullName,
          toAssigneeId: target.id,
          toName: target.fullName,
          statusResetToNotStarted: resetToNotStarted,
        },
      },
      select: { id: true },
    });

    await enqueueNotification(tx, {
      userId: target.id,
      taskId,
      type: 'TASK_ASSIGNED',
      title: 'Task reassigned to you',
      body: `You have been assigned to "${existing.title}".`,
      dedupKey: `task-reassigned:${taskId}:${target.id}:${Date.now()}`,
      taskTitle: existing.title,
      targetScreen: 'TaskDetails',
      sendEmail: true,
    });

    let sysEvent: PersistedTaskSystemEvent | null = null;
    if (existing.assigneeId !== target.id) {
      const actor = await tx.user.findUnique({
        where: { id: adminId },
        select: { fullName: true },
      });
      sysEvent = await createTaskSystemMessageInTx(tx, {
        taskId,
        dedupKey: `sys:TASK_REASSIGNED:${taskId}:${activity.id}`,
        content: `Task reassigned from ${existing.assignee.fullName} to ${target.fullName}.`,
        metadata: {
          eventType: 'TASK_REASSIGNED',
          taskId,
          actorId: adminId,
          actorName: actor?.fullName ?? 'Admin',
          actorRole: 'ADMIN',
          previousValue: existing.assignee.fullName,
          newValue: target.fullName,
          targetUserId: target.id,
          targetUserName: target.fullName,
        },
        deactivateUserIds: [existing.assigneeId],
        reactivateUserIds: [target.id],
      });
    } else {
      await syncTaskConversationParticipantsInTx(tx, taskId, {
        reactivateUserIds: [target.id],
      });
    }

    const taskDetail = await tx.task.findUniqueOrThrow({
      where: { id: taskId },
      include: TASK_DETAIL_INCLUDE,
    });
    return { taskDetail, sysEvent };
  });

  await publishPersistedTaskSystemMessages([updated.sysEvent]);

  return formatTaskSummaryDto(updated.taskDetail);
}

export async function manageTaskAssignments(
  taskId: string,
  input: ManageAssignmentsInput,
  adminId: string,
) {
  const updated = await prisma.$transaction(async tx => {
    const task = await tx.task.findUnique({
      where: { id: taskId },
      select: { id: true, title: true, status: true, submissionDeadline: true },
    });
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found');
    }
    if (task.status === 'APPROVED' || task.status === 'CANCELLED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot modify assignments on a ${task.status} task`,
      );
    }

    if (input.removeEmployeeIds && input.removeEmployeeIds.length > 0) {
      const currentActive = await tx.taskAssignment.count({
        where: { taskId, isActive: true },
      });
      const removable = await tx.taskAssignment.findMany({
        where: {
          taskId,
          employeeId: { in: input.removeEmployeeIds },
          isActive: true,
        },
        include: { _count: { select: { submissions: true } } },
      });
      for (const rem of removable) {
        if (rem._count.submissions > 0) {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            'Cannot remove an employee who has already submitted work',
          );
        }
      }
      if (currentActive - removable.length < 1 && (!input.addEmployeeIds || input.addEmployeeIds.length === 0)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'A task must have at least one assigned employee');
      }
      if (removable.length > 0) {
        const removedEmpIds = removable.map(r => r.employeeId);
        await tx.taskAssignment.updateMany({
          where: { id: { in: removable.map(r => r.id) } },
          data: { isActive: false },
        });
        await tx.teamMembershipSnapshot.updateMany({
          where: {
            taskId,
            employeeId: { in: removedEmpIds },
            isActiveParticipant: true,
          },
          data: {
            isActiveParticipant: false,
            removedFromTaskAt: new Date(),
            removedFromTaskById: adminId,
          },
        });
        await tx.taskActivity.create({
          data: {
            taskId,
            actorId: adminId,
            type: 'TASK_PARTICIPANT_REMOVED',
            summary: `removed ${removedEmpIds.length} participant(s) from task`,
            metadata: { removedEmployeeIds: removedEmpIds },
          },
        });
      }
    }

    let addedUsers: Array<{ id: string; fullName: string }> = [];
    if (input.addEmployeeIds && input.addEmployeeIds.length > 0) {
      const uniqueAdds = Array.from(new Set(input.addEmployeeIds));
      const validUsers = await tx.user.findMany({
        where: { id: { in: uniqueAdds }, role: 'EMPLOYEE', isActive: true },
        select: { id: true, fullName: true },
      });
      if (validUsers.length !== uniqueAdds.length) {
        throw new AppError(400, 'VALIDATION_ERROR', 'All added employees must be active');
      }
      addedUsers = validUsers;
      for (const emp of validUsers) {
        await tx.taskAssignment.upsert({
          where: { taskId_employeeId: { taskId, employeeId: emp.id } },
          update: { isActive: true },
          create: {
            taskId,
            employeeId: emp.id,
            assignmentRole: 'MEMBER',
            status: 'NOT_STARTED',
            progressPercent: 0,
          },
        });
        await enqueueNotification(tx, {
          userId: emp.id,
          taskId,
          type: 'TASK_ASSIGNED',
          title: 'New task assigned',
          body: `You have been assigned to "${task.title}" (due ${task.submissionDeadline.toISOString().slice(0, 10)}).`,
          dedupKey: `task-assigned:${taskId}:${emp.id}:${Date.now()}`,
          taskTitle: task.title,
          targetScreen: 'TaskDetails',
          sendEmail: true,
        });
      }
    }

    if (input.teamLeadId !== undefined) {
      await tx.taskAssignment.updateMany({
        where: { taskId, assignmentRole: 'LEAD' },
        data: { assignmentRole: 'MEMBER' },
      });
      if (input.teamLeadId !== null) {
        const leadAssignment = await tx.taskAssignment.findUnique({
          where: { taskId_employeeId: { taskId, employeeId: input.teamLeadId } },
        });
        if (!leadAssignment || !leadAssignment.isActive) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Team lead must be assigned to this task');
        }
        await tx.taskAssignment.update({
          where: { id: leadAssignment.id },
          data: { assignmentRole: 'LEAD' },
        });
        await tx.task.update({
          where: { id: taskId },
          data: { assigneeId: input.teamLeadId },
        });
        await enqueueNotification(tx, {
          userId: input.teamLeadId,
          taskId,
          type: 'TASK_UPDATED',
          title: 'Assigned as Team Lead',
          body: `You have been designated as Team Lead for "${task.title}".`,
          dedupKey: `team-lead:${taskId}:${input.teamLeadId}:${Date.now()}`,
          taskTitle: task.title,
          targetScreen: 'TaskDetails',
          sendEmail: true,
        });
      }
    }

    const activity = await tx.taskActivity.create({
      data: {
        taskId,
        actorId: adminId,
        type: 'TASK_UPDATED',
        summary: 'updated task team assignments',
        metadata: {
          addEmployeeIds: input.addEmployeeIds ?? [],
          removeEmployeeIds: input.removeEmployeeIds ?? [],
          teamLeadId: input.teamLeadId ?? null,
        },
      },
      select: { id: true },
    });

    const removedIds = input.removeEmployeeIds ?? [];
    let sysEvent: PersistedTaskSystemEvent | null = null;
    let convIdForRevoke: string | null = null;

    if (addedUsers.length > 0) {
      const actor = await tx.user.findUnique({
        where: { id: adminId },
        select: { fullName: true },
      });
      const actorName = actor?.fullName ?? 'Admin';
      const addedNames = addedUsers.map(u => u.fullName).join(', ');
      sysEvent = await createTaskSystemMessageInTx(tx, {
        taskId,
        dedupKey: `sys:TASK_ASSIGNED:${taskId}:${activity.id}`,
        content: `${actorName} assigned this task to ${addedNames}.`,
        metadata: {
          eventType: 'TASK_ASSIGNED',
          taskId,
          actorId: adminId,
          actorName,
          actorRole: 'ADMIN',
          newValue: addedNames,
        },
        deactivateUserIds: removedIds,
        reactivateUserIds: input.addEmployeeIds ?? [],
      });
    } else {
      convIdForRevoke = await syncTaskConversationParticipantsInTx(tx, taskId, {
        deactivateUserIds: removedIds,
        reactivateUserIds: input.addEmployeeIds ?? [],
      });
    }

    const taskDetail = await tx.task.findUniqueOrThrow({
      where: { id: taskId },
      include: TASK_DETAIL_INCLUDE,
    });
    return {
      taskDetail,
      sysEvent,
      convIdForRevoke,
      removedIds,
    };
  });

  if (updated.sysEvent) {
    await publishPersistedTaskSystemMessages([updated.sysEvent]);
  } else if (updated.convIdForRevoke && updated.removedIds.length > 0) {
    publishRevokeConversationParticipants({
      conversationId: updated.convIdForRevoke,
      userIds: updated.removedIds,
    });
  }

  return formatTaskSummaryDto(updated.taskDetail);
}

export async function cancelAdminTask(
  taskId: string,
  reason: string | undefined,
  adminId: string,
) {
  const now = new Date();
  const updated = await prisma.$transaction(async tx => {
    const existing = await tx.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        title: true,
        assigneeId: true,
        status: true,
        assignments: {
          where: { isActive: true },
          select: { employeeId: true },
        },
      },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found');
    }
    if (existing.status === 'APPROVED' || existing.status === 'CANCELLED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot cancel a task with status ${existing.status}`,
      );
    }

    const res = await tx.task.updateMany({
      where: { id: taskId, status: existing.status },
      data: {
        status: 'CANCELLED',
        cancelledAt: now,
        cancellationReason: reason?.trim() || null,
      },
    });
    if (res.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Concurrent task update detected; please retry',
      );
    }

    await tx.taskActivity.create({
      data: {
        taskId,
        actorId: adminId,
        type: 'TASK_CANCELLED',
        summary: reason?.trim()
          ? `cancelled task (${reason.trim()})`
          : 'cancelled task',
        metadata: { previousStatus: existing.status, reason: reason?.trim() || null },
      },
    });

    const recipientIds = Array.from(
      new Set([
        existing.assigneeId,
        ...existing.assignments.map(a => a.employeeId),
      ]),
    );
    for (const recipientId of recipientIds) {
      await enqueueNotification(tx, {
        userId: recipientId,
        taskId,
        type: 'TASK_CANCELLED',
        title: 'Task cancelled',
        body: reason?.trim()
          ? `"${existing.title}" was cancelled: ${reason.trim()}`
          : `"${existing.title}" was cancelled.`,
        dedupKey: `task-cancelled:${taskId}:${recipientId}`,
        taskTitle: existing.title,
        targetScreen: 'TaskDetails',
        sendEmail: true,
      });
    }

    return tx.task.findUniqueOrThrow({
      where: { id: taskId },
      include: TASK_DETAIL_INCLUDE,
    });
  });

  return formatTaskSummaryDto(updated);
}

export async function listPendingSubmissions(page: number, limit: number) {
  const where: Prisma.TaskSubmissionWhereInput = { decision: 'PENDING' };
  const skip = (page - 1) * limit;

  const [total, items] = await Promise.all([
    prisma.taskSubmission.count({ where }),
    prisma.taskSubmission.findMany({
      where,
      orderBy: { submittedAt: 'desc' },
      skip,
      take: limit,
      select: {
        id: true,
        version: true,
        completionDescription: true,
        progressRemarks: true,
        isLateSubmission: true,
        decision: true,
        submittedAt: true,
        submittedBy: { select: { id: true, fullName: true } },
        task: {
          select: {
            id: true,
            title: true,
            priority: true,
            status: true,
            submissionDeadline: true,
          },
        },
        links: {
          where: { kind: 'SUBMISSION' },
          select: { id: true, url: true, label: true, domain: true },
        },
      },
    }),
  ]);

  return {
    items,
    meta: {
      page,
      limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function approveTaskSubmission(
  taskId: string,
  closingNote: string | undefined,
  adminId: string,
  target?: { assignmentId?: string; submissionId?: string },
) {
  const now = new Date();
  const txResult = await prisma.$transaction(async tx => {
    const task = await tx.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        title: true,
        assigneeId: true,
        status: true,
        executionMode: true,
        assignments: { where: { isActive: true }, select: { employeeId: true } },
      },
    });
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found');
    }
    if (task.status === 'CANCELLED') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Cannot approve a CANCELLED task');
    }

    const latestPending = await tx.taskSubmission.findFirst({
      where: {
        taskId,
        decision: 'PENDING',
        ...(target?.submissionId ? { id: target.submissionId } : {}),
        ...(target?.assignmentId ? { assignmentId: target.assignmentId } : {}),
      },
      orderBy: { version: 'desc' },
    });
    if (!latestPending) {
      throw new AppError(409, 'CONFLICT', 'No pending submission found');
    }

    const updatedSubmission = await tx.taskSubmission.update({
      where: { id: latestPending.id },
      data: {
        decision: 'APPROVED',
        adminFeedback: closingNote?.trim() || null,
        reviewedById: adminId,
        reviewedAt: now,
      },
    });

    if (task.executionMode === 'COLLABORATIVE') {
      await tx.taskAssignment.updateMany({
        where: { taskId, isActive: true },
        data: { status: 'APPROVED', approvedAt: now, progressPercent: 100 },
      });
    } else if (latestPending.assignmentId) {
      await tx.taskAssignment.update({
        where: { id: latestPending.assignmentId },
        data: { status: 'APPROVED', approvedAt: now, progressPercent: 100 },
      });
    } else {
      await tx.taskAssignment.updateMany({
        where: { taskId, employeeId: latestPending.submittedById },
        data: { status: 'APPROVED', approvedAt: now, progressPercent: 100 },
      });
    }

    const activeAssignments = await tx.taskAssignment.findMany({
      where: { taskId, isActive: true },
      select: { status: true },
    });
    const allApproved =
      activeAssignments.length === 0 ||
      activeAssignments.every(a => a.status === 'APPROVED');

    if (allApproved) {
      await tx.task.update({
        where: { id: taskId },
        data: { status: 'APPROVED', approvedAt: now },
      });
    }

    await tx.taskActivity.create({
      data: {
        taskId,
        actorId: adminId,
        targetUserId: latestPending.submittedById,
        type: 'SUBMISSION_APPROVED',
        summary: `approved v${latestPending.version}`,
        metadata: {
          submissionId: latestPending.id,
          version: latestPending.version,
          closingNote: closingNote?.trim() || null,
        },
      },
    });

    const approveRecipientIds =
      task.executionMode === 'COLLABORATIVE'
        ? Array.from(
            new Set([
              latestPending.submittedById,
              ...task.assignments.map(a => a.employeeId),
            ]),
          )
        : [latestPending.submittedById];

    for (const recipientId of approveRecipientIds) {
      await enqueueNotification(tx, {
        userId: recipientId,
        taskId,
        type: 'SUBMISSION_APPROVED',
        title: 'Submission approved',
        body: `Your submission v${latestPending.version} for "${task.title}" has been approved.`,
        dedupKey: `submission-approved:${latestPending.id}:${recipientId}`,
        taskTitle: task.title,
        targetScreen: 'TaskDetails',
        sendEmail: true,
      });
    }

    const actor = await tx.user.findUnique({
      where: { id: adminId },
      select: { fullName: true },
    });
    const actorName = actor?.fullName ?? 'Admin';
    const sysEvent = await createTaskSystemMessageInTx(tx, {
      taskId,
      dedupKey: `sys:TASK_APPROVED:${latestPending.id}`,
      content: `${actorName} approved this task.`,
      metadata: {
        eventType: 'TASK_APPROVED',
        taskId,
        actorId: adminId,
        actorName,
        actorRole: 'ADMIN',
        submissionId: latestPending.id,
        version: latestPending.version,
        targetUserId: latestPending.submittedById,
      },
    });

    return {
      result: {
        taskId,
        status: allApproved ? ('APPROVED' as const) : task.status,
        submission: updatedSubmission,
      },
      sysEvent,
    };
  });

  await publishPersistedTaskSystemMessages([txResult.sysEvent]);

  return txResult.result;
}

export async function rejectTaskSubmission(
  taskId: string,
  feedback: string,
  adminId: string,
  target?: { assignmentId?: string; submissionId?: string },
) {
  const now = new Date();
  const txResult = await prisma.$transaction(async tx => {
    const task = await tx.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        title: true,
        assigneeId: true,
        status: true,
        executionMode: true,
        assignments: { where: { isActive: true }, select: { employeeId: true } },
      },
    });
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found');
    }
    if (task.status === 'CANCELLED') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Cannot reject a CANCELLED task');
    }

    const latestPending = await tx.taskSubmission.findFirst({
      where: {
        taskId,
        decision: 'PENDING',
        ...(target?.submissionId ? { id: target.submissionId } : {}),
        ...(target?.assignmentId ? { assignmentId: target.assignmentId } : {}),
      },
      orderBy: { version: 'desc' },
    });
    if (!latestPending) {
      throw new AppError(409, 'CONFLICT', 'No pending submission found');
    }

    const updatedSubmission = await tx.taskSubmission.update({
      where: { id: latestPending.id },
      data: {
        decision: 'REJECTED',
        adminFeedback: feedback.trim(),
        reviewedById: adminId,
        reviewedAt: now,
      },
    });

    if (task.executionMode === 'COLLABORATIVE') {
      await tx.taskAssignment.updateMany({
        where: { taskId, isActive: true },
        data: { status: 'REJECTED', revisionCount: { increment: 1 } },
      });
    } else if (latestPending.assignmentId) {
      await tx.taskAssignment.update({
        where: { id: latestPending.assignmentId },
        data: { status: 'REJECTED', revisionCount: { increment: 1 } },
      });
    } else {
      await tx.taskAssignment.updateMany({
        where: { taskId, employeeId: latestPending.submittedById },
        data: { status: 'REJECTED', revisionCount: { increment: 1 } },
      });
    }

    await tx.task.update({
      where: { id: taskId },
      data: {
        status: 'REJECTED',
        revisionCount: { increment: 1 },
      },
    });

    await tx.taskActivity.create({
      data: {
        taskId,
        actorId: adminId,
        targetUserId: latestPending.submittedById,
        type: 'SUBMISSION_REJECTED',
        summary: `requested revisions on v${latestPending.version}`,
        metadata: {
          submissionId: latestPending.id,
          version: latestPending.version,
          feedback: feedback.trim(),
        },
      },
    });

    const rejectRecipientIds =
      task.executionMode === 'COLLABORATIVE'
        ? Array.from(
            new Set([
              latestPending.submittedById,
              ...task.assignments.map(a => a.employeeId),
            ]),
          )
        : [latestPending.submittedById];

    for (const recipientId of rejectRecipientIds) {
      await enqueueNotification(tx, {
        userId: recipientId,
        taskId,
        type: 'SUBMISSION_REJECTED',
        title: 'Revisions requested',
        body: `Revisions were requested on v${latestPending.version} for "${task.title}": ${feedback.trim()}`,
        dedupKey: `submission-rejected:${latestPending.id}:${recipientId}`,
        taskTitle: task.title,
        targetScreen: 'TaskDetails',
        sendEmail: true,
      });
    }

    const actor = await tx.user.findUnique({
      where: { id: adminId },
      select: { fullName: true },
    });
    const actorName = actor?.fullName ?? 'Admin';
    const sysEvent = await createTaskSystemMessageInTx(tx, {
      taskId,
      dedupKey: `sys:TASK_REJECTED:${latestPending.id}`,
      content: `${actorName} rejected this submission.`,
      metadata: {
        eventType: 'TASK_REJECTED',
        taskId,
        actorId: adminId,
        actorName,
        actorRole: 'ADMIN',
        submissionId: latestPending.id,
        version: latestPending.version,
        targetUserId: latestPending.submittedById,
      },
    });

    return {
      result: {
        taskId,
        status: 'REJECTED' as const,
        submission: updatedSubmission,
      },
      sysEvent,
    };
  });

  await publishPersistedTaskSystemMessages([txResult.sysEvent]);

  return txResult.result;
}

// ---------------- Employee Services ----------------

export async function getEmployeeDashboard(employeeId: string) {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setUTCHours(23, 59, 59, 999);

  const tasks = await prisma.task.findMany({
    where: { assigneeId: employeeId },
    orderBy: { submissionDeadline: 'asc' },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      priority: true,
      startDate: true,
      submissionDeadline: true,
      progressPercent: true,
      revisionCount: true,
      _count: { select: { referenceLinks: true } },
    },
  });

  const mapped = tasks.map(({ _count, ...t }) => ({
    ...formatTaskSummaryDto(t, now),
    referenceLinksCount: _count.referenceLinks,
  }));

  const active = mapped.filter(
    t =>
      t.status === 'NOT_STARTED' ||
      t.status === 'IN_PROGRESS' ||
      t.status === 'REJECTED',
  );

  return {
    metrics: {
      total: mapped.filter(t => t.status !== 'CANCELLED').length,
      completed: mapped.filter(t => t.status === 'APPROVED').length,
      inProgress: mapped.filter(t => t.status === 'IN_PROGRESS').length,
      notStarted: mapped.filter(t => t.status === 'NOT_STARTED').length,
      awaitingApproval: mapped.filter(t => t.status === 'SUBMITTED').length,
      overdue: mapped.filter(t => t.isOverdue).length,
      rejected: mapped.filter(t => t.status === 'REJECTED').length,
    },
    todayTasks: active.filter(
      t => t.submissionDeadline.getTime() <= endOfToday.getTime(),
    ),
    upcomingDeadlines: active.filter(
      t => t.submissionDeadline.getTime() > endOfToday.getTime(),
    ),
  };
}

export async function listEmployeeTasks(
  employeeId: string,
  query: EmployeeListTasksQuery,
) {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setUTCHours(23, 59, 59, 999);

  let filterClause: Prisma.TaskWhereInput = {};
  if (query.filter === 'today') {
    filterClause = {
      status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
      submissionDeadline: { lte: endOfToday },
    };
  } else if (query.filter === 'upcoming') {
    filterClause = {
      status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
      submissionDeadline: { gt: endOfToday },
    };
  } else if (query.filter === 'previous') {
    filterClause = {
      status: { in: ['SUBMITTED', 'APPROVED', 'CANCELLED'] },
    };
  } else if (query.filter === 'overdue') {
    filterClause = {
      status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'REJECTED'] },
      submissionDeadline: { lt: now },
    };
  }

  const where: Prisma.TaskWhereInput = {
    OR: [
      { assigneeId: employeeId },
      { assignments: { some: { employeeId, isActive: true } } },
    ],
    ...filterClause,
    ...(query.priority ? { priority: query.priority } : {}),
    ...(query.search
      ? {
          AND: [
            {
              OR: [
                { title: { contains: query.search, mode: 'insensitive' } },
                { description: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, items] = await Promise.all([
    prisma.task.count({ where }),
    prisma.task.findMany({
      where,
      orderBy: { submissionDeadline: 'asc' },
      skip,
      take: query.limit,
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        startDate: true,
        submissionDeadline: true,
        progressPercent: true,
        revisionCount: true,
        executionMode: true,
        sourceTeamId: true,
        sourceTeamName: true,
        assignmentGroupId: true,
        assignments: {
          where: { isActive: true },
          select: {
            id: true,
            employeeId: true,
            assignmentRole: true,
            status: true,
            progressPercent: true,
            isActive: true,
          },
        },
        _count: { select: { referenceLinks: true, submissions: true } },
      },
    }),
  ]);

  return {
    items: items.map(({ _count, ...t }) => {
      const myAssignment = t.assignments.find(a => a.employeeId === employeeId);
      const effectiveStatus =
        t.status === 'CANCELLED'
          ? 'CANCELLED'
          : t.executionMode === 'COLLABORATIVE'
            ? t.status
            : (myAssignment?.status ?? t.status);
      return {
        ...formatTaskSummaryDto({ ...t, status: effectiveStatus }, now),
        status: effectiveStatus,
        progressPercent: myAssignment?.progressPercent ?? t.progressPercent ?? 0,
        myAssignment: myAssignment ?? null,
        referenceLinksCount: _count.referenceLinks,
        submissionsCount: _count.submissions,
      };
    }),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export async function getEmployeeTaskDetails(taskId: string, employeeId: string) {
  // Enforce assignment ownership in the query itself to prevent IDOR
  const task = await prisma.task.findFirst({
    where: {
      id: taskId,
      OR: [
        { assigneeId: employeeId },
        { assignments: { some: { employeeId, isActive: true } } },
      ],
    },
    include: TASK_DETAIL_INCLUDE,
  });
  if (!task) {
    throw new AppError(404, 'NOT_FOUND', 'Task not found');
  }
  const myAssignment = task.assignments.find(a => a.employeeId === employeeId) ?? null;
  const effectiveStatus =
    task.status === 'CANCELLED'
      ? 'CANCELLED'
      : task.executionMode === 'COLLABORATIVE'
        ? task.status
        : (myAssignment?.status ?? task.status);

  // Collaborative mode shares one submission stream; Single multi-employee preserves strict confidentiality
  const visibleSubmissions =
    task.executionMode === 'COLLABORATIVE'
      ? task.submissions
      : task.submissions.filter(s => s.submittedBy.id === employeeId);

  return {
    ...formatTaskSummaryDto({ ...task, status: effectiveStatus }),
    status: effectiveStatus,
    progressPercent:
      task.executionMode === 'COLLABORATIVE'
        ? (task.progressPercent ?? myAssignment?.progressPercent ?? 0)
        : (myAssignment?.progressPercent ?? task.progressPercent ?? 0),
    myAssignment,
    submissions: visibleSubmissions,
  };
}

export async function startEmployeeTask(taskId: string, employeeId: string) {
  const now = new Date();
  return prisma.$transaction(async tx => {
    const assignment = await tx.taskAssignment.findFirst({
      where: { taskId, employeeId, isActive: true },
      include: { task: { select: { id: true, status: true, executionMode: true } } },
    });
    if (!assignment) {
      throw new AppError(404, 'NOT_FOUND', 'Task assignment not found');
    }
    if (assignment.task.status === 'CANCELLED') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Cannot start a CANCELLED task');
    }
    if (assignment.status !== 'NOT_STARTED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Task cannot be started from status ${assignment.status}`,
      );
    }

    const updated = await tx.taskAssignment.updateMany({
      where: { id: assignment.id, employeeId, status: 'NOT_STARTED', isActive: true },
      data: { status: 'IN_PROGRESS', startedAt: now },
    });
    if (updated.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Concurrent task update detected',
      );
    }

    if (assignment.task.executionMode === 'COLLABORATIVE') {
      await tx.taskAssignment.updateMany({
        where: { taskId, status: 'NOT_STARTED', isActive: true },
        data: { status: 'IN_PROGRESS', startedAt: now },
      });
    }

    if (assignment.task.status === 'NOT_STARTED') {
      await tx.task.updateMany({
        where: { id: taskId, status: 'NOT_STARTED' },
        data: { status: 'IN_PROGRESS', startedAt: now },
      });
    }

    await tx.taskActivity.create({
      data: {
        taskId,
        actorId: employeeId,
        type: 'TASK_STARTED',
        summary: 'started work on task',
        metadata: { assignmentId: assignment.id, startedAt: now.toISOString() },
      },
    });

    const refreshed = await tx.taskAssignment.findUniqueOrThrow({
      where: { id: assignment.id },
    });

    return {
      taskId,
      assignmentId: refreshed.id,
      status: 'IN_PROGRESS' as const,
      startedAt: now,
      assignment: refreshed,
    };
  });
}

export async function updateEmployeeProgress(
  taskId: string,
  employeeId: string,
  input: ProgressUpdateInput,
) {
  return prisma.$transaction(async tx => {
    const assignment = await tx.taskAssignment.findFirst({
      where: { taskId, employeeId, isActive: true },
      include: { task: { select: { id: true, status: true } } },
    });
    if (!assignment) {
      throw new AppError(404, 'NOT_FOUND', 'Task assignment not found');
    }
    if (assignment.task.status === 'CANCELLED') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Cannot update progress on a CANCELLED task');
    }
    if (assignment.status !== 'IN_PROGRESS' && assignment.status !== 'REJECTED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Progress updates are only allowed when IN_PROGRESS or REJECTED (current: ${assignment.status})`,
      );
    }

    if (input.progressPercent !== undefined) {
      await tx.taskAssignment.update({
        where: { id: assignment.id },
        data: { progressPercent: input.progressPercent },
      });
      await tx.task.update({
        where: { id: taskId },
        data: { progressPercent: input.progressPercent },
      });
    }

    const activity = await tx.taskActivity.create({
      data: {
        taskId,
        actorId: employeeId,
        type: 'PROGRESS_UPDATED',
        summary:
          input.progressPercent !== undefined
            ? `posted progress (${input.progressPercent}%): ${input.remark}`
            : `posted progress: ${input.remark}`,
        metadata: {
          remark: input.remark,
          progressPercent: input.progressPercent ?? null,
        },
      },
    });

    return {
      taskId,
      status: assignment.status,
      progressPercent: input.progressPercent ?? null,
      activityId: activity.id,
    };
  });
}

export async function submitEmployeeWork(
  taskId: string,
  employeeId: string,
  input: SubmitWorkInput,
  env: AppEnv,
) {
  const normalizedLinks = validateLinks(input.links, env);

  if (
    normalizedLinks.length === 0 &&
    input.completionDescription.trim().length < 10
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one valid URL or a completion description of at least 10 characters',
    );
  }

  if (input.clientRequestId) {
    const existingSub = await prisma.taskSubmission.findUnique({
      where: { clientRequestId: input.clientRequestId },
      include: {
        links: {
          where: { kind: 'SUBMISSION' },
          select: { id: true, url: true, label: true, domain: true },
        },
      },
    });
    if (existingSub && existingSub.submittedById === employeeId) {
      return {
        taskId: existingSub.taskId,
        status: 'SUBMITTED' as const,
        submission: existingSub,
      };
    }
  }

  const now = new Date();

  const txResult = await prisma.$transaction(async tx => {
    const assignment = await tx.taskAssignment.findFirst({
      where: { taskId, employeeId, isActive: true },
      include: {
        employee: { select: { fullName: true } },
        task: {
          select: {
            id: true,
            title: true,
            status: true,
            submissionDeadline: true,
            executionMode: true,
          },
        },
      },
    });
    if (!assignment) {
      throw new AppError(404, 'NOT_FOUND', 'Task assignment not found');
    }
    if (assignment.task.executionMode === 'COLLABORATIVE') {
      const leadExists = await tx.taskAssignment.findFirst({
        where: { taskId, isActive: true, assignmentRole: 'LEAD' },
        select: { employeeId: true },
      });
      if (leadExists && leadExists.employeeId !== employeeId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only the designated Task Lead can submit deliverables for a collaborative task',
        );
      }
    }
    if (assignment.task.status === 'CANCELLED') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Cannot submit work for a CANCELLED task');
    }
    if (assignment.status !== 'IN_PROGRESS' && assignment.status !== 'REJECTED') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot submit work from status ${assignment.status}`,
      );
    }

    const isResubmission = assignment.status === 'REJECTED';
    const agg = await tx.taskSubmission.aggregate({
      where: { taskId, submittedById: employeeId },
      _max: { version: true },
    });
    const nextVersion = (agg._max.version ?? 0) + 1;
    const isLateSubmission = now.getTime() > assignment.task.submissionDeadline.getTime();

    const updated = await tx.taskAssignment.updateMany({
      where: { id: assignment.id, employeeId, status: assignment.status, isActive: true },
      data: {
        status: 'SUBMITTED',
        lastSubmittedAt: now,
        progressPercent: 100,
      },
    });
    if (updated.count !== 1) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Concurrent task update detected; please retry',
      );
    }

    await tx.task.update({
      where: { id: taskId },
      data: {
        status: 'SUBMITTED',
        lastSubmittedAt: now,
        progressPercent: 100,
      },
    });

    if (assignment.task.executionMode === 'COLLABORATIVE') {
      await tx.taskAssignment.updateMany({
        where: { taskId, isActive: true },
        data: {
          status: 'SUBMITTED',
          lastSubmittedAt: now,
          progressPercent: 100,
        },
      });
    }

    const submission = await tx.taskSubmission.create({
      data: {
        taskId,
        assignmentId: assignment.id,
        submittedById: employeeId,
        version: nextVersion,
        completionDescription: input.completionDescription.trim(),
        progressRemarks: input.progressRemarks?.trim() || null,
        isLateSubmission,
        decision: 'PENDING',
        clientRequestId: input.clientRequestId ?? null,
        submittedAt: now,
        ...(normalizedLinks.length > 0
          ? {
              links: {
                create: normalizedLinks.map(l => ({
                  kind: 'SUBMISSION',
                  url: l.url,
                  label: l.label,
                  domain: l.domain,
                })),
              },
            }
          : {}),
      },
      include: {
        links: {
          where: { kind: 'SUBMISSION' },
          select: { id: true, url: true, label: true, domain: true },
        },
      },
    });

    await tx.taskActivity.create({
      data: {
        taskId,
        actorId: employeeId,
        type: isResubmission ? 'WORK_RESUBMITTED' : 'WORK_SUBMITTED',
        summary: `${isResubmission ? 'resubmitted' : 'submitted'} v${nextVersion} for review`,
        metadata: {
          submissionId: submission.id,
          version: nextVersion,
          linkCount: normalizedLinks.length,
          isLateSubmission,
        },
      },
    });

    await enqueueAdminNotifications(tx, {
      taskId,
      type: isResubmission ? 'WORK_RESUBMITTED' : 'WORK_SUBMITTED',
      title: isResubmission ? 'Work resubmitted' : 'Work submitted for review',
      body: `Submission v${nextVersion} for "${assignment.task.title}" is ready for review.`,
      dedupKey: `work-submitted:${submission.id}`,
      taskTitle: assignment.task.title,
      targetScreen: 'SubmissionReview',
      sendEmail: false,
    });

    const sysEvent = await createTaskSystemMessageInTx(tx, {
      taskId,
      dedupKey: `sys:TASK_SUBMITTED:${submission.id}`,
      content: `${assignment.employee.fullName} submitted this task for review.`,
      metadata: {
        eventType: 'TASK_SUBMITTED',
        taskId,
        actorId: employeeId,
        actorName: assignment.employee.fullName,
        actorRole: 'EMPLOYEE',
        submissionId: submission.id,
        version: nextVersion,
      },
    });

    return {
      result: {
        taskId,
        status: 'SUBMITTED' as const,
        submission,
      },
      sysEvent,
    };
  });

  await publishPersistedTaskSystemMessages([txResult.sysEvent]);

  return txResult.result;
}

export async function listEmployeeSubmissions(
  employeeId: string,
  query: { decision?: 'PENDING' | 'APPROVED' | 'REJECTED'; page: number; limit: number },
) {
  const where: Prisma.TaskSubmissionWhereInput = {
    submittedById: employeeId,
    ...(query.decision ? { decision: query.decision } : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, items] = await Promise.all([
    prisma.taskSubmission.count({ where }),
    prisma.taskSubmission.findMany({
      where,
      orderBy: { submittedAt: 'desc' },
      skip,
      take: query.limit,
      select: {
        id: true,
        version: true,
        completionDescription: true,
        progressRemarks: true,
        isLateSubmission: true,
        decision: true,
        adminFeedback: true,
        submittedAt: true,
        reviewedAt: true,
        task: { select: { id: true, title: true, status: true } },
        links: {
          where: { kind: 'SUBMISSION' },
          select: { id: true, url: true, label: true, domain: true },
        },
      },
    }),
  ]);

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}
