import { Request, Response, Router } from 'express';
import { checkDatabaseConnection } from '../database/prisma';
import { sendError, sendSuccess } from '../utils/response';

export interface HealthRouterDeps {
  checkDb?: () => Promise<boolean>;
}

export function createHealthRouter(deps: HealthRouterDeps = {}): Router {
  const router = Router();
  const checkDb = deps.checkDb ?? checkDatabaseConnection;

  // Liveness check: reports application health without exposing internals
  router.get('/health', (_req: Request, res: Response) => {
    return sendSuccess(res, {
      status: 'ok',
      service: 'taskflow-api',
      timestamp: new Date().toISOString(),
    });
  });

  // Readiness check: verifies PostgreSQL connectivity
  router.get('/health/ready', async (_req: Request, res: Response) => {
    const dbReady = await checkDb();
    if (!dbReady) {
      return sendError(
        res,
        503,
        'SERVICE_UNAVAILABLE',
        'Database dependency is not ready',
      );
    }

    return sendSuccess(res, {
      status: 'ready',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
