import { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { sendError } from '../utils/response';

export function createAuthRateLimiter(options: {
  windowMs: number;
  max: number;
  message: string;
}) {
  return rateLimit({
    windowMs: options.windowMs,
    max: options.max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV !== 'production' && process.env.ENABLE_TEST_RATE_LIMIT !== 'true',
    handler: (_req: Request, res: Response) => {
      sendError(res, 429, 'RATE_LIMITED', options.message);
    },
  });
}

export const loginRateLimiter = createAuthRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts. Please try again in 15 minutes.',
});

export const refreshRateLimiter = createAuthRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many token refresh requests. Please try again shortly.',
});
