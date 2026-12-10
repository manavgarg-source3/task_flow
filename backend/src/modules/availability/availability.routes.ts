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
  adminAvailabilityQuerySchema,
  adminEmployeeIdParamSchema,
  breakHistoryQuerySchema,
  startBreakSchema,
} from './availability.schema';
import {
  getAdminEmployeeAvailabilityDetails,
  getEmployeeBreakHistory,
  getMyAvailability,
  goEmployeeOffline,
  goEmployeeOnline,
  listOrganizationEmployeeAvailability,
  markEmployeeAvailable,
  recordEmployeePresenceHeartbeat,
  returnEmployeeBackToWork,
  startEmployeeBreak,
} from './availability.service';

export function createAvailabilityRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  // ---------------- Employee Self-Managed Availability Routes ----------------
  router.use(
    '/availability',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('EMPLOYEE'),
  );

  router.get(
    '/availability/me',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await getMyAvailability(req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/availability/me/available',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await markEmployeeAvailable(req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/availability/me/presence/online',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await goEmployeeOnline(req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/availability/me/presence/offline',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await goEmployeeOffline(req.auth!.userId, 'EXPLICIT_OFFLINE');
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/availability/me/presence/heartbeat',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await recordEmployeePresenceHeartbeat(req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/availability/me/breaks',
    validateBody(startBreakSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await startEmployeeBreak(req.auth!.userId, req.body);
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/availability/me/back-to-work',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await returnEmployeeBackToWork(req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/availability/me/history',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = breakHistoryQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid history query parameters');
        }
        const result = await getEmployeeBreakHistory(req.auth!.userId, parsed.data);
        sendSuccess(res, { breaks: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------- Admin Read-Only Availability Monitoring Routes ----------------
  router.use(
    '/admin/availability',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
  );

  router.get(
    '/admin/availability',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = adminAvailabilityQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid availability filter parameters');
        }
        const result = await listOrganizationEmployeeAvailability(
          req.auth!.organizationId,
          parsed.data,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/availability/:employeeId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const paramParsed = adminEmployeeIdParamSchema.safeParse(req.params);
        if (!paramParsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid employee ID');
        }
        const queryParsed = breakHistoryQuerySchema.safeParse(req.query);
        if (!queryParsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid history query parameters');
        }
        const result = await getAdminEmployeeAvailabilityDetails(
          req.auth!.organizationId,
          paramParsed.data.employeeId,
          queryParsed.data,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
