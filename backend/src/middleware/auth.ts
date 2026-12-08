import { UserRole } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { TokenExpiredError } from 'jsonwebtoken';
import { AppEnv } from '../config/env';
import { prisma } from '../database/prisma';
import { AppError } from '../utils/errors';
import { verifyAccessToken } from '../utils/jwt';

export type AuthenticatedSessionUser = {
  userId: string;
  role: UserRole;
  mustChangePassword: boolean;
  organizationId: string;
};

export async function verifyAuthenticatedToken(
  token: string,
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'JWT_ISSUER' | 'JWT_AUDIENCE'>,
): Promise<AuthenticatedSessionUser> {
  let claims;
  try {
    claims = verifyAccessToken(token, env);
  } catch (err) {
    if (err instanceof TokenExpiredError) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired');
    }
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid authentication token');
  }

  // Server-authoritative DB verification: never trust stale/client-supplied role, org, or status
  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    select: {
      id: true,
      role: true,
      isActive: true,
      mustChangePassword: true,
      organizationId: true,
    },
  });

  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid authentication session');
  }

  if (!user.isActive) {
    throw new AppError(
      403,
      'ACCOUNT_DEACTIVATED',
      'Your account has been deactivated. Contact your administrator.',
    );
  }

  return {
    userId: user.id,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    organizationId: user.organizationId,
  };
}

export function createAuthenticateJwt(
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'JWT_ISSUER' | 'JWT_AUDIENCE'>,
) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const authHeader = req.header('authorization');
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        next(new AppError(401, 'UNAUTHORIZED', 'Authentication token is required'));
        return;
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        next(new AppError(401, 'UNAUTHORIZED', 'Authentication token is required'));
        return;
      }

      req.auth = await verifyAuthenticatedToken(token, env);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePasswordChanged(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (!req.auth) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    return;
  }
  if (req.auth.mustChangePassword) {
    next(
      new AppError(
        403,
        'PASSWORD_CHANGE_REQUIRED',
        'You must complete your initial password setup before accessing this resource.',
      ),
    );
    return;
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action',
        ),
      );
      return;
    }
    next();
  };
}

export function requireSelfOrAdmin(
  getTargetUserId: (req: Request) => string | undefined,
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (req.auth.role === 'ADMIN') {
      next();
      return;
    }
    const targetUserId = getTargetUserId(req);
    if (!targetUserId || targetUserId !== req.auth.userId) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          'You can only access your own resources',
        ),
      );
      return;
    }
    next();
  };
}
