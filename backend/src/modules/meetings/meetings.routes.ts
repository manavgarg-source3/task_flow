import { NextFunction, Request, Response, Router } from 'express';
import { AppEnv } from '../../config/env';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
  requireRole,
} from '../../middleware/auth';
import { meetingMutationRateLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import { getConsolidatedMeetingReport } from './meetingReport.service';
import {
  createMeetingSubmission,
  deleteMeetingSubmission,
  listAdminMeetingSubmissions,
  listMyMeetingSubmissions,
  reviewMeetingSubmission,
  updateMeetingSubmission,
} from './meetingSubmissions.service';
import {
  cancelMeetingSchema,
  checkMeetingConflictsSchema,
  closeSubmissionsSchema,
  createMeetingSchema,
  createMeetingSubmissionSchema,
  listMeetingSubmissionsQuerySchema,
  listMeetingsQuerySchema,
  listMyMeetingsQuerySchema,
  meetingCalendarQuerySchema,
  meetingIdParamSchema,
  meetingReportQuerySchema,
  meetingSubmissionParamSchema,
  reopenSubmissionsSchema,
  reviewMeetingSubmissionSchema,
  updateMeetingParticipantsSchema,
  updateMeetingSchema,
  updateMeetingSubmissionSchema,
  uuidParamSchema,
} from './meetings.schema';
import {
  cancelMeeting,
  checkMeetingConflicts,
  closeMeetingSubmissionsEarly,
  completeMeeting,
  createMeeting,
  getMeetingCalendar,
  getMeetingDetails,
  getMyMeetingDetails,
  listMeetings,
  listMyMeetings,
  publishMeeting,
  reopenMeetingSubmissions,
  updateMeeting,
  updateMeetingParticipants,
} from './meetings.service';

function parseUuidId(params: Record<string, unknown>, label = 'meeting ID'): string {
  const parsed = uuidParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', `Invalid ${label}`);
  }
  return parsed.data.id;
}

function parseMeetingIdParam(params: Record<string, unknown>): string {
  const parsed = meetingIdParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid meeting ID');
  }
  return parsed.data.meetingId;
}

function parseSubmissionParams(params: Record<string, unknown>): {
  meetingId: string;
  submissionId: string;
} {
  const parsed = meetingSubmissionParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid meeting or submission ID');
  }
  return parsed.data;
}

export function createMeetingsRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);
  const requireAdmin = [
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
  ];
  const requireEmployee = [
    authenticateJwt,
    requirePasswordChanged,
    requireRole('EMPLOYEE'),
  ];

  // ==========================================================================
  // Existing /admin/meetings/* Endpoints (100% backward compatible)
  // ==========================================================================
  router.use('/admin/meetings', ...requireAdmin);

  router.post(
    '/admin/meetings/conflicts',
    validateBody(checkMeetingConflictsSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await checkMeetingConflicts(req.body, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/meetings',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listMeetingsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listMeetings(parsed.data, req.auth!.userId, 'ADMIN', env);
        sendSuccess(res, { meetings: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/meetings',
    meetingMutationRateLimiter,
    validateBody(createMeetingSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await createMeeting(req.body, req.auth!.userId, env, {
          defaultStatus: 'SCHEDULED',
        });
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/meetings/:id',
    meetingMutationRateLimiter,
    validateBody(updateMeetingSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseUuidId(req.params);
        const result = await updateMeeting(meetingId, req.body, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/meetings/:id/publish',
    meetingMutationRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseUuidId(req.params);
        const result = await publishMeeting(meetingId, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/admin/meetings/:id/participants',
    meetingMutationRateLimiter,
    validateBody(updateMeetingParticipantsSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseUuidId(req.params);
        const result = await updateMeetingParticipants(
          meetingId,
          req.body,
          req.auth!.userId,
          env,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/meetings/:id/cancel',
    meetingMutationRateLimiter,
    validateBody(cancelMeetingSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseUuidId(req.params);
        const result = await cancelMeeting(meetingId, req.body, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/meetings/:id/complete',
    meetingMutationRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseUuidId(req.params);
        const result = await completeMeeting(meetingId, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ==========================================================================
  // Existing /employee/meetings Endpoint (strictly invited & non-draft)
  // ==========================================================================
  router.use('/employee/meetings', ...requireEmployee);

  router.get(
    '/employee/meetings',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listMeetingsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listMeetings(parsed.data, req.auth!.userId, 'EMPLOYEE', env);
        sendSuccess(res, { meetings: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  // ==========================================================================
  // Shared Static Routes (must precede /meetings/:id)
  // ==========================================================================
  router.get(
    '/meetings/calendar',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = meetingCalendarQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid calendar query parameters');
        }
        const result = await getMeetingCalendar(parsed.data, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Employee My Meetings Endpoints (Phase E)
  router.get(
    '/meetings/my',
    ...requireEmployee,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listMyMeetingsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listMyMeetings(parsed.data, req.auth!.userId, env);
        sendSuccess(res, { meetings: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/meetings/my/:meetingId',
    ...requireEmployee,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await getMyMeetingDetails(meetingId, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ==========================================================================
  // Admin Meeting Lifecycle & Agenda Endpoints (Phase D)
  // ==========================================================================
  router.get(
    '/meetings',
    ...requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listMeetingsQuerySchema.safeParse({
          view: 'all',
          ...req.query,
        });
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listMeetings(parsed.data, req.auth!.userId, 'ADMIN', env);
        sendSuccess(res, { meetings: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/meetings',
    ...requireAdmin,
    meetingMutationRateLimiter,
    validateBody(createMeetingSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await createMeeting(req.body, req.auth!.userId, env, {
          defaultStatus: 'DRAFT',
        });
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/meetings/:id',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseUuidId(req.params);
        const result = await getMeetingDetails(meetingId, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/meetings/:meetingId',
    ...requireAdmin,
    meetingMutationRateLimiter,
    validateBody(updateMeetingSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await updateMeeting(meetingId, req.body, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/meetings/:meetingId/publish',
    ...requireAdmin,
    meetingMutationRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await publishMeeting(meetingId, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/meetings/:meetingId/cancel',
    ...requireAdmin,
    meetingMutationRateLimiter,
    validateBody(cancelMeetingSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await cancelMeeting(meetingId, req.body, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/meetings/:meetingId/complete',
    ...requireAdmin,
    meetingMutationRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await completeMeeting(meetingId, req.auth!.userId, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/meetings/:meetingId/close-submissions',
    ...requireAdmin,
    meetingMutationRateLimiter,
    validateBody(closeSubmissionsSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await closeMeetingSubmissionsEarly(
          meetingId,
          req.body,
          req.auth!.userId,
          env,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/meetings/:meetingId/reopen-submissions',
    ...requireAdmin,
    meetingMutationRateLimiter,
    validateBody(reopenSubmissionsSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await reopenMeetingSubmissions(
          meetingId,
          req.body,
          req.auth!.userId,
          env,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/meetings/:meetingId/report',
    ...requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const parsed = meetingReportQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid report query parameters');
        }
        const result = await getConsolidatedMeetingReport(
          meetingId,
          parsed.data,
          req.auth!.userId,
        );
        if (result.format === 'csv') {
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="${result.filename}"`,
          );
          res.status(200).send(result.csv);
          return;
        }
        sendSuccess(res, result.report, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/meetings/:meetingId/submissions',
    ...requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const parsed = listMeetingSubmissionsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listAdminMeetingSubmissions(
          meetingId,
          parsed.data,
          req.auth!.userId,
        );
        sendSuccess(
          res,
          {
            submissionStatus: result.submissionStatus,
            submissions: result.items,
          },
          200,
          result.meta,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/meetings/:meetingId/submissions/:submissionId/review',
    ...requireAdmin,
    meetingMutationRateLimiter,
    validateBody(reviewMeetingSubmissionSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { meetingId, submissionId } = parseSubmissionParams(req.params);
        const result = await reviewMeetingSubmission(
          meetingId,
          submissionId,
          req.body,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ==========================================================================
  // Employee Agenda Submission Endpoints (Phase E)
  // ==========================================================================
  router.get(
    '/meetings/:meetingId/my-submissions',
    ...requireEmployee,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await listMyMeetingSubmissions(meetingId, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/meetings/:meetingId/submissions',
    ...requireEmployee,
    meetingMutationRateLimiter,
    validateBody(createMeetingSubmissionSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const meetingId = parseMeetingIdParam(req.params);
        const result = await createMeetingSubmission(
          meetingId,
          req.body,
          req.auth!.userId,
          env,
        );
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/meetings/:meetingId/submissions/:submissionId',
    ...requireEmployee,
    meetingMutationRateLimiter,
    validateBody(updateMeetingSubmissionSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { meetingId, submissionId } = parseSubmissionParams(req.params);
        const result = await updateMeetingSubmission(
          meetingId,
          submissionId,
          req.body,
          req.auth!.userId,
          env,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/meetings/:meetingId/submissions/:submissionId',
    ...requireEmployee,
    meetingMutationRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { meetingId, submissionId } = parseSubmissionParams(req.params);
        const result = await deleteMeetingSubmission(
          meetingId,
          submissionId,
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
