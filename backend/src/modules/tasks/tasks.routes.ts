import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AppEnv } from '../../config/env';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
  requireRole,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import {
  activityQuerySchema,
  adminListTasksQuerySchema,
  approveSubmissionSchema,
  cancelTaskSchema,
  changeDeadlineSchema,
  createTaskSchema,
  editTaskSchema,
  employeeListTasksQuerySchema,
  listAssignmentGroupsQuerySchema,
  manageAssignmentsSchema,
  progressUpdateSchema,
  reassignTaskSchema,
  rejectSubmissionSchema,
  submissionListQuerySchema,
  submitWorkSchema,
} from './tasks.schema';
import {
  cancelAssignmentGroup,
  getAdminAssignmentGroupDetails,
  getEmployeeAssignmentGroupDetails,
  listAdminAssignmentGroups,
  removeAssignmentGroupParticipant,
} from './assignmentGroups.service';
import {
  approveTaskSubmission,
  cancelAdminTask,
  changeAdminTaskDeadline,
  createAdminTask,
  editAdminTask,
  getAdminDashboard,
  getAdminTaskDetails,
  getEmployeeDashboard,
  getEmployeeTaskDetails,
  listAdminActivity,
  listAdminTasks,
  listEmployeeSubmissions,
  listEmployeeTasks,
  listPendingSubmissions,
  manageTaskAssignments,
  reassignAdminTask,
  rejectTaskSubmission,
  startEmployeeTask,
  submitEmployeeWork,
  updateEmployeeProgress,
} from './tasks.service';

const uuidSchema = z.object({ id: z.string().uuid('Invalid task ID') });

function parseTaskId(params: Record<string, unknown>): string {
  const parsed = uuidSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid task ID');
  }
  return parsed.data.id;
}

export function createTasksRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  // ---------------- Admin Routes ----------------
  router.use('/admin', authenticateJwt, requirePasswordChanged, requireRole('ADMIN'));

  router.get('/admin/dashboard', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await getAdminDashboard();
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/activity', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = activityQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
      }
      const result = await listAdminActivity(parsed.data);
      sendSuccess(res, { activities: result.items }, 200, result.meta);
    } catch (err) {
      next(err);
    }
  });

  router.get('/admin/tasks', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = adminListTasksQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid task filter parameters');
      }
      const result = await listAdminTasks(parsed.data);
      sendSuccess(res, { tasks: result.items }, 200, result.meta);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/admin/tasks',
    validateBody(createTaskSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await createAdminTask(req.body, req.auth!.userId, env);
        const maybeGroup = (result as { assignmentGroup?: unknown; createdTaskIds?: string[] }).assignmentGroup;
        const maybeTaskIds = (result as { createdTaskIds?: string[] }).createdTaskIds;
        sendSuccess(
          res,
          {
            task: result,
            ...(maybeGroup ? { assignmentGroup: maybeGroup } : {}),
            ...(maybeTaskIds ? { createdTaskIds: maybeTaskIds } : {}),
          },
          201,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  // Assignment Groups / Team Task Batches
  router.get(
    '/admin/assignment-groups',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listAssignmentGroupsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listAdminAssignmentGroups(parsed.data, req.auth!.userId);
        sendSuccess(res, { assignmentGroups: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/assignment-groups/:groupId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = z.object({ groupId: z.string().uuid() }).safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid assignment group ID');
        }
        const result = await getAdminAssignmentGroupDetails(
          parsed.data.groupId,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/assignment-groups/:groupId/cancel',
    validateBody(cancelTaskSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = z.object({ groupId: z.string().uuid() }).safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid assignment group ID');
        }
        const result = await cancelAssignmentGroup(
          parsed.data.groupId,
          req.body.reason,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/admin/assignment-groups/:groupId/participants/:employeeId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = z
          .object({ groupId: z.string().uuid(), employeeId: z.string().uuid() })
          .safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid assignment group or employee ID');
        }
        const result = await removeAssignmentGroupParticipant(
          parsed.data.groupId,
          parsed.data.employeeId,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/admin/tasks/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const taskId = parseTaskId(req.params);
      const task = await getAdminTaskDetails(taskId);
      sendSuccess(res, { task });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/admin/tasks/:id',
    validateBody(editTaskSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const task = await editAdminTask(taskId, req.body, req.auth!.userId, env);
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/tasks/:id/deadline',
    validateBody(changeDeadlineSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const task = await changeAdminTaskDeadline(
          taskId,
          req.body.submissionDeadline,
          req.auth!.userId,
        );
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/tasks/:id/reassign',
    validateBody(reassignTaskSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const task = await reassignAdminTask(
          taskId,
          req.body.assigneeId,
          req.auth!.userId,
        );
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/tasks/:id/cancel',
    validateBody(cancelTaskSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const task = await cancelAdminTask(
          taskId,
          req.body.reason,
          req.auth!.userId,
        );
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/submissions/pending',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = submissionListQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid pagination parameters');
        }
        const result = await listPendingSubmissions(
          parsed.data.page,
          parsed.data.limit,
        );
        sendSuccess(res, { submissions: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/tasks/:id/assignments',
    validateBody(manageAssignmentsSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const task = await manageTaskAssignments(taskId, req.body, req.auth!.userId);
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/tasks/:id/approve',
    validateBody(approveSubmissionSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const result = await approveTaskSubmission(
          taskId,
          req.body.closingNote,
          req.auth!.userId,
          { assignmentId: req.body.assignmentId, submissionId: req.body.submissionId },
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/tasks/:id/reject',
    validateBody(rejectSubmissionSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const result = await rejectTaskSubmission(
          taskId,
          req.body.feedback,
          req.auth!.userId,
          { assignmentId: req.body.assignmentId, submissionId: req.body.submissionId },
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------- Employee Routes ----------------
  router.use('/employee', authenticateJwt, requirePasswordChanged, requireRole('EMPLOYEE'));

  router.get(
    '/employee/dashboard',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await getEmployeeDashboard(req.auth!.userId);
        sendSuccess(res, data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/employee/tasks',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = employeeListTasksQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid task filter parameters');
        }
        const result = await listEmployeeTasks(req.auth!.userId, parsed.data);
        sendSuccess(res, { tasks: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/employee/tasks/:id',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const task = await getEmployeeTaskDetails(taskId, req.auth!.userId);
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/employee/tasks/:id/start',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const result = await startEmployeeTask(taskId, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/employee/tasks/:id/progress',
    validateBody(progressUpdateSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const result = await updateEmployeeProgress(
          taskId,
          req.auth!.userId,
          req.body,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/employee/tasks/:id/submit',
    validateBody(submitWorkSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const result = await submitEmployeeWork(
          taskId,
          req.auth!.userId,
          req.body,
          env,
        );
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/employee/submissions',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = submissionListQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listEmployeeSubmissions(
          req.auth!.userId,
          parsed.data,
        );
        sendSuccess(res, { submissions: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/employee/assignment-groups/:groupId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = z.object({ groupId: z.string().uuid() }).safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid assignment group ID');
        }
        const result = await getEmployeeAssignmentGroupDetails(
          parsed.data.groupId,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
