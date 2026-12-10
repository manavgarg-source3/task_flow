import { z } from 'zod';

const linkInputSchema = z.object({
  url: z.string().trim().min(1).max(2048),
  label: z.string().trim().max(120).optional(),
});

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(2, 'Task title is required').max(200),
    description: z.string().trim().min(2, 'Description is required').max(5000),
    instructions: z.string().trim().max(5000).optional(),
    targetType: z
      .enum(['INDIVIDUAL_EMPLOYEE', 'MULTIPLE_EMPLOYEES', 'ENTIRE_TEAM'])
      .optional(),
    executionMode: z.enum(['SINGLE', 'COLLABORATIVE', 'INDIVIDUAL']).optional(),
    teamId: z.string().uuid('Valid teamId is required').optional(),
    assigneeId: z.string().uuid('Valid assigneeId is required').optional(),
    assigneeIds: z
      .array(z.string().uuid('Valid employee ID is required'))
      .min(1)
      .max(100)
      .optional(),
    taskLeadId: z.string().uuid('Valid taskLeadId is required').nullable().optional(),
    teamLeadId: z.string().uuid('Valid teamLeadId is required').nullable().optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
    startDate: z.string().datetime({ offset: true, message: 'Valid ISO startDate is required' }),
    submissionDeadline: z
      .string()
      .datetime({ offset: true, message: 'Valid ISO submissionDeadline is required' }),
    referenceLinks: z.array(linkInputSchema).max(10).default([]),
    clientRequestId: z.string().trim().min(4).max(64).optional(),
  })
  .refine(
    data =>
      data.targetType === 'ENTIRE_TEAM'
        ? Boolean(data.teamId)
        : Boolean(data.teamId) ||
          Boolean(data.assigneeId) ||
          (Array.isArray(data.assigneeIds) && data.assigneeIds.length > 0),
    {
      message: 'Select a valid team or at least one assignee',
      path: ['assigneeIds'],
    },
  )
  .refine(
    data => {
      if (data.targetType === 'ENTIRE_TEAM' || data.teamId) {
        return (
          data.executionMode === 'COLLABORATIVE' ||
          data.executionMode === 'INDIVIDUAL'
        );
      }
      return true;
    },
    {
      message:
        'Execution mode (COLLABORATIVE or INDIVIDUAL) is required when assigning a team',
      path: ['executionMode'],
    },
  )
  .refine(
    data => {
      if (!data.assigneeIds) return true;
      return new Set(data.assigneeIds).size === data.assigneeIds.length;
    },
    { message: 'Duplicate employees are not allowed', path: ['assigneeIds'] },
  )
  .refine(
    data => {
      const lead = data.taskLeadId ?? data.teamLeadId;
      if (!lead) return true;
      if (data.targetType === 'ENTIRE_TEAM' || data.teamId) {
        return true; // Validated server-side against active team membership snapshot
      }
      const list = data.assigneeIds ?? (data.assigneeId ? [data.assigneeId] : []);
      return list.includes(lead);
    },
    {
      message: 'Task Lead must be one of the assigned employees',
      path: ['taskLeadId'],
    },
  );

export const manageAssignmentsSchema = z.object({
  addEmployeeIds: z.array(z.string().uuid()).max(50).optional(),
  removeEmployeeIds: z.array(z.string().uuid()).max(50).optional(),
  teamLeadId: z.string().uuid().nullable().optional(),
});

// Strict object prevents arbitrary `status` injection on edit
export const editTaskSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    description: z.string().trim().min(2).max(5000).optional(),
    instructions: z.string().trim().max(5000).nullable().optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
    startDate: z.string().datetime({ offset: true }).optional(),
    submissionDeadline: z.string().datetime({ offset: true }).optional(),
    referenceLinks: z.array(linkInputSchema).max(10).optional(),
  })
  .strict();

export const changeDeadlineSchema = z.object({
  submissionDeadline: z.string().datetime({ offset: true }),
});

export const reassignTaskSchema = z.object({
  assigneeId: z.string().uuid('Valid assigneeId is required'),
});

export const cancelTaskSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const approveSubmissionSchema = z.object({
  closingNote: z.string().trim().max(1000).optional(),
  assignmentId: z.string().uuid().optional(),
  submissionId: z.string().uuid().optional(),
});

export const rejectSubmissionSchema = z.object({
  feedback: z
    .string()
    .trim()
    .min(5, 'Rejection feedback is mandatory (minimum 5 characters)')
    .max(2000),
  assignmentId: z.string().uuid().optional(),
  submissionId: z.string().uuid().optional(),
});

export const progressUpdateSchema = z.object({
  remark: z.string().trim().min(1, 'Progress remark is required').max(1000),
  progressPercent: z.number().int().min(0).max(100).optional(),
});

export const submitWorkSchema = z.object({
  completionDescription: z
    .string()
    .trim()
    .min(1, 'Completion description is required')
    .max(5000),
  progressRemarks: z.string().trim().max(2000).optional(),
  links: z.array(linkInputSchema).max(10).default([]),
  clientRequestId: z.string().trim().min(4).max(64).optional(),
});

export const adminListTasksQuerySchema = z.object({
  status: z
    .enum([
      'NOT_STARTED',
      'IN_PROGRESS',
      'SUBMITTED',
      'APPROVED',
      'REJECTED',
      'CANCELLED',
    ])
    .optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  overdue: z.enum(['true', 'false']).optional(),
  assigneeId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  sortBy: z
    .enum(['createdAt', 'submissionDeadline', 'priority'])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const employeeListTasksQuerySchema = z.object({
  filter: z
    .enum(['today', 'upcoming', 'previous', 'overdue', 'all'])
    .default('all'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const activityQuerySchema = z.object({
  type: z
    .enum(['ALL', 'SUBMISSIONS', 'PROGRESS', 'ASSIGNMENTS', 'EMPLOYEES'])
    .default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const submissionListQuerySchema = z.object({
  decision: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const listAssignmentGroupsQuerySchema = z.object({
  teamId: z.string().uuid().optional(),
  executionMode: z.enum(['COLLABORATIVE', 'INDIVIDUAL']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type ManageAssignmentsInput = z.infer<typeof manageAssignmentsSchema>;
export type EditTaskInput = z.infer<typeof editTaskSchema>;
export type AdminListTasksQuery = z.infer<typeof adminListTasksQuerySchema>;
export type EmployeeListTasksQuery = z.infer<typeof employeeListTasksQuerySchema>;
export type ProgressUpdateInput = z.infer<typeof progressUpdateSchema>;
export type SubmitWorkInput = z.infer<typeof submitWorkSchema>;
