import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import { sendError } from '../utils/response';

export function notFoundHandler(_req: Request, res: Response): Response {
  return sendError(
    res,
    404,
    'NOT_FOUND',
    'The requested resource was not found',
  );
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): Response {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.code, err.message, err.details);
  }

  // Handle malformed JSON payloads from express.json()
  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Malformed JSON request body');
  }

  logger.error({ method: req.method, path: req.originalUrl, err }, 'Unhandled error');

  return sendError(
    res,
    500,
    'INTERNAL_ERROR',
    'An unexpected error occurred',
  );
}
