import {
  MeetingStatus,
  MeetingSubmissionReviewStatus,
  MeetingSubmissionStatus,
  MeetingSubmissionType,
} from '@prisma/client';
import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid(),
});

export const meetingIdParamSchema = z.object({
  meetingId: z.string().uuid(),
});

export const meetingSubmissionParamSchema = z.object({
  meetingId: z.string().uuid(),
  submissionId: z.string().uuid(),
});

const optionalTrimmedString = (max: number) =>
  z.preprocess(
    val => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed.length === 0 ? null : trimmed;
      }
      return val;
    },
    z.string().max(max).nullable().optional(),
  );

const optionalNullableIsoDatetime = z.preprocess(
  val => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  },
  z.string().datetime({ offset: true }).nullable().optional(),
);

export const attachmentItemSchema = z.object({
  url: z.string().trim().min(1, 'Attachment URL is required').max(2048),
  label: optionalTrimmedString(120),
});

export const createMeetingSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
  description: optionalTrimmedString(4000),
  objective: optionalTrimmedString(4000),
  departmentId: z.string().uuid().nullable().optional(),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  submissionOpensAt: optionalNullableIsoDatetime,
  submissionClosesAt: optionalNullableIsoDatetime,
  timeZone: z.string().trim().min(1).max(64).optional(),
  location: optionalTrimmedString(255),
  externalUrl: optionalTrimmedString(500),
  meetingLink: optionalTrimmedString(500),
  participantIds: z.array(z.string().uuid()).max(200).optional(),
  teamIds: z.array(z.string().uuid()).max(50).optional(),
  clientRequestId: z.string().trim().min(8).max(64).optional(),
  status: z.enum(['DRAFT', 'SCHEDULED']).optional(),
  isDraft: z.boolean().optional(),
});

export const updateMeetingSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200).optional(),
  description: optionalTrimmedString(4000),
  objective: optionalTrimmedString(4000),
  departmentId: z.string().uuid().nullable().optional(),
  startAt: z.string().datetime({ offset: true }).optional(),
  endAt: z.string().datetime({ offset: true }).optional(),
  submissionOpensAt: optionalNullableIsoDatetime,
  submissionClosesAt: optionalNullableIsoDatetime,
  timeZone: z.string().trim().min(1).max(64).optional(),
  location: optionalTrimmedString(255),
  externalUrl: optionalTrimmedString(500),
  meetingLink: optionalTrimmedString(500),
  participantIds: z.array(z.string().uuid()).max(200).optional(),
  teamIds: z.array(z.string().uuid()).max(50).optional(),
  clientRequestId: z.string().trim().min(8).max(64).optional(),
});

export const updateMeetingParticipantsSchema = z.object({
  participantIds: z.array(z.string().uuid()).max(200).optional(),
  teamIds: z.array(z.string().uuid()).max(50).optional(),
});

export const cancelMeetingSchema = z.object({
  reason: optionalTrimmedString(1000),
});

export const closeSubmissionsSchema = z.object({
  confirm: z.literal(true, {
    errorMap: () => ({
      message: 'Explicit confirmation (confirm: true) is required to close submissions early',
    }),
  }),
  reason: optionalTrimmedString(1000),
});

export const reopenSubmissionsSchema = z.object({
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(1000),
  submissionClosesAt: z.string().datetime({ offset: true }),
});

export const checkMeetingConflictsSchema = z.object({
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  participantIds: z.array(z.string().uuid()).max(200).optional(),
  teamIds: z.array(z.string().uuid()).max(50).optional(),
  excludeMeetingId: z.string().uuid().optional(),
});

export const listMeetingsQuerySchema = z.object({
  view: z.enum(['upcoming', 'past', 'all', 'date', 'range']).default('upcoming'),
  status: z.enum(['DRAFT', 'SCHEDULED', 'CANCELLED', 'COMPLETED', 'ALL']).optional(),
  submissionStatus: z.enum(['NOT_OPEN', 'OPEN', 'CLOSED', 'ALL']).optional(),
  departmentId: z.string().uuid().optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format (expected YYYY-MM-DD)')
    .optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid from date format (expected YYYY-MM-DD)')
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid to date format (expected YYYY-MM-DD)')
    .optional(),
  search: z.string().trim().max(120).optional(),
  participantId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const listMyMeetingsQuerySchema = z.object({
  filter: z
    .enum([
      'upcoming',
      'open',
      'open_for_discussion',
      'closed',
      'closed_submissions',
      'past',
      'all',
    ])
    .default('all'),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const meetingCalendarQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  weekStart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid weekStart format (expected YYYY-MM-DD)')
    .optional(),
  selectedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid selectedDate format (expected YYYY-MM-DD)')
    .optional(),
  status: z.enum(['SCHEDULED', 'CANCELLED', 'COMPLETED', 'ALL']).default('ALL'),
  mode: z.enum(['month', 'week']).default('month'),
});

export const createMeetingSubmissionSchema = z.object({
  submissionType: z.enum(['AGENDA', 'SUGGESTION', 'DISCUSSION_POINT']),
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
  description: z
    .string()
    .trim()
    .min(2, 'Description must be at least 2 characters')
    .max(8000),
  category: optionalTrimmedString(80),
  attachments: z.array(attachmentItemSchema).max(5).optional(),
  clientRequestId: z.string().trim().min(8).max(64).optional(),
});

export const updateMeetingSubmissionSchema = z.object({
  submissionType: z.enum(['AGENDA', 'SUGGESTION', 'DISCUSSION_POINT']).optional(),
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200).optional(),
  description: z
    .string()
    .trim()
    .min(2, 'Description must be at least 2 characters')
    .max(8000)
    .optional(),
  category: optionalTrimmedString(80),
  attachments: z.array(attachmentItemSchema).max(5).nullable().optional(),
});

export const listMeetingSubmissionsQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  submissionType: z
    .enum(['AGENDA', 'SUGGESTION', 'DISCUSSION_POINT', 'ALL'])
    .optional(),
  reviewStatus: z
    .enum(['SUBMITTED', 'UNDER_REVIEW', 'SHORTLISTED', 'NOT_SELECTED', 'ALL'])
    .optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const reviewMeetingSubmissionSchema = z.object({
  reviewStatus: z.enum([
    'SUBMITTED',
    'UNDER_REVIEW',
    'SHORTLISTED',
    'NOT_SELECTED',
  ]),
  remarks: optionalTrimmedString(2000),
});

export const meetingReportQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  submissionType: z
    .enum(['AGENDA', 'SUGGESTION', 'DISCUSSION_POINT', 'ALL'])
    .optional(),
  reviewStatus: z
    .enum(['SUBMITTED', 'UNDER_REVIEW', 'SHORTLISTED', 'NOT_SELECTED', 'ALL'])
    .optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  format: z.enum(['json', 'csv']).default('json'),
});

export type CreateMeetingInput = z.infer<typeof createMeetingSchema>;
export type UpdateMeetingInput = z.infer<typeof updateMeetingSchema>;
export type UpdateMeetingParticipantsInput = z.infer<typeof updateMeetingParticipantsSchema>;
export type CancelMeetingInput = z.infer<typeof cancelMeetingSchema>;
export type CloseSubmissionsInput = z.infer<typeof closeSubmissionsSchema>;
export type ReopenSubmissionsInput = z.infer<typeof reopenSubmissionsSchema>;
export type CheckMeetingConflictsInput = z.infer<typeof checkMeetingConflictsSchema>;
export type ListMeetingsQuery = z.infer<typeof listMeetingsQuerySchema>;
export type ListMyMeetingsQuery = z.infer<typeof listMyMeetingsQuerySchema>;
export type MeetingCalendarQuery = z.infer<typeof meetingCalendarQuerySchema>;
export type CreateMeetingSubmissionInput = z.infer<typeof createMeetingSubmissionSchema>;
export type UpdateMeetingSubmissionInput = z.infer<typeof updateMeetingSubmissionSchema>;
export type ListMeetingSubmissionsQuery = z.infer<typeof listMeetingSubmissionsQuerySchema>;
export type ReviewMeetingSubmissionInput = z.infer<typeof reviewMeetingSubmissionSchema>;
export type MeetingReportQuery = z.infer<typeof meetingReportQuerySchema>;
export type MeetingStatusFilter = MeetingStatus | 'ALL';
export type MeetingSubmissionStatusType = MeetingSubmissionStatus;
export type MeetingSubmissionTypeEnum = MeetingSubmissionType;
export type MeetingSubmissionReviewStatusEnum = MeetingSubmissionReviewStatus;
