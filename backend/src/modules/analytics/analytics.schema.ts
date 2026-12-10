import { TaskPriority, TaskStatus } from '@prisma/client';
import { z } from 'zod';

export const analyticsPresetEnum = z.enum([
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'last_3_months',
  'this_year',
  'custom',
]);

export const analyticsRangeQuerySchema = z
  .object({
    preset: analyticsPresetEnum.default('this_month'),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    granularity: z.enum(['daily', 'weekly', 'monthly']).default('daily'),
    timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
  })
  .superRefine((data, ctx) => {
    if (data.preset === 'custom' && (!data.from || !data.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'from and to ISO datetimes are required when preset is custom',
        path: ['from'],
      });
    }
    if (data.from && data.to) {
      const fromMs = new Date(data.from).getTime();
      const toMs = new Date(data.to).getTime();
      if (toMs < fromMs) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'to must be on or after from',
          path: ['to'],
        });
      }
      if (toMs - fromMs > 366 * 24 * 60 * 60 * 1000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Date range cannot exceed 366 days',
          path: ['to'],
        });
      }
    }
  });

export const heatmapQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
});

export const monthlyReportQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
});

export const adminPerformanceFilterQuerySchema = z.object({
  preset: analyticsPresetEnum.default('this_month'),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
  employeeId: z.string().uuid('Invalid employeeId').optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
});

export const triggerMonthlyReportBodySchema = z
  .object({
    year: z.number().int().min(2020).max(2100).optional(),
    month: z.number().int().min(1).max(12).optional(),
    force: z.boolean().default(false),
  })
  .strict();

export const adminTeamAnalyticsQuerySchema = z.object({
  preset: analyticsPresetEnum.default('this_month'),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
  teamId: z.string().uuid('Invalid teamId').optional(),
});

export type AnalyticsPreset = z.infer<typeof analyticsPresetEnum>;
export type AnalyticsRangeQuery = z.infer<typeof analyticsRangeQuerySchema>;
export type AdminPerformanceFilterQuery = z.infer<
  typeof adminPerformanceFilterQuerySchema
>;
export type AdminTeamAnalyticsQuery = z.infer<
  typeof adminTeamAnalyticsQuerySchema
>;
