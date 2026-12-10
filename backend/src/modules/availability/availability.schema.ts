import { z } from 'zod';

export const breakTypeValues = ['LUNCH', 'TEA_BREAK', 'PERSONAL', 'OTHER'] as const;
export const availabilityStatusValues = ['UNCONFIRMED', 'AVAILABLE', 'ON_BREAK'] as const;
export const presenceStatusValues = ['ONLINE', 'OFFLINE', 'CONNECTION_LOST'] as const;

export const startBreakSchema = z.object({
  breakType: z.enum(breakTypeValues, {
    errorMap: () => ({
      message: 'breakType must be one of LUNCH, TEA_BREAK, PERSONAL, or OTHER',
    }),
  }),
  expectedReturnAt: z
    .string()
    .datetime({ offset: true, message: 'expectedReturnAt must be a valid ISO-8601 datetime' })
    .optional()
    .nullable(),
});

export const breakHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  breakType: z.enum(breakTypeValues).optional(),
});

export const adminAvailabilityQuerySchema = z.object({
  status: z.enum(availabilityStatusValues).optional(),
  presence: z.enum(presenceStatusValues).optional(),
  teamId: z.string().uuid().optional(),
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform(val => val === 'true'),
  search: z.string().trim().max(120).optional(),
});

export const adminEmployeeIdParamSchema = z.object({
  employeeId: z.string().uuid('Invalid employee ID'),
});

export type StartBreakInput = z.infer<typeof startBreakSchema>;
export type BreakHistoryQuery = z.infer<typeof breakHistoryQuerySchema>;
export type AdminAvailabilityQuery = z.infer<typeof adminAvailabilityQuerySchema>;
