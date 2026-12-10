import { Prisma, TeamMembershipEventType, TeamStatus } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { publishTeamRealtimeEvent } from '../../realtime/teamEvents';
import { getBreakTypeLabel } from '../availability/availability.service';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { enqueueNotification } from '../notifications/outbox.service';
import {
  AddTeamMembersInput,
  CreateTeamInput,
  ListTeamsQuery,
  UpdateTeamInput,
} from './teams.schema';

export function cleanTeamName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function normalizeTeamName(name: string): string {
  return cleanTeamName(name).toLowerCase();
}

const USER_SUMMARY_SELECT = {
  id: true,
  fullName: true,
  email: true,
  jobTitle: true,
  isActive: true,
} as const;

async function getActorOrg(actorId: string) {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { id: true, organizationId: true, fullName: true },
  });
  if (!actor) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authenticated user not found');
  }
  return actor;
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  );
}

/**
 * Adds one or more active employees to an ACTIVE team inside an existing Prisma transaction.
 * Preserves historical TeamMembership rows by inserting a new active stint row.
 */
export async function addMembersToTeamInTx(
  tx: Prisma.TransactionClient,
  params: {
    teamId: string;
    teamName: string;
    teamStatus: TeamStatus;
    organizationId: string;
    employeeIds: string[];
    actorId: string;
    makePrimary?: boolean;
    notifyEmployees?: boolean;
  },
) {
  if (params.teamStatus !== 'ACTIVE') {
    throw new AppError(
      409,
      'TEAM_INACTIVE',
      'Cannot add members to an inactive team. Reactivate the team first.',
    );
  }

  const uniqueEmployeeIds = Array.from(new Set(params.employeeIds));
  if (uniqueEmployeeIds.length === 0) {
    return [];
  }

  const employees = await tx.user.findMany({
    where: {
      id: { in: uniqueEmployeeIds },
      organizationId: params.organizationId,
    },
    select: {
      id: true,
      fullName: true,
      role: true,
      isActive: true,
    },
  });

  if (employees.length !== uniqueEmployeeIds.length) {
    throw new AppError(
      404,
      'NOT_FOUND',
      'One or more selected employees could not be found in this organization',
    );
  }

  for (const emp of employees) {
    if (emp.role !== 'EMPLOYEE') {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `User ${emp.fullName} does not have an Employee account and cannot join a team as a member`,
      );
    }
    if (!emp.isActive) {
      throw new AppError(
        409,
        'ACCOUNT_DEACTIVATED',
        `Employee ${emp.fullName} is deactivated and cannot be added to a team`,
      );
    }
  }

  const existingActive = await tx.teamMembership.findMany({
    where: {
      teamId: params.teamId,
      employeeId: { in: uniqueEmployeeIds },
      isActive: true,
    },
    select: { employeeId: true },
  });

  if (existingActive.length > 0) {
    const existingSet = new Set(existingActive.map(m => m.employeeId));
    const names = employees
      .filter(e => existingSet.has(e.id))
      .map(e => e.fullName)
      .join(', ');
    throw new AppError(
      409,
      'CONFLICT',
      `${names} ${existingActive.length === 1 ? 'is' : 'are'} already an active member of this team`,
    );
  }

  const empMap = new Map(employees.map(e => [e.id, e]));
  const createdMemberships = [];

  for (const empId of uniqueEmployeeIds) {
    const emp = empMap.get(empId)!;
    const membership = await tx.teamMembership.create({
      data: {
        organizationId: params.organizationId,
        teamId: params.teamId,
        employeeId: empId,
        isActive: true,
        isPrimary: false,
        addedById: params.actorId,
      },
      select: {
        id: true,
        teamId: true,
        employeeId: true,
        isPrimary: true,
        isActive: true,
        joinedAt: true,
      },
    });
    createdMemberships.push(membership);

    await tx.teamMembershipEvent.create({
      data: {
        organizationId: params.organizationId,
        teamId: params.teamId,
        employeeId: empId,
        membershipId: membership.id,
        actorId: params.actorId,
        eventType: 'MEMBER_ADDED',
        newValue: params.teamName,
        metadata: {
          teamId: params.teamId,
          teamName: params.teamName,
          employeeId: empId,
        },
      },
    });

    await tx.taskActivity.create({
      data: {
        teamId: params.teamId,
        targetUserId: empId,
        actorId: params.actorId,
        type: 'TEAM_MEMBER_ADDED',
        summary: `added ${emp.fullName} to team ${params.teamName}`,
        metadata: {
          teamId: params.teamId,
          teamName: params.teamName,
          employeeId: empId,
          membershipId: membership.id,
        },
      },
    });

    if (params.notifyEmployees !== false) {
      await enqueueNotification(tx, {
        userId: empId,
        teamId: params.teamId,
        type: 'TEAM_MEMBER_ADDED',
        title: `Added to ${params.teamName}`,
        body: `You were added to team "${params.teamName}".`,
        dedupKey: `TEAM_MEMBER_ADDED:${membership.id}`,
        sendEmail: false,
      });
    }
  }

  if (params.makePrimary && uniqueEmployeeIds.length === 1) {
    await setPrimaryTeamInTx(tx, {
      organizationId: params.organizationId,
      employeeId: uniqueEmployeeIds[0],
      teamId: params.teamId,
      actorId: params.actorId,
    });
  }

  return createdMemberships;
}

/**
 * Sets or clears an employee's active primary team inside a transaction without touching other active memberships.
 */
export async function setPrimaryTeamInTx(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    employeeId: string;
    teamId: string | null;
    actorId: string;
  },
) {
  const employee = await tx.user.findFirst({
    where: {
      id: params.employeeId,
      organizationId: params.organizationId,
      role: 'EMPLOYEE',
    },
    select: { id: true, fullName: true, isActive: true },
  });

  if (!employee) {
    throw new AppError(404, 'NOT_FOUND', 'Employee not found');
  }

  const currentPrimary = await tx.teamMembership.findFirst({
    where: {
      employeeId: params.employeeId,
      isActive: true,
      isPrimary: true,
    },
    include: {
      team: { select: { id: true, name: true } },
    },
  });

  if (params.teamId === null) {
    if (!currentPrimary) {
      return { primaryTeam: null };
    }

    await tx.teamMembership.update({
      where: { id: currentPrimary.id },
      data: { isPrimary: false },
    });

    await tx.teamMembershipEvent.create({
      data: {
        organizationId: params.organizationId,
        teamId: currentPrimary.teamId,
        employeeId: params.employeeId,
        membershipId: currentPrimary.id,
        actorId: params.actorId,
        eventType: 'PRIMARY_CLEARED',
        previousValue: currentPrimary.team.name,
        newValue: null,
        metadata: {
          previousTeamId: currentPrimary.teamId,
        },
      },
    });

    await tx.taskActivity.create({
      data: {
        teamId: currentPrimary.teamId,
        targetUserId: params.employeeId,
        actorId: params.actorId,
        type: 'PRIMARY_TEAM_CHANGED',
        summary: `cleared primary team (${currentPrimary.team.name}) for ${employee.fullName}`,
        metadata: {
          employeeId: params.employeeId,
          previousTeamId: currentPrimary.teamId,
          newTeamId: null,
        },
      },
    });

    return { primaryTeam: null };
  }

  const targetMembership = await tx.teamMembership.findFirst({
    where: {
      teamId: params.teamId,
      employeeId: params.employeeId,
      isActive: true,
    },
    include: {
      team: { select: { id: true, name: true, status: true } },
    },
  });

  if (!targetMembership) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Employee must be an active member of the selected primary team',
    );
  }

  if (targetMembership.team.status !== 'ACTIVE') {
    throw new AppError(
      409,
      'TEAM_INACTIVE',
      'An inactive team cannot be set as primary team',
    );
  }

  if (currentPrimary?.id === targetMembership.id) {
    return {
      primaryTeam: {
        id: targetMembership.team.id,
        name: targetMembership.team.name,
      },
    };
  }

  if (currentPrimary) {
    await tx.teamMembership.update({
      where: { id: currentPrimary.id },
      data: { isPrimary: false },
    });

    await tx.teamMembershipEvent.create({
      data: {
        organizationId: params.organizationId,
        teamId: currentPrimary.teamId,
        employeeId: params.employeeId,
        membershipId: currentPrimary.id,
        actorId: params.actorId,
        eventType: 'PRIMARY_CLEARED',
        previousValue: currentPrimary.team.name,
        newValue: targetMembership.team.name,
        metadata: {
          previousTeamId: currentPrimary.teamId,
          newTeamId: targetMembership.team.id,
        },
      },
    });
  }

  await tx.teamMembership.update({
    where: { id: targetMembership.id },
    data: { isPrimary: true },
  });

  await tx.teamMembershipEvent.create({
    data: {
      organizationId: params.organizationId,
      teamId: targetMembership.teamId,
      employeeId: params.employeeId,
      membershipId: targetMembership.id,
      actorId: params.actorId,
      eventType: 'PRIMARY_SET',
      previousValue: currentPrimary?.team.name ?? null,
      newValue: targetMembership.team.name,
      metadata: {
        previousTeamId: currentPrimary?.teamId ?? null,
        newTeamId: targetMembership.team.id,
      },
    },
  });

  await tx.taskActivity.create({
    data: {
      teamId: targetMembership.teamId,
      targetUserId: params.employeeId,
      actorId: params.actorId,
      type: 'PRIMARY_TEAM_CHANGED',
      summary: `set primary team to ${targetMembership.team.name} for ${employee.fullName}`,
      metadata: {
        employeeId: params.employeeId,
        previousTeamId: currentPrimary?.teamId ?? null,
        newTeamId: targetMembership.team.id,
      },
    },
  });

  return {
    primaryTeam: {
      id: targetMembership.team.id,
      name: targetMembership.team.name,
    },
  };
}

export async function listTeams(query: ListTeamsQuery, actorId: string) {
  const actor = await getActorOrg(actorId);
  const where: Prisma.TeamWhereInput = {
    organizationId: actor.organizationId,
    ...(query.status !== 'ALL' ? { status: query.status } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { description: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, teams] = await Promise.all([
    prisma.team.count({ where }),
    prisma.team.findMany({
      where,
      select: {
        id: true,
        name: true,
        description: true,
        status: true,
        leadEmployeeId: true,
        createdById: true,
        deactivatedAt: true,
        createdAt: true,
        updatedAt: true,
        leadEmployee: { select: USER_SUMMARY_SELECT },
        createdBy: { select: { id: true, fullName: true } },
        _count: {
          select: {
            memberships: { where: { isActive: true } },
          },
        },
      },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
      skip,
      take: query.limit,
    }),
  ]);

  return {
    items: teams.map(({ _count, ...t }) => ({
      ...t,
      activeMemberCount: _count.memberships,
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + teams.length < total,
    },
  };
}

export async function createTeam(input: CreateTeamInput, adminId: string) {
  const actor = await getActorOrg(adminId);
  const displayName = cleanTeamName(input.name);
  const normalizedName = normalizeTeamName(displayName);
  const uniqueMemberIds = Array.from(new Set(input.memberIds));

  if (input.leadEmployeeId && !uniqueMemberIds.includes(input.leadEmployeeId)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Team Lead must be an active member of the team',
    );
  }

  const existing = await prisma.team.findUnique({
    where: {
      organizationId_normalizedName: {
        organizationId: actor.organizationId,
        normalizedName,
      },
    },
    select: { id: true },
  });

  if (existing) {
    throw new AppError(
      409,
      'DUPLICATE_TEAM_NAME',
      'A team with this name already exists',
    );
  }

  try {
    const team = await prisma.$transaction(async tx => {
      const created = await tx.team.create({
        data: {
          organizationId: actor.organizationId,
          name: displayName,
          normalizedName,
          description: input.description?.trim() || null,
          status: 'ACTIVE',
          leadEmployeeId: input.leadEmployeeId ?? null,
          createdById: adminId,
        },
        select: {
          id: true,
          name: true,
          description: true,
          status: true,
          leadEmployeeId: true,
          createdById: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.teamMembershipEvent.create({
        data: {
          organizationId: actor.organizationId,
          teamId: created.id,
          actorId: adminId,
          eventType: 'TEAM_CREATED',
          newValue: created.name,
          metadata: { teamId: created.id, name: created.name },
        },
      });

      await tx.taskActivity.create({
        data: {
          teamId: created.id,
          actorId: adminId,
          type: 'TEAM_CREATED',
          summary: `created team ${created.name}`,
          metadata: { teamId: created.id, name: created.name },
        },
      });

      if (uniqueMemberIds.length > 0) {
        await addMembersToTeamInTx(tx, {
          teamId: created.id,
          teamName: created.name,
          teamStatus: 'ACTIVE',
          organizationId: actor.organizationId,
          employeeIds: uniqueMemberIds,
          actorId: adminId,
        });
      }

      if (input.leadEmployeeId) {
        const leadUser = await tx.user.findUnique({
          where: { id: input.leadEmployeeId },
          select: { id: true, fullName: true },
        });
        if (leadUser) {
          await tx.teamMembershipEvent.create({
            data: {
              organizationId: actor.organizationId,
              teamId: created.id,
              employeeId: leadUser.id,
              actorId: adminId,
              eventType: 'LEAD_APPOINTED',
              newValue: leadUser.fullName,
              metadata: { teamId: created.id, leadEmployeeId: leadUser.id },
            },
          });

          await tx.taskActivity.create({
            data: {
              teamId: created.id,
              targetUserId: leadUser.id,
              actorId: adminId,
              type: 'TEAM_LEAD_APPOINTED',
              summary: `appointed ${leadUser.fullName} as Team Lead of ${created.name}`,
              metadata: {
                teamId: created.id,
                teamName: created.name,
                leadEmployeeId: leadUser.id,
              },
            },
          });

          await enqueueNotification(tx, {
            userId: leadUser.id,
            teamId: created.id,
            type: 'TEAM_LEAD_APPOINTED',
            title: `Appointed Team Lead — ${created.name}`,
            body: `You have been appointed Team Lead for "${created.name}".`,
            dedupKey: `TEAM_LEAD_APPOINTED:${created.id}:${leadUser.id}:${Date.now()}`,
            sendEmail: false,
          });
        }
      }

      return created;
    });

    publishTeamRealtimeEvent('team:updated', {
      organizationId: actor.organizationId,
      teamId: team.id,
      affectedEmployeeIds: uniqueMemberIds,
      action: 'TEAM_CREATED',
    });

    logger.info(
      { event: 'TEAM_CREATED', actorId: adminId, teamId: team.id },
      'Admin created team',
    );

    return getTeamDetails(team.id, adminId);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new AppError(
        409,
        'DUPLICATE_TEAM_NAME',
        'A team with this name already exists',
      );
    }
    throw err;
  }
}

export async function getTeamDetails(teamId: string, actorId: string) {
  const actor = await getActorOrg(actorId);
  const team = await prisma.team.findFirst({
    where: { id: teamId, organizationId: actor.organizationId },
    select: {
      id: true,
      name: true,
      description: true,
      status: true,
      leadEmployeeId: true,
      createdById: true,
      deactivatedById: true,
      deactivatedAt: true,
      createdAt: true,
      updatedAt: true,
      leadEmployee: { select: USER_SUMMARY_SELECT },
      createdBy: { select: { id: true, fullName: true } },
      deactivatedBy: { select: { id: true, fullName: true } },
      memberships: {
        where: { isActive: true },
        orderBy: [{ isPrimary: 'desc' }, { joinedAt: 'asc' }],
        select: {
          id: true,
          employeeId: true,
          isPrimary: true,
          isActive: true,
          joinedAt: true,
          employee: {
            select: {
              ...USER_SUMMARY_SELECT,
              availability: {
                include: {
                  activeBreak: true,
                  activePresenceSession: true,
                },
              },
            },
          },
          addedBy: { select: { id: true, fullName: true } },
        },
      },
    },
  });

  if (!team) {
    throw new AppError(404, 'NOT_FOUND', 'Team not found');
  }

  const [historicalMemberCount, historyEvents] = await Promise.all([
    prisma.teamMembership.count({
      where: { teamId: team.id, isActive: false },
    }),
    prisma.teamMembershipEvent.findMany({
      where: { teamId: team.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        eventType: true,
        previousValue: true,
        newValue: true,
        metadata: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true } },
        employee: { select: { id: true, fullName: true } },
      },
    }),
  ]);

  return {
    team: {
      id: team.id,
      name: team.name,
      description: team.description,
      status: team.status,
      leadEmployeeId: team.leadEmployeeId,
      leadEmployee: team.leadEmployee,
      createdBy: team.createdBy,
      deactivatedBy: team.deactivatedBy,
      deactivatedAt: team.deactivatedAt,
      createdAt: team.createdAt,
      updatedAt: team.updatedAt,
      activeMemberCount: team.memberships.length,
      historicalMemberCount,
    },
    members: team.memberships.map(m => {
      const avail = m.employee.availability;
      const activeSession =
        avail?.activePresenceSession &&
        avail.activePresenceSession.status !== 'ENDED'
          ? avail.activePresenceSession
          : null;
      const activeBreak =
        avail?.status === 'ON_BREAK' && avail.activeBreak?.status === 'ACTIVE'
          ? {
              id: avail.activeBreak.id,
              breakType: avail.activeBreak.breakType,
              breakTypeLabel: getBreakTypeLabel(avail.activeBreak.breakType),
              startedAt: avail.activeBreak.startedAt.toISOString(),
              expectedReturnAt: avail.activeBreak.expectedReturnAt
                ? avail.activeBreak.expectedReturnAt.toISOString()
                : null,
            }
          : null;

      return {
        membershipId: m.id,
        employeeId: m.employeeId,
        isPrimary: m.isPrimary,
        isActive: m.isActive,
        isTeamLead: team.leadEmployeeId === m.employeeId,
        joinedAt: m.joinedAt,
        employee: {
          id: m.employee.id,
          fullName: m.employee.fullName,
          email: m.employee.email,
          jobTitle: m.employee.jobTitle,
          isActive: m.employee.isActive,
        },
        availability: {
          workStatus: avail?.status ?? 'UNCONFIRMED',
          connectionStatus: avail?.connectionStatus ?? 'OFFLINE',
          lastSeenAt: avail?.lastSeenAt ? avail.lastSeenAt.toISOString() : null,
          statusUpdatedAt: avail?.statusUpdatedAt
            ? avail.statusUpdatedAt.toISOString()
            : null,
          sessionStartedAt: activeSession
            ? activeSession.startedAt.toISOString()
            : null,
          lastHeartbeatAt: activeSession
            ? activeSession.lastHeartbeatAt.toISOString()
            : null,
          activeBreak,
        },
        addedBy: m.addedBy,
      };
    }),
    recentHistory: historyEvents,
  };
}

export async function updateTeam(
  teamId: string,
  input: UpdateTeamInput,
  adminId: string,
) {
  const actor = await getActorOrg(adminId);
  const existing = await prisma.team.findFirst({
    where: { id: teamId, organizationId: actor.organizationId },
    select: { id: true, name: true, normalizedName: true, description: true },
  });
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Team not found');
  }

  const nextName = input.name !== undefined ? cleanTeamName(input.name) : existing.name;
  const nextNormalized = normalizeTeamName(nextName);

  if (nextNormalized !== existing.normalizedName) {
    const duplicate = await prisma.team.findFirst({
      where: {
        organizationId: actor.organizationId,
        normalizedName: nextNormalized,
        id: { not: teamId },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new AppError(
        409,
        'DUPLICATE_TEAM_NAME',
        'A team with this name already exists',
      );
    }
  }

  try {
    await prisma.$transaction(async tx => {
      const updated = await tx.team.update({
        where: { id: teamId },
        data: {
          ...(input.name !== undefined
            ? { name: nextName, normalizedName: nextNormalized }
            : {}),
          ...(input.description !== undefined
            ? { description: input.description?.trim() || null }
            : {}),
        },
        select: { id: true, name: true, description: true },
      });

      await tx.teamMembershipEvent.create({
        data: {
          organizationId: actor.organizationId,
          teamId,
          actorId: adminId,
          eventType: 'TEAM_UPDATED',
          previousValue: existing.name,
          newValue: updated.name,
          metadata: {
            updatedFields: Object.keys(input),
          },
        },
      });

      await tx.taskActivity.create({
        data: {
          teamId,
          actorId: adminId,
          type: 'TEAM_UPDATED',
          summary: `updated team ${updated.name}`,
          metadata: {
            teamId,
            updatedFields: Object.keys(input),
          },
        },
      });
    });

    publishTeamRealtimeEvent('team:updated', {
      organizationId: actor.organizationId,
      teamId,
      action: 'TEAM_UPDATED',
    });

    return getTeamDetails(teamId, adminId);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new AppError(
        409,
        'DUPLICATE_TEAM_NAME',
        'A team with this name already exists',
      );
    }
    throw err;
  }
}

export async function setTeamStatus(
  teamId: string,
  status: TeamStatus,
  adminId: string,
) {
  const actor = await getActorOrg(adminId);
  const existing = await prisma.team.findFirst({
    where: { id: teamId, organizationId: actor.organizationId },
    select: {
      id: true,
      name: true,
      status: true,
      memberships: {
        where: { isActive: true },
        select: { employeeId: true },
      },
    },
  });

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Team not found');
  }

  if (existing.status === status) {
    return getTeamDetails(teamId, adminId);
  }

  const now = new Date();
  const isActivating = status === 'ACTIVE';
  const affectedEmployeeIds = existing.memberships.map(m => m.employeeId);

  await prisma.$transaction(async tx => {
    await tx.team.update({
      where: { id: teamId },
      data: isActivating
        ? {
            status: 'ACTIVE',
            deactivatedAt: null,
            deactivatedById: null,
          }
        : {
            status: 'INACTIVE',
            deactivatedAt: now,
            deactivatedById: adminId,
          },
    });

    await tx.teamMembershipEvent.create({
      data: {
        organizationId: actor.organizationId,
        teamId,
        actorId: adminId,
        eventType: isActivating ? 'TEAM_REACTIVATED' : 'TEAM_DEACTIVATED',
        previousValue: existing.status,
        newValue: status,
        metadata: { teamId, name: existing.name },
      },
    });

    await tx.taskActivity.create({
      data: {
        teamId,
        actorId: adminId,
        type: isActivating ? 'TEAM_REACTIVATED' : 'TEAM_DEACTIVATED',
        summary: isActivating
          ? `reactivated team ${existing.name}`
          : `deactivated team ${existing.name}`,
        metadata: { teamId, status },
      },
    });

    for (const empId of affectedEmployeeIds) {
      await enqueueNotification(tx, {
        userId: empId,
        teamId,
        type: 'TEAM_STATUS_CHANGED',
        title: isActivating
          ? `Team Reactivated — ${existing.name}`
          : `Team Deactivated — ${existing.name}`,
        body: isActivating
          ? `Team "${existing.name}" has been reactivated.`
          : `Team "${existing.name}" was marked inactive.`,
        dedupKey: `TEAM_STATUS:${teamId}:${status}:${now.getTime()}`,
        sendEmail: false,
      });
    }
  });

  publishTeamRealtimeEvent('team:updated', {
    organizationId: actor.organizationId,
    teamId,
    affectedEmployeeIds,
    action: isActivating ? 'TEAM_REACTIVATED' : 'TEAM_DEACTIVATED',
  });

  return getTeamDetails(teamId, adminId);
}

export async function listTeamMembers(
  teamId: string,
  includeInactive: boolean,
  actorId: string,
) {
  const actor = await getActorOrg(actorId);
  const team = await prisma.team.findFirst({
    where: { id: teamId, organizationId: actor.organizationId },
    select: { id: true, name: true, leadEmployeeId: true, status: true },
  });

  if (!team) {
    throw new AppError(404, 'NOT_FOUND', 'Team not found');
  }

  const memberships = await prisma.teamMembership.findMany({
    where: {
      teamId,
      ...(includeInactive ? {} : { isActive: true }),
    },
    orderBy: [{ isActive: 'desc' }, { isPrimary: 'desc' }, { joinedAt: 'desc' }],
    select: {
      id: true,
      employeeId: true,
      isPrimary: true,
      isActive: true,
      joinedAt: true,
      removedAt: true,
      employee: { select: USER_SUMMARY_SELECT },
      addedBy: { select: { id: true, fullName: true } },
      removedBy: { select: { id: true, fullName: true } },
    },
  });

  return {
    team: {
      id: team.id,
      name: team.name,
      status: team.status,
      leadEmployeeId: team.leadEmployeeId,
    },
    members: memberships.map(m => ({
      membershipId: m.id,
      employeeId: m.employeeId,
      isPrimary: m.isPrimary,
      isActive: m.isActive,
      isTeamLead: m.isActive && team.leadEmployeeId === m.employeeId,
      joinedAt: m.joinedAt,
      removedAt: m.removedAt,
      employee: m.employee,
      addedBy: m.addedBy,
      removedBy: m.removedBy,
    })),
  };
}

export async function addTeamMembers(
  teamId: string,
  input: AddTeamMembersInput,
  adminId: string,
) {
  const actor = await getActorOrg(adminId);
  const team = await prisma.team.findFirst({
    where: { id: teamId, organizationId: actor.organizationId },
    select: { id: true, name: true, status: true },
  });

  if (!team) {
    throw new AppError(404, 'NOT_FOUND', 'Team not found');
  }

  const requestedIds = Array.from(
    new Set([
      ...(input.employeeIds ?? []),
      ...(input.employeeId ? [input.employeeId] : []),
    ]),
  );

  await prisma.$transaction(async tx => {
    await addMembersToTeamInTx(tx, {
      teamId: team.id,
      teamName: team.name,
      teamStatus: team.status,
      organizationId: actor.organizationId,
      employeeIds: requestedIds,
      actorId: adminId,
      makePrimary: input.makePrimary,
      notifyEmployees: true,
    });
  });

  publishTeamRealtimeEvent('team:membership:updated', {
    organizationId: actor.organizationId,
    teamId: team.id,
    affectedEmployeeIds: requestedIds,
    action: 'MEMBER_ADDED',
  });

  return getTeamDetails(team.id, adminId);
}

export async function removeTeamMember(
  teamId: string,
  employeeId: string,
  adminId: string,
) {
  const actor = await getActorOrg(adminId);
  const now = new Date();

  await prisma.$transaction(async tx => {
    const team = await tx.team.findFirst({
      where: { id: teamId, organizationId: actor.organizationId },
      select: { id: true, name: true, leadEmployeeId: true },
    });

    if (!team) {
      throw new AppError(404, 'NOT_FOUND', 'Team not found');
    }

    if (team.leadEmployeeId === employeeId) {
      throw new AppError(
        409,
        'TEAM_LEAD_REQUIRES_REASSIGNMENT',
        'Cannot remove the active Team Lead from this team. Appoint a replacement or clear the Team Lead designation first.',
      );
    }

    const activeMembership = await tx.teamMembership.findFirst({
      where: {
        teamId,
        employeeId,
        isActive: true,
      },
      include: {
        employee: { select: { id: true, fullName: true } },
      },
    });

    if (!activeMembership) {
      throw new AppError(
        404,
        'NOT_FOUND',
        'Employee is not an active member of this team',
      );
    }

    await tx.teamMembership.update({
      where: { id: activeMembership.id },
      data: {
        isActive: false,
        isPrimary: false,
        removedAt: now,
        removedById: adminId,
      },
    });

    if (activeMembership.isPrimary) {
      await tx.teamMembershipEvent.create({
        data: {
          organizationId: actor.organizationId,
          teamId,
          employeeId,
          membershipId: activeMembership.id,
          actorId: adminId,
          eventType: 'PRIMARY_CLEARED',
          previousValue: team.name,
          newValue: null,
          metadata: { reason: 'Removed from primary team' },
        },
      });
    }

    await tx.teamMembershipEvent.create({
      data: {
        organizationId: actor.organizationId,
        teamId,
        employeeId,
        membershipId: activeMembership.id,
        actorId: adminId,
        eventType: 'MEMBER_REMOVED',
        previousValue: team.name,
        metadata: {
          teamId,
          teamName: team.name,
          employeeId,
          membershipId: activeMembership.id,
        },
      },
    });

    await tx.taskActivity.create({
      data: {
        teamId,
        targetUserId: employeeId,
        actorId: adminId,
        type: 'TEAM_MEMBER_REMOVED',
        summary: `removed ${activeMembership.employee.fullName} from team ${team.name}`,
        metadata: {
          teamId,
          teamName: team.name,
          employeeId,
          membershipId: activeMembership.id,
        },
      },
    });

    await enqueueNotification(tx, {
      userId: employeeId,
      teamId,
      type: 'TEAM_MEMBER_REMOVED',
      title: `Removed from ${team.name}`,
      body: `You were removed from team "${team.name}".`,
      dedupKey: `TEAM_MEMBER_REMOVED:${activeMembership.id}`,
      sendEmail: false,
    });
  });

  publishTeamRealtimeEvent('team:membership:updated', {
    organizationId: actor.organizationId,
    teamId,
    affectedEmployeeIds: [employeeId],
    action: 'MEMBER_REMOVED',
  });

  return getTeamDetails(teamId, adminId);
}

export async function assignTeamLead(
  teamId: string,
  leadEmployeeId: string | null,
  adminId: string,
) {
  const actor = await getActorOrg(adminId);
  const affectedEmployeeIds: string[] = [];

  await prisma.$transaction(async tx => {
    const team = await tx.team.findFirst({
      where: { id: teamId, organizationId: actor.organizationId },
      select: {
        id: true,
        name: true,
        status: true,
        leadEmployeeId: true,
        leadEmployee: { select: { id: true, fullName: true } },
      },
    });

    if (!team) {
      throw new AppError(404, 'NOT_FOUND', 'Team not found');
    }

    if (team.leadEmployeeId === leadEmployeeId) {
      return;
    }

    const previousLead = team.leadEmployee;
    if (previousLead) {
      affectedEmployeeIds.push(previousLead.id);
    }

    if (leadEmployeeId === null) {
      await tx.team.update({
        where: { id: teamId },
        data: { leadEmployeeId: null },
      });

      await tx.teamMembershipEvent.create({
        data: {
          organizationId: actor.organizationId,
          teamId,
          employeeId: previousLead?.id ?? null,
          actorId: adminId,
          eventType: 'LEAD_CLEARED',
          previousValue: previousLead?.fullName ?? null,
          newValue: null,
          metadata: { teamId, previousLeadId: previousLead?.id ?? null },
        },
      });

      await tx.taskActivity.create({
        data: {
          teamId,
          targetUserId: previousLead?.id ?? null,
          actorId: adminId,
          type: 'TEAM_LEAD_CLEARED',
          summary: previousLead
            ? `cleared Team Lead designation from ${previousLead.fullName} on ${team.name}`
            : `cleared Team Lead designation on ${team.name}`,
          metadata: { teamId, previousLeadId: previousLead?.id ?? null },
        },
      });

      if (previousLead) {
        await enqueueNotification(tx, {
          userId: previousLead.id,
          teamId,
          type: 'TEAM_LEAD_CHANGED',
          title: `Team Lead Update — ${team.name}`,
          body: `Your Team Lead designation for "${team.name}" was cleared.`,
          dedupKey: `TEAM_LEAD_CLEARED:${teamId}:${previousLead.id}:${Date.now()}`,
          sendEmail: false,
        });
      }
      return;
    }

    if (team.status !== 'ACTIVE') {
      throw new AppError(
        409,
        'TEAM_INACTIVE',
        'Cannot appoint a Team Lead for an inactive team',
      );
    }

    const candidate = await tx.user.findFirst({
      where: {
        id: leadEmployeeId,
        organizationId: actor.organizationId,
      },
      select: { id: true, fullName: true, role: true, isActive: true },
    });

    if (!candidate) {
      throw new AppError(404, 'NOT_FOUND', 'Candidate employee not found');
    }
    if (candidate.role !== 'EMPLOYEE') {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Only an Employee account can be appointed Team Lead',
      );
    }
    if (!candidate.isActive) {
      throw new AppError(
        409,
        'ACCOUNT_DEACTIVATED',
        'A deactivated employee cannot be appointed Team Lead',
      );
    }

    const activeMembership = await tx.teamMembership.findFirst({
      where: {
        teamId,
        employeeId: leadEmployeeId,
        isActive: true,
      },
      select: { id: true },
    });

    if (!activeMembership) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Employee must be an active member of this team before being appointed Team Lead',
      );
    }

    affectedEmployeeIds.push(candidate.id);

    await tx.team.update({
      where: { id: teamId },
      data: { leadEmployeeId: candidate.id },
    });

    const isChange = Boolean(previousLead);
    const eventType: TeamMembershipEventType = isChange
      ? 'LEAD_CHANGED'
      : 'LEAD_APPOINTED';

    await tx.teamMembershipEvent.create({
      data: {
        organizationId: actor.organizationId,
        teamId,
        employeeId: candidate.id,
        membershipId: activeMembership.id,
        actorId: adminId,
        eventType,
        previousValue: previousLead?.fullName ?? null,
        newValue: candidate.fullName,
        metadata: {
          teamId,
          previousLeadId: previousLead?.id ?? null,
          newLeadId: candidate.id,
        },
      },
    });

    await tx.taskActivity.create({
      data: {
        teamId,
        targetUserId: candidate.id,
        actorId: adminId,
        type: isChange ? 'TEAM_LEAD_CHANGED' : 'TEAM_LEAD_APPOINTED',
        summary: isChange
          ? `changed Team Lead of ${team.name} from ${previousLead!.fullName} to ${candidate.fullName}`
          : `appointed ${candidate.fullName} as Team Lead of ${team.name}`,
        metadata: {
          teamId,
          teamName: team.name,
          previousLeadId: previousLead?.id ?? null,
          leadEmployeeId: candidate.id,
        },
      },
    });

    await enqueueNotification(tx, {
      userId: candidate.id,
      teamId,
      type: isChange ? 'TEAM_LEAD_CHANGED' : 'TEAM_LEAD_APPOINTED',
      title: `Appointed Team Lead — ${team.name}`,
      body: `You have been appointed Team Lead for "${team.name}".`,
      dedupKey: `TEAM_LEAD:${teamId}:${candidate.id}:${Date.now()}`,
      sendEmail: false,
    });

    if (previousLead && previousLead.id !== candidate.id) {
      await enqueueNotification(tx, {
        userId: previousLead.id,
        teamId,
        type: 'TEAM_LEAD_CHANGED',
        title: `Team Lead Changed — ${team.name}`,
        body: `${candidate.fullName} is now the Team Lead for "${team.name}".`,
        dedupKey: `TEAM_LEAD_REPLACED:${teamId}:${previousLead.id}:${Date.now()}`,
        sendEmail: false,
      });
    }
  });

  publishTeamRealtimeEvent('team:membership:updated', {
    organizationId: actor.organizationId,
    teamId,
    affectedEmployeeIds,
    action: leadEmployeeId ? 'LEAD_ASSIGNED' : 'LEAD_CLEARED',
  });

  return getTeamDetails(teamId, adminId);
}

export async function setEmployeePrimaryTeam(
  employeeId: string,
  teamId: string | null,
  adminId: string,
) {
  const actor = await getActorOrg(adminId);

  const result = await prisma.$transaction(tx =>
    setPrimaryTeamInTx(tx, {
      organizationId: actor.organizationId,
      employeeId,
      teamId,
      actorId: adminId,
    }),
  );

  publishTeamRealtimeEvent('team:membership:updated', {
    organizationId: actor.organizationId,
    teamId: teamId ?? 'primary-cleared',
    affectedEmployeeIds: [employeeId],
    action: 'PRIMARY_TEAM_CHANGED',
  });

  const memberships = await getEmployeeTeams(employeeId, actor.organizationId);
  return {
    ...result,
    ...memberships,
  };
}

export async function getEmployeeTeams(
  employeeId: string,
  organizationId: string,
) {
  const employee = await prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId,
      role: 'EMPLOYEE',
    },
    select: { id: true, fullName: true },
  });

  if (!employee) {
    throw new AppError(404, 'NOT_FOUND', 'Employee not found');
  }

  const memberships = await prisma.teamMembership.findMany({
    where: {
      employeeId,
      organizationId,
      isActive: true,
    },
    orderBy: [{ isPrimary: 'desc' }, { joinedAt: 'asc' }],
    select: {
      id: true,
      teamId: true,
      isPrimary: true,
      isActive: true,
      joinedAt: true,
      addedBy: { select: { id: true, fullName: true } },
      team: {
        select: {
          id: true,
          name: true,
          description: true,
          status: true,
          leadEmployeeId: true,
          leadEmployee: { select: { id: true, fullName: true } },
          _count: {
            select: {
              memberships: { where: { isActive: true } },
            },
          },
        },
      },
    },
  });

  const mapped = memberships.map(m => ({
    membershipId: m.id,
    teamId: m.team.id,
    teamName: m.team.name,
    teamDescription: m.team.description,
    teamStatus: m.team.status,
    isPrimary: m.isPrimary,
    isTeamLead: m.team.leadEmployeeId === employeeId,
    joinedAt: m.joinedAt,
    addedBy: m.addedBy,
    leadEmployee: m.team.leadEmployee,
    activeMemberCount: m.team._count.memberships,
  }));

  const primary = mapped.find(m => m.isPrimary) ?? null;

  return {
    employeeId,
    primaryTeam: primary
      ? { id: primary.teamId, name: primary.teamName }
      : null,
    teams: mapped,
  };
}

export async function getAdminEmployeeTeams(employeeId: string, adminId: string) {
  const actor = await getActorOrg(adminId);
  return getEmployeeTeams(employeeId, actor.organizationId);
}

export async function getMyEmployeeTeams(userId: string, organizationId: string) {
  return getEmployeeTeams(userId, organizationId);
}

export async function getTeamMembershipHistory(
  teamId: string,
  query: { page: number; limit: number },
  adminId: string,
) {
  const actor = await getActorOrg(adminId);
  const team = await prisma.team.findFirst({
    where: { id: teamId, organizationId: actor.organizationId },
    select: { id: true, name: true },
  });

  if (!team) {
    throw new AppError(404, 'NOT_FOUND', 'Team not found');
  }

  const skip = (query.page - 1) * query.limit;
  const [total, events] = await Promise.all([
    prisma.teamMembershipEvent.count({ where: { teamId } }),
    prisma.teamMembershipEvent.findMany({
      where: { teamId },
      orderBy: { createdAt: 'desc' },
      skip,
      take: query.limit,
      select: {
        id: true,
        eventType: true,
        previousValue: true,
        newValue: true,
        metadata: true,
        createdAt: true,
        actor: { select: { id: true, fullName: true } },
        employee: { select: { id: true, fullName: true, email: true } },
        membership: {
          select: {
            id: true,
            joinedAt: true,
            removedAt: true,
            isActive: true,
            isPrimary: true,
          },
        },
      },
    }),
  ]);

  return {
    team,
    events,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + events.length < total,
    },
  };
}

export async function getEmployeeTeamMembershipHistory(
  employeeId: string,
  query: { page: number; limit: number },
  adminId: string,
) {
  const actor = await getActorOrg(adminId);
  const employee = await prisma.user.findFirst({
    where: { id: employeeId, organizationId: actor.organizationId, role: 'EMPLOYEE' },
    select: { id: true, fullName: true },
  });

  if (!employee) {
    throw new AppError(404, 'NOT_FOUND', 'Employee not found');
  }

  const skip = (query.page - 1) * query.limit;
  const [stints, totalEvents, events] = await Promise.all([
    prisma.teamMembership.findMany({
      where: { employeeId, organizationId: actor.organizationId },
      orderBy: [{ isActive: 'desc' }, { joinedAt: 'desc' }],
      select: {
        id: true,
        teamId: true,
        isPrimary: true,
        isActive: true,
        joinedAt: true,
        removedAt: true,
        team: {
          select: { id: true, name: true, status: true, leadEmployeeId: true },
        },
        addedBy: { select: { id: true, fullName: true } },
        removedBy: { select: { id: true, fullName: true } },
      },
    }),
    prisma.teamMembershipEvent.count({
      where: { employeeId, organizationId: actor.organizationId },
    }),
    prisma.teamMembershipEvent.findMany({
      where: { employeeId, organizationId: actor.organizationId },
      orderBy: { createdAt: 'desc' },
      skip,
      take: query.limit,
      select: {
        id: true,
        eventType: true,
        previousValue: true,
        newValue: true,
        metadata: true,
        createdAt: true,
        team: { select: { id: true, name: true } },
        actor: { select: { id: true, fullName: true } },
      },
    }),
  ]);

  return {
    employee,
    stints: stints.map(s => ({
      ...s,
      isTeamLead: s.isActive && s.team.leadEmployeeId === employeeId,
    })),
    events,
    meta: {
      page: query.page,
      limit: query.limit,
      total: totalEvents,
      hasMore: skip + events.length < totalEvents,
    },
  };
}
