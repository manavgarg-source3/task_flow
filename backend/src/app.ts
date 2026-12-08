import cors, { CorsOptions } from 'cors';
import express, { Express } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { AppEnv } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestIdMiddleware } from './middleware/requestId';
import { createV1Router } from './routes';
import { HealthRouterDeps } from './routes/health.routes';
import { AppError } from './utils/errors';
import { logger } from './utils/logger';

export interface CreateAppOptions {
  env: AppEnv;
  healthDeps?: HealthRouterDeps;
}

export function createApp({ env, healthDeps }: CreateAppOptions): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());

  const corsOptions: CorsOptions = {
    origin(origin, callback) {
      // Mobile native clients (React Native) typically send no Origin header
      if (!origin) {
        callback(null, true);
        return;
      }
      if (env.corsOriginsList.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new AppError(403, 'FORBIDDEN', 'Origin not allowed by CORS policy'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  };

  app.use(cors(corsOptions));
  app.use(requestIdMiddleware);

  // Strict 100kb JSON limit (no file uploads in MVP)
  app.use(express.json({ limit: '100kb' }));

  app.use(
    pinoHttp({
      logger,
      genReqId: req => req.requestId ?? '',
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  app.use(env.API_PREFIX, createV1Router({ env, healthDeps }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
