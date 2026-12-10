import { NextFunction, Request, Response, Router } from 'express';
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
  cancelMeetingSchema,
  checkMeetingConflictsSchema,
  createMeetingSchema,
  listMeetingsQuerySchema,
  meetingCalendarQuerySchema,
  updateMeetingParticipantsSchema,
  updateMeetingSchema,
  uuidParamSchema,
} from './meetings.schema';
import {
  cancelMeeting,
  checkMeetingConflicts,
  completeMeeting,
  createMeeting,
  getMeetingCalendar,
  getMeetingDetails,
  listMeetings,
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

export function createMeetingsRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  // Admin Meetings Endpoints
  router.use('/admin/meetings', authenticateJwt, requirePasswordChanged, requireRole('ADMIN'));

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
    validateBody(createMeetingSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await createMeeting(req.body, req.auth!.userId, env);
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/meetings/:id',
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

  router.put(
    '/admin/meetings/:id/participants',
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

  // Employee Meetings Endpoints (strictly invited-only)
  router.use('/employee/meetings', authenticateJwt, requirePasswordChanged, requireRole('EMPLOYEE'));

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

  // Shared Authenticated Calendar & Details Endpoints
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

  return router;
}
