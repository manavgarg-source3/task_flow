import http from 'http';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { checkDatabaseConnection, disconnectPrisma } from './database/prisma';
import { createSocketServer } from './realtime/socketServer';
import { logger } from './utils/logger';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = createApp({ env });
  const httpServer = http.createServer(app);
  const realtime = createSocketServer(httpServer, env);

  const dbConnected = await checkDatabaseConnection();
  if (!dbConnected) {
    logger.warn('Database connectivity check failed on startup; readiness will report 503');
  } else {
    const reconciled = await realtime.reconcileStartupPresence().catch(err => {
      logger.warn({ err }, 'Startup presence reconciliation failed');
      return 0;
    });
    if (reconciled > 0) {
      logger.info({ reconciled }, 'Reconciled stale online presence rows after restart');
    }
  }

  httpServer.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, env: env.NODE_ENV, apiPrefix: env.API_PREFIX },
      'TaskFlow backend API and Socket.IO server listening',
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    await realtime.close();
    httpServer.close(async () => {
      await disconnectPrisma();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch(err => {
  logger.fatal({ err }, 'Failed to start TaskFlow backend');
  process.exit(1);
});
