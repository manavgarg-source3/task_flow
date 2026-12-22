import {
  MeetingAuditAction,
  MeetingStatus,
  MeetingSubmissionStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { AppEnv } from '../../config/env';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import { validateExternalUrl } from '../../utils/urlValidator';
import {
  CreateMeetingSubmissionInput,
  ListMeetingSubmissionsQuery,
  ReviewMeetingSubmissionInput,
  UpdateMeetingSubmissionInput,
} from './meetings.schema';

export interface NormalizedAttachmentRef {
  url: string;
  label: string | null;
  domain: string;
}

export async function recordMeetingAuditEventInTx(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    meetingId: string;
    submissionId?: string | null;
    actorId?: string | null;
    action: MeetingAuditAction;
    summary: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.meetingAuditEvent.create({
    data: {
      organizationId: params.organizationId,
      meetingId: params.meetingId,
      submissionId: params.submissionId ?? null,
      actorId: params.actorId ?? null,
      action: params.action,
      summary: params.summary.slice(0, 300),
      metadata: params.metadata
        ? (params.metadata as Prisma.InputJsonValue)
        : undefined,
    },
  });
}

export function validateSubmissionAttachments(
  attachments: Array<{ url: string; label?: string | null }> | null | undefined,
  env: AppEnv,
): NormalizedAttachmentRef[] | null | undefined {
  if (attachments === undefined) return undefined;
  if (attachments === null) return null;

  return attachments.map((item, idx) => {
    const check = validateExternalUrl(item.url, env);
    if (!check.isValid || !check.normalizedUrl || !check.domain) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        check.error ?? 'Invalid attachment URL',
        [{ field: `attachments[${idx}].url`, issue: check.error ?? 'Invalid URL' }],
      );
    }
    return {
      url: check.normalizedUrl,
      label: item.label?.trim() || null,
      domain: check.domain,
    };
  });
}

export function computeEffectiveSubmissionStatus(
  meeting: {
    status: MeetingStatus;
    submissionStatus: MeetingSubmissionStatus;
    submissionOpensAt: Date | null;
    submissionClosesAt: Date | null;
  },
  now = new Date(),
): MeetingSubmissionStatus {
  if (
    meeting.status === MeetingStatus.CANCELLED ||
    meeting.status === MeetingStatus.COMPLETED
  ) {
    return MeetingSubmissionStatus.CLOSED;
  }
  if (meeting.status === MeetingStatus.DRAFT) {
    return MeetingSubmissionStatus.NOT_OPEN;
  }
  if (meeting.submissionStatus === MeetingSubmissionStatus.CLOSED) {
    return MeetingSubmissionStatus.CLOSED;
  }
  if (!meeting.submissionClosesAt) {
    return meeting.submissionStatus;
  }
  if (now.getTime() >= meeting.submissionClosesAt.getTime()) {
    return MeetingSubmissionStatus.CLOSED;
  }
  if (
    meeting.submissionOpensAt &&
    now.getTime() < meeting.submissionOpensAt.getTime()
  ) {
    return MeetingSubmissionStatus.NOT_OPEN;
  }
  return MeetingSubmissionStatus.OPEN;
}

const SUBMISSION_INCLUDE = {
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
  reviewedBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
  reviewHistory: {
    orderBy: { createdAt: 'desc' },
    include: {
      reviewedBy: {
        select: { id: true, fullName: true },
      },
    },
  },
} satisfies Prisma.MeetingSubmissionInclude;

type SubmissionWithRelations = Prisma.MeetingSubmissionGetPayload<{
  include: typeof SUBMISSION_INCLUDE;
}>;

export function serializeMeetingSubmission(
  sub: SubmissionWithRelations,
  options?: { includeReviewHistory?: boolean },
) {
  const departments = sub.employee.teamMemberships.map(m => ({
    id: m.team.id,
    name: m.team.name,
    isPrimary: m.isPrimary,
  }));

  return {
    id: sub.id,
    meetingId: sub.meetingId,
    employeeId: sub.employeeId,
    employee: {
      id: sub.employee.id,
      fullName: sub.employee.fullName,
      jobTitle: sub.employee.jobTitle,
      isActive: sub.employee.isActive,
      departments,
    },
    submissionType: sub.submissionType,
    title: sub.title,
    description: sub.description,
    category: sub.category,
    attachments: Array.isArray(sub.attachments) ? sub.attachments : [],
    reviewStatus: sub.reviewStatus,
    reviewRemarks: sub.reviewRemarks,
    reviewedBy: sub.reviewedBy,
    reviewedAt: sub.reviewedAt ? sub.reviewedAt.toISOString() : null,
    submittedAt: sub.submittedAt.toISOString(),
    createdAt: sub.createdAt.toISOString(),
    updatedAt: sub.updatedAt.toISOString(),
    ...(options?.includeReviewHistory
      ? {
          reviewHistory: sub.reviewHistory.map(h => ({
            id: h.id,
            previousStatus: h.previousStatus,
            newStatus: h.newStatus,
            remarks: h.remarks,
            reviewedBy: h.reviewedBy,
            createdAt: h.createdAt.toISOString(),
          })),
        }
      : {}),
  };
}

async function getActiveActorOrThrow(actorId: string) {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: {
      id: true,
      organizationId: true,
      role: true,
      isActive: true,
      fullName: true,
    },
  });
  if (!actor || !actor.isActive) {
    throw new AppError(
      401,
      'UNAUTHORIZED',
      'Authenticated user not found or inactive',
    );
  }
  return actor;
}

async function ensureMeetingSubmissionWindowOpenInTx(
  tx: Prisma.TransactionClient,
  meeting: {
    id: string;
    organizationId: string;
    status: MeetingStatus;
    submissionStatus: MeetingSubmissionStatus;
    submissionOpensAt: Date | null;
    submissionClosesAt: Date | null;
  },
  now: Date,
): Promise<void> {
  if (meeting.status !== MeetingStatus.SCHEDULED) {
    throw new AppError(
      400,
      'INVALID_STATE_TRANSITION',
      `Submissions are not accepted when meeting status is ${meeting.status.toLowerCase()}`,
    );
  }

  if (meeting.submissionStatus === MeetingSubmissionStatus.CLOSED) {
    throw new AppError(
      400,
      'EDIT_WINDOW_EXPIRED',
      'The submission window for this meeting is closed',
    );
  }

  if (!meeting.submissionClosesAt) {
    throw new AppError(
      400,
      'INVALID_STATE_TRANSITION',
      'This meeting does not have an open submission window',
    );
  }

  if (
    meeting.submissionOpensAt &&
    now.getTime() < meeting.submissionOpensAt.getTime()
  ) {
    throw new AppError(
      400,
      'INVALID_STATE_TRANSITION',
      'The submission window has not opened yet',
    );
  }

  if (now.getTime() >= meeting.submissionClosesAt.getTime()) {
    throw new AppError(
      400,
      'EDIT_WINDOW_EXPIRED',
      'The submission deadline for this meeting has passed',
    );
  }

  // If worker hasn't flipped NOT_OPEN -> OPEN yet and opening time has arrived, transition atomically
  if (meeting.submissionStatus === MeetingSubmissionStatus.NOT_OPEN) {
    const flipped = await tx.meeting.updateMany({
      where: {
        id: meeting.id,
        status: MeetingStatus.SCHEDULED,
        submissionStatus: MeetingSubmissionStatus.NOT_OPEN,
      },
      data: { submissionStatus: MeetingSubmissionStatus.OPEN },
    });
    if (flipped.count === 1) {
      await recordMeetingAuditEventInTx(tx, {
        organizationId: meeting.organizationId,
        meetingId: meeting.id,
        actorId: null,
        action: MeetingAuditAction.SUBMISSIONS_OPENED,
        summary: 'Submission window opened automatically on schedule',
      });
    }
  }
}

export async function createMeetingSubmission(
  meetingId: string,
  input: CreateMeetingSubmissionInput,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActiveActorOrThrow(actorId);
  if (actor.role !== UserRole.EMPLOYEE) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only invited employees can submit meeting agenda items',
    );
  }

  const normalizedAttachments = validateSubmissionAttachments(
    input.attachments,
    env,
  );
  const now = new Date();

  const created = await prisma.$transaction(async tx => {
    const meeting = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      include: {
        participants: {
          where: { employeeId: actor.id },
          select: { id: true },
        },
      },
    });

    if (!meeting || meeting.status === MeetingStatus.DRAFT) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }

    if (meeting.participants.length === 0) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You are not an invited participant of this meeting',
      );
    }

    if (input.clientRequestId) {
      const existingDup = await tx.meetingSubmission.findUnique({
        where: { clientRequestId: input.clientRequestId },
        include: SUBMISSION_INCLUDE,
      });
      if (
        existingDup &&
        existingDup.meetingId === meetingId &&
        existingDup.employeeId === actor.id &&
        existingDup.deletedAt === null
      ) {
        return existingDup;
      }
    }

    await ensureMeetingSubmissionWindowOpenInTx(tx, meeting, now);

    const row = await tx.meetingSubmission.create({
      data: {
        organizationId: actor.organizationId,
        meetingId: meeting.id,
        employeeId: actor.id,
        submissionType: input.submissionType,
        title: input.title,
        description: input.description,
        category: input.category ?? null,
        attachments:
          normalizedAttachments && normalizedAttachments.length > 0
            ? (normalizedAttachments as unknown as Prisma.InputJsonValue)
            : undefined,
        submittedAt: now,
        clientRequestId: input.clientRequestId ?? null,
      },
      include: SUBMISSION_INCLUDE,
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: meeting.id,
      submissionId: row.id,
      actorId: actor.id,
      action: MeetingAuditAction.SUBMISSION_CREATED,
      summary: `${actor.fullName} submitted ${input.submissionType.toLowerCase().replace('_', ' ')}: ${input.title}`,
      metadata: { submissionType: input.submissionType },
    });

    return row;
  });

  return {
    submission: serializeMeetingSubmission(created),
  };
}

export async function updateMeetingSubmission(
  meetingId: string,
  submissionId: string,
  input: UpdateMeetingSubmissionInput,
  actorId: string,
  env: AppEnv,
) {
  const actor = await getActiveActorOrThrow(actorId);
  if (
    input.submissionType === undefined &&
    input.title === undefined &&
    input.description === undefined &&
    input.category === undefined &&
    input.attachments === undefined
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Provide at least one field to update',
    );
  }

  const normalizedAttachments = validateSubmissionAttachments(
    input.attachments,
    env,
  );
  const now = new Date();

  const updated = await prisma.$transaction(async tx => {
    const meeting = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      include: {
        participants: {
          where: { employeeId: actor.id },
          select: { id: true },
        },
      },
    });

    if (!meeting || meeting.status === MeetingStatus.DRAFT) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }

    if (meeting.participants.length === 0) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You are not an invited participant of this meeting',
      );
    }

    const existing = await tx.meetingSubmission.findFirst({
      where: {
        id: submissionId,
        meetingId: meeting.id,
        organizationId: actor.organizationId,
        deletedAt: null,
      },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Submission not found');
    }

    if (existing.employeeId !== actor.id) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You can only edit your own submissions',
      );
    }

    await ensureMeetingSubmissionWindowOpenInTx(tx, meeting, now);

    const row = await tx.meetingSubmission.update({
      where: { id: existing.id },
      data: {
        ...(input.submissionType !== undefined
          ? { submissionType: input.submissionType }
          : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(normalizedAttachments !== undefined
          ? {
              attachments:
                normalizedAttachments && normalizedAttachments.length > 0
                  ? (normalizedAttachments as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
            }
          : {}),
      },
      include: SUBMISSION_INCLUDE,
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: meeting.id,
      submissionId: row.id,
      actorId: actor.id,
      action: MeetingAuditAction.SUBMISSION_UPDATED,
      summary: `${actor.fullName} updated submission "${row.title}"`,
    });

    return row;
  });

  return {
    submission: serializeMeetingSubmission(updated),
  };
}

export async function deleteMeetingSubmission(
  meetingId: string,
  submissionId: string,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const now = new Date();

  await prisma.$transaction(async tx => {
    const meeting = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      include: {
        participants: {
          where: { employeeId: actor.id },
          select: { id: true },
        },
      },
    });

    if (!meeting || meeting.status === MeetingStatus.DRAFT) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }

    if (meeting.participants.length === 0) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You are not an invited participant of this meeting',
      );
    }

    const existing = await tx.meetingSubmission.findFirst({
      where: {
        id: submissionId,
        meetingId: meeting.id,
        organizationId: actor.organizationId,
        deletedAt: null,
      },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Submission not found');
    }

    if (existing.employeeId !== actor.id) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You can only delete your own submissions',
      );
    }

    await ensureMeetingSubmissionWindowOpenInTx(tx, meeting, now);

    await tx.meetingSubmission.update({
      where: { id: existing.id },
      data: {
        deletedAt: now,
        deletedById: actor.id,
      },
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: meeting.id,
      submissionId: existing.id,
      actorId: actor.id,
      action: MeetingAuditAction.SUBMISSION_DELETED,
      summary: `${actor.fullName} deleted submission "${existing.title}"`,
    });
  });

  return { deleted: true, id: submissionId };
}

export async function listMyMeetingSubmissions(
  meetingId: string,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  const meeting = await prisma.meeting.findFirst({
    where: {
      id: meetingId,
      organizationId: actor.organizationId,
    },
    include: {
      participants: {
        where: { employeeId: actor.id },
        select: { id: true },
      },
    },
  });

  if (!meeting || meeting.status === MeetingStatus.DRAFT) {
    throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
  }

  if (actor.role === UserRole.EMPLOYEE && meeting.participants.length === 0) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'You are not an invited participant of this meeting',
    );
  }

  const rows = await prisma.meetingSubmission.findMany({
    where: {
      meetingId: meeting.id,
      employeeId: actor.id,
      deletedAt: null,
    },
    orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    include: SUBMISSION_INCLUDE,
  });

  return {
    submissionStatus: computeEffectiveSubmissionStatus(meeting),
    submissions: rows.map(r => serializeMeetingSubmission(r)),
  };
}

export async function listAdminMeetingSubmissions(
  meetingId: string,
  query: ListMeetingSubmissionsQuery,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  if (actor.role !== UserRole.ADMIN) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only admins can view all meeting submissions',
    );
  }

  const meeting = await prisma.meeting.findFirst({
    where: {
      id: meetingId,
      organizationId: actor.organizationId,
    },
    select: {
      id: true,
      status: true,
      submissionStatus: true,
      submissionOpensAt: true,
      submissionClosesAt: true,
    },
  });

  if (!meeting) {
    throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
  }

  const where: Prisma.MeetingSubmissionWhereInput = {
    meetingId: meeting.id,
    organizationId: actor.organizationId,
    deletedAt: null,
    ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    ...(query.submissionType && query.submissionType !== 'ALL'
      ? { submissionType: query.submissionType }
      : {}),
    ...(query.reviewStatus && query.reviewStatus !== 'ALL'
      ? { reviewStatus: query.reviewStatus }
      : {}),
    ...(query.search && query.search.trim().length > 0
      ? {
          OR: [
            { title: { contains: query.search.trim(), mode: 'insensitive' } },
            {
              description: {
                contains: query.search.trim(),
                mode: 'insensitive',
              },
            },
            {
              category: { contains: query.search.trim(), mode: 'insensitive' },
            },
            {
              employee: {
                fullName: {
                  contains: query.search.trim(),
                  mode: 'insensitive',
                },
              },
            },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, rows] = await Promise.all([
    prisma.meetingSubmission.count({ where }),
    prisma.meetingSubmission.findMany({
      where,
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
      include: SUBMISSION_INCLUDE,
    }),
  ]);

  return {
    submissionStatus: computeEffectiveSubmissionStatus(meeting),
    items: rows.map(r =>
      serializeMeetingSubmission(r, { includeReviewHistory: true }),
    ),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + rows.length < total,
    },
  };
}

export async function reviewMeetingSubmission(
  meetingId: string,
  submissionId: string,
  input: ReviewMeetingSubmissionInput,
  actorId: string,
) {
  const actor = await getActiveActorOrThrow(actorId);
  if (actor.role !== UserRole.ADMIN) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only admins can review meeting submissions',
    );
  }

  const now = new Date();

  const updated = await prisma.$transaction(async tx => {
    const meeting = await tx.meeting.findFirst({
      where: {
        id: meetingId,
        organizationId: actor.organizationId,
      },
      select: { id: true, status: true },
    });

    if (!meeting) {
      throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
    }

    const existing = await tx.meetingSubmission.findFirst({
      where: {
        id: submissionId,
        meetingId: meeting.id,
        organizationId: actor.organizationId,
        deletedAt: null,
      },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Submission not found');
    }

    const remarks =
      input.remarks !== undefined ? input.remarks : existing.reviewRemarks;

    await tx.meetingSubmissionReviewHistory.create({
      data: {
        submissionId: existing.id,
        meetingId: meeting.id,
        reviewedById: actor.id,
        previousStatus: existing.reviewStatus,
        newStatus: input.reviewStatus,
        remarks: input.remarks ?? null,
      },
    });

    const row = await tx.meetingSubmission.update({
      where: { id: existing.id },
      data: {
        reviewStatus: input.reviewStatus,
        reviewRemarks: remarks ?? null,
        reviewedById: actor.id,
        reviewedAt: now,
      },
      include: SUBMISSION_INCLUDE,
    });

    await recordMeetingAuditEventInTx(tx, {
      organizationId: actor.organizationId,
      meetingId: meeting.id,
      submissionId: existing.id,
      actorId: actor.id,
      action: MeetingAuditAction.SUBMISSION_REVIEWED,
      summary: `${actor.fullName} changed review status of "${existing.title}" from ${existing.reviewStatus} to ${input.reviewStatus}`,
      metadata: {
        previousStatus: existing.reviewStatus,
        newStatus: input.reviewStatus,
      },
    });

    return row;
  });

  return {
    submission: serializeMeetingSubmission(updated, {
      includeReviewHistory: true,
    }),
  };
}
