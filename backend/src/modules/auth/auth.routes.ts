import { NextFunction, Request, Response, Router } from 'express';
import { AppEnv } from '../../config/env';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
} from '../../middleware/auth';
import {
  loginRateLimiter,
  refreshRateLimiter,
} from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import {
  changePasswordSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  sessionIdParamSchema,
} from './auth.schema';
import {
  changeUserPassword,
  getCurrentUserProfile,
  listUserSessions,
  loginUser,
  logoutAllSessions,
  logoutSession,
  refreshUserSession,
  revokeUserSession,
} from './auth.service';

export function createAuthRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  router.post(
    '/auth/login',
    loginRateLimiter,
    validateBody(loginSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await loginUser(req.body, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/auth/refresh',
    refreshRateLimiter,
    validateBody(refreshSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await refreshUserSession(req.body.refreshToken, env);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/auth/logout',
    authenticateJwt,
    validateBody(logoutSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await logoutSession(req.auth!.userId, req.body.refreshToken);
        sendSuccess(res, { loggedOut: true });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/auth/logout-all',
    authenticateJwt,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const revokedCount = await logoutAllSessions(req.auth!.userId);
        sendSuccess(res, { loggedOutAll: true, revokedCount });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/auth/me',
    authenticateJwt,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const user = await getCurrentUserProfile(req.auth!.userId);
        sendSuccess(res, { user });
      } catch (err) {
        next(err);
      }
    },
  );

  // Allowed even when mustChangePassword === true so employees can complete first-login setup
  router.post(
    '/auth/change-password',
    authenticateJwt,
    validateBody(changePasswordSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await changeUserPassword(req.auth!.userId, req.body);
        sendSuccess(res, { passwordUpdated: true });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/auth/sessions',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sessions = await listUserSessions(req.auth!.userId);
        sendSuccess(res, { sessions });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/auth/sessions/:sessionId',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = sessionIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid session ID', [
            { field: 'sessionId', issue: parsed.error.issues[0]?.message ?? 'Invalid UUID' },
          ]);
        }
        await revokeUserSession(req.auth!.userId, parsed.data.sessionId);
        sendSuccess(res, { revoked: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
