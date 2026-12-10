import { Prisma, TaskStatus } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { hashPassword, validatePasswordPolicy } from '../../utils/password';
import { computeIsOverdue } from '../../utils/taskLifecycle';
import { createEmployeeInvitationOutbox } from '../notifications/notifications.service';
import { disconnectUserRealtimeSessions } from '../../realtime/availabilityEvents';
import { publishTeamRealtimeEvent } from '../../realtime/teamEvents';
import { getBreakTypeLabel, goEmployeeOffline } from '../availability/availability.service';
import { addMembersToTeamInTx, setPrimaryTeamInTx } from '../teams/teams.service';
import {
  CreateEmployeeInput,
  ListEmployeesQuery,
  UpdateEmployeeInput,
} from './employees.schema';

export const employeeAuditRepo = {
  create(
    tx: Prisma.TransactionClient,
    data: Prisma.TaskActivityUncheckedCreateInput,
  ) {
    return tx.taskActivity.create({ data });
  },
};

const SAFE_EMPLOYEE_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  jobTitle: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function listEmployees(query: ListEmployeesQuery) {
  const where: Prisma.UserWhereInput = {
    role: 'EMPLOYEE',
    ...(query.status === 'active'
      ? { isActive: true }
      : query.status === 'deactivated'
        ? { isActive: false }
        : {}),
    ...(query.search
      ? {
          OR: [
            { fullName: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
            { jobTitle: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, items] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: {
        ...SAFE_EMPLOYEE_SELECT,
        _count: {
          select: {
            assignedTasks: true,
            teamMemberships: { where: { isActive: true } },
          },
        },
        teamMemberships: {
          where: { isActive: true },
          orderBy: [{ isPrimary: 'desc' }, { joinedAt: 'asc' }],
          select: {
            isPrimary: true,
            team: {
              select: {
                id: true,
                name: true,
                leadEmployeeId: true,
              },
            },
          },
        },
        availability: {
          include: {
            activeBreak: true,
            activePresenceSession: true,
          },
        },
      },
      orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
      skip,
      take: query.limit,
    }),
  ]);

  return {
    items: items.map(({ _count, teamMemberships, availability, ...emp }) => {
      const primary = teamMemberships.find(m => m.isPrimary)?.team ?? null;
      const activeSession =
        availability?.activePresenceSession &&
        availability.activePresenceSession.status !== 'ENDED'
          ? availability.activePresenceSession
          : null;
      const activeBreak =
        availability?.status === 'ON_BREAK' &&
        availability.activeBreak?.status === 'ACTIVE'
          ? {
              id: availability.activeBreak.id,
              breakType: availability.activeBreak.breakType,
              breakTypeLabel: getBreakTypeLabel(availability.activeBreak.breakType),
              startedAt: availability.activeBreak.startedAt.toISOString(),
              expectedReturnAt: availability.activeBreak.expectedReturnAt
                ? availability.activeBreak.expectedReturnAt.toISOString()
                : null,
            }
          : null;

      return {
        ...emp,
        assignedTasksCount: _count.assignedTasks,
        teamsCount: _count.teamMemberships,
        primaryTeam: primary ? { id: primary.id, name: primary.name } : null,
        teams: teamMemberships.map(m => ({
          id: m.team.id,
          name: m.team.name,
          isPrimary: m.isPrimary,
          isTeamLead: m.team.leadEmployeeId === emp.id,
        })),
        isTeamLead: teamMemberships.some(
          m => m.team.leadEmployeeId === emp.id,
        ),
        availability: {
          workStatus: availability?.status ?? 'UNCONFIRMED',
          connectionStatus: availability?.connectionStatus ?? 'OFFLINE',
          lastSeenAt: availability?.lastSeenAt
            ? availability.lastSeenAt.toISOString()
            : null,
          statusUpdatedAt: availability?.statusUpdatedAt
            ? availability.statusUpdatedAt.toISOString()
            : emp.createdAt.toISOString(),
          sessionStartedAt: activeSession
            ? activeSession.startedAt.toISOString()
            : null,
          lastHeartbeatAt: activeSession
            ? activeSession.lastHeartbeatAt.toISOString()
            : null,
          activeBreak,
        },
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

export async function createEmployee(
  input: CreateEmployeeInput,
  adminId: string,
) {
  const email = input.email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    throw new AppError(409, 'DUPLICATE_EMAIL', 'An account with this email already exists');
  }

  const policy = validatePasswordPolicy(input.initialPassword);
  if (!policy.valid) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Initial password does not meet policy requirements',
      policy.issues.map(issue => ({ field: 'initialPassword', issue })),
    );
  }

  const passwordHash = await hashPassword(input.initialPassword);

  const uniqueTeamIds = Array.from(new Set(input.teamIds ?? []));
  if (input.primaryTeamId && !uniqueTeamIds.includes(input.primaryTeamId)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Primary team must be included among selected teams',
    );
  }

  const creatingAdmin = await prisma.user.findUnique({
    where: { id: adminId },
    select: { organizationId: true },
  });
  const orgId =
    creatingAdmin?.organizationId ?? '00000000-0000-0000-0000-000000000001';

  const employee = await prisma.$transaction(async tx => {
    let selectedTeams: Array<{
      id: string;
      name: string;
      status: 'ACTIVE' | 'INACTIVE';
    }> = [];
    if (uniqueTeamIds.length > 0) {
      selectedTeams = await tx.team.findMany({
        where: {
          id: { in: uniqueTeamIds },
          organizationId: orgId,
        },
        select: { id: true, name: true, status: true },
      });
      if (selectedTeams.length !== uniqueTeamIds.length) {
        throw new AppError(
          404,
          'NOT_FOUND',
          'One or more selected teams could not be found',
        );
      }
      const inactiveTeam = selectedTeams.find(t => t.status !== 'ACTIVE');
      if (inactiveTeam) {
        throw new AppError(
          409,
          'TEAM_INACTIVE',
          `Cannot assign new employee to inactive team "${inactiveTeam.name}"`,
        );
      }
    }

    const created = await tx.user.create({
      data: {
        email,
        passwordHash,
        fullName: input.fullName.trim(),
        phone: input.phone?.trim() || null,
        jobTitle: input.jobTitle?.trim() || null,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: true,
        createdById: adminId,
        organizationId: orgId,
        notificationPref: {
          create: {
            pushEnabled: true,
            emailEnabled: true,
            deadlineReminders: true,
          },
        },
        availability: {
          create: {
            status: 'UNCONFIRMED',
            connectionStatus: 'OFFLINE',
          },
        },
        availabilityEvents: {
          create: {
            eventType: 'AVAILABILITY_INITIALIZED',
            previousStatus: null,
            newStatus: 'UNCONFIRMED',
          },
        },
      },
      select: SAFE_EMPLOYEE_SELECT,
    });

    await employeeAuditRepo.create(tx, {
      actorId: adminId,
      targetUserId: created.id,
      type: 'EMPLOYEE_CREATED',
      summary: `created employee account for ${created.fullName}`,
      metadata: {
        employeeId: created.id,
        email: created.email,
        jobTitle: created.jobTitle,
        teamIds: uniqueTeamIds,
        primaryTeamId: input.primaryTeamId ?? null,
      },
    });

    await createEmployeeInvitationOutbox(tx, {
      userId: created.id,
      email: created.email,
      fullName: created.fullName,
      initialPassword: input.initialPassword,
    });

    for (const team of selectedTeams) {
      await addMembersToTeamInTx(tx, {
        teamId: team.id,
        teamName: team.name,
        teamStatus: team.status,
        organizationId: orgId,
        employeeIds: [created.id],
        actorId: adminId,
        notifyEmployees: true,
      });
    }

    if (input.primaryTeamId) {
      await setPrimaryTeamInTx(tx, {
        organizationId: orgId,
        employeeId: created.id,
        teamId: input.primaryTeamId,
        actorId: adminId,
      });
    }

    return created;
  });

  if (uniqueTeamIds.length > 0) {
    publishTeamRealtimeEvent('team:membership:updated', {
      organizationId: orgId,
      teamId: input.primaryTeamId ?? uniqueTeamIds[0],
      affectedEmployeeIds: [employee.id],
      action: 'EMPLOYEE_CREATED_WITH_TEAMS',
    });
  }

  logger.info(
    { event: 'EMPLOYEE_CREATED', actorId: adminId, employeeId: employee.id },
    'Admin created employee account',
  );

  return { employee };
}

export async function getEmployeeDetails(employeeId: string) {
  const employee = await prisma.user.findFirst({
    where: { id: employeeId, role: 'EMPLOYEE' },
    select: SAFE_EMPLOYEE_SELECT,
  });

  if (!employee) {
    throw new AppError(404, 'NOT_FOUND', 'Employee not found');
  }

  const [tasks, memberships] = await Promise.all([
    prisma.task.findMany({
      where: { assigneeId: employeeId },
      orderBy: { createdAt: 'desc' },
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
      },
    }),
    prisma.teamMembership.findMany({
      where: { employeeId, isActive: true },
      orderBy: [{ isPrimary: 'desc' }, { joinedAt: 'asc' }],
      select: {
        id: true,
        teamId: true,
        isPrimary: true,
        joinedAt: true,
        team: {
          select: {
            id: true,
            name: true,
            status: true,
            leadEmployeeId: true,
          },
        },
      },
    }),
  ]);

  const now = new Date();
  const mappedTasks = tasks.map(t => ({
    ...t,
    isOverdue: computeIsOverdue(t.status, t.submissionDeadline, now),
  }));

  const teams = memberships.map(m => ({
    membershipId: m.id,
    teamId: m.team.id,
    teamName: m.team.name,
    teamStatus: m.team.status,
    isPrimary: m.isPrimary,
    isTeamLead: m.team.leadEmployeeId === employeeId,
    joinedAt: m.joinedAt,
  }));
  const primaryTeam = teams.find(t => t.isPrimary) ?? null;

  return {
    employee: {
      ...employee,
      primaryTeam: primaryTeam
        ? { id: primaryTeam.teamId, name: primaryTeam.teamName }
        : null,
      teamsCount: teams.length,
    },
    teams,
    summary: {
      totalAssigned: mappedTasks.length,
      completed: mappedTasks.filter(t => t.status === 'APPROVED').length,
      inProgress: mappedTasks.filter(t => t.status === 'IN_PROGRESS').length,
      overdue: mappedTasks.filter(t => t.isOverdue).length,
    },
    tasks: mappedTasks,
  };
}

export async function updateEmployeeProfile(
  employeeId: string,
  input: UpdateEmployeeInput,
  adminId: string,
) {
  const existing = await prisma.user.findFirst({
    where: { id: employeeId, role: 'EMPLOYEE' },
    select: { id: true, fullName: true },
  });
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Employee not found');
  }

  const updated = await prisma.$transaction(async tx => {
    const emp = await tx.user.update({
      where: { id: employeeId },
      data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName.trim() } : {}),
        ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
        ...(input.jobTitle !== undefined
          ? { jobTitle: input.jobTitle?.trim() || null }
          : {}),
      },
      select: SAFE_EMPLOYEE_SELECT,
    });

    await tx.taskActivity.create({
      data: {
        actorId: adminId,
        targetUserId: employeeId,
        type: 'EMPLOYEE_PROFILE_UPDATED',
        summary: `updated profile for ${emp.fullName}`,
        metadata: {
          employeeId,
          updatedFields: Object.keys(input),
        },
      },
    });

    return emp;
  });

  logger.info(
    { event: 'EMPLOYEE_PROFILE_UPDATED', actorId: adminId, employeeId },
    'Admin updated employee profile',
  );

  return updated;
}

export async function setEmployeeActiveStatus(
  employeeId: string,
  isActive: boolean,
  adminId: string,
) {
  const existing = await prisma.user.findFirst({
    where: { id: employeeId, role: 'EMPLOYEE' },
    select: { id: true, isActive: true, fullName: true },
  });
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Employee not found');
  }

  if (!isActive) {
    const ledTeams = await prisma.team.findMany({
      where: { leadEmployeeId: employeeId },
      select: { id: true, name: true },
    });
    if (ledTeams.length > 0) {
      const teamNames = ledTeams.map(t => t.name).join(', ');
      throw new AppError(
        409,
        'TEAM_LEAD_REQUIRES_REASSIGNMENT',
        `Cannot deactivate an active Team Lead. Replace or clear Team Lead on ${teamNames} first.`,
        ledTeams.map(t => ({ field: 'teamId', issue: `${t.name} (${t.id})` })),
      );
    }
  }

  const now = new Date();
  const updated = await prisma.$transaction(async tx => {
    const emp = await tx.user.update({
      where: { id: employeeId },
      data: { isActive },
      select: SAFE_EMPLOYEE_SELECT,
    });

    if (!isActive) {
      await tx.refreshToken.updateMany({
        where: { userId: employeeId, revokedAt: null },
        data: { revokedAt: now },
      });
    }

    await tx.taskActivity.create({
      data: {
        actorId: adminId,
        targetUserId: employeeId,
        type: isActive ? 'EMPLOYEE_ACTIVATED' : 'EMPLOYEE_DEACTIVATED',
        summary: isActive
          ? `activated employee ${emp.fullName}`
          : `deactivated employee ${emp.fullName}`,
        metadata: { employeeId, isActive },
      },
    });

    return emp;
  });

  logger.info(
    {
      event: isActive ? 'EMPLOYEE_ACTIVATED' : 'EMPLOYEE_DEACTIVATED',
      actorId: adminId,
      employeeId,
    },
    'Admin updated employee active status',
  );

  if (!isActive) {
    await goEmployeeOffline(employeeId, 'ACCOUNT_DEACTIVATED');
    await disconnectUserRealtimeSessions(employeeId, 'Account deactivated');
  }

  return updated;
}

export async function getEmployeePerformance(
  employeeId: string,
  range: '30d' | '90d' | 'all',
) {
  const existing = await prisma.user.findFirst({
    where: { id: employeeId, role: 'EMPLOYEE' },
    select: { id: true, fullName: true },
  });
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Employee not found');
  }

  const now = new Date();
  const since =
    range === '30d'
      ? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
      : range === '90d'
        ? new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000)
        : undefined;

  const [tasks, submissions] = await Promise.all([
    prisma.task.findMany({
      where: {
        assigneeId: employeeId,
        ...(since ? { createdAt: { gte: since } } : {}),
      },
      select: {
        status: true,
        submissionDeadline: true,
        revisionCount: true,
      },
    }),
    prisma.taskSubmission.findMany({
      where: {
        submittedById: employeeId,
        ...(since ? { submittedAt: { gte: since } } : {}),
      },
      select: {
        isLateSubmission: true,
      },
    }),
  ]);

  const nonCancelled = tasks.filter(t => t.status !== 'CANCELLED');
  const approvedCount = tasks.filter(t => t.status === 'APPROVED').length;
  const overdueCount = tasks.filter(t =>
    computeIsOverdue(t.status, t.submissionDeadline, now),
  ).length;
  const onTimeCount = submissions.filter(s => !s.isLateSubmission).length;
  const totalRevisions = tasks.reduce((sum, t) => sum + t.revisionCount, 0);

  const statuses: TaskStatus[] = [
    'NOT_STARTED',
    'IN_PROGRESS',
    'SUBMITTED',
    'APPROVED',
    'REJECTED',
    'CANCELLED',
  ];
  const breakdown = Object.fromEntries(
    statuses.map(s => [s, tasks.filter(t => t.status === s).length]),
  );

  return {
    employee: existing,
    range,
    metrics: {
      totalTasks: tasks.length,
      completionRate:
        nonCancelled.length > 0
          ? Math.round((approvedCount / nonCancelled.length) * 100)
          : 0,
      onTimeSubmissionRate:
        submissions.length > 0
          ? Math.round((onTimeCount / submissions.length) * 100)
          : 100,
      totalSubmissions: submissions.length,
      totalRevisions,
      overdueCount,
    },
    breakdown,
  };
}
