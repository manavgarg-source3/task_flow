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
  buzzerIdParamSchema,
  createBuzzerCallSchema,
  listBuzzerCallsQuerySchema,
} from './buzzer.schema';
import {
  acknowledgeBuzzerCall,
  cancelBuzzerCall,
  createBuzzerCall,
  getBuzzerCallById,
  listReceivedBuzzerCalls,
  listSentBuzzerCalls,
} from './buzzer.service';

export function createBuzzerRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  router.post(
    '/buzzer-calls',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
    validateBody(createBuzzerCallSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const buzzerCall = await createBuzzerCall(req.auth!.userId, req.body, env);
        sendSuccess(res, { buzzerCall }, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/buzzer-calls/sent',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listBuzzerCallsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listSentBuzzerCalls(req.auth!.userId, parsed.data);
        sendSuccess(res, { buzzerCalls: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/buzzer-calls/received',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listBuzzerCallsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listReceivedBuzzerCalls(req.auth!.userId, parsed.data);
        sendSuccess(res, { buzzerCalls: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/buzzer-calls/:id',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = buzzerIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid buzzer call ID');
        }
        const buzzerCall = await getBuzzerCallById(parsed.data.id, {
          userId: req.auth!.userId,
          role: req.auth!.role,
        });
        sendSuccess(res, { buzzerCall });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/buzzer-calls/:id/acknowledge',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = buzzerIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid buzzer call ID');
        }
        const buzzerCall = await acknowledgeBuzzerCall(
          parsed.data.id,
          req.auth!.userId,
        );
        sendSuccess(res, { buzzerCall });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/buzzer-calls/:id/cancel',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = buzzerIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid buzzer call ID');
        }
        const buzzerCall = await cancelBuzzerCall(parsed.data.id, {
          userId: req.auth!.userId,
          role: req.auth!.role,
        });
        sendSuccess(res, { buzzerCall });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
