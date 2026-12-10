import crypto from 'crypto';
import {
  AvailabilityStatus,
  BreakType,
  ConnectionPresenceStatus,
  PresenceEndReason,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../database/prisma';
import {
  ActiveBreakPayload,
  CompletedBreakPayload,
  publishAvailabilityRealtimeEvent,
} from '../../realtime/availabilityEvents';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { enqueueNotification } from '../notifications/outbox.service';
import {
  AdminAvailabilityQuery,
  BreakHistoryQuery,
  StartBreakInput,
} from './availability.schema';

export const BREAK_TYPE_LABELS: Record<BreakType, string> = {
  LUNCH: 'Lunch Break',
  TEA_BREAK: 'Tea / Coffee Break',
  PERSONAL: 'Personal Break',
  OTHER: 'Other',
};

export function getBreakTypeLabel(breakType: BreakType): string {
  return BREAK_TYPE_LABELS[breakType] ?? 'Other';
}

function serializeActiveBreak(
  session: {
    id: string;
    breakType: BreakType;
    startedAt: Date;
    expectedReturnAt: Date | null;
  } | null,
): (ActiveBreakPayload & { elapsedSeconds: number }) | null {
  if (!session) return null;
  const nowMs = Date.now();
  const elapsedSeconds = Math.max(
    0,
    Math.floor((nowMs - session.startedAt.getTime()) / 1000),
  );
  return {
    id: session.id,
    breakType: session.breakType,
    breakTypeLabel: getBreakTypeLabel(session.breakType),
    startedAt: session.startedAt.toISOString(),
    expectedReturnAt: session.expectedReturnAt
      ? session.expectedReturnAt.toISOString()
      : null,
    elapsedSeconds,
  };
}

function serializeCompletedBreak(session: {
  id: string;
  breakType: BreakType;
  startedAt: Date;
  expectedReturnAt: Date | null;
  returnedAt: Date | null;
  durationSeconds: number | null;
}): CompletedBreakPayload {
  const returnedAt = session.returnedAt ?? session.startedAt;
  const computedDuration =
    session.durationSeconds ??
    Math.max(0, Math.round((returnedAt.getTime() - session.startedAt.getTime()) / 1000));
  return {
    id: session.id,
    breakType: session.breakType,
    breakTypeLabel: getBreakTypeLabel(session.breakType),
    startedAt: session.startedAt.toISOString(),
    expectedReturnAt: session.expectedReturnAt
      ? session.expectedReturnAt.toISOString()
      : null,
    returnedAt: returnedAt.toISOString(),
    durationSeconds: computedDuration,
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

async function ensureAvailabilityInTx(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const existing = await tx.employeeAvailability.findUnique({
    where: { userId },
    include: { activeBreak: true },
  });
  if (existing) {
    return existing;
  }

  // Use PostgreSQL ON CONFLICT DO NOTHING so concurrent initializations never abort the transaction (25P02)
  const insertedCount = await tx.$executeRaw`
    INSERT INTO "EmployeeAvailability" (
      "id",
      "userId",
      "status",
      "connectionStatus",
      "statusUpdatedAt",
      "createdAt",
      "updatedAt"
    )
    VALUES (
      ${crypto.randomUUID()}::uuid,
      ${userId}::uuid,
      'UNCONFIRMED'::"AvailabilityStatus",
      'OFFLINE'::"ConnectionPresenceStatus",
      NOW(),
      NOW(),
      NOW()
    )
    ON CONFLICT ("userId") DO NOTHING
  `;

  if (insertedCount > 0) {
    await tx.employeeAvailabilityEvent.create({
      data: {
        userId,
        eventType: 'AVAILABILITY_INITIALIZED',
        previousStatus: null,
        newStatus: 'UNCONFIRMED',
      },
    });
  }

  return tx.employeeAvailability.findUniqueOrThrow({
    where: { userId },
    include: { activeBreak: true },
  });
}

export async function ensureEmployeeAvailability(userId: string) {
  return prisma.$transaction(tx => ensureAvailabilityInTx(tx, userId));
}

export async function getMyAvailability(userId: string) {
  const availability = await prisma.employeeAvailability.findUnique({
    where: { userId },
    include: {
      activeBreak: true,
      activePresenceSession: true,
    },
  });
  const ensured = availability ?? (await ensureEmployeeAvailability(userId));
  const activeBreak = serializeActiveBreak(
    ensured.activeBreak && ensured.activeBreak.status === 'ACTIVE'
      ? ensured.activeBreak
      : null,
  );
  const activeSession =
    availability?.activePresenceSession &&
    availability.activePresenceSession.status !== 'ENDED'
      ? availability.activePresenceSession
      : null;
  const recordedOnlineSeconds = activeSession
    ? Math.max(
        0,
        Math.floor((Date.now() - activeSession.startedAt.getTime()) / 1000),
      )
    : 0;

  return {
    availability: {
      userId: ensured.userId,
      workStatus: ensured.status,
      connectionStatus: ensured.connectionStatus,
      lastSeenAt: ensured.lastSeenAt
        ? ensured.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: ensured.statusUpdatedAt.toISOString(),
      sessionStartedAt: activeSession
        ? activeSession.startedAt.toISOString()
        : null,
      lastHeartbeatAt: activeSession
        ? activeSession.lastHeartbeatAt.toISOString()
        : null,
      recordedOnlineSeconds,
    },
    activeBreak,
  };
}

export async function goEmployeeOnline(userId: string) {
  const now = new Date();

  const result = await prisma.$transaction(async tx => {
    await ensureAvailabilityInTx(tx, userId);

    await tx.$queryRaw`
      SELECT "id" FROM "EmployeeAvailability"
      WHERE "userId" = ${userId}::uuid
      FOR UPDATE
    `;

    const current = await tx.employeeAvailability.findUniqueOrThrow({
      where: { userId },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true, isActive: true } },
      },
    });

    if (!current.user.isActive) {
      throw new AppError(403, 'FORBIDDEN', 'Deactivated accounts cannot go online');
    }

    const existingSession = await tx.employeePresenceSession.findFirst({
      where: {
        employeeId: userId,
        status: { in: ['ONLINE', 'CONNECTION_LOST'] },
      },
      orderBy: { startedAt: 'desc' },
    });

    const reconciled = Boolean(existingSession);
    const session = existingSession
      ? await tx.employeePresenceSession.update({
          where: { id: existingSession.id },
          data: {
            status: 'ONLINE',
            lastHeartbeatAt: now,
          },
        })
      : await tx.employeePresenceSession.create({
          data: {
            employeeId: userId,
            startedAt: now,
            lastHeartbeatAt: now,
            status: 'ONLINE',
          },
        });

    const nextWorkStatus: AvailabilityStatus =
      current.status === 'UNCONFIRMED' ? 'AVAILABLE' : current.status;
    const workStatusChanged = nextWorkStatus !== current.status;
    const presenceChanged = current.connectionStatus !== 'ONLINE';

    const updated = await tx.employeeAvailability.update({
      where: { userId },
      data: {
        status: nextWorkStatus,
        connectionStatus: 'ONLINE',
        activePresenceSessionId: session.id,
        lastSeenAt: now,
        ...(workStatusChanged ? { statusUpdatedAt: now } : {}),
      },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true } },
      },
    });

    if (workStatusChanged) {
      await tx.employeeAvailabilityEvent.create({
        data: {
          userId,
          eventType: 'MARKED_AVAILABLE',
          previousStatus: current.status,
          newStatus: nextWorkStatus,
          presenceSessionId: session.id,
        },
      });
    }

    if (!reconciled || presenceChanged) {
      await tx.employeeAvailabilityEvent.create({
        data: {
          userId,
          eventType: 'WENT_ONLINE',
          previousStatus: current.status,
          newStatus: nextWorkStatus,
          presenceSessionId: session.id,
          metadata: { reconciled },
        },
      });
    }

    return {
      updated,
      session,
      reconciled,
      workStatusChanged,
      presenceChanged,
    };
  });

  const activeBreak =
    result.updated.status === 'ON_BREAK' &&
    result.updated.activeBreak &&
    result.updated.activeBreak.status === 'ACTIVE'
      ? serializeActiveBreak(result.updated.activeBreak)
      : null;

  const eventPayload = {
    organizationId: result.updated.user.organizationId,
    employeeId: userId,
    employeeName: result.updated.user.fullName,
    workStatus: result.updated.status,
    connectionStatus: result.updated.connectionStatus,
    lastSeenAt: result.updated.lastSeenAt
      ? result.updated.lastSeenAt.toISOString()
      : null,
    statusUpdatedAt: result.updated.statusUpdatedAt.toISOString(),
    sessionStartedAt: result.session.startedAt.toISOString(),
    lastHeartbeatAt: result.session.lastHeartbeatAt.toISOString(),
    activeBreak,
  };

  if (result.presenceChanged || !result.reconciled) {
    publishAvailabilityRealtimeEvent('employee:presence:updated', eventPayload);
  }
  if (result.workStatusChanged) {
    publishAvailabilityRealtimeEvent('employee:availability:updated', eventPayload);
  }

  return {
    reconciled: result.reconciled,
    availability: {
      userId: result.updated.userId,
      workStatus: result.updated.status,
      connectionStatus: result.updated.connectionStatus,
      lastSeenAt: result.updated.lastSeenAt
        ? result.updated.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: result.updated.statusUpdatedAt.toISOString(),
      sessionStartedAt: result.session.startedAt.toISOString(),
      lastHeartbeatAt: result.session.lastHeartbeatAt.toISOString(),
      recordedOnlineSeconds: Math.max(
        0,
        Math.floor((Date.now() - result.session.startedAt.getTime()) / 1000),
      ),
    },
    activeBreak,
  };
}

export async function goEmployeeOffline(
  userId: string,
  endReason: PresenceEndReason = 'EXPLICIT_OFFLINE',
) {
  const now = new Date();

  const result = await prisma.$transaction(async tx => {
    await ensureAvailabilityInTx(tx, userId);

    await tx.$queryRaw`
      SELECT "id" FROM "EmployeeAvailability"
      WHERE "userId" = ${userId}::uuid
      FOR UPDATE
    `;

    const current = await tx.employeeAvailability.findUniqueOrThrow({
      where: { userId },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true } },
      },
    });

    const activeSessions = await tx.employeePresenceSession.findMany({
      where: {
        employeeId: userId,
        status: { in: ['ONLINE', 'CONNECTION_LOST'] },
      },
      orderBy: { startedAt: 'desc' },
    });

    if (activeSessions.length === 0 && current.connectionStatus === 'OFFLINE') {
      return {
        updated: current,
        closedSession: null,
        changed: false,
      };
    }

    for (const sess of activeSessions) {
      await tx.employeePresenceSession.update({
        where: { id: sess.id },
        data: {
          status: 'ENDED',
          endedAt: now,
          endReason,
        },
      });
    }

    const updated = await tx.employeeAvailability.update({
      where: { userId },
      data: {
        connectionStatus: 'OFFLINE',
        activePresenceSessionId: null,
        lastSeenAt: now,
      },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true } },
      },
    });

    const closedSession = activeSessions[0] ?? null;
    await tx.employeeAvailabilityEvent.create({
      data: {
        userId,
        eventType: endReason === 'STALE_EXPIRED' ? 'SESSION_EXPIRED' : 'WENT_OFFLINE',
        previousStatus: current.status,
        newStatus: current.status,
        presenceSessionId: closedSession?.id ?? null,
        metadata: { endReason },
      },
    });

    return {
      updated,
      closedSession,
      changed: true,
    };
  });

  if (result.changed) {
    const activeBreak =
      result.updated.status === 'ON_BREAK' &&
      result.updated.activeBreak &&
      result.updated.activeBreak.status === 'ACTIVE'
        ? serializeActiveBreak(result.updated.activeBreak)
        : null;

    publishAvailabilityRealtimeEvent('employee:presence:updated', {
      organizationId: result.updated.user.organizationId,
      employeeId: userId,
      employeeName: result.updated.user.fullName,
      workStatus: result.updated.status,
      connectionStatus: result.updated.connectionStatus,
      lastSeenAt: result.updated.lastSeenAt
        ? result.updated.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: result.updated.statusUpdatedAt.toISOString(),
      sessionStartedAt: null,
      lastHeartbeatAt: null,
      activeBreak,
    });
  }

  return {
    changed: result.changed,
    availability: {
      userId: result.updated.userId,
      workStatus: result.updated.status,
      connectionStatus: result.updated.connectionStatus,
      lastSeenAt: result.updated.lastSeenAt
        ? result.updated.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: result.updated.statusUpdatedAt.toISOString(),
      sessionStartedAt: null,
      lastHeartbeatAt: null,
      recordedOnlineSeconds: 0,
    },
  };
}

export async function recordEmployeePresenceHeartbeat(userId: string) {
  const now = new Date();
  const active = await prisma.employeePresenceSession.findFirst({
    where: {
      employeeId: userId,
      status: { in: ['ONLINE', 'CONNECTION_LOST'] },
    },
    orderBy: { startedAt: 'desc' },
  });

  if (!active) {
    const snapshot = await getMyAvailability(userId);
    return {
      active: false,
      ...snapshot,
    };
  }

  const wasLost = active.status === 'CONNECTION_LOST';
  const [updatedSession, updatedAvail] = await prisma.$transaction([
    prisma.employeePresenceSession.update({
      where: { id: active.id },
      data: {
        status: 'ONLINE',
        lastHeartbeatAt: now,
      },
    }),
    prisma.employeeAvailability.update({
      where: { userId },
      data: {
        connectionStatus: 'ONLINE',
        activePresenceSessionId: active.id,
        lastSeenAt: now,
      },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true } },
      },
    }),
  ]);

  const activeBreak =
    updatedAvail.status === 'ON_BREAK' &&
    updatedAvail.activeBreak &&
    updatedAvail.activeBreak.status === 'ACTIVE'
      ? serializeActiveBreak(updatedAvail.activeBreak)
      : null;

  if (wasLost) {
    publishAvailabilityRealtimeEvent('employee:presence:updated', {
      organizationId: updatedAvail.user.organizationId,
      employeeId: userId,
      employeeName: updatedAvail.user.fullName,
      workStatus: updatedAvail.status,
      connectionStatus: updatedAvail.connectionStatus,
      lastSeenAt: updatedAvail.lastSeenAt
        ? updatedAvail.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: updatedAvail.statusUpdatedAt.toISOString(),
      sessionStartedAt: updatedSession.startedAt.toISOString(),
      lastHeartbeatAt: updatedSession.lastHeartbeatAt.toISOString(),
      activeBreak,
    });
  }

  return {
    active: true,
    availability: {
      userId: updatedAvail.userId,
      workStatus: updatedAvail.status,
      connectionStatus: updatedAvail.connectionStatus,
      lastSeenAt: updatedAvail.lastSeenAt
        ? updatedAvail.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: updatedAvail.statusUpdatedAt.toISOString(),
      sessionStartedAt: updatedSession.startedAt.toISOString(),
      lastHeartbeatAt: updatedSession.lastHeartbeatAt.toISOString(),
      recordedOnlineSeconds: Math.max(
        0,
        Math.floor((now.getTime() - updatedSession.startedAt.getTime()) / 1000),
      ),
    },
    activeBreak,
  };
}

export async function expireStalePresenceSessions(
  staleThresholdMs: number,
  expiryTimeoutMs: number,
  now: Date = new Date(),
) {
  const staleCutoff = new Date(now.getTime() - staleThresholdMs);
  const expiryCutoff = new Date(now.getTime() - expiryTimeoutMs);
  let markedConnectionLost = 0;
  let expiredToOffline = 0;

  // 1. ONLINE sessions with stale heartbeat -> CONNECTION_LOST
  const staleOnline = await prisma.employeePresenceSession.findMany({
    where: {
      status: 'ONLINE',
      lastHeartbeatAt: { lt: staleCutoff },
    },
    select: { id: true, employeeId: true },
  });

  for (const row of staleOnline) {
    const res = await prisma.$transaction(async tx => {
      const updatedCount = await tx.employeePresenceSession.updateMany({
        where: { id: row.id, status: 'ONLINE', lastHeartbeatAt: { lt: staleCutoff } },
        data: { status: 'CONNECTION_LOST' },
      });
      if (updatedCount.count === 0) return null;

      const avail = await tx.employeeAvailability.update({
        where: { userId: row.employeeId },
        data: { connectionStatus: 'CONNECTION_LOST' },
        include: {
          activeBreak: true,
          user: { select: { organizationId: true, fullName: true } },
        },
      });
      await tx.employeeAvailabilityEvent.create({
        data: {
          userId: row.employeeId,
          eventType: 'CONNECTION_LOST',
          previousStatus: avail.status,
          newStatus: avail.status,
          presenceSessionId: row.id,
        },
      });
      const sess = await tx.employeePresenceSession.findUnique({ where: { id: row.id } });
      return { avail, sess };
    });

    if (res) {
      markedConnectionLost++;
      publishAvailabilityRealtimeEvent('employee:presence:updated', {
        organizationId: res.avail.user.organizationId,
        employeeId: row.employeeId,
        employeeName: res.avail.user.fullName,
        workStatus: res.avail.status,
        connectionStatus: 'CONNECTION_LOST',
        lastSeenAt: res.avail.lastSeenAt ? res.avail.lastSeenAt.toISOString() : null,
        statusUpdatedAt: res.avail.statusUpdatedAt.toISOString(),
        sessionStartedAt: res.sess ? res.sess.startedAt.toISOString() : null,
        lastHeartbeatAt: res.sess ? res.sess.lastHeartbeatAt.toISOString() : null,
        activeBreak:
          res.avail.status === 'ON_BREAK' && res.avail.activeBreak?.status === 'ACTIVE'
            ? serializeActiveBreak(res.avail.activeBreak)
            : null,
      });
    }
  }

  // 2. CONNECTION_LOST (or directly expired) sessions past expiryTimeoutMs -> OFFLINE
  const expiredCandidates = await prisma.employeePresenceSession.findMany({
    where: {
      status: { in: ['ONLINE', 'CONNECTION_LOST'] },
      lastHeartbeatAt: { lt: expiryCutoff },
    },
    select: { id: true, employeeId: true },
  });

  for (const cand of expiredCandidates) {
    const out = await goEmployeeOffline(cand.employeeId, 'STALE_EXPIRED');
    if (out.changed) {
      expiredToOffline++;
    }
  }

  return { markedConnectionLost, expiredToOffline };
}

export async function markEmployeeAvailable(userId: string) {
  const now = new Date();

  const result = await prisma.$transaction(async tx => {
    await ensureAvailabilityInTx(tx, userId);

    // Lock the availability row so concurrent status transitions serialize safely
    await tx.$queryRaw`
      SELECT "id" FROM "EmployeeAvailability"
      WHERE "userId" = ${userId}::uuid
      FOR UPDATE
    `;

    const current = await tx.employeeAvailability.findUniqueOrThrow({
      where: { userId },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true } },
      },
    });

    if (current.status === 'ON_BREAK') {
      throw new AppError(
        409,
        'ALREADY_ON_BREAK',
        'You are currently on an active break. Tap Back to Work to return.',
      );
    }

    if (current.status === 'AVAILABLE') {
      return { updated: current, changed: false };
    }

    const updated = await tx.employeeAvailability.update({
      where: { userId },
      data: {
        status: 'AVAILABLE',
        statusUpdatedAt: now,
      },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true } },
      },
    });

    await tx.employeeAvailabilityEvent.create({
      data: {
        userId,
        eventType: 'MARKED_AVAILABLE',
        previousStatus: current.status,
        newStatus: 'AVAILABLE',
      },
    });

    return { updated, changed: true };
  });

  if (result.changed) {
    publishAvailabilityRealtimeEvent('employee:availability:updated', {
      organizationId: result.updated.user.organizationId,
      employeeId: userId,
      employeeName: result.updated.user.fullName,
      workStatus: result.updated.status,
      connectionStatus: result.updated.connectionStatus,
      lastSeenAt: result.updated.lastSeenAt
        ? result.updated.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: result.updated.statusUpdatedAt.toISOString(),
      activeBreak: null,
    });

    logger.info({ event: 'MARKED_AVAILABLE', userId }, 'Employee marked available');
  }

  return {
    availability: {
      userId: result.updated.userId,
      workStatus: result.updated.status,
      connectionStatus: result.updated.connectionStatus,
      lastSeenAt: result.updated.lastSeenAt
        ? result.updated.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: result.updated.statusUpdatedAt.toISOString(),
    },
    activeBreak: null,
  };
}

export async function startEmployeeBreak(userId: string, input: StartBreakInput) {
  const now = new Date();
  let expectedReturnDate: Date | null = null;

  if (input.expectedReturnAt) {
    expectedReturnDate = new Date(input.expectedReturnAt);
    if (Number.isNaN(expectedReturnDate.getTime())) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid expected return time');
    }
    if (expectedReturnDate.getTime() < now.getTime()) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Expected return time cannot precede break start time',
      );
    }
  }

  try {
    const result = await prisma.$transaction(async tx => {
      await ensureAvailabilityInTx(tx, userId);

      // Acquire row-level lock to serialize simultaneous Start Break calls
      await tx.$queryRaw`
        SELECT "id" FROM "EmployeeAvailability"
        WHERE "userId" = ${userId}::uuid
        FOR UPDATE
      `;

      const current = await tx.employeeAvailability.findUniqueOrThrow({
        where: { userId },
        include: {
          user: { select: { organizationId: true, fullName: true } },
        },
      });

      if (current.status === 'ON_BREAK' || current.activeBreakId !== null) {
        throw new AppError(
          409,
          'ALREADY_ON_BREAK',
          'You already have an active break in progress',
        );
      }

      const existingActiveSession = await tx.employeeBreakSession.findFirst({
        where: { userId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (existingActiveSession) {
        throw new AppError(
          409,
          'ALREADY_ON_BREAK',
          'You already have an active break in progress',
        );
      }

      const session = await tx.employeeBreakSession.create({
        data: {
          userId,
          breakType: input.breakType,
          startedAt: now,
          expectedReturnAt: expectedReturnDate,
          status: 'ACTIVE',
        },
      });

      const updatedAvailability = await tx.employeeAvailability.update({
        where: { userId },
        data: {
          status: 'ON_BREAK',
          activeBreakId: session.id,
          statusUpdatedAt: now,
        },
      });

      await tx.employeeAvailabilityEvent.create({
        data: {
          userId,
          eventType: 'BREAK_STARTED',
          previousStatus: current.status,
          newStatus: 'ON_BREAK',
          breakSessionId: session.id,
          breakType: input.breakType,
          metadata: expectedReturnDate
            ? { expectedReturnAt: expectedReturnDate.toISOString() }
            : Prisma.JsonNull,
        },
      });

      const orgAdmins = await tx.user.findMany({
        where: {
          organizationId: current.user.organizationId,
          role: 'ADMIN',
          isActive: true,
        },
        select: { id: true },
      });

      const breakLabel = getBreakTypeLabel(input.breakType);
      const breakBody = expectedReturnDate
        ? `${current.user.fullName} started ${breakLabel} (expected back at ${expectedReturnDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}).`
        : `${current.user.fullName} started ${breakLabel}.`;

      for (const admin of orgAdmins) {
        await enqueueNotification(tx, {
          userId: admin.id,
          type: 'EMPLOYEE_BREAK_STARTED',
          title: `${current.user.fullName} is on break`,
          body: breakBody,
          dedupKey: `break-start:${session.id}:${admin.id}`,
        });
      }

      return {
        availability: updatedAvailability,
        session,
        organizationId: current.user.organizationId,
        employeeName: current.user.fullName,
      };
    });

    const serializedActiveBreak = serializeActiveBreak(result.session);
    const eventBase = {
      organizationId: result.organizationId,
      employeeId: userId,
      employeeName: result.employeeName,
      workStatus: result.availability.status,
      connectionStatus: result.availability.connectionStatus,
      lastSeenAt: result.availability.lastSeenAt
        ? result.availability.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: result.availability.statusUpdatedAt.toISOString(),
      activeBreak: serializedActiveBreak,
    };

    publishAvailabilityRealtimeEvent('employee:break:started', eventBase);
    publishAvailabilityRealtimeEvent('employee:availability:updated', eventBase);

    logger.info(
      {
        event: 'BREAK_STARTED',
        userId,
        breakSessionId: result.session.id,
        breakType: input.breakType,
      },
      'Employee started break',
    );

    return {
      availability: {
        userId: result.availability.userId,
        workStatus: result.availability.status,
        connectionStatus: result.availability.connectionStatus,
        lastSeenAt: result.availability.lastSeenAt
          ? result.availability.lastSeenAt.toISOString()
          : null,
        statusUpdatedAt: result.availability.statusUpdatedAt.toISOString(),
      },
      activeBreak: serializedActiveBreak,
    };
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new AppError(
        409,
        'ALREADY_ON_BREAK',
        'You already have an active break in progress',
      );
    }
    throw err;
  }
}

export async function returnEmployeeBackToWork(userId: string) {
  const result = await prisma.$transaction(async tx => {
    await ensureAvailabilityInTx(tx, userId);

    // Acquire row-level lock to serialize concurrent Back to Work calls
    await tx.$queryRaw`
      SELECT "id" FROM "EmployeeAvailability"
      WHERE "userId" = ${userId}::uuid
      FOR UPDATE
    `;

    const current = await tx.employeeAvailability.findUniqueOrThrow({
      where: { userId },
      include: {
        user: { select: { organizationId: true, fullName: true } },
      },
    });

    const activeBreak = await tx.employeeBreakSession.findFirst({
      where: { userId, status: 'ACTIVE' },
      orderBy: { startedAt: 'desc' },
    });

    if (!activeBreak || current.status !== 'ON_BREAK') {
      throw new AppError(
        409,
        'NO_ACTIVE_BREAK',
        'No active break session was found',
      );
    }

    const rawNow = new Date();
    const returnedAt =
      rawNow.getTime() < activeBreak.startedAt.getTime()
        ? activeBreak.startedAt
        : rawNow;
    const durationSeconds = Math.max(
      0,
      Math.round((returnedAt.getTime() - activeBreak.startedAt.getTime()) / 1000),
    );

    const closedBreak = await tx.employeeBreakSession.update({
      where: { id: activeBreak.id },
      data: {
        status: 'COMPLETED',
        returnedAt,
        durationSeconds,
      },
    });

    const updatedAvailability = await tx.employeeAvailability.update({
      where: { userId },
      data: {
        status: 'AVAILABLE',
        activeBreakId: null,
        statusUpdatedAt: returnedAt,
      },
    });

    await tx.employeeAvailabilityEvent.create({
      data: {
        userId,
        eventType: 'BREAK_ENDED',
        previousStatus: 'ON_BREAK',
        newStatus: 'AVAILABLE',
        breakSessionId: closedBreak.id,
        breakType: closedBreak.breakType,
        metadata: {
          durationSeconds,
          returnedAt: returnedAt.toISOString(),
        },
      },
    });

    const orgAdmins = await tx.user.findMany({
      where: {
        organizationId: current.user.organizationId,
        role: 'ADMIN',
        isActive: true,
      },
      select: { id: true },
    });

    const breakLabel = getBreakTypeLabel(closedBreak.breakType);
    for (const admin of orgAdmins) {
      await enqueueNotification(tx, {
        userId: admin.id,
        type: 'EMPLOYEE_BREAK_ENDED',
        title: `${current.user.fullName} is back to work`,
        body: `${current.user.fullName} returned from ${breakLabel}.`,
        dedupKey: `break-end:${closedBreak.id}:${admin.id}`,
      });
    }

    return {
      availability: updatedAvailability,
      closedBreak,
      organizationId: current.user.organizationId,
      employeeName: current.user.fullName,
    };
  });

  const completedBreak = serializeCompletedBreak(result.closedBreak);
  const eventBase = {
    organizationId: result.organizationId,
    employeeId: userId,
    employeeName: result.employeeName,
    workStatus: result.availability.status,
    connectionStatus: result.availability.connectionStatus,
    lastSeenAt: result.availability.lastSeenAt
      ? result.availability.lastSeenAt.toISOString()
      : null,
    statusUpdatedAt: result.availability.statusUpdatedAt.toISOString(),
    activeBreak: null,
    completedBreak,
  };

  publishAvailabilityRealtimeEvent('employee:break:ended', eventBase);
  publishAvailabilityRealtimeEvent('employee:availability:updated', eventBase);

  logger.info(
    {
      event: 'BREAK_ENDED',
      userId,
      breakSessionId: completedBreak.id,
      durationSeconds: completedBreak.durationSeconds,
    },
    'Employee returned from break',
  );

  return {
    availability: {
      userId: result.availability.userId,
      workStatus: result.availability.status,
      connectionStatus: result.availability.connectionStatus,
      lastSeenAt: result.availability.lastSeenAt
        ? result.availability.lastSeenAt.toISOString()
        : null,
      statusUpdatedAt: result.availability.statusUpdatedAt.toISOString(),
    },
    completedBreak,
  };
}

export async function getEmployeeBreakHistory(
  userId: string,
  query: BreakHistoryQuery,
) {
  const where: Prisma.EmployeeBreakSessionWhereInput = {
    userId,
    ...(query.breakType ? { breakType: query.breakType } : {}),
    ...(query.from || query.to
      ? {
          startedAt: {
            ...(query.from ? { gte: new Date(query.from) } : {}),
            ...(query.to ? { lte: new Date(query.to) } : {}),
          },
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, sessions] = await Promise.all([
    prisma.employeeBreakSession.count({ where }),
    prisma.employeeBreakSession.findMany({
      where,
      orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: query.limit,
    }),
  ]);

  const items = sessions.map(s => {
    const nowMs = Date.now();
    const durationSeconds =
      s.status === 'COMPLETED'
        ? (s.durationSeconds ?? 0)
        : Math.max(0, Math.floor((nowMs - s.startedAt.getTime()) / 1000));
    return {
      id: s.id,
      breakType: s.breakType,
      breakTypeLabel: getBreakTypeLabel(s.breakType),
      startedAt: s.startedAt.toISOString(),
      expectedReturnAt: s.expectedReturnAt ? s.expectedReturnAt.toISOString() : null,
      returnedAt: s.returnedAt ? s.returnedAt.toISOString() : null,
      durationSeconds,
      status: s.status,
    };
  });

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      hasMore: skip + items.length < total,
    },
  };
}

export interface AdminEmployeeAvailabilityItem {
  employeeId: string;
  fullName: string;
  jobTitle: string | null;
  isActive: boolean;
  workStatus: AvailabilityStatus;
  connectionStatus: ConnectionPresenceStatus;
  lastSeenAt: string | null;
  statusUpdatedAt: string | null;
  sessionStartedAt: string | null;
  lastHeartbeatAt: string | null;
  recordedOnlineSeconds: number;
  teams: Array<{
    id: string;
    name: string;
    isPrimary: boolean;
    isTeamLead: boolean;
  }>;
  activeBreak: (ActiveBreakPayload & { elapsedSeconds: number }) | null;
}

export async function listOrganizationEmployeeAvailability(
  organizationId: string,
  query: AdminAvailabilityQuery,
) {
  const employees = await prisma.user.findMany({
    where: {
      organizationId,
      role: 'EMPLOYEE',
      ...(query.includeInactive ? {} : { isActive: true }),
      ...(query.teamId
        ? {
            teamMemberships: {
              some: { teamId: query.teamId, isActive: true },
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { fullName: { contains: query.search, mode: 'insensitive' } },
              { jobTitle: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      fullName: true,
      jobTitle: true,
      isActive: true,
      createdAt: true,
      availability: {
        include: {
          activeBreak: true,
          activePresenceSession: true,
        },
      },
      teamMemberships: {
        where: { isActive: true },
        orderBy: [{ isPrimary: 'desc' }, { joinedAt: 'asc' }],
        select: {
          isPrimary: true,
          team: {
            select: {
              id: true,
              name: true,
              leadEmployeeId: true,
            },
          },
        },
      },
    },
    orderBy: [{ fullName: 'asc' }],
  });

  const nowMs = Date.now();
  const allMapped: AdminEmployeeAvailabilityItem[] = employees.map(emp => {
    const avail = emp.availability;
    const workStatus: AvailabilityStatus = avail?.status ?? 'UNCONFIRMED';
    const connectionStatus: ConnectionPresenceStatus =
      avail?.connectionStatus ?? 'OFFLINE';
    const activeBreak =
      workStatus === 'ON_BREAK' &&
      avail?.activeBreak &&
      avail.activeBreak.status === 'ACTIVE'
        ? serializeActiveBreak(avail.activeBreak)
        : null;
    const activeSession =
      avail?.activePresenceSession &&
      avail.activePresenceSession.status !== 'ENDED'
        ? avail.activePresenceSession
        : null;

    return {
      employeeId: emp.id,
      fullName: emp.fullName,
      jobTitle: emp.jobTitle,
      isActive: emp.isActive,
      workStatus,
      connectionStatus,
      lastSeenAt: avail?.lastSeenAt ? avail.lastSeenAt.toISOString() : null,
      statusUpdatedAt: avail?.statusUpdatedAt
        ? avail.statusUpdatedAt.toISOString()
        : emp.createdAt.toISOString(),
      sessionStartedAt: activeSession
        ? activeSession.startedAt.toISOString()
        : null,
      lastHeartbeatAt: activeSession
        ? activeSession.lastHeartbeatAt.toISOString()
        : null,
      recordedOnlineSeconds: activeSession
        ? Math.max(
            0,
            Math.floor((nowMs - activeSession.startedAt.getTime()) / 1000),
          )
        : 0,
      teams: emp.teamMemberships.map(m => ({
        id: m.team.id,
        name: m.team.name,
        isPrimary: m.isPrimary,
        isTeamLead: m.team.leadEmployeeId === emp.id,
      })),
      activeBreak,
    };
  });

  const summary = {
    totalEmployees: allMapped.length,
    availableCount: allMapped.filter(e => e.workStatus === 'AVAILABLE').length,
    onBreakCount: allMapped.filter(e => e.workStatus === 'ON_BREAK').length,
    unconfirmedCount: allMapped.filter(e => e.workStatus === 'UNCONFIRMED').length,
    onlineCount: allMapped.filter(e => e.connectionStatus === 'ONLINE').length,
    connectionLostCount: allMapped.filter(
      e => e.connectionStatus === 'CONNECTION_LOST',
    ).length,
    offlineCount: allMapped.filter(e => e.connectionStatus === 'OFFLINE').length,
  };

  const filtered = allMapped.filter(item => {
    if (query.status && item.workStatus !== query.status) return false;
    if (query.presence && item.connectionStatus !== query.presence) return false;
    return true;
  });

  return {
    employees: filtered,
    summary,
  };
}

export async function getAdminEmployeeAvailabilityDetails(
  organizationId: string,
  employeeId: string,
  query: BreakHistoryQuery,
) {
  const employee = await prisma.user.findFirst({
    where: {
      id: employeeId,
      organizationId,
      role: 'EMPLOYEE',
    },
    select: {
      id: true,
      fullName: true,
      jobTitle: true,
      isActive: true,
      createdAt: true,
      availability: {
        include: {
          activeBreak: true,
          activePresenceSession: true,
        },
      },
    },
  });

  if (!employee) {
    throw new AppError(404, 'NOT_FOUND', 'Employee not found');
  }

  const avail = employee.availability;
  const workStatus: AvailabilityStatus = avail?.status ?? 'UNCONFIRMED';
  const connectionStatus: ConnectionPresenceStatus =
    avail?.connectionStatus ?? 'OFFLINE';

  const historyResult = await getEmployeeBreakHistory(employee.id, query);
  const recentEvents = await prisma.employeeAvailabilityEvent.findMany({
    where: { userId: employee.id },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      eventType: true,
      previousStatus: true,
      newStatus: true,
      breakType: true,
      createdAt: true,
    },
  });

  return {
    employee: {
      employeeId: employee.id,
      fullName: employee.fullName,
      jobTitle: employee.jobTitle,
      isActive: employee.isActive,
      workStatus,
      connectionStatus,
      lastSeenAt: avail?.lastSeenAt ? avail.lastSeenAt.toISOString() : null,
      statusUpdatedAt: avail?.statusUpdatedAt
        ? avail.statusUpdatedAt.toISOString()
        : employee.createdAt.toISOString(),
      sessionStartedAt:
        avail?.activePresenceSession &&
        avail.activePresenceSession.status !== 'ENDED'
          ? avail.activePresenceSession.startedAt.toISOString()
          : null,
      lastHeartbeatAt:
        avail?.activePresenceSession &&
        avail.activePresenceSession.status !== 'ENDED'
          ? avail.activePresenceSession.lastHeartbeatAt.toISOString()
          : null,
      recordedOnlineSeconds:
        avail?.activePresenceSession &&
        avail.activePresenceSession.status !== 'ENDED'
          ? Math.max(
              0,
              Math.floor(
                (Date.now() - avail.activePresenceSession.startedAt.getTime()) /
                  1000,
              ),
            )
          : 0,
      activeBreak:
        workStatus === 'ON_BREAK' &&
        avail?.activeBreak &&
        avail.activeBreak.status === 'ACTIVE'
          ? serializeActiveBreak(avail.activeBreak)
          : null,
    },
    history: historyResult.items,
    historyMeta: historyResult.meta,
    events: recentEvents.map(ev => ({
      ...ev,
      breakTypeLabel: ev.breakType ? getBreakTypeLabel(ev.breakType) : null,
      createdAt: ev.createdAt.toISOString(),
    })),
  };
}
