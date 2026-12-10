import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid identifier'),
});

export const memberParamsSchema = z.object({
  id: z.string().uuid('Invalid team identifier'),
  employeeId: z.string().uuid('Invalid employee identifier'),
});

export const listTeamsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ALL']).default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createTeamSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Team name must be at least 2 characters')
      .max(120, 'Team name must be 120 characters or fewer'),
    description: z.string().trim().max(2000).optional().nullable(),
    memberIds: z.array(z.string().uuid('Invalid employee ID')).max(200).default([]),
    leadEmployeeId: z.string().uuid('Invalid Team Lead ID').optional().nullable(),
  })
  .superRefine((data, ctx) => {
    const uniqueMembers = new Set(data.memberIds);
    if (data.leadEmployeeId && !uniqueMembers.has(data.leadEmployeeId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['leadEmployeeId'],
        message: 'Team Lead must be an active member of the team',
      });
    }
  });

export const updateTeamSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Team name must be at least 2 characters')
      .max(120, 'Team name must be 120 characters or fewer')
      .optional(),
    description: z.string().trim().max(2000).optional().nullable(),
  })
  .refine(
    data => data.name !== undefined || data.description !== undefined,
    'At least one field (name or description) must be provided',
  );

export const updateTeamStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

export const addTeamMembersSchema = z
  .object({
    employeeIds: z.array(z.string().uuid('Invalid employee ID')).max(100).optional(),
    employeeId: z.string().uuid('Invalid employee ID').optional(),
    makePrimary: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    const combined = [
      ...(data.employeeIds ?? []),
      ...(data.employeeId ? [data.employeeId] : []),
    ];
    if (combined.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['employeeIds'],
        message: 'At least one employeeId is required',
      });
    }
    if (data.makePrimary && new Set(combined).size > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['makePrimary'],
        message: 'makePrimary can only be set when adding a single employee',
      });
    }
  });

export const assignTeamLeadSchema = z.object({
  leadEmployeeId: z.string().uuid('Invalid employee ID').nullable(),
});

export const setPrimaryTeamSchema = z.object({
  teamId: z.string().uuid('Invalid team ID').nullable(),
});

export const teamHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const listTeamMembersQuerySchema = z.object({
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform(val => val === 'true'),
});

export type ListTeamsQuery = z.infer<typeof listTeamsQuerySchema>;
export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
export type AddTeamMembersInput = z.infer<typeof addTeamMembersSchema>;
