import { AvailabilityStatus, ConnectionPresenceStatus } from '@prisma/client';
import { prisma } from '../database/prisma';
import { ensureEmployeeAvailability, getBreakTypeLabel } from '../modules/availability/availability.service';
import { ActiveBreakPayload } from './availabilityEvents';

interface ActiveSocketState {
  lastHeartbeatAt: number;
}

export interface PresenceTransitionResult {
  changed: boolean;
  snapshot: {
    employeeId: string;
    employeeName: string;
    organizationId: string;
    workStatus: AvailabilityStatus;
    connectionStatus: ConnectionPresenceStatus;
    lastSeenAt: string | null;
    statusUpdatedAt: string;
    activeBreak: ActiveBreakPayload | null;
  } | null;
}

export class PresenceTracker {
  private readonly userSockets = new Map<string, Map<string, ActiveSocketState>>();
  private readonly lastDbSeenWriteAt = new Map<string, number>();

  async reconcileOnStartup(): Promise<number> {
    const result = await prisma.employeeAvailability.updateMany({
      where: { connectionStatus: 'ONLINE' },
      data: { connectionStatus: 'OFFLINE' },
    });
    return result.count;
  }

  getActiveSocketCount(userId: string): number {
    return this.userSockets.get(userId)?.size ?? 0;
  }

  async registerConnection(
    userId: string,
    socketId: string,
    role: 'ADMIN' | 'EMPLOYEE',
  ): Promise<PresenceTransitionResult> {
    let sockets = this.userSockets.get(userId);
    const wasEmpty = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Map();
      this.userSockets.set(userId, sockets);
    }
    const nowMs = Date.now();
    sockets.set(socketId, { lastHeartbeatAt: nowMs });

    if (role !== 'EMPLOYEE') {
      return { changed: false, snapshot: null };
    }

    await ensureEmployeeAvailability(userId);
    const now = new Date(nowMs);
    const updated = await prisma.employeeAvailability.update({
      where: { userId },
      data: {
        connectionStatus: 'ONLINE',
        lastSeenAt: now,
      },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true } },
      },
    });
    this.lastDbSeenWriteAt.set(userId, nowMs);

    return {
      changed: wasEmpty,
      snapshot: this.mapSnapshot(updated),
    };
  }

  async recordHeartbeat(
    userId: string,
    socketId: string,
    role: 'ADMIN' | 'EMPLOYEE',
  ): Promise<void> {
    const nowMs = Date.now();
    let sockets = this.userSockets.get(userId);
    if (!sockets) {
      sockets = new Map();
      this.userSockets.set(userId, sockets);
    }
    sockets.set(socketId, { lastHeartbeatAt: nowMs });

    if (role !== 'EMPLOYEE') {
      return;
    }

    const lastWrite = this.lastDbSeenWriteAt.get(userId) ?? 0;
    if (nowMs - lastWrite < 15_000) {
      return;
    }

    this.lastDbSeenWriteAt.set(userId, nowMs);
    await prisma.employeeAvailability.updateMany({
      where: { userId },
      data: {
        connectionStatus: 'ONLINE',
        lastSeenAt: new Date(nowMs),
      },
    });
  }

  async unregisterConnection(
    userId: string,
    socketId: string,
    role: 'ADMIN' | 'EMPLOYEE',
  ): Promise<PresenceTransitionResult> {
    const sockets = this.userSockets.get(userId);
    if (sockets) {
      sockets.delete(socketId);
      if (sockets.size === 0) {
        this.userSockets.delete(userId);
      }
    }

    const remaining = this.userSockets.get(userId)?.size ?? 0;
    if (remaining > 0 || role !== 'EMPLOYEE') {
      return { changed: false, snapshot: null };
    }

    const now = new Date();
    const existing = await prisma.employeeAvailability.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!existing) {
      return { changed: false, snapshot: null };
    }

    // Guard against a rapid reconnect occurring while the DB read above was in flight
    if ((this.userSockets.get(userId)?.size ?? 0) > 0) {
      return { changed: false, snapshot: null };
    }

    const updated = await prisma.employeeAvailability.update({
      where: { userId },
      data: {
        connectionStatus: 'OFFLINE',
        lastSeenAt: now,
      },
      include: {
        activeBreak: true,
        user: { select: { organizationId: true, fullName: true } },
      },
    });

    return {
      changed: true,
      snapshot: this.mapSnapshot(updated),
    };
  }

  async sweepExpiredHeartbeats(
    timeoutMs: number,
    onEvictSocket?: (socketId: string) => void,
  ): Promise<Array<NonNullable<PresenceTransitionResult['snapshot']>>> {
    const cutoff = Date.now() - timeoutMs;
    const evictedSnapshots: Array<NonNullable<PresenceTransitionResult['snapshot']>> = [];

    for (const [userId, sockets] of Array.from(this.userSockets.entries())) {
      let evictedAny = false;
      for (const [socketId, state] of Array.from(sockets.entries())) {
        if (state.lastHeartbeatAt < cutoff) {
          sockets.delete(socketId);
          evictedAny = true;
          onEvictSocket?.(socketId);
        }
      }

      if (sockets.size === 0) {
        this.userSockets.delete(userId);
        if (evictedAny) {
          const updated = await prisma.employeeAvailability.findUnique({
            where: { userId },
            include: {
              activeBreak: true,
              user: { select: { organizationId: true, fullName: true, role: true } },
            },
          });
          if (updated && updated.user.role === 'EMPLOYEE') {
            const offlineRow = await prisma.employeeAvailability.update({
              where: { userId },
              data: {
                connectionStatus: 'OFFLINE',
                lastSeenAt: new Date(),
              },
              include: {
                activeBreak: true,
                user: { select: { organizationId: true, fullName: true } },
              },
            });
            evictedSnapshots.push(this.mapSnapshot(offlineRow));
          }
        }
      }
    }

    return evictedSnapshots;
  }

  private mapSnapshot(row: {
    userId: string;
    status: AvailabilityStatus;
    connectionStatus: ConnectionPresenceStatus;
    lastSeenAt: Date | null;
    statusUpdatedAt: Date;
    activeBreak: {
      id: string;
      breakType: 'LUNCH' | 'TEA_BREAK' | 'PERSONAL' | 'OTHER';
      startedAt: Date;
      expectedReturnAt: Date | null;
      status: 'ACTIVE' | 'COMPLETED';
    } | null;
    user: {
      organizationId: string;
      fullName: string;
    };
  }): NonNullable<PresenceTransitionResult['snapshot']> {
    const activeBreak =
      row.status === 'ON_BREAK' &&
      row.activeBreak &&
      row.activeBreak.status === 'ACTIVE'
        ? {
            id: row.activeBreak.id,
            breakType: row.activeBreak.breakType,
            breakTypeLabel: getBreakTypeLabel(row.activeBreak.breakType),
            startedAt: row.activeBreak.startedAt.toISOString(),
            expectedReturnAt: row.activeBreak.expectedReturnAt
              ? row.activeBreak.expectedReturnAt.toISOString()
              : null,
          }
        : null;

    return {
      employeeId: row.userId,
      employeeName: row.user.fullName,
      organizationId: row.user.organizationId,
      workStatus: row.status,
      connectionStatus: row.connectionStatus,
      lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
      statusUpdatedAt: row.statusUpdatedAt.toISOString(),
      activeBreak,
    };
  }
}
