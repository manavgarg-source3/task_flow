import {
  CustomRecurrenceUnit,
  MonthlyRecurrenceRule,
  PersonalOccurrenceStatus,
  PersonalReminderOffsetType,
  PersonalTaskPriority,
  PersonalTaskStatus,
  RecurrenceFrequency,
} from '@prisma/client';
import { z } from 'zod';
import { isValidIanaTimeZone } from './recurrenceEngine';

const isoDatetimeSchema = z
  .string()
  .datetime({ message: 'Must be a valid ISO-8601 datetime string' });

const isoDatetimeOptionalNullable = isoDatetimeSchema.optional().nullable();

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex code (e.g. #75816B)');

export const reminderConfigInputSchema = z
  .object({
    offsetType: z.nativeEnum(PersonalReminderOffsetType),
    customReminderAt: isoDatetimeOptionalNullable,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.offsetType === PersonalReminderOffsetType.CUSTOM && !data.customReminderAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'customReminderAt is required when offsetType is CUSTOM',
        path: ['customReminderAt'],
      });
    }
  });

export const createPersonalTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Task title is required')
      .max(180, 'Task title must be 180 characters or less'),
    description: z
      .string()
      .trim()
      .max(4000, 'Description must be 4000 characters or less')
      .optional()
      .nullable(),
    categoryId: z.string().uuid('Invalid category ID').optional().nullable(),
    priority: z.nativeEnum(PersonalTaskPriority).default('NORMAL'),
    startAt: isoDatetimeOptionalNullable,
    dueAt: isoDatetimeOptionalNullable,
    estimatedDurationMinutes: z
      .number()
      .int('Estimated duration must be a whole number of minutes')
      .min(1, 'Estimated duration must be at least 1 minute')
      .max(1440, 'Estimated duration must not exceed 1440 minutes')
      .optional()
      .nullable(),
    clientRequestId: z.string().trim().min(1).max(64).optional(),
    reminders: z
      .array(reminderConfigInputSchema)
      .max(5, 'Maximum 5 reminders per task occurrence')
      .optional(),
  })
  .strict()
  .refine(
    data => {
      if (data.startAt && data.dueAt) {
        return new Date(data.dueAt).getTime() >= new Date(data.startAt).getTime();
      }
      return true;
    },
    {
      message: 'Due date & time cannot be earlier than start date & time',
      path: ['dueAt'],
    },
  );

export const updatePersonalTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Task title cannot be empty')
      .max(180, 'Task title must be 180 characters or less')
      .optional(),
    description: z
      .string()
      .trim()
      .max(4000, 'Description must be 4000 characters or less')
      .optional()
      .nullable(),
    categoryId: z.string().uuid('Invalid category ID').optional().nullable(),
    priority: z.nativeEnum(PersonalTaskPriority).optional(),
    startAt: isoDatetimeOptionalNullable,
    dueAt: isoDatetimeOptionalNullable,
    estimatedDurationMinutes: z
      .number()
      .int('Estimated duration must be a whole number of minutes')
      .min(1, 'Estimated duration must be at least 1 minute')
      .max(1440, 'Estimated duration must not exceed 1440 minutes')
      .optional()
      .nullable(),
    reminders: z
      .array(reminderConfigInputSchema)
      .max(5, 'Maximum 5 reminders per task occurrence')
      .optional(),
  })
  .strict()
  .refine(data => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const personalTaskIdParamSchema = z.object({
  id: z.string().uuid('Invalid personal task ID'),
});

export const personalTaskRouteParamSchema = z.object({
  taskId: z.string().uuid('Invalid personal task ID'),
});

export const personalOccurrenceIdParamSchema = z.object({
  occurrenceId: z.string().uuid('Invalid occurrence ID'),
});

export const personalReminderIdParamSchema = z.object({
  reminderId: z.string().uuid('Invalid reminder ID'),
});

export const personalCategoryIdParamSchema = z.object({
  id: z.string().uuid('Invalid category ID'),
});

export const listPersonalTasksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(120).optional(),
  status: z.nativeEnum(PersonalTaskStatus).optional(),
  view: z
    .enum([
      'all',
      'today',
      'upcoming',
      'in_progress',
      'completed',
      'overdue',
      'cancelled',
    ])
    .default('all'),
  categoryId: z.string().trim().optional(),
  priority: z.nativeEnum(PersonalTaskPriority).optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'dueDate must use YYYY-MM-DD format')
    .optional(),
  sortBy: z.enum(['dueAt', 'priority', 'createdAt']).default('dueAt'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).optional(),
});

export const summaryQuerySchema = z.object({
  timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).optional(),
});

export const createPersonalCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Category name is required')
      .max(60, 'Category name must be 60 characters or less'),
    color: hexColorSchema.default('#75816B'),
    icon: z.string().trim().min(1).max(40).default('folder'),
  })
  .strict();

export const updatePersonalCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Category name cannot be empty')
      .max(60, 'Category name must be 60 characters or less')
      .optional(),
    color: hexColorSchema.optional(),
    icon: z.string().trim().min(1).max(40).optional(),
  })
  .strict()
  .refine(data => Object.keys(data).length > 0, {
    message: 'At least one category property must be provided',
  });

const recurrenceRuleFieldsObject = {
  frequency: z.nativeEnum(RecurrenceFrequency),
  interval: z.number().int().min(1).max(365).default(1),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  dayOfMonth: z.number().int().min(1).max(31).optional().nullable(),
  monthlyRule: z
    .nativeEnum(MonthlyRecurrenceRule)
    .default(MonthlyRecurrenceRule.CLAMP_TO_MONTH_END),
  customUnit: z.nativeEnum(CustomRecurrenceUnit).optional().nullable(),
  timeOfDayMinutes: z.number().int().min(0).max(1439).default(540),
  durationMinutes: z.number().int().min(1).max(1440).optional().nullable(),
  startDate: isoDatetimeSchema,
  endDate: isoDatetimeOptionalNullable,
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .default('UTC')
    .refine(isValidIanaTimeZone, 'Invalid IANA timezone identifier'),
  horizonDays: z.number().int().min(1).max(90).default(30),
  defaultReminders: z
    .array(reminderConfigInputSchema)
    .max(5, 'Maximum 5 default reminders per occurrence')
    .default([]),
};

function validateRecurrenceSemantics(
  data: {
    frequency?: RecurrenceFrequency;
    customUnit?: CustomRecurrenceUnit | null;
    weekdays?: number[];
    dayOfMonth?: number | null;
    startDate?: string;
    endDate?: string | null;
  },
  ctx: z.RefinementCtx,
) {
  if (data.startDate && data.endDate) {
    if (new Date(data.endDate).getTime() < new Date(data.startDate).getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Recurrence endDate cannot be earlier than startDate',
        path: ['endDate'],
      });
    }
  }
  if (data.frequency === RecurrenceFrequency.CUSTOM && !data.customUnit) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'customUnit (DAYS, WEEKS, MONTHS) is required when frequency is CUSTOM',
      path: ['customUnit'],
    });
  }
  if (
    data.frequency === RecurrenceFrequency.WEEKLY &&
    data.weekdays &&
    data.weekdays.length === 0
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Select at least one weekday for weekly recurrence',
      path: ['weekdays'],
    });
  }
}

export const createRecurrenceSchema = z
  .object(recurrenceRuleFieldsObject)
  .strict()
  .superRefine(validateRecurrenceSemantics);

export const updateRecurrenceSchema = z
  .object({
    scope: z.enum(['ENTIRE_SERIES', 'THIS_AND_FUTURE']).default('ENTIRE_SERIES'),
    effectiveFromOccurrenceId: z.string().uuid('Invalid occurrence ID').optional(),
    frequency: z.nativeEnum(RecurrenceFrequency).optional(),
    interval: z.number().int().min(1).max(365).optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    dayOfMonth: z.number().int().min(1).max(31).optional().nullable(),
    monthlyRule: z.nativeEnum(MonthlyRecurrenceRule).optional(),
    customUnit: z.nativeEnum(CustomRecurrenceUnit).optional().nullable(),
    timeOfDayMinutes: z.number().int().min(0).max(1439).optional(),
    durationMinutes: z.number().int().min(1).max(1440).optional().nullable(),
    startDate: isoDatetimeSchema.optional(),
    endDate: isoDatetimeOptionalNullable,
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isValidIanaTimeZone, 'Invalid IANA timezone identifier')
      .optional(),
    horizonDays: z.number().int().min(1).max(90).optional(),
    defaultReminders: z
      .array(reminderConfigInputSchema)
      .max(5, 'Maximum 5 default reminders per occurrence')
      .optional(),
    title: z.string().trim().min(1).max(180).optional(),
    description: z.string().trim().max(4000).optional().nullable(),
    priority: z.nativeEnum(PersonalTaskPriority).optional(),
  })
  .strict()
  .superRefine(validateRecurrenceSemantics);

export const listOccurrencesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  view: z
    .enum(['all', 'today', 'upcoming', 'missed', 'completed', 'history', 'due_soon'])
    .default('all'),
  status: z.nativeEnum(PersonalOccurrenceStatus).optional(),
  taskId: z.string().uuid('Invalid task ID').optional(),
  from: isoDatetimeSchema.optional(),
  to: isoDatetimeSchema.optional(),
  timezoneOffsetMinutes: z.coerce.number().int().min(-840).max(840).optional(),
});

export const occurrenceActionBodySchema = z
  .object({
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict();

export const rescheduleOccurrenceSchema = z
  .object({
    scope: z.enum(['THIS_ONLY', 'THIS_AND_FUTURE']).default('THIS_ONLY'),
    scheduledFor: isoDatetimeSchema,
    dueAt: isoDatetimeOptionalNullable,
    title: z.string().trim().min(1).max(180).optional(),
    description: z.string().trim().max(4000).optional().nullable(),
    priority: z.nativeEnum(PersonalTaskPriority).optional(),
  })
  .strict()
  .refine(
    data => {
      if (data.dueAt) {
        return new Date(data.dueAt).getTime() >= new Date(data.scheduledFor).getTime();
      }
      return true;
    },
    {
      message: 'dueAt cannot be earlier than scheduledFor',
      path: ['dueAt'],
    },
  );

export const createReminderSchema = reminderConfigInputSchema;

export const updateReminderSchema = z
  .object({
    offsetType: z.nativeEnum(PersonalReminderOffsetType).optional(),
    customReminderAt: isoDatetimeOptionalNullable,
  })
  .strict()
  .refine(data => Object.keys(data).length > 0, {
    message: 'Provide offsetType or customReminderAt to update reminder',
  })
  .superRefine((data, ctx) => {
    if (data.offsetType === PersonalReminderOffsetType.CUSTOM && !data.customReminderAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'customReminderAt is required when offsetType is CUSTOM',
        path: ['customReminderAt'],
      });
    }
  });

export const snoozeReminderSchema = z
  .object({
    minutes: z.number().int().min(1).max(10080).optional(),
    snoozeUntil: isoDatetimeSchema.optional(),
  })
  .strict()
  .refine(data => data.minutes !== undefined || data.snoozeUntil !== undefined, {
    message: 'Provide snooze minutes (1-10080) or snoozeUntil datetime',
  });

export const upcomingRemindersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(60).default(48),
});

export type CreatePersonalTaskInput = z.infer<typeof createPersonalTaskSchema>;
export type UpdatePersonalTaskInput = z.infer<typeof updatePersonalTaskSchema>;
export type ListPersonalTasksQuery = z.infer<typeof listPersonalTasksQuerySchema>;
export type CreatePersonalCategoryInput = z.infer<typeof createPersonalCategorySchema>;
export type UpdatePersonalCategoryInput = z.infer<typeof updatePersonalCategorySchema>;
export type ReminderConfigInput = z.infer<typeof reminderConfigInputSchema>;
export type CreateRecurrenceInput = z.infer<typeof createRecurrenceSchema>;
export type UpdateRecurrenceInput = z.infer<typeof updateRecurrenceSchema>;
export type ListOccurrencesQuery = z.infer<typeof listOccurrencesQuerySchema>;
export type RescheduleOccurrenceInput = z.infer<typeof rescheduleOccurrenceSchema>;
export type CreateReminderInput = z.infer<typeof createReminderSchema>;
export type UpdateReminderInput = z.infer<typeof updateReminderSchema>;
export type SnoozeReminderInput = z.infer<typeof snoozeReminderSchema>;
