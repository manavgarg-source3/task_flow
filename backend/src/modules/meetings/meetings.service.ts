import {
  MeetingAuditAction,
  MeetingStatus,
  MeetingSubmissionStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { AppEnv } from '../../config/env';
import { prisma } from '../../database/prisma';
import { publishMeetingRealtimeEvent } from '../../realtime/meetingEvents';
import { AppError } from '../../utils/errors';
import { validateExternalUrl } from '../../utils/urlValidator';
import {
  cancelMeetingRemindersInTx,
  MeetingNotificationSnapshot,
  notifyMeetingCancelledInTx,
  notifyMeetingCreatedInTx,
  notifyMeetingParticipantsAddedInTx,
  notifyMeetingParticipantsRemovedInTx,
  notifyMeetingReportReadyInTx,
  notifyMeetingRescheduledInTx,
  notifyMeetingSubmissionsClosedInTx,
  notifyMeetingSubmissionsReopenedInTx,
  notifyMeetingUpdatedDetailsInTx,
  scheduleMeetingRemindersInTx,
} from './meetingNotifications.service';
import { computeMeetingReportSummaryInTx } from './meetingReport.service';
import {
  computeEffectiveSubmissionStatus,
  recordMeetingAuditEventInTx,
  serializeMeetingSubmission,
} from './meetingSubmissions.service';
import {
  getDaysInMonth,
  getZonedDateParts,
  isValidIanaTimeZone,
  zonedWallClockToUtc,
} from '../personalTasks/recurrenceEngine';
import {
  CancelMeetingInput,
  CheckMeetingConflictsInput,
  CloseSubmissionsInput,
  CreateMeetingInput,
  ListMeetingsQuery,
  ListMyMeetingsQuery,
  MeetingCalendarQuery,
  ReopenSubmissionsInput,
  UpdateMeetingInput,
  UpdateMeetingParticipantsInput,
} from './meetings.schema';

const USER_SUMMARY_SELECT = {
  id: true,
  fullName: true,
  email: true,
  jobTitle: true,
  isActive: true,
} as const;

const MEETING_WITH_RELATIONS = {
  createdBy: { select: USER_SUMMARY_SELECT },
  publishedBy: { select: USER_SUMMARY_SELECT },
  closedBy: { select: USER_SUMMARY_SELECT },
  cancelledBy: { select: USER_SUMMARY_SELECT },
  completedBy: { select: USER_SUMMARY_SELECT },
  department: { select: { id: true, name: true, status: true } },
  participants: {
    orderBy: [{ addedAt: 'asc' }, { employee: { fullName: 'asc' } }],
    include: {
      employee: { select: USER_SUMMARY_SELECT },
    },
  },
  _count: {
    select: {
      submissions: { where: { deletedAt: null } },
    },
  },
} satisfies Prisma.MeetingInclude;

type MeetingWithRelations = Prisma.MeetingGetPayload<{
  include: typeof MEETING_WITH_RELATIONS;
}>;

export interface MeetingParticipantConflict {
  employeeId: string;
  fullName: string;
  jobTitle: string | null;
  email: string;
  conflicts: Array<{
    meetingId: string;
    title: string;
    startAt: string;
    endAt: string;
    timeZone: string;
    location: string | null;
  }>;
}

export interface MeetingConflictCheckResult {
  hasConflicts: boolean;
  conflictCount: number;
  checkedParticipantCount: number;
  resolvedParticipantIds: string[];
  conflictingEmployees: MeetingParticipantConflict[];
}

export function resolveEffectiveTimeZone(
  requestedTimeZone: string | undefined,
  env: AppEnv,
): string {
  const defaultTz = isValidIanaTimeZone(env.ORG_TIMEZONE)
    ? env.ORG_TIMEZONE
    : 'UTC';
  if (!requestedTimeZone) {
    return defaultTz;
  }
  if (!isValidIanaTimeZone(requestedTimeZone)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Invalid IANA time zone: ${requestedTimeZone}`,
    );
  }
  return requestedTimeZone;
}

export function formatDateKeyFromParts(
  year: number,
  month: number,
  day: number,
): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): {
  year: number;
  month: number;
  day: number;
} {
  const [yStr, mStr, dStr] = dateKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > getDaysInMonth(year, month)
  ) {
    throw new AppError(400, 'VALIDATION_ERROR', `Invalid calendar date: ${dateKey}`);
  }
  return { year, month, day };
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0, 0));
  return formatDateKeyFromParts(
    utc.getUTCFullYear(),
    utc.getUTCMonth() + 1,
    utc.getUTCDate(),
  );
}

export function toOrgDateKey(date: Date, timeZone: string): string {
  const parts = getZonedDateParts(date, timeZone);
  return formatDateKeyFromParts(parts.year, parts.month, parts.day);
}

function getDateKeyRangeBoundsUtc(
  fromKey: string,
  toKey: string,
  timeZone: string,
): { rangeStart: Date; rangeEndExclusive: Date } {
  const from = parseDateKey(fromKey);
  const toNextKey = addDaysToDateKey(toKey, 1);
  const toNext = parseDateKey(toNextKey);
  const rangeStart = zonedWallClockToUtc(from.year, from.month, from.day, 0, timeZone);
  const rangeEndExclusive = zonedWallClockToUtc(
    toNext.year,
    toNext.month,
    toNext.day,
    0,
    timeZone,
  );
  return { rangeStart, rangeEndExclusive };
}

function parseStartAndEndOrThrow(startIso: string, endIso: string): {
  startAt: Date;
  endAt: Date;
} {
  const startAt = new Date(startIso);
  const endAt = new Date(endIso);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid startAt or endAt timestamp');
  }
  if (endAt.getTime() <= startAt.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Meeting end time must be after start time',
    );
  }
  return { startAt, endAt };
}

function validateOptionalExternalUrl(
  rawUrl: string | null | undefined,
  env: AppEnv,
): string | null | undefined {
  if (rawUrl === undefined) return undefined;
  if (rawUrl === null) return null;
  const result = validateExternalUrl(rawUrl, env);
  if (!result.isValid || !result.normalizedUrl) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      result.error ?? 'Invalid external meeting URL',
    );
  }
  return result.normalizedUrl;
}

function resolveSubmissionWindowConfig(params: {
  submissionOpensAt: Date | null;
  submissionClosesAt: Date | null;
  startAt: Date;
  isPublishingOrScheduled: boolean;
  now: Date;
}): {
  submissionOpensAt: Date | null;
  submissionClosesAt: Date | null;
  submissionStatus: MeetingSubmissionStatus;
} {
  let submissionOpensAt = params.submissionOpensAt;
  const submissionClosesAt = params.submissionClosesAt;

  if (submissionOpensAt && !submissionClosesAt) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'submissionClosesAt is required when submissionOpensAt is specified',
    );
  }

  if (!submissionClosesAt) {
    return {
      submissionOpensAt: null,
      submissionClosesAt: null,
      submissionStatus: MeetingSubmissionStatus.NOT_OPEN,
    };
  }

  if (submissionOpensAt && submissionClosesAt.getTime() <= submissionOpensAt.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Submission closing deadline must be after submission opening time',
    );
  }

  if (submissionClosesAt.getTime() > params.startAt.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Submission closing deadline cannot be after the meeting start time',
    );
  }

  if (params.isPublishingOrScheduled) {
    if (!submissionOpensAt) {
      submissionOpensAt = params.now;
    }
    if (submissionClosesAt.getTime() <= params.now.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Submission closing deadline must be in the future',
      );
    }
    if (submissionClosesAt.getTime() <= submissionOpensAt.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Submission closing deadline must be after submission opening time',
      );
    }
    const submissionStatus =
      params.now.getTime() >= submissionOpensAt.getTime()
        ? MeetingSubmissionStatus.OPEN
        : MeetingSubmissionStatus.NOT_OPEN;
    return {
      submissionOpensAt,
      submissionClosesAt,
      submissionStatus,
    };
  }

  return {
    submissionOpensAt,
    submissionClosesAt,
    submissionStatus: MeetingSubmissionStatus.NOT_OPEN,
  };
}

async function validateDepartmentIdInTx(
  tx: Prisma.TransactionClient,
  departmentId: string | null | undefined,
  organizationId: string,
): Promise<string | null | undefined> {
  if (departmentId === undefined) return undefined;
  if (departmentId === null) return null;

  const team = await tx.team.findFirst({
    where: {
      id: departmentId,
      organizationId,
    },
    select: { id: true, name: true, status: true },
  });
  if (!team) {
    throw new AppError(404, 'NOT_FOUND', 'Selected department/team was not found');
  }
  if (team.status !== 'ACTIVE') {
    throw new AppError(
      400,
      'TEAM_INACTIVE',
      `Department/team "${team.name}" is inactive`,
    );
  }
  return team.id;
}

async function getActorOrThrow(actorId: string) {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: {
      id: true,
      organizationId: true,
      fullName: true,
      role: true,
      isActive: true,
    },
  });
  if (!actor || !actor.isActive) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authenticated user not found or inactive');
  }
  return actor;
}

async function resolveParticipantIdsInTx(
  tx: Prisma.TransactionClient,
  organizationId: string,
  participantIds: string[] | undefined,
  teamIds: string[] | undefined,
  options?: { allowEmpty?: boolean },
): Promise<string[]> {
  const resolvedSet = new Set<string>(participantIds ?? []);

  const uniqueTeamIds = Array.from(new Set(teamIds ?? []));
  if (uniqueTeamIds.length > 0) {
    const teams = await tx.team.findMany({
      where: {
        id: { in: uniqueTeamIds },
        organizationId,
      },
      select: {
        id: true,
        name: true,
        status: true,
        memberships: {
          where: {
            isActive: true,
            employee: {
              organizationId,
              isActive: true,
              role: UserRole.EMPLOYEE,
            },
          },
          select: {
            employeeId: true,
          },
        },
      },
    });

    if (teams.length !== uniqueTeamIds.length) {
      throw new AppError(404, 'NOT_FOUND', 'One or more selected teams were not found');
    }

    for (const team of teams) {
      if (team.status !== 'ACTIVE') {
        throw new AppError(
          400,
          'TEAM_INACTIVE',
          `Cannot schedule meeting using inactive team "${team.name}"`,
        );
      }
      if (team.memberships.length === 0) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `Team "${team.name}" has no active eligible employees`,
        );
      }
      for (const m of team.memberships) {
        resolvedSet.add(m.employeeId);
      }
    }
  }

  const uniqueParticipantIds = Array.from(resolvedSet);
  if (uniqueParticipantIds.length === 0) {
    if (options?.allowEmpty) {
      return [];
    }
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Select at least one active employee participant',
    );
  }

  const users = await tx.user.findMany({
    where: {
      id: { in: uniqueParticipantIds },
      organizationId,
      role: UserRole.EMPLOYEE,
      isActive: true,
    },
    select: { id: true },
  });

  if (users.length !== uniqueParticipantIds.length) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'One or more selected participants are inactive or not eligible organization employees',
    );
  }

  return uniqueParticipantIds;
}

export async function findParticipantConflictsInDb(
  db: Prisma.TransactionClient | typeof prisma,
  params: {
    organizationId: string;
    startAt: Date;
    endAt: Date;
    participantIds: string[];
    excludeMeetingId?: string;
  },
): Promise<MeetingConflictCheckResult> {
  if (params.participantIds.length === 0) {
    return {
      hasConflicts: false,
      conflictCount: 0,
      checkedParticipantCount: 0,
      resolvedParticipantIds: [],
      conflictingEmployees: [],
    };
  }

  const overlappingMeetings = await db.meeting.findMany({
    where: {
      organizationId: params.organizationId,
      status: MeetingStatus.SCHEDULED,
      ...(params.excludeMeetingId ? { id: { not: params.excludeMeetingId } } : {}),
      startAt: { lt: params.endAt },
      endAt: { gt: params.startAt },
      participants: {
        some: {
          employeeId: { in: params.participantIds },
        },
      },
    },
    orderBy: { startAt: 'asc' },
    select: {
      id: true,
      title: true,
      startAt: true,
      endAt: true,
      timeZone: true,
      location: true,
      participants: {
        where: {
          employeeId: { in: params.participantIds },
        },
        select: {
          employeeId: true,
          employee: {
            select: {
              id: true,
              fullName: true,
              jobTitle: true,
              email: true,
            },
          },
        },
      },
    },
  });

  const byEmployee = new Map<string, MeetingParticipantConflict>();
  let conflictCount = 0;

  for (const meeting of overlappingMeetings) {
    for (const part of meeting.participants) {
      conflictCount += 1;
      let entry = byEmployee.get(part.employeeId);
      if (!entry) {
        entry = {
          employeeId: part.employee.id,
          fullName: part.employee.fullName,
          jobTitle: part.employee.jobTitle,
          email: part.employee.email,
          conflicts: [],
        };
        byEmployee.set(part.employeeId, entry);
      }
      entry.conflicts.push({
        meetingId: meeting.id,
        title: meeting.title,
        startAt: meeting.startAt.toISOString(),
        endAt: meeting.endAt.toISOString(),
        timeZone: meeting.timeZone,
        location: meeting.location,
      });
    }
  }

  const conflictingEmployees = Array.from(byEmployee.values()).sort((a, b) =>
    a.fullName.localeCompare(b.fullName),
  );

  return {
    hasConflicts: conflictingEmployees.length > 0,
    conflictCount,
    checkedParticipantCount: params.participantIds.length,
    resolvedParticipantIds: params.participantIds,
    conflictingEmployees,
  };
}

function buildSnapshotFromMeeting(
  meeting: MeetingWithRelations,
  effectiveTz: string,
): MeetingNotificationSnapshot {
  return {
    id: meeting.id,
    organizationId: meeting.organizationId,
    title: meeting.title,
    description: meeting.description,
    objective: meeting.objective,
    startAt: meeting.startAt,
    endAt: meeting.endAt,
    submissionClosesAt: meeting.submissionClosesAt,
    timeZone: meeting.timeZone || effectiveTz,
    location: meeting.location,
    externalUrl: meeting.externalUrl,
    scheduleVersion: meeting.scheduleVersion,
    createdById: meeting.createdById,
    organizerName: meeting.createdBy.fullName,
    participantIds: meeting.participants.map(p => p.employeeId),
    participantNames: meeting.participants.map(p => p.employee.fullName),
    cancellationReason: meeting.cancellationReason,
  };
}

function serializeMeeting(
  meeting: MeetingWithRelations,
  effectiveTimeZone: string,
  now = new Date(),
  options?: { redactParticipants?: boolean },
) {
  const isInProgress =
    meeting.status === MeetingStatus.SCHEDULED &&
    now.getTime() >= meeting.startAt.getTime() &&
    now.getTime() < meeting.endAt.getTime();
  const isPast = meeting.endAt.getTime() < now.getTime();
  const effectiveSubmissionStatus = computeEffectiveSubmissionStatus(meeting, now);

  return {
    id: meeting.id,
    organizationId: meeting.organizationId,
    title: meeting.title,
    description: meeting.description,
    objective: meeting.objective,
    departmentId: meeting.departmentId,
    department: meeting.department,
    startAt: meeting.startAt.toISOString(),
    endAt: meeting.endAt.toISOString(),
    submissionOpensAt: meeting.submissionOpensAt
      ? meeting.submissionOpensAt.toISOString()
      : null,
    submissionClosesAt: meeting.submissionClosesAt
      ? meeting.submissionClosesAt.toISOString()
      : null,
    timeZone: meeting.timeZone || effectiveTimeZone,
    dateKey: toOrgDateKey(meeting.startAt, meeting.timeZone || effectiveTimeZone),
    location: meeting.location,
    externalUrl: meeting.externalUrl,
    meetingLink: meeting.externalUrl,
    status: meeting.status,
    meetingStatus: meeting.status,
    submissionStatus: effectiveSubmissionStatus,
    scheduleVersion: meeting.scheduleVersion,
    isInProgress,
    isPast,
    organizerId: meeting.createdById,
    organizer: meeting.createdBy,
    createdById: meeting.createdById,
    createdBy: meeting.createdBy,
    publishedAt: meeting.publishedAt ? meeting.publishedAt.toISOString() : null,
    publishedBy: meeting.publishedBy,
    closedAt: meeting.closedAt ? meeting.closedAt.toISOString() : null,
    closedBy: meeting.closedBy,
    closureReason: meeting.closureReason,
    reportGeneratedAt: meeting.reportGeneratedAt
      ? meeting.reportGeneratedAt.toISOString()
      : null,
    cancelledAt: meeting.cancelledAt ? meeting.cancelledAt.toISOString() : null,
    cancelledBy: meeting.cancelledBy,
    cancellationReason: meeting.cancellationReason,
    completedAt: meeting.completedAt ? meeting.completedAt.toISOString() : null,
    completedBy: meeting.completedBy,
    submissionCount: meeting._count?.submissions ?? 0,
    participantCount: meeting.participants.length,
    participants: meeting.participants.map(p => ({
      id: p.id,
      employeeId: p.employeeId,
      status: p.status,
      notifiedAt: p.notifiedAt ? p.notifiedAt.toISOString() : null,
      addedAt: p.addedAt.toISOString(),
      employee: options?.redactParticipants
        ? {
            id: p.employee.id,
            fullName: p.employee.fullName,
            jobTitle: p.employee.jobTitle,
            isActive: p.employee.isActive,
          }
        : p.employee,
    })),
    createdAt: meeting.createdAt.toISOString(),
    updatedAt: meeting.updatedAt.toISOString(),
  };
}

export async function checkMeetingConflicts(
  input: CheckMeetingConflictsInput,
  actorId: string,
) {
  const actor = await getActorOrThrow(actorId);
  const { startAt, endAt } = parseStartAndEndOrThrow(input.startAt, input.endAt);

  return prisma.$transaction(async tx => {
    const resolvedParticipantIds = await resolveParticipantIdsInTx(
      tx,
      actor.organizationId,
      input.participantIds,
      input.teamIds,
      { allowEmpty: true },
    );

    return findParticipantConflictsInDb(tx, {
      organizationId: actor.organizationId,
      startAt,
      endAt,
      participantIds: resolvedParticipantIds,
      excludeMeetingId: input.excludeMeetingId,
    });
  });
}

export async function createMeeting(
  input: CreateMeetingInput,
  actorId: string,
  env: AppEnv,
  options?: { defaultStatus?: 'DRAFT' | 'SCHEDULED' },
) {
  const actor = await getActorOrThrow(actorId);
  const { startAt, endAt } = parseStartAndEndOrThrow(input.startAt, input.endAt);
  const effectiveTz = resolveEffectiveTimeZone(input.timeZone, env);
  const rawExternalUrl =
    input.externalUrl !== undefined ? input.externalUrl : input.meetingLink;
  const normalizedUrl = validateOptionalExternalUrl(rawExternalUrl, env);

  const isDraft =
    input.isDraft === true ||
    input.status === 'DRAFT' ||
    (input.status === undefined && options?.defaultStatus === 'DRAFT');
  const targetStatus = isDraft ? MeetingStatus.DRAFT : MeetingStatus.SCHEDULED;
  const now = new Date();

  const rawOpensAt = input.submissionOpensAt
    ? new Date(input.submissionOpensAt)
    : null;
  const rawClosesAt = input.submissionClosesAt
    ? new Date(input.submissionClosesAt)
    : null;
  const windowConfig = resolveSubmissionWindowConfig({
    submissionOpensAt: rawOpensAt,
    submissionClosesAt: rawClosesAt,
    startAt,
    isPublishingOrScheduled: !isDraft,
    now,
  });

  const result = await prisma.$transaction(async tx => {
    if (input.clientRequestId) {
      const existingDup = await tx.meeting.findUnique({
        where: { clientRequestId: input.clientRequestId },
        include: MEETING_WITH_RELATIONS,
      });
      if (existingDup && existingDup.organizationId === actor.organizationId) {
        const participantIds = existingDup.participants.map(p => p.employeeId);
        const conflicts = await findParticipantConflictsInDb(tx, {
          organizationId: actor.organizationId,
          startAt: existingDup.startAt,
          endAt: existingDup.endAt,
          participantIds,
          excludeMeetingId: existingDup.id,
        });
        return {
          meeting: existingDup,
          resolvedParticipantIds: participantIds,
          conflicts,
          wasIdempotentReplay: true,
        };
      }
    }

    const validatedDepartmentId = await validateDepartmentIdInTx(
      tx,
      input.departmentId,
      actor.organizationId,
    );

    const resolvedParticipantIds = await resolveParticipantIdsInTx(
      tx,
      actor.organizationId,
      input.participantIds,
      input.teamIds,
      { allowEmpty: isDraft },
    );

    const conflicts =
      resolvedParticipantIds.length > 0
        ? await findParticipantConflictsInDb(tx, {
            organizationId: actor.organizationId,
            startAt,
            endAt,
            participantIds: resolvedParticipantIds,
          })
        : {
            hasConflicts: false,
            conflictCount: 0,
            checkedParticipantCount: 0,
            resolvedParticipantIds: [],
            conflictingEmployees: [],
          };

    const created = await tx.meeting.create({
      data: {
        organizationId: actor.organizationId,
        title: input.title,
        description: input.description ?? null,
        objective: input.objective ?? null,
        departmentId: validatedDepartmentId ?? null,
        startAt,
        endAt,
        submissionOpensAt: windowConfig.submissionOpensAt,
        submissionClosesAt: windowConfig.submissionClosesAt,
        submissionStatus: windowConfig.submissionStatus,
        timeZone: effectiveTz,
        location: input.location ?? null,
        externalUrl: normalizedUrl ?? null,
        status: targetStatus,
        scheduleVersion: 1,
        clientRequestId: input.clientRequestId ?? null,
        createdById: actor.id,
        publishedAt: isDraft ? null : now,
        publishedById: isDraft ? null : actor.id,
        participants: {
          create: resolvedParticipantIds.map(employeeId => ({
            employeeId,
            addedById: actor.id,
          })),
        },
      },
      include: MEETING_WITH_RELATIONS,
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: created.id,
      actorId: actor.id,
      action: MeetingAuditAction.MEETING_CREATED,
      summary: `${actor.fullName} created ${isDraft ? 'draft ' : ''}meeting "${created.title}"`,
      metadata: {
        status: created.status,
        submissionStatus: created.submissionStatus,
        participantCount: resolvedParticipantIds.length,
      },
    });

    if (!isDraft) {
      const snapshot = buildSnapshotFromMeeting(created, effectiveTz);
      await notifyMeetingCreatedInTx(tx, snapshot);
      await scheduleMeetingRemindersInTx(tx, {
        meetingId: created.id,
        organizationId: actor.organizationId,
        startAt: created.startAt,
        scheduleVersion: created.scheduleVersion,
        recipientIds: [actor.id, ...resolvedParticipantIds],
        env,
      });
    }

    return {
      meeting: created,
      resolvedParticipantIds,
      conflicts,
      wasIdempotentReplay: false,
    };
  });

  if (!result.wasIdempotentReplay && result.meeting.status === MeetingStatus.SCHEDULED) {
    publishMeetingRealtimeEvent('meeting:created', {
      organizationId: actor.organizationId,
      meetingId: result.meeting.id,
      title: result.meeting.title,
      status: result.meeting.status,
      startAt: result.meeting.startAt.toISOString(),
      endAt: result.meeting.endAt.toISOString(),
      actorId: actor.id,
      participantUserIds: result.resolvedParticipantIds,
    });
  }

  return {
    meeting: serializeMeeting(result.meeting, effectiveTz),
    conflicts: result.conflicts,
  };
}

export async function publishMeeting(
  meetingId: string,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const now = new Date();

  const result = await prisma.$transaction(async tx => {
    const existing = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      include: MEETING_WITH_RELATIONS,
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }

    // Idempotent publish retry: already scheduled & published -> no duplicate notifications
    if (existing.status === MeetingStatus.SCHEDULED && existing.publishedAt) {
      const participantIds = existing.participants.map(p => p.employeeId);
      const conflicts = await findParticipantConflictsInDb(tx, {
        organizationId: actor.organizationId,
        startAt: existing.startAt,
        endAt: existing.endAt,
        participantIds,
        excludeMeetingId: existing.id,
      });
      return {
        meeting: existing,
        participantIds,
        conflicts,
        wasIdempotentReplay: true,
      };
    }

    if (existing.status !== MeetingStatus.DRAFT) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        `Cannot publish a meeting with status ${existing.status.toLowerCase()}`,
      );
    }

    if (existing.endAt.getTime() <= existing.startAt.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Meeting end time must be after start time',
      );
    }

    if (existing.endAt.getTime() <= now.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Cannot publish a meeting whose end time is in the past',
      );
    }

    const participantIds = existing.participants.map(p => p.employeeId);
    if (participantIds.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Select at least one active employee participant before publishing',
      );
    }

    const activeParticipants = await tx.user.findMany({
      where: {
        id: { in: participantIds },
        organizationId: actor.organizationId,
        role: UserRole.EMPLOYEE,
        isActive: true,
      },
      select: { id: true },
    });
    if (activeParticipants.length !== participantIds.length) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'One or more participants are inactive or no longer eligible',
      );
    }

    const windowConfig = resolveSubmissionWindowConfig({
      submissionOpensAt: existing.submissionOpensAt,
      submissionClosesAt: existing.submissionClosesAt,
      startAt: existing.startAt,
      isPublishingOrScheduled: true,
      now,
    });

    const conflicts = await findParticipantConflictsInDb(tx, {
      organizationId: actor.organizationId,
      startAt: existing.startAt,
      endAt: existing.endAt,
      participantIds,
      excludeMeetingId: existing.id,
    });

    const published = await tx.meeting.update({
      where: { id: existing.id },
      data: {
        status: MeetingStatus.SCHEDULED,
        publishedAt: now,
        publishedById: actor.id,
        submissionOpensAt: windowConfig.submissionOpensAt,
        submissionClosesAt: windowConfig.submissionClosesAt,
        submissionStatus: windowConfig.submissionStatus,
      },
      include: MEETING_WITH_RELATIONS,
    });

    const effectiveTz = resolveEffectiveTimeZone(published.timeZone, env);
    const snapshot = buildSnapshotFromMeeting(published, effectiveTz);
    await notifyMeetingCreatedInTx(tx, snapshot);
    await scheduleMeetingRemindersInTx(tx, {
      meetingId: published.id,
      organizationId: actor.organizationId,
      startAt: published.startAt,
      scheduleVersion: published.scheduleVersion,
      recipientIds: [published.createdById, ...participantIds],
      env,
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: published.id,
      actorId: actor.id,
      action: MeetingAuditAction.MEETING_PUBLISHED,
      summary: `${actor.fullName} published meeting "${published.title}"`,
      metadata: {
        participantCount: participantIds.length,
        submissionStatus: published.submissionStatus,
        submissionClosesAt: published.submissionClosesAt?.toISOString() ?? null,
      },
    });

    if (published.submissionStatus === MeetingSubmissionStatus.OPEN) {
      await recordMeetingAuditEventInTx(tx, {
        organizationId: actor.organizationId,
        meetingId: published.id,
        actorId: actor.id,
        action: MeetingAuditAction.SUBMISSIONS_OPENED,
        summary: `Submission window opened for "${published.title}"`,
      });
    }

    return {
      meeting: published,
      participantIds,
      conflicts,
      wasIdempotentReplay: false,
    };
  });

  const effectiveTz = resolveEffectiveTimeZone(result.meeting.timeZone, env);
  if (!result.wasIdempotentReplay) {
    publishMeetingRealtimeEvent('meeting:created', {
      organizationId: actor.organizationId,
      meetingId: result.meeting.id,
      title: result.meeting.title,
      status: result.meeting.status,
      startAt: result.meeting.startAt.toISOString(),
      endAt: result.meeting.endAt.toISOString(),
      actorId: actor.id,
      participantUserIds: result.participantIds,
    });
    publishMeetingRealtimeEvent('meeting:published', {
      organizationId: actor.organizationId,
      meetingId: result.meeting.id,
      title: result.meeting.title,
      status: result.meeting.status,
      startAt: result.meeting.startAt.toISOString(),
      endAt: result.meeting.endAt.toISOString(),
      actorId: actor.id,
      participantUserIds: result.participantIds,
    });
  }

  return {
    meeting: serializeMeeting(result.meeting, effectiveTz, now),
    conflicts: result.conflicts,
  };
}

export async function listMeetings(
  query: ListMeetingsQuery,
  actorId: string,
  scope: 'ADMIN' | 'EMPLOYEE',
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const effectiveTz = resolveEffectiveTimeZone(undefined, env);
  const now = new Date();

  const where: Prisma.MeetingWhereInput = {
    organizationId: actor.organizationId,
  };

  if (scope === 'EMPLOYEE') {
    where.participants = {
      some: {
        employeeId: actor.id,
      },
    };
    if (query.status === 'DRAFT') {
      return {
        items: [],
        meta: {
          page: query.page,
          limit: query.limit,
          total: 0,
          hasMore: false,
          timeZone: effectiveTz,
        },
      };
    }
  } else if (query.participantId) {
    where.participants = {
      some: {
        employeeId: query.participantId,
      },
    };
  }

  if (query.status && query.status !== 'ALL') {
    where.status = query.status;
  } else if (scope === 'EMPLOYEE') {
    where.status = { not: MeetingStatus.DRAFT };
  }

  if (query.submissionStatus && query.submissionStatus !== 'ALL') {
    where.submissionStatus = query.submissionStatus;
  }

  if (query.departmentId) {
    where.departmentId = query.departmentId;
  }

  if (query.search && query.search.trim().length > 0) {
    const q = query.search.trim();
    where.OR = [
      { title: { contains: q, mode: 'insensitive' } },
      { description: { contains: q, mode: 'insensitive' } },
      { objective: { contains: q, mode: 'insensitive' } },
      { location: { contains: q, mode: 'insensitive' } },
    ];
  }

  let orderBy: Prisma.MeetingOrderByWithRelationInput[] = [{ startAt: 'asc' }];

  if (query.view === 'upcoming') {
    if (!query.status) {
      where.status = MeetingStatus.SCHEDULED;
    }
    where.endAt = { gte: now };
    orderBy = [{ startAt: 'asc' }];
  } else if (query.view === 'past') {
    if (!query.status) {
      where.AND = [
        {
          OR: [
            { endAt: { lt: now } },
            { status: { in: [MeetingStatus.COMPLETED, MeetingStatus.CANCELLED] } },
          ],
        },
      ];
    } else if (query.status === MeetingStatus.SCHEDULED) {
      where.endAt = { lt: now };
    }
    orderBy = [{ startAt: 'desc' }];
  } else if (query.view === 'date') {
    const dateKey = query.date ?? toOrgDateKey(now, effectiveTz);
    const { rangeStart, rangeEndExclusive } = getDateKeyRangeBoundsUtc(
      dateKey,
      dateKey,
      effectiveTz,
    );
    where.startAt = { lt: rangeEndExclusive };
    where.endAt = { gt: rangeStart };
    orderBy = [{ startAt: 'asc' }];
  } else if (query.view === 'range') {
    const fromKey = query.from ?? toOrgDateKey(now, effectiveTz);
    const toKey = query.to ?? fromKey;
    const { rangeStart, rangeEndExclusive } = getDateKeyRangeBoundsUtc(
      fromKey,
      toKey,
      effectiveTz,
    );
    if (rangeEndExclusive.getTime() <= rangeStart.getTime()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid date range');
    }
    where.startAt = { lt: rangeEndExclusive };
    where.endAt = { gt: rangeStart };
    orderBy = [{ startAt: 'asc' }];
  } else {
    orderBy = [{ startAt: 'desc' }];
  }

  const skip = (query.page - 1) * query.limit;
  const [total, rows] = await Promise.all([
    prisma.meeting.count({ where }),
    prisma.meeting.findMany({
      where,
      orderBy,
      skip,
      take: query.limit,
      include: MEETING_WITH_RELATIONS,
    }),
  ]);

  return {
    items: rows.map(row => serializeMeeting(row, effectiveTz, now)),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + rows.length < total,
      timeZone: effectiveTz,
    },
  };
}

export async function getMeetingCalendar(
  query: MeetingCalendarQuery,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const effectiveTz = resolveEffectiveTimeZone(undefined, env);
  const now = new Date();
  const todayParts = getZonedDateParts(now, effectiveTz);
  const todayDateKey = formatDateKeyFromParts(
    todayParts.year,
    todayParts.month,
    todayParts.day,
  );

  let fromKey: string;
  let toKey: string;
  let year = query.year ?? todayParts.year;
  let month = query.month ?? todayParts.month;

  if (query.mode === 'week') {
    const baseKey = query.weekStart ?? query.selectedDate ?? todayDateKey;
    const baseParsed = parseDateKey(baseKey);
    const noonUtc = new Date(
      Date.UTC(baseParsed.year, baseParsed.month - 1, baseParsed.day, 12, 0, 0, 0),
    );
    const dayOfWeek = noonUtc.getUTCDay(); // 0=Sun .. 6=Sat
    fromKey = query.weekStart ?? addDaysToDateKey(baseKey, -dayOfWeek);
    toKey = addDaysToDateKey(fromKey, 6);
    year = parseDateKey(fromKey).year;
    month = parseDateKey(fromKey).month;
  } else {
    if (query.selectedDate && !query.year && !query.month) {
      const parsedSel = parseDateKey(query.selectedDate);
      year = parsedSel.year;
      month = parsedSel.month;
    }
    const lastDay = getDaysInMonth(year, month);
    fromKey = formatDateKeyFromParts(year, month, 1);
    toKey = formatDateKeyFromParts(year, month, lastDay);
  }

  const { rangeStart, rangeEndExclusive } = getDateKeyRangeBoundsUtc(
    fromKey,
    toKey,
    effectiveTz,
  );

  const where: Prisma.MeetingWhereInput = {
    organizationId: actor.organizationId,
    startAt: { lt: rangeEndExclusive },
    endAt: { gt: rangeStart },
  };

  if (actor.role === UserRole.EMPLOYEE) {
    where.participants = {
      some: {
        employeeId: actor.id,
      },
    };
  }

  if (query.status !== 'ALL') {
    where.status = query.status;
  } else if (actor.role === UserRole.EMPLOYEE) {
    where.status = { not: MeetingStatus.DRAFT };
  }

  const rows = await prisma.meeting.findMany({
    where,
    orderBy: [{ startAt: 'asc' }],
    include: MEETING_WITH_RELATIONS,
  });

  const serialized = rows.map(row => serializeMeeting(row, effectiveTz, now));

  const dayMarkers: Record<
    string,
    {
      dateKey: string;
      total: number;
      scheduled: number;
      completed: number;
      cancelled: number;
    }
  > = {};
  const meetingsByDate: Record<string, typeof serialized> = {};

  for (const item of serialized) {
    const startKey = toOrgDateKey(new Date(item.startAt), effectiveTz);
    const endMinusOne = new Date(new Date(item.endAt).getTime() - 1);
    const endKey = toOrgDateKey(endMinusOne, effectiveTz);

    const touchedKeys: string[] = [];
    let cursor = startKey < fromKey ? fromKey : startKey;
    const maxKey = endKey > toKey ? toKey : endKey;
    let safety = 0;
    while (cursor <= maxKey && safety < 35) {
      touchedKeys.push(cursor);
      cursor = addDaysToDateKey(cursor, 1);
      safety += 1;
    }
    if (touchedKeys.length === 0 && startKey >= fromKey && startKey <= toKey) {
      touchedKeys.push(startKey);
    }

    for (const dateKey of touchedKeys) {
      if (!dayMarkers[dateKey]) {
        dayMarkers[dateKey] = {
          dateKey,
          total: 0,
          scheduled: 0,
          completed: 0,
          cancelled: 0,
        };
      }
      dayMarkers[dateKey].total += 1;
      if (item.status === MeetingStatus.SCHEDULED) {
        dayMarkers[dateKey].scheduled += 1;
      } else if (item.status === MeetingStatus.COMPLETED) {
        dayMarkers[dateKey].completed += 1;
      } else if (item.status === MeetingStatus.CANCELLED) {
        dayMarkers[dateKey].cancelled += 1;
      }

      if (!meetingsByDate[dateKey]) {
        meetingsByDate[dateKey] = [];
      }
      meetingsByDate[dateKey].push(item);
    }
  }

  const selectedDateKey =
    query.selectedDate ??
    (todayDateKey >= fromKey && todayDateKey <= toKey ? todayDateKey : fromKey);

  return {
    mode: query.mode,
    year,
    month,
    fromDateKey: fromKey,
    toDateKey: toKey,
    todayDateKey,
    selectedDateKey,
    timeZone: effectiveTz,
    dayMarkers,
    selectedDateMeetings: meetingsByDate[selectedDateKey] ?? [],
    meetings: serialized,
  };
}

export async function getMeetingDetails(
  meetingId: string,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const effectiveTz = resolveEffectiveTimeZone(undefined, env);
  const now = new Date();

  const meeting = await prisma.meeting.findFirst({
    where: {
      id: meetingId,
      organizationId: actor.organizationId,
    },
    include: MEETING_WITH_RELATIONS,
  });

  if (!meeting) {
    throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
  }

  if (actor.role === UserRole.EMPLOYEE) {
    if (meeting.status === MeetingStatus.DRAFT) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }
    const isInvited = meeting.participants.some(p => p.employeeId === actor.id);
    if (!isInvited) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to view this meeting',
      );
    }

    const mySubmissions = await prisma.meetingSubmission.findMany({
      where: {
        meetingId: meeting.id,
        employeeId: actor.id,
        deletedAt: null,
      },
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        employee: {
          select: {
            id: true,
            fullName: true,
            jobTitle: true,
            isActive: true,
            teamMemberships: {
              where: { isActive: true },
              orderBy: [{ isPrimary: 'desc' }, { joinedAt: 'asc' }],
              select: {
                isPrimary: true,
                team: { select: { id: true, name: true } },
              },
            },
          },
        },
        reviewedBy: { select: { id: true, fullName: true } },
        reviewHistory: {
          orderBy: { createdAt: 'desc' },
          include: { reviewedBy: { select: { id: true, fullName: true } } },
        },
      },
    });

    return {
      meeting: serializeMeeting(meeting, effectiveTz, now),
      mySubmissions: mySubmissions.map(s => serializeMeetingSubmission(s)),
    };
  }

  const summary = await computeMeetingReportSummaryInTx(prisma, meeting.id);

  return {
    meeting: serializeMeeting(meeting, effectiveTz, now),
    submissionSummary: summary.emailSummary,
  };
}

export async function listMyMeetings(
  query: ListMyMeetingsQuery,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const effectiveTz = resolveEffectiveTimeZone(undefined, env);
  const now = new Date();

  const andConditions: Prisma.MeetingWhereInput[] = [
    { organizationId: actor.organizationId },
    { status: { not: MeetingStatus.DRAFT } },
    { participants: { some: { employeeId: actor.id } } },
  ];

  if (query.search && query.search.trim().length > 0) {
    const q = query.search.trim();
    andConditions.push({
      OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { objective: { contains: q, mode: 'insensitive' } },
        { location: { contains: q, mode: 'insensitive' } },
      ],
    });
  }

  let orderBy: Prisma.MeetingOrderByWithRelationInput[] = [{ startAt: 'asc' }];

  if (query.filter === 'upcoming') {
    andConditions.push({ status: MeetingStatus.SCHEDULED, endAt: { gte: now } });
  } else if (
    query.filter === 'open' ||
    query.filter === 'open_for_discussion'
  ) {
    andConditions.push({
      status: MeetingStatus.SCHEDULED,
      submissionStatus: {
        in: [MeetingSubmissionStatus.OPEN, MeetingSubmissionStatus.NOT_OPEN],
      },
      submissionClosesAt: { gt: now },
      OR: [
        { submissionOpensAt: null },
        { submissionOpensAt: { lte: now } },
      ],
    });
  } else if (
    query.filter === 'closed' ||
    query.filter === 'closed_submissions'
  ) {
    andConditions.push({
      OR: [
        { submissionStatus: MeetingSubmissionStatus.CLOSED },
        { submissionClosesAt: { lte: now } },
        { status: { in: [MeetingStatus.CANCELLED, MeetingStatus.COMPLETED] } },
      ],
    });
    orderBy = [{ startAt: 'desc' }];
  } else if (query.filter === 'past') {
    andConditions.push({
      OR: [
        { endAt: { lt: now } },
        { status: { in: [MeetingStatus.COMPLETED, MeetingStatus.CANCELLED] } },
      ],
    });
    orderBy = [{ startAt: 'desc' }];
  } else {
    orderBy = [{ startAt: 'desc' }];
  }

  const where: Prisma.MeetingWhereInput = { AND: andConditions };
  const skip = (query.page - 1) * query.limit;

  const [total, rows] = await Promise.all([
    prisma.meeting.count({ where }),
    prisma.meeting.findMany({
      where,
      orderBy,
      skip,
      take: query.limit,
      include: MEETING_WITH_RELATIONS,
    }),
  ]);

  const meetingIds = rows.map(r => r.id);
  const myCounts =
    meetingIds.length === 0
      ? []
      : await prisma.meetingSubmission.groupBy({
          by: ['meetingId'],
          where: {
            meetingId: { in: meetingIds },
            employeeId: actor.id,
            deletedAt: null,
          },
          _count: { id: true },
        });
  const countMap = new Map(myCounts.map(c => [c.meetingId, c._count.id]));

  return {
    items: rows.map(row => ({
      ...serializeMeeting(row, effectiveTz, now, { redactParticipants: true }),
      mySubmissionCount: countMap.get(row.id) ?? 0,
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + rows.length < total,
      timeZone: effectiveTz,
    },
  };
}

export async function getMyMeetingDetails(
  meetingId: string,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const effectiveTz = resolveEffectiveTimeZone(undefined, env);
  const now = new Date();

  const meeting = await prisma.meeting.findFirst({
    where: {
      id: meetingId,
      organizationId: actor.organizationId,
    },
    include: MEETING_WITH_RELATIONS,
  });

  if (!meeting || meeting.status === MeetingStatus.DRAFT) {
    throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
  }

  const isInvited = meeting.participants.some(p => p.employeeId === actor.id);
  if (!isInvited) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You do not have permission to view this meeting',
    );
  }

  const mySubmissions = await prisma.meetingSubmission.findMany({
    where: {
      meetingId: meeting.id,
      employeeId: actor.id,
      deletedAt: null,
    },
    orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    include: {
      employee: {
        select: {
          id: true,
          fullName: true,
          jobTitle: true,
          isActive: true,
          teamMemberships: {
            where: { isActive: true },
            orderBy: [{ isPrimary: 'desc' }, { joinedAt: 'asc' }],
            select: {
              isPrimary: true,
              team: { select: { id: true, name: true } },
            },
          },
        },
      },
      reviewedBy: { select: { id: true, fullName: true } },
      reviewHistory: {
        orderBy: { createdAt: 'desc' },
        include: { reviewedBy: { select: { id: true, fullName: true } } },
      },
    },
  });

  const serialized = serializeMeeting(meeting, effectiveTz, now, {
    redactParticipants: true,
  });

  return {
    meeting: serialized,
    submissionWindow: {
      opensAt: serialized.submissionOpensAt,
      closesAt: serialized.submissionClosesAt,
      status: serialized.submissionStatus,
    },
    mySubmissions: mySubmissions.map(s => serializeMeetingSubmission(s)),
  };
}

export async function updateMeeting(
  meetingId: string,
  input: UpdateMeetingInput,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const rawExternalUrl =
    input.externalUrl !== undefined ? input.externalUrl : input.meetingLink;
  const normalizedUrl = validateOptionalExternalUrl(rawExternalUrl, env);
  const requestedTz = input.timeZone
    ? resolveEffectiveTimeZone(input.timeZone, env)
    : undefined;
  const now = new Date();

  const result = await prisma.$transaction(async tx => {
    const existing = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      include: {
        participants: { select: { employeeId: true } },
      },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }

    if (
      existing.status !== MeetingStatus.DRAFT &&
      existing.status !== MeetingStatus.SCHEDULED
    ) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        `Cannot edit a meeting that is ${existing.status.toLowerCase()}`,
      );
    }

    const isDraft = existing.status === MeetingStatus.DRAFT;

    const startAt = input.startAt ? new Date(input.startAt) : existing.startAt;
    const endAt = input.endAt ? new Date(input.endAt) : existing.endAt;
    if (
      Number.isNaN(startAt.getTime()) ||
      Number.isNaN(endAt.getTime()) ||
      endAt.getTime() <= startAt.getTime()
    ) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Meeting end time must be after start time',
      );
    }

    const validatedDepartmentId = await validateDepartmentIdInTx(
      tx,
      input.departmentId,
      actor.organizationId,
    );

    const nextOpensAt =
      input.submissionOpensAt !== undefined
        ? input.submissionOpensAt
          ? new Date(input.submissionOpensAt)
          : null
        : existing.submissionOpensAt;
    const nextClosesAt =
      input.submissionClosesAt !== undefined
        ? input.submissionClosesAt
          ? new Date(input.submissionClosesAt)
          : null
        : existing.submissionClosesAt;

    const submissionWindowChanged =
      input.submissionOpensAt !== undefined ||
      input.submissionClosesAt !== undefined ||
      startAt.getTime() !== existing.startAt.getTime();

    let nextSubmissionStatus = existing.submissionStatus;
    let resolvedOpensAt = nextOpensAt;
    let resolvedClosesAt = nextClosesAt;

    if (submissionWindowChanged) {
      if (
        !isDraft &&
        existing.submissionStatus === MeetingSubmissionStatus.CLOSED &&
        (input.submissionOpensAt !== undefined ||
          input.submissionClosesAt !== undefined)
      ) {
        throw new AppError(
          400,
          'INVALID_STATE_TRANSITION',
          'Submission window is closed. Use reopen-submissions to extend the deadline.',
        );
      }

      if (
        existing.submissionStatus !== MeetingSubmissionStatus.CLOSED &&
        (resolvedOpensAt || resolvedClosesAt)
      ) {
        const windowConfig = resolveSubmissionWindowConfig({
          submissionOpensAt: resolvedOpensAt,
          submissionClosesAt: resolvedClosesAt,
          startAt,
          isPublishingOrScheduled: !isDraft,
          now,
        });
        resolvedOpensAt = windowConfig.submissionOpensAt;
        resolvedClosesAt = windowConfig.submissionClosesAt;
        nextSubmissionStatus = windowConfig.submissionStatus;
      } else if (!resolvedOpensAt && !resolvedClosesAt) {
        nextSubmissionStatus = MeetingSubmissionStatus.NOT_OPEN;
      }
    }

    const previousParticipantIds = existing.participants.map(p => p.employeeId);
    const shouldReplaceParticipants =
      input.participantIds !== undefined || input.teamIds !== undefined;

    const nextParticipantIds = shouldReplaceParticipants
      ? await resolveParticipantIdsInTx(
          tx,
          actor.organizationId,
          input.participantIds,
          input.teamIds,
          { allowEmpty: isDraft },
        )
      : previousParticipantIds;

    const conflicts =
      nextParticipantIds.length > 0
        ? await findParticipantConflictsInDb(tx, {
            organizationId: actor.organizationId,
            startAt,
            endAt,
            participantIds: nextParticipantIds,
            excludeMeetingId: meetingId,
          })
        : {
            hasConflicts: false,
            conflictCount: 0,
            checkedParticipantCount: 0,
            resolvedParticipantIds: [],
            conflictingEmployees: [],
          };

    const timeChanged =
      startAt.getTime() !== existing.startAt.getTime() ||
      endAt.getTime() !== existing.endAt.getTime();
    const detailsChanged =
      (input.title !== undefined && input.title !== existing.title) ||
      (input.description !== undefined &&
        (input.description ?? null) !== (existing.description ?? null)) ||
      (input.objective !== undefined &&
        (input.objective ?? null) !== (existing.objective ?? null)) ||
      (input.location !== undefined &&
        (input.location ?? null) !== (existing.location ?? null)) ||
      (normalizedUrl !== undefined &&
        (normalizedUrl ?? null) !== (existing.externalUrl ?? null)) ||
      (requestedTz !== undefined && requestedTz !== existing.timeZone);

    const nextScheduleVersion =
      !isDraft && timeChanged
        ? existing.scheduleVersion + 1
        : existing.scheduleVersion;

    let toRemove: string[] = [];
    let toAdd: string[] = [];

    if (shouldReplaceParticipants) {
      const nextSet = new Set(nextParticipantIds);
      const prevSet = new Set(previousParticipantIds);
      toRemove = previousParticipantIds.filter(id => !nextSet.has(id));
      toAdd = nextParticipantIds.filter(id => !prevSet.has(id));

      if (toRemove.length > 0) {
        await tx.meetingParticipant.deleteMany({
          where: {
            meetingId,
            employeeId: { in: toRemove },
          },
        });
      }

      if (toAdd.length > 0) {
        await tx.meetingParticipant.createMany({
          data: toAdd.map(employeeId => ({
            meetingId,
            employeeId,
            addedById: actor.id,
          })),
        });
      }
    }

    const closesAtChanged =
      (resolvedClosesAt?.getTime() ?? null) !==
      (existing.submissionClosesAt?.getTime() ?? null);

    const updated = await tx.meeting.update({
      where: { id: meetingId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.objective !== undefined ? { objective: input.objective } : {}),
        ...(validatedDepartmentId !== undefined
          ? { departmentId: validatedDepartmentId }
          : {}),
        ...(input.startAt !== undefined ? { startAt } : {}),
        ...(input.endAt !== undefined ? { endAt } : {}),
        ...(submissionWindowChanged
          ? {
              submissionOpensAt: resolvedOpensAt,
              submissionClosesAt: resolvedClosesAt,
              submissionStatus: nextSubmissionStatus,
              ...(closesAtChanged ? { submissionReminderSentAt: null } : {}),
            }
          : {}),
        ...(requestedTz !== undefined ? { timeZone: requestedTz } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(normalizedUrl !== undefined ? { externalUrl: normalizedUrl } : {}),
        ...(!isDraft && timeChanged
          ? { scheduleVersion: nextScheduleVersion }
          : {}),
      },
      include: MEETING_WITH_RELATIONS,
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: updated.id,
      actorId: actor.id,
      action: MeetingAuditAction.MEETING_UPDATED,
      summary: `${actor.fullName} updated ${isDraft ? 'draft ' : ''}meeting "${updated.title}"`,
    });

    if (!isDraft) {
      const effectiveUpdateTz = resolveEffectiveTimeZone(updated.timeZone, env);
      const snapshot = buildSnapshotFromMeeting(updated, effectiveUpdateTz);
      const revisionTag = `v${nextScheduleVersion}_${Date.now()}`;
      const toAddSet = new Set(toAdd);
      const retainedIds = nextParticipantIds.filter(id => !toAddSet.has(id));

      if (toRemove.length > 0) {
        const cancelTargets = toRemove.filter(id => id !== updated.createdById);
        if (cancelTargets.length > 0) {
          await cancelMeetingRemindersInTx(tx, {
            meetingId: updated.id,
            recipientIds: cancelTargets,
            reason: 'Employee removed from meeting',
          });
        }
        await notifyMeetingParticipantsRemovedInTx(
          tx,
          snapshot,
          toRemove.filter(id => id !== updated.createdById),
          revisionTag,
        );
      }

      if (timeChanged) {
        await cancelMeetingRemindersInTx(tx, {
          meetingId: updated.id,
          reason: 'Meeting rescheduled',
        });
        await scheduleMeetingRemindersInTx(tx, {
          meetingId: updated.id,
          organizationId: actor.organizationId,
          startAt: updated.startAt,
          scheduleVersion: nextScheduleVersion,
          recipientIds: [updated.createdById, ...nextParticipantIds],
          env,
        });

        await notifyMeetingRescheduledInTx(tx, snapshot, {
          previousStartAt: existing.startAt,
          previousEndAt: existing.endAt,
          recipientIds: Array.from(
            new Set([updated.createdById, actor.id, ...retainedIds]),
          ),
        });

        if (toAdd.length > 0) {
          await notifyMeetingParticipantsAddedInTx(
            tx,
            snapshot,
            toAdd.filter(id => id !== updated.createdById && id !== actor.id),
            revisionTag,
          );
        }
      } else {
        if (toAdd.length > 0) {
          await scheduleMeetingRemindersInTx(tx, {
            meetingId: updated.id,
            organizationId: actor.organizationId,
            startAt: updated.startAt,
            scheduleVersion: nextScheduleVersion,
            recipientIds: toAdd,
            env,
          });
          await notifyMeetingParticipantsAddedInTx(
            tx,
            snapshot,
            toAdd.filter(id => id !== updated.createdById && id !== actor.id),
            revisionTag,
          );
        }

        if (detailsChanged) {
          await notifyMeetingUpdatedDetailsInTx(
            tx,
            snapshot,
            Array.from(new Set([updated.createdById, actor.id, ...retainedIds])),
            revisionTag,
          );
        }
      }
    }

    return {
      meeting: updated,
      isDraft,
      nextParticipantIds,
      previousParticipantIds,
      conflicts,
    };
  });

  const effectiveTz = resolveEffectiveTimeZone(result.meeting.timeZone, env);

  if (!result.isDraft) {
    publishMeetingRealtimeEvent('meeting:updated', {
      organizationId: actor.organizationId,
      meetingId: result.meeting.id,
      title: result.meeting.title,
      status: result.meeting.status,
      startAt: result.meeting.startAt.toISOString(),
      endAt: result.meeting.endAt.toISOString(),
      actorId: actor.id,
      participantUserIds: result.nextParticipantIds,
      previousParticipantUserIds: result.previousParticipantIds,
    });
  }

  return {
    meeting: serializeMeeting(result.meeting, effectiveTz, now),
    conflicts: result.conflicts,
  };
}

export async function updateMeetingParticipants(
  meetingId: string,
  input: UpdateMeetingParticipantsInput,
  actorId: string,
  env: AppEnv,
) {
  return updateMeeting(
    meetingId,
    {
      participantIds: input.participantIds,
      teamIds: input.teamIds,
    },
    actorId,
    env,
  );
}

export async function cancelMeeting(
  meetingId: string,
  input: CancelMeetingInput,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const now = new Date();

  const result = await prisma.$transaction(async tx => {
    const existing = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      select: { id: true, status: true, submissionStatus: true },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }
    if (existing.status === MeetingStatus.CANCELLED) {
      throw new AppError(400, 'INVALID_STATE_TRANSITION', 'Meeting is already cancelled');
    }
    if (existing.status === MeetingStatus.COMPLETED) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        'Completed meetings cannot be cancelled',
      );
    }

    const wasDraft = existing.status === MeetingStatus.DRAFT;

    const cancelled = await tx.meeting.update({
      where: { id: meetingId },
      data: {
        status: MeetingStatus.CANCELLED,
        cancelledAt: now,
        cancelledById: actor.id,
        cancellationReason: input.reason ?? null,
        ...(existing.submissionStatus !== MeetingSubmissionStatus.CLOSED
          ? {
              submissionStatus: MeetingSubmissionStatus.CLOSED,
              closedAt: now,
              closedById: actor.id,
              closureReason: input.reason ?? 'Meeting cancelled',
            }
          : {}),
      },
      include: MEETING_WITH_RELATIONS,
    });

    await cancelMeetingRemindersInTx(tx, {
      meetingId: cancelled.id,
      reason: 'Meeting cancelled',
      now,
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: cancelled.id,
      actorId: actor.id,
      action: MeetingAuditAction.MEETING_CANCELLED,
      summary: `${actor.fullName} cancelled meeting "${cancelled.title}"`,
      metadata: input.reason ? { reason: input.reason } : undefined,
    });

    if (!wasDraft) {
      const cancelTz = resolveEffectiveTimeZone(cancelled.timeZone, env);
      await notifyMeetingCancelledInTx(
        tx,
        buildSnapshotFromMeeting(cancelled, cancelTz),
        actor.id,
      );
    }

    return { cancelled, wasDraft };
  });

  const effectiveTz = resolveEffectiveTimeZone(result.cancelled.timeZone, env);
  const participantUserIds = result.cancelled.participants.map(p => p.employeeId);

  if (!result.wasDraft) {
    publishMeetingRealtimeEvent('meeting:cancelled', {
      organizationId: actor.organizationId,
      meetingId: result.cancelled.id,
      title: result.cancelled.title,
      status: result.cancelled.status,
      startAt: result.cancelled.startAt.toISOString(),
      endAt: result.cancelled.endAt.toISOString(),
      actorId: actor.id,
      participantUserIds,
    });
  }

  return {
    meeting: serializeMeeting(result.cancelled, effectiveTz, now),
  };
}

export async function completeMeeting(
  meetingId: string,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const now = new Date();

  const updated = await prisma.$transaction(async tx => {
    const existing = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      select: { id: true, status: true, submissionStatus: true },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }
    if (existing.status === MeetingStatus.DRAFT) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        'Draft meetings must be published before being marked completed',
      );
    }
    if (existing.status === MeetingStatus.CANCELLED) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        'Cancelled meetings cannot be marked completed',
      );
    }
    if (existing.status === MeetingStatus.COMPLETED) {
      throw new AppError(400, 'INVALID_STATE_TRANSITION', 'Meeting is already completed');
    }

    const completed = await tx.meeting.update({
      where: { id: meetingId },
      data: {
        status: MeetingStatus.COMPLETED,
        completedAt: now,
        completedById: actor.id,
        ...(existing.submissionStatus !== MeetingSubmissionStatus.CLOSED
          ? {
              submissionStatus: MeetingSubmissionStatus.CLOSED,
              closedAt: now,
              closedById: actor.id,
              closureReason: 'Meeting completed',
            }
          : {}),
      },
      include: MEETING_WITH_RELATIONS,
    });

    await cancelMeetingRemindersInTx(tx, {
      meetingId: completed.id,
      reason: 'Meeting marked completed',
      now,
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: completed.id,
      actorId: actor.id,
      action: MeetingAuditAction.MEETING_COMPLETED,
      summary: `${actor.fullName} marked meeting "${completed.title}" as completed`,
    });

    return completed;
  });

  const effectiveTz = resolveEffectiveTimeZone(updated.timeZone, env);
  const participantUserIds = updated.participants.map(p => p.employeeId);

  publishMeetingRealtimeEvent('meeting:completed', {
    organizationId: actor.organizationId,
    meetingId: updated.id,
    title: updated.title,
    status: updated.status,
    startAt: updated.startAt.toISOString(),
    endAt: updated.endAt.toISOString(),
    actorId: actor.id,
    participantUserIds,
  });

  return {
    meeting: serializeMeeting(updated, effectiveTz, now),
  };
}

export async function closeMeetingSubmissionsInTx(
  tx: Prisma.TransactionClient,
  params: {
    meetingId: string;
    organizationId?: string;
    closedById: string | null;
    reason: string | null;
    isAutomated: boolean;
    now: Date;
    defaultTimeZone: string;
  },
): Promise<{
  closed: boolean;
  meeting: MeetingWithRelations | null;
}> {
  const claimed = await tx.meeting.updateMany({
    where: {
      id: params.meetingId,
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      status: MeetingStatus.SCHEDULED,
      submissionStatus: {
        in: [MeetingSubmissionStatus.NOT_OPEN, MeetingSubmissionStatus.OPEN],
      },
    },
    data: {
      submissionStatus: MeetingSubmissionStatus.CLOSED,
      closedAt: params.now,
      closedById: params.closedById,
      closureReason: params.reason,
      reportGeneratedAt: params.now,
      closureNotificationSentAt: params.now,
    },
  });

  if (claimed.count !== 1) {
    return { closed: false, meeting: null };
  }

  const meeting = await tx.meeting.findUnique({
    where: { id: params.meetingId },
    include: MEETING_WITH_RELATIONS,
  });
  if (!meeting) {
    return { closed: false, meeting: null };
  }

  const summary = await computeMeetingReportSummaryInTx(tx, meeting.id);
  const effectiveTz = meeting.timeZone || params.defaultTimeZone;
  const snapshot = buildSnapshotFromMeeting(meeting, effectiveTz);
  const tag = `${meeting.closedAt?.toISOString() ?? params.now.toISOString()}:v${meeting.scheduleVersion}`;

  await notifyMeetingSubmissionsClosedInTx(tx, snapshot, tag);
  await notifyMeetingReportReadyInTx(
    tx,
    snapshot,
    summary.emailSummary,
    tag,
  );

  await recordMeetingAuditEventInTx(tx, {
    organizationId: meeting.organizationId,
    meetingId: meeting.id,
    actorId: params.closedById,
    action: params.isAutomated
      ? MeetingAuditAction.SUBMISSIONS_CLOSED_AUTO
      : MeetingAuditAction.SUBMISSIONS_CLOSED_EARLY,
    summary: params.isAutomated
      ? `Submission window automatically closed at deadline for "${meeting.title}"`
      : `Admin closed submission window early for "${meeting.title}"`,
    metadata: {
      reason: params.reason,
      totalSubmissions: summary.emailSummary.totalSubmissions,
      submittedEmployees: summary.emailSummary.submittedEmployees,
      totalInvited: summary.emailSummary.totalInvited,
    },
  });

  await recordMeetingAuditEventInTx(tx, {
    organizationId: meeting.organizationId,
    meetingId: meeting.id,
    actorId: params.closedById,
    action: MeetingAuditAction.REPORT_GENERATED,
    summary: `Consolidated meeting agenda report generated for "${meeting.title}"`,
    metadata: { ...summary.emailSummary },
  });

  return { closed: true, meeting };
}

export async function closeMeetingSubmissionsEarly(
  meetingId: string,
  input: CloseSubmissionsInput,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const now = new Date();
  const effectiveTzDefault = resolveEffectiveTimeZone(undefined, env);

  const closedMeeting = await prisma.$transaction(async tx => {
    const existing = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      select: { id: true, status: true, submissionStatus: true },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }
    if (existing.status !== MeetingStatus.SCHEDULED) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        `Cannot close submissions for a ${existing.status.toLowerCase()} meeting`,
      );
    }
    if (existing.submissionStatus === MeetingSubmissionStatus.CLOSED) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        'Submission window is already closed',
      );
    }

    const res = await closeMeetingSubmissionsInTx(tx, {
      meetingId: existing.id,
      organizationId: actor.organizationId,
      closedById: actor.id,
      reason: input.reason ?? 'Closed early by admin',
      isAutomated: false,
      now,
      defaultTimeZone: effectiveTzDefault,
    });

    if (!res.closed || !res.meeting) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        'Submission window is already closed',
      );
    }

    return res.meeting;
  });

  const effectiveTz = resolveEffectiveTimeZone(closedMeeting.timeZone, env);
  publishMeetingRealtimeEvent('meeting:submissions_closed', {
    organizationId: actor.organizationId,
    meetingId: closedMeeting.id,
    title: closedMeeting.title,
    status: closedMeeting.status,
    startAt: closedMeeting.startAt.toISOString(),
    endAt: closedMeeting.endAt.toISOString(),
    actorId: actor.id,
    participantUserIds: closedMeeting.participants.map(p => p.employeeId),
  });

  return {
    meeting: serializeMeeting(closedMeeting, effectiveTz, now),
  };
}

export async function reopenMeetingSubmissions(
  meetingId: string,
  input: ReopenSubmissionsInput,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActorOrThrow(actorId);
  const now = new Date();
  const newDeadline = new Date(input.submissionClosesAt);

  if (Number.isNaN(newDeadline.getTime()) || newDeadline.getTime() <= now.getTime()) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'New submission closing deadline must be in the future',
    );
  }

  const updated = await prisma.$transaction(async tx => {
    const existing = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      include: MEETING_WITH_RELATIONS,
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }

    if (existing.status !== MeetingStatus.SCHEDULED) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        `Cannot reopen submissions for a ${existing.status.toLowerCase()} meeting`,
      );
    }

    if (existing.startAt.getTime() <= now.getTime()) {
      throw new AppError(
        400,
        'INVALID_STATE_TRANSITION',
        'Cannot reopen submissions after the meeting has started',
      );
    }

    if (newDeadline.getTime() > existing.startAt.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Submission closing deadline cannot be after the meeting start time',
      );
    }

    const reopened = await tx.meeting.update({
      where: { id: existing.id },
      data: {
        submissionStatus: MeetingSubmissionStatus.OPEN,
        submissionOpensAt: existing.submissionOpensAt ?? now,
        submissionClosesAt: newDeadline,
        closedAt: null,
        closedById: null,
        closureReason: null,
        submissionReminderSentAt: null,
        reportGeneratedAt: null,
        closureNotificationSentAt: null,
      },
      include: MEETING_WITH_RELATIONS,
    });

    const effectiveTz = resolveEffectiveTimeZone(reopened.timeZone, env);
    const snapshot = buildSnapshotFromMeeting(reopened, effectiveTz);
    await notifyMeetingSubmissionsReopenedInTx(
      tx,
      snapshot,
      `${now.toISOString()}:${newDeadline.toISOString()}`,
      input.reason,
    );

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: reopened.id,
      actorId: actor.id,
      action: MeetingAuditAction.SUBMISSIONS_REOPENED,
      summary: `${actor.fullName} reopened submission window for "${reopened.title}"`,
      metadata: {
        reason: input.reason,
        newSubmissionClosesAt: newDeadline.toISOString(),
      },
    });

    return reopened;
  });

  const effectiveTz = resolveEffectiveTimeZone(updated.timeZone, env);
  publishMeetingRealtimeEvent('meeting:submissions_reopened', {
    organizationId: actor.organizationId,
    meetingId: updated.id,
    title: updated.title,
    status: updated.status,
    startAt: updated.startAt.toISOString(),
    endAt: updated.endAt.toISOString(),
    actorId: actor.id,
    participantUserIds: updated.participants.map(p => p.employeeId),
  });

  return {
    meeting: serializeMeeting(updated, effectiveTz, now),
  };
}
