import { expireStalePresenceSessions } from '../modules/availability/availability.service';
import { logger } from '../utils/logger';

export async function runPresenceExpiryCycle(params: {
  staleThresholdMs: number;
  expiryTimeoutMs: number;
}): Promise<{ markedConnectionLost: number; expiredToOffline: number }> {
  const result = await expireStalePresenceSessions(
    params.staleThresholdMs,
    params.expiryTimeoutMs,
  );
  if (result.markedConnectionLost > 0 || result.expiredToOffline > 0) {
    logger.info(
      {
        event: 'PRESENCE_SWEEP',
        ...result,
      },
      'Expired stale employee presence sessions',
    );
  }
  return result;
}
