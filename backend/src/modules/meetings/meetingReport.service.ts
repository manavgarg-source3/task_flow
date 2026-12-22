import {
  MeetingSubmissionType,
  Prisma,
  UserRole,
} from '@prisma/client';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import { MeetingReportSummaryEmailData } from '../notifications/email.templates';
import { MeetingReportQuery } from './meetings.schema';
import {
  computeEffectiveSubmissionStatus,
  serializeMeetingSubmission,
} from './meetingSubmissions.service';

function escapeCsvCell(raw: string | number | null | undefined): string {
  const s = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function computeMeetingReportSummaryInTx(
  db: Prisma.TransactionClient | typeof prisma,
  meetingId: string,
): Promise<{
  emailSummary: MeetingReportSummaryEmailData;
  submittedEmployeeIds: string[];
  notSubmittedEmployeeIds: string[];
}> {
  const participants = await db.meetingParticipant.findMany({
    where: { meetingId },
    select: { employeeId: true },
  });
  const participantIds = participants.map(p => p.employeeId);
  const participantSet = new Set(participantIds);

  const activeSubmissions =
    participantIds.length === 0
      ? []
      : await db.meetingSubmission.findMany({
          where: {
            meetingId,
            deletedAt: null,
            employeeId: { in: participantIds },
          },
          select: {
            employeeId: true,
            submissionType: true,
          },
        });

  const submitterSet = new Set<string>();
  let agendaCount = 0;
  let suggestionCount = 0;
  let discussionPointCount = 0;

  for (const sub of activeSubmissions) {
    if (!participantSet.has(sub.employeeId)) continue;
    submitterSet.add(sub.employeeId);
    if (sub.submissionType === MeetingSubmissionType.AGENDA) {
      agendaCount += 1;
    } else if (sub.submissionType === MeetingSubmissionType.SUGGESTION) {
      suggestionCount += 1;
    } else if (sub.submissionType === MeetingSubmissionType.DISCUSSION_POINT) {
      discussionPointCount += 1;
    }
  }

  const submittedEmployeeIds = Array.from(submitterSet);
  const notSubmittedEmployeeIds = participantIds.filter(
    id => !submitterSet.has(id),
  );

  return {
    emailSummary: {
      totalInvited: participantIds.length,
      submittedEmployees: submittedEmployeeIds.length,
      notSubmittedEmployees: notSubmittedEmployeeIds.length,
      totalSubmissions: activeSubmissions.length,
      agendaCount,
      suggestionCount,
      discussionPointCount,
    },
    submittedEmployeeIds,
    notSubmittedEmployeeIds,
  };
}

export async function getConsolidatedMeetingReport(
  meetingId: string,
  query: MeetingReportQuery,
  actorId: string,
) {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { id: true, organizationId: true, role: true, isActive: true },
  });
  if (!actor || !actor.isActive) {
    throw new AppError(
      401,
      'UNAUTHORIZED',
      'Authenticated user not found or inactive',
    );
  }
  if (actor.role !== UserRole.ADMIN) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only admins can access consolidated meeting reports',
    );
  }

  const meeting = await prisma.meeting.findFirst({
    where: {
      id: meetingId,
      organizationId: actor.organizationId,
    },
    include: {
      createdBy: {
        select: { id: true, fullName: true, email: true, jobTitle: true },
      },
      closedBy: {
        select: { id: true, fullName: true },
      },
      department: {
        select: { id: true, name: true },
      },
      participants: {
        orderBy: [{ addedAt: 'asc' }, { employee: { fullName: 'asc' } }],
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
        },
      },
    },
  });

  if (!meeting) {
    throw new AppError(404, 'NOT_FOUND', 'Meeting not found');
  }

  const participantIds = meeting.participants.map(p => p.employeeId);

  // Compute accurate totals strictly from active, authorized-participant submissions
  const allValidSubmissions =
    participantIds.length === 0
      ? []
      : await prisma.meetingSubmission.findMany({
          where: {
            meetingId: meeting.id,
            organizationId: actor.organizationId,
            deletedAt: null,
            employeeId: { in: participantIds },
          },
          select: {
            employeeId: true,
            submissionType: true,
            reviewStatus: true,
          },
        });

  const submitterSet = new Set<string>();
  const countsByType = {
    AGENDA: 0,
    SUGGESTION: 0,
    DISCUSSION_POINT: 0,
  };
  const countsByReviewStatus = {
    SUBMITTED: 0,
    UNDER_REVIEW: 0,
    SHORTLISTED: 0,
    NOT_SELECTED: 0,
  };

  for (const s of allValidSubmissions) {
    submitterSet.add(s.employeeId);
    countsByType[s.submissionType] += 1;
    countsByReviewStatus[s.reviewStatus] += 1;
  }

  const participantProfiles = meeting.participants.map(p => ({
    employeeId: p.employeeId,
    fullName: p.employee.fullName,
    jobTitle: p.employee.jobTitle,
    employeeCode: p.employee.id.slice(0, 8).toUpperCase(),
    isActive: p.employee.isActive,
    departments: p.employee.teamMemberships.map(m => ({
      id: m.team.id,
      name: m.team.name,
      isPrimary: m.isPrimary,
    })),
  }));

  const submittedEmployees = participantProfiles.filter(p =>
    submitterSet.has(p.employeeId),
  );
  const notSubmittedEmployees = participantProfiles.filter(
    p => !submitterSet.has(p.employeeId),
  );

  // Filtered & paginated employee-wise submissions
  const submissionWhere: Prisma.MeetingSubmissionWhereInput = {
    meetingId: meeting.id,
    organizationId: actor.organizationId,
    deletedAt: null,
    employeeId:
      query.employeeId && participantIds.includes(query.employeeId)
        ? query.employeeId
        : query.employeeId
          ? '00000000-0000-0000-0000-000000000000'
          : { in: participantIds },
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

  const skip = query.format === 'csv' ? 0 : (query.page - 1) * query.limit;
  const take = query.format === 'csv' ? 2000 : query.limit;

  const [totalFiltered, rows] = await Promise.all([
    prisma.meetingSubmission.count({ where: submissionWhere }),
    prisma.meetingSubmission.findMany({
      where: submissionWhere,
      orderBy: [
        { submissionType: 'asc' },
        { submittedAt: 'desc' },
        { createdAt: 'desc' },
      ],
      skip,
      take,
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
          include: {
            reviewedBy: { select: { id: true, fullName: true } },
          },
        },
      },
    }),
  ]);

  const serializedSubmissions = rows.map(r => {
    const base = serializeMeetingSubmission(r, { includeReviewHistory: true });
    return {
      ...base,
      employee: {
        ...base.employee,
        employeeCode: base.employee.id.slice(0, 8).toUpperCase(),
      },
    };
  });

  if (query.format === 'csv') {
    const header = [
      'Submission ID',
      'Employee Name',
      'Employee Code',
      'Department',
      'Submission Type',
      'Title',
      'Description',
      'Category',
      'Submitted At',
      'Review Status',
      'Reviewer',
      'Review Remarks',
      'Reviewed At',
      'Attachments',
    ]
      .map(escapeCsvCell)
      .join(',');

    const lines = serializedSubmissions.map(item =>
      [
        item.id,
        item.employee.fullName,
        item.employee.employeeCode,
        item.employee.departments.map(d => d.name).join('; '),
        item.submissionType,
        item.title,
        item.description,
        item.category ?? '',
        item.submittedAt,
        item.reviewStatus,
        item.reviewedBy?.fullName ?? '',
        item.reviewRemarks ?? '',
        item.reviewedAt ?? '',
        (item.attachments as Array<{ url?: string }>)
          .map(a => a.url ?? '')
          .filter(Boolean)
          .join('; '),
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    const safeSlug = meeting.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    return {
      format: 'csv' as const,
      filename: `meeting-report-${safeSlug || meeting.id}.csv`,
      csv: [header, ...lines].join('\r\n'),
    };
  }

  return {
    format: 'json' as const,
    report: {
      meeting: {
        id: meeting.id,
        title: meeting.title,
        objective: meeting.objective,
        description: meeting.description,
        department: meeting.department,
        location: meeting.location,
        externalUrl: meeting.externalUrl,
        meetingLink: meeting.externalUrl,
        startAt: meeting.startAt.toISOString(),
        endAt: meeting.endAt.toISOString(),
        submissionOpensAt: meeting.submissionOpensAt
          ? meeting.submissionOpensAt.toISOString()
          : null,
        submissionClosesAt: meeting.submissionClosesAt
          ? meeting.submissionClosesAt.toISOString()
          : null,
        timeZone: meeting.timeZone,
        status: meeting.status,
        submissionStatus: computeEffectiveSubmissionStatus(meeting),
        publishedAt: meeting.publishedAt
          ? meeting.publishedAt.toISOString()
          : null,
        closedAt: meeting.closedAt ? meeting.closedAt.toISOString() : null,
        closedBy: meeting.closedBy,
        closureReason: meeting.closureReason,
        reportGeneratedAt: meeting.reportGeneratedAt
          ? meeting.reportGeneratedAt.toISOString()
          : null,
        organizer: meeting.createdBy,
      },
      summary: {
        totalInvitedParticipants: participantIds.length,
        employeesSubmittedCount: submittedEmployees.length,
        employeesNotSubmittedCount: notSubmittedEmployees.length,
        totalSubmissions: allValidSubmissions.length,
        countsByType,
        countsByReviewStatus,
        submittedEmployees,
        notSubmittedEmployees,
      },
      submissions: serializedSubmissions,
    },
    meta: {
      page: query.page,
      limit: query.limit,
      total: totalFiltered,
      hasMore: skip + serializedSubmissions.length < totalFiltered,
    },
  };
}
