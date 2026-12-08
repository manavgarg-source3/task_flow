import { AppEnv } from '../../config/env';
import { prisma } from '../../database/prisma';
import { AppError } from '../../utils/errors';
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
} from '../../utils/jwt';
import { logger } from '../../utils/logger';
import {
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from '../../utils/password';
import { ChangePasswordInput, LoginInput } from './auth.schema';

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  jobTitle: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

export async function loginUser(input: LoginInput, env: AppEnv) {
  const normalizedEmail = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      ...SAFE_USER_SELECT,
      passwordHash: true,
    },
  });

  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
  }

  const passwordValid = await verifyPassword(user.passwordHash, input.password);
  if (!passwordValid) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password');
  }

  if (!user.isActive) {
    throw new AppError(
      403,
      'ACCOUNT_DEACTIVATED',
      'Your account has been deactivated. Contact your administrator.',
    );
  }

  const rawRefreshToken = generateRefreshToken();
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const now = new Date();
  const expiresAt = addDays(now, env.REFRESH_TOKEN_TTL_DAYS);

  const session = await prisma.$transaction(async tx => {
    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    });

    return tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        deviceId: input.deviceId ?? null,
        expiresAt,
      },
      select: { id: true },
    });
  });

  const accessToken = signAccessToken(user.id, user.role, env);

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    sessionId: session.id,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      jobTitle: user.jobTitle,
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      lastLoginAt: now,
      createdAt: user.createdAt,
    },
  };
}

export async function refreshUserSession(rawRefreshToken: string, env: AppEnv) {
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const now = new Date();

  return prisma.$transaction(async tx => {
    const existing = await tx.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            role: true,
            isActive: true,
          },
        },
      },
    });

    if (!existing) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid refresh token');
    }

    // Reuse detection: a previously rotated/revoked token was presented again.
    // Persist revocation on root `prisma` client so throwing AppError does not roll it back.
    if (existing.revokedAt !== null) {
      await prisma.refreshToken.updateMany({
        where: { userId: existing.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      logger.warn(
        { userId: existing.userId, sessionId: existing.id },
        'Refresh token reuse detected; all active sessions revoked',
      );
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Session is no longer valid. Please sign in again.',
      );
    }

    if (existing.expiresAt <= now) {
      await prisma.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: now },
      });
      throw new AppError(401, 'TOKEN_EXPIRED', 'Refresh token has expired');
    }

    if (!existing.user.isActive) {
      await prisma.refreshToken.updateMany({
        where: { userId: existing.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new AppError(
        403,
        'ACCOUNT_DEACTIVATED',
        'Your account has been deactivated. Contact your administrator.',
      );
    }

    // Optimistic concurrency guard against parallel refresh races
    const revoked = await tx.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: now },
    });

    if (revoked.count !== 1) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Session is no longer valid. Please sign in again.',
      );
    }

    const nextRawToken = generateRefreshToken();
    const nextTokenHash = hashRefreshToken(nextRawToken);
    const nextSession = await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        tokenHash: nextTokenHash,
        deviceId: existing.deviceId,
        expiresAt: addDays(now, env.REFRESH_TOKEN_TTL_DAYS),
      },
      select: { id: true },
    });

    const accessToken = signAccessToken(
      existing.user.id,
      existing.user.role,
      env,
    );

    return {
      accessToken,
      refreshToken: nextRawToken,
      sessionId: nextSession.id,
    };
  });
}

export async function logoutSession(userId: string, rawRefreshToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(rawRefreshToken);
  await prisma.refreshToken.updateMany({
    where: {
      userId,
      tokenHash,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
}

export async function logoutAllSessions(userId: string): Promise<number> {
  const result = await prisma.refreshToken.updateMany({
    where: {
      userId,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export async function getCurrentUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...SAFE_USER_SELECT,
      notificationPref: {
        select: {
          pushEnabled: true,
          emailEnabled: true,
          deadlineReminders: true,
        },
      },
    },
  });

  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  return user;
}

export async function changeUserPassword(
  userId: string,
  input: ChangePasswordInput,
): Promise<void> {
  const policy = validatePasswordPolicy(input.newPassword);
  if (!policy.valid) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'New password does not meet policy requirements',
      policy.issues.map(issue => ({ field: 'newPassword', issue })),
    );
  }

  if (input.currentPassword === input.newPassword) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'New password must be different from your current password',
      [{ field: 'newPassword', issue: 'Must differ from current password' }],
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, passwordHash: true, isActive: true },
  });

  if (!user || !user.isActive) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid user session');
  }

  const matches = await verifyPassword(user.passwordHash, input.currentPassword);
  if (!matches) {
    throw new AppError(401, 'UNAUTHORIZED', 'Current password is incorrect');
  }

  const newHash = await hashPassword(input.newPassword);
  const now = new Date();

  await prisma.$transaction(async tx => {
    await tx.user.update({
      where: { id: userId },
      data: {
        passwordHash: newHash,
        mustChangePassword: false,
      },
    });

    // Revoke all active refresh tokens across devices upon password change
    await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
  });
}

export async function listUserSessions(userId: string) {
  const now = new Date();
  return prisma.refreshToken.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      deviceId: true,
      createdAt: true,
      expiresAt: true,
    },
  });
}

export async function revokeUserSession(
  userId: string,
  sessionId: string,
): Promise<void> {
  const result = await prisma.refreshToken.updateMany({
    where: {
      id: sessionId,
      userId,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  if (result.count === 0) {
    throw new AppError(404, 'NOT_FOUND', 'Active session not found');
  }
}
