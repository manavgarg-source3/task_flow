import { Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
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

export const chatMessageRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) =>
    req.auth?.userId ?? ipKeyGenerator(req.ip ?? '0.0.0.0'),
  skip: () =>
    process.env.NODE_ENV !== 'production' &&
    process.env.ENABLE_TEST_RATE_LIMIT !== 'true',
  handler: (_req: Request, res: Response) => {
    sendError(
      res,
      429,
      'RATE_LIMITED',
      'Too many messages sent. Please wait a moment before sending again.',
    );
  },
});

export const chatSearchRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) =>
    req.auth?.userId ?? ipKeyGenerator(req.ip ?? '0.0.0.0'),
  skip: () =>
    process.env.NODE_ENV !== 'production' &&
    process.env.ENABLE_TEST_RATE_LIMIT !== 'true',
  handler: (_req: Request, res: Response) => {
    sendError(
      res,
      429,
      'RATE_LIMITED',
      'Too many search requests. Please wait a moment before searching again.',
    );
  },
});

export const meetingMutationRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) =>
    req.auth?.userId ?? ipKeyGenerator(req.ip ?? '0.0.0.0'),
  skip: () =>
    process.env.NODE_ENV !== 'production' &&
    process.env.ENABLE_TEST_RATE_LIMIT !== 'true',
  handler: (_req: Request, res: Response) => {
    sendError(
      res,
      429,
      'RATE_LIMITED',
      'Too many meeting requests. Please wait a moment before trying again.',
    );
  },
});
