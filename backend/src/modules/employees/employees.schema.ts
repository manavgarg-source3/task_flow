import { z } from 'zod';

export const createEmployeeSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(120),
    email: z.string().trim().email('Valid email address is required').max(255),
    phone: z.string().trim().max(30).optional().nullable(),
    jobTitle: z.string().trim().max(120).optional().nullable(),
    initialPassword: z
      .string()
      .min(8, 'Initial password must be at least 8 characters')
      .max(128),
    teamIds: z.array(z.string().uuid('Invalid team ID')).max(50).optional(),
    primaryTeamId: z.string().uuid('Invalid primary team ID').optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.primaryTeamId) {
      const selected = new Set(data.teamIds ?? []);
      if (!selected.has(data.primaryTeamId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['primaryTeamId'],
          message: 'Primary team must be included among the selected teams',
        });
      }
    }
  });

export const updateEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  jobTitle: z.string().trim().max(120).optional().nullable(),
});

export const updateEmployeeStatusSchema = z.object({
  isActive: z.boolean(),
});

export const listEmployeesQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'deactivated', 'all']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const performanceQuerySchema = z.object({
  range: z.enum(['30d', '90d', 'all']).default('all'),
});

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid identifier'),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;
export type ListEmployeesQuery = z.infer<typeof listEmployeesQuerySchema>;
