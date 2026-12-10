import { MeetingStatus } from '@prisma/client';
import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid(),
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

export const createMeetingSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
  description: optionalTrimmedString(4000),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  timeZone: z.string().trim().min(1).max(64).optional(),
  location: optionalTrimmedString(255),
  externalUrl: optionalTrimmedString(500),
  participantIds: z.array(z.string().uuid()).max(200).optional(),
  teamIds: z.array(z.string().uuid()).max(50).optional(),
  clientRequestId: z.string().trim().min(8).max(64).optional(),
});

export const updateMeetingSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200).optional(),
  description: optionalTrimmedString(4000),
  startAt: z.string().datetime({ offset: true }).optional(),
  endAt: z.string().datetime({ offset: true }).optional(),
  timeZone: z.string().trim().min(1).max(64).optional(),
  location: optionalTrimmedString(255),
  externalUrl: optionalTrimmedString(500),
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

export const checkMeetingConflictsSchema = z.object({
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  participantIds: z.array(z.string().uuid()).max(200).optional(),
  teamIds: z.array(z.string().uuid()).max(50).optional(),
  excludeMeetingId: z.string().uuid().optional(),
});

export const listMeetingsQuerySchema = z.object({
  view: z.enum(['upcoming', 'past', 'all', 'date', 'range']).default('upcoming'),
  status: z.enum(['SCHEDULED', 'CANCELLED', 'COMPLETED', 'ALL']).optional(),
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

export type CreateMeetingInput = z.infer<typeof createMeetingSchema>;
export type UpdateMeetingInput = z.infer<typeof updateMeetingSchema>;
export type UpdateMeetingParticipantsInput = z.infer<typeof updateMeetingParticipantsSchema>;
export type CancelMeetingInput = z.infer<typeof cancelMeetingSchema>;
export type CheckMeetingConflictsInput = z.infer<typeof checkMeetingConflictsSchema>;
export type ListMeetingsQuery = z.infer<typeof listMeetingsQuerySchema>;
export type MeetingCalendarQuery = z.infer<typeof meetingCalendarQuerySchema>;
export type MeetingStatusFilter = MeetingStatus | 'ALL';
