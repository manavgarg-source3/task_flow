import { NextFunction, Request, Response, Router } from 'express';
import { AppEnv } from '../../config/env';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
} from '../../middleware/auth';
import { createAuthRateLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import {
  createPersonalCategorySchema,
  createPersonalTaskSchema,
  createRecurrenceSchema,
  createReminderSchema,
  listOccurrencesQuerySchema,
  listPersonalTasksQuerySchema,
  occurrenceActionBodySchema,
  personalCategoryIdParamSchema,
  personalOccurrenceIdParamSchema,
  personalReminderIdParamSchema,
  personalTaskIdParamSchema,
  personalTaskRouteParamSchema,
  rescheduleOccurrenceSchema,
  snoozeReminderSchema,
  summaryQuerySchema,
  upcomingRemindersQuerySchema,
  updatePersonalCategorySchema,
  updatePersonalTaskSchema,
  updateRecurrenceSchema,
  updateReminderSchema,
} from './personalTasks.schema';
import {
  cancelPersonalTask,
  completePersonalTask,
  createPersonalCategory,
  createPersonalTask,
  deletePersonalCategory,
  deletePersonalTask,
  getPersonalTaskById,
  getPersonalTasksSummary,
  listPersonalCategories,
  listPersonalTasks,
  reopenPersonalTask,
  startPersonalTask,
  updatePersonalCategory,
  updatePersonalTask,
} from './personalTasks.service';
import {
  ackReminderDelivery,
  completeOccurrence,
  createRecurrenceForTask,
  createReminderForOccurrence,
  deleteRecurrenceForTask,
  deleteReminder,
  dismissReminder,
  getOccurrenceById,
  getRecurrenceForTask,
  listOccurrences,
  listUpcomingRemindersForSync,
  pauseRecurrenceForTask,
  rescheduleOccurrence,
  resumeRecurrenceForTask,
  skipOccurrence,
  snoozeReminder,
  updateRecurrenceForTask,
  updateReminder,
} from './recurrence.service';

const personalScheduleMutationLimiter = createAuthRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many personal schedule or reminder requests. Please slow down.',
});

export function createPersonalTasksRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  // Category routes (registered before /:id to avoid path collision)
  router.get(
    '/personal-tasks/categories',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const categories = await listPersonalCategories(req.auth!.userId);
        sendSuccess(res, { categories });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/categories',
    authenticateJwt,
    requirePasswordChanged,
    validateBody(createPersonalCategorySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const category = await createPersonalCategory(req.auth!.userId, req.body);
        sendSuccess(res, { category }, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/personal-tasks/categories/:id',
    authenticateJwt,
    requirePasswordChanged,
    validateBody(updatePersonalCategorySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalCategoryIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid category ID');
        }
        const category = await updatePersonalCategory(
          req.auth!.userId,
          parsed.data.id,
          req.body,
        );
        sendSuccess(res, { category });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/personal-tasks/categories/:id',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalCategoryIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid category ID');
        }
        const result = await deletePersonalCategory(
          req.auth!.userId,
          parsed.data.id,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Summary route
  router.get(
    '/personal-tasks/summary',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = summaryQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid summary query');
        }
        const summary = await getPersonalTasksSummary(
          req.auth!.userId,
          parsed.data.timezoneOffsetMinutes,
        );
        sendSuccess(res, { summary });
      } catch (err) {
        next(err);
      }
    },
  );

  // Occurrence & Reminder routes (must appear before /personal-tasks/:id)
  router.get(
    '/personal-tasks/occurrences',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listOccurrencesQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid occurrence filter parameters');
        }
        const result = await listOccurrences(req.auth!.userId, parsed.data);
        sendSuccess(res, { occurrences: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-tasks/occurrences/:occurrenceId',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalOccurrenceIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid occurrence ID');
        }
        const result = await getOccurrenceById(req.auth!.userId, parsed.data.occurrenceId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/occurrences/:occurrenceId/complete',
    authenticateJwt,
    requirePasswordChanged,
    validateBody(occurrenceActionBodySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalOccurrenceIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid occurrence ID');
        }
        const occurrence = await completeOccurrence(
          req.auth!.userId,
          parsed.data.occurrenceId,
          req.body.notes,
        );
        sendSuccess(res, { occurrence });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/occurrences/:occurrenceId/skip',
    authenticateJwt,
    requirePasswordChanged,
    validateBody(occurrenceActionBodySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalOccurrenceIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid occurrence ID');
        }
        const occurrence = await skipOccurrence(
          req.auth!.userId,
          parsed.data.occurrenceId,
          req.body.notes,
        );
        sendSuccess(res, { occurrence });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/personal-tasks/occurrences/:occurrenceId/reschedule',
    authenticateJwt,
    requirePasswordChanged,
    personalScheduleMutationLimiter,
    validateBody(rescheduleOccurrenceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalOccurrenceIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid occurrence ID');
        }
        const occurrence = await rescheduleOccurrence(
          req.auth!.userId,
          parsed.data.occurrenceId,
          req.body,
        );
        sendSuccess(res, { occurrence });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/occurrences/:occurrenceId/reminders',
    authenticateJwt,
    requirePasswordChanged,
    personalScheduleMutationLimiter,
    validateBody(createReminderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalOccurrenceIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid occurrence ID');
        }
        const reminder = await createReminderForOccurrence(
          req.auth!.userId,
          parsed.data.occurrenceId,
          req.body,
        );
        sendSuccess(res, { reminder }, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-tasks/reminders/upcoming',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = upcomingRemindersQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const reminders = await listUpcomingRemindersForSync(
          req.auth!.userId,
          parsed.data.limit,
        );
        sendSuccess(res, { reminders });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/personal-tasks/reminders/:reminderId',
    authenticateJwt,
    requirePasswordChanged,
    personalScheduleMutationLimiter,
    validateBody(updateReminderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalReminderIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reminder ID');
        }
        const reminder = await updateReminder(
          req.auth!.userId,
          parsed.data.reminderId,
          req.body,
        );
        sendSuccess(res, { reminder });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/personal-tasks/reminders/:reminderId',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalReminderIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reminder ID');
        }
        const result = await deleteReminder(req.auth!.userId, parsed.data.reminderId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/reminders/:reminderId/snooze',
    authenticateJwt,
    requirePasswordChanged,
    personalScheduleMutationLimiter,
    validateBody(snoozeReminderSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalReminderIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reminder ID');
        }
        const reminder = await snoozeReminder(
          req.auth!.userId,
          parsed.data.reminderId,
          req.body,
        );
        sendSuccess(res, { reminder });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/reminders/:reminderId/dismiss',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalReminderIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reminder ID');
        }
        const reminder = await dismissReminder(
          req.auth!.userId,
          parsed.data.reminderId,
        );
        sendSuccess(res, { reminder });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/reminders/:reminderId/ack-delivery',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalReminderIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reminder ID');
        }
        const reminder = await ackReminderDelivery(
          req.auth!.userId,
          parsed.data.reminderId,
        );
        sendSuccess(res, { reminder });
      } catch (err) {
        next(err);
      }
    },
  );

  // Recurrence routes for a personal task
  router.post(
    '/personal-tasks/:taskId/recurrence',
    authenticateJwt,
    requirePasswordChanged,
    personalScheduleMutationLimiter,
    validateBody(createRecurrenceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskRouteParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const result = await createRecurrenceForTask(
          req.auth!.userId,
          parsed.data.taskId,
          req.body,
        );
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-tasks/:taskId/recurrence',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskRouteParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const result = await getRecurrenceForTask(
          req.auth!.userId,
          parsed.data.taskId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/personal-tasks/:taskId/recurrence',
    authenticateJwt,
    requirePasswordChanged,
    personalScheduleMutationLimiter,
    validateBody(updateRecurrenceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskRouteParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const result = await updateRecurrenceForTask(
          req.auth!.userId,
          parsed.data.taskId,
          req.body,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/personal-tasks/:taskId/recurrence',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskRouteParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const result = await deleteRecurrenceForTask(
          req.auth!.userId,
          parsed.data.taskId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/:taskId/recurrence/pause',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskRouteParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const result = await pauseRecurrenceForTask(
          req.auth!.userId,
          parsed.data.taskId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/:taskId/recurrence/resume',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskRouteParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const result = await resumeRecurrenceForTask(
          req.auth!.userId,
          parsed.data.taskId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Task CRUD & Lifecycle routes
  router.post(
    '/personal-tasks',
    authenticateJwt,
    requirePasswordChanged,
    validateBody(createPersonalTaskSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const task = await createPersonalTask(req.auth!.userId, req.body);
        sendSuccess(res, { task }, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-tasks',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listPersonalTasksQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid filter parameters');
        }
        const result = await listPersonalTasks(req.auth!.userId, parsed.data);
        sendSuccess(res, { tasks: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-tasks/:id',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const result = await getPersonalTaskById(req.auth!.userId, parsed.data.id);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/personal-tasks/:id',
    authenticateJwt,
    requirePasswordChanged,
    validateBody(updatePersonalTaskSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const task = await updatePersonalTask(
          req.auth!.userId,
          parsed.data.id,
          req.body,
        );
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/:id/start',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const task = await startPersonalTask(req.auth!.userId, parsed.data.id);
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/:id/complete',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const task = await completePersonalTask(req.auth!.userId, parsed.data.id);
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/:id/reopen',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const task = await reopenPersonalTask(req.auth!.userId, parsed.data.id);
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/personal-tasks/:id/cancel',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const task = await cancelPersonalTask(req.auth!.userId, parsed.data.id);
        sendSuccess(res, { task });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/personal-tasks/:id',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = personalTaskIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid personal task ID');
        }
        const result = await deletePersonalTask(req.auth!.userId, parsed.data.id);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
