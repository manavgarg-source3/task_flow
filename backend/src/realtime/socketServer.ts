import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { AppEnv } from '../config/env';
import {
  AuthenticatedSessionUser,
  verifyAuthenticatedToken,
} from '../middleware/auth';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import {
  AvailabilityRealtimeEventName,
  AvailabilityRealtimeEventPayload,
  buildAvailabilityEventPayload,
  registerAvailabilityRealtimeTransport,
} from './availabilityEvents';
import { PresenceTracker } from './presenceTracker';

export function getOrgAdminsRoom(organizationId: string): string {
  return `org:${organizationId}:admins`;
}

export function getUserRoom(userId: string): string {
  return `user:${userId}`;
}

function extractHandshakeToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.startsWith('Bearer ')
      ? authToken.slice('Bearer '.length).trim()
      : authToken.trim();
  }

  const header = socket.handshake.headers?.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const trimmed = header.slice('Bearer '.length).trim();
    return trimmed || null;
  }

  return null;
}

export interface RealtimeServerHandle {
  io: SocketIOServer;
  presenceTracker: PresenceTracker;
  reconcileStartupPresence: () => Promise<number>;
  close: () => Promise<void>;
}

export function createSocketServer(
  httpServer: HttpServer,
  env: Pick<
    AppEnv,
    | 'corsOriginsList'
    | 'JWT_ACCESS_SECRET'
    | 'JWT_ISSUER'
    | 'JWT_AUDIENCE'
    | 'PRESENCE_HEARTBEAT_TIMEOUT_MS'
  >,
): RealtimeServerHandle {
  const presenceTracker = new PresenceTracker();

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || env.corsOriginsList.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS policy'));
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Server-authoritative authentication on every Socket.IO handshake
  io.use(async (socket, next) => {
    try {
      const token = extractHandshakeToken(socket);
      if (!token) {
        next(new Error('UNAUTHORIZED'));
        return;
      }

      const authUser = await verifyAuthenticatedToken(token, env);
      if (authUser.mustChangePassword) {
        next(new Error('PASSWORD_CHANGE_REQUIRED'));
        return;
      }

      socket.data.auth = authUser;
      next();
    } catch (err) {
      const code = err instanceof AppError ? err.code : 'UNAUTHORIZED';
      next(new Error(code));
    }
  });

  const emitPresenceUpdate = (
    snapshot: NonNullable<
      Awaited<ReturnType<PresenceTracker['registerConnection']>>['snapshot']
    >,
  ) => {
    const payload = buildAvailabilityEventPayload({
      eventType: 'employee:presence:updated',
      organizationId: snapshot.organizationId,
      employeeId: snapshot.employeeId,
      employeeName: snapshot.employeeName,
      workStatus: snapshot.workStatus,
      connectionStatus: snapshot.connectionStatus,
      lastSeenAt: snapshot.lastSeenAt,
      statusUpdatedAt: snapshot.statusUpdatedAt,
      activeBreak: snapshot.activeBreak,
    });

    io.to(getOrgAdminsRoom(snapshot.organizationId)).emit(
      'employee:presence:updated',
      payload,
    );
    io.to(getUserRoom(snapshot.employeeId)).emit(
      'employee:presence:updated',
      payload,
    );
  };

  registerAvailabilityRealtimeTransport({
    emitEmployeeEvent(
      eventName: AvailabilityRealtimeEventName,
      payload: AvailabilityRealtimeEventPayload,
    ) {
      io.to(getOrgAdminsRoom(payload.organizationId)).emit(eventName, payload);
      io.to(getUserRoom(payload.employeeId)).emit(eventName, payload);
    },
    async disconnectUser(userId: string, reason = 'Session closed') {
      const sockets = await io.in(getUserRoom(userId)).fetchSockets();
      for (const remoteSocket of sockets) {
        remoteSocket.emit('auth:session_revoked', { reason });
        remoteSocket.disconnect(true);
      }
    },
  });

  const pendingOps = new Set<Promise<void>>();
  const trackOp = (op: Promise<void>) => {
    pendingOps.add(op);
    void op.finally(() => {
      pendingOps.delete(op);
    });
  };

  io.on('connection', socket => {
    const auth = socket.data.auth as AuthenticatedSessionUser | undefined;
    if (!auth) {
      socket.disconnect(true);
      return;
    }

    // Register listeners synchronously before async room joins / DB presence updates
    socket.on(
      'presence:heartbeat',
      (ack?: (res: { ok: boolean; timestamp: string }) => void) => {
        trackOp(
          presenceTracker
            .recordHeartbeat(auth.userId, socket.id, auth.role)
            .then(() => {
              if (typeof ack === 'function') {
                ack({ ok: true, timestamp: new Date().toISOString() });
              }
            })
            .catch(err => {
              logger.warn(
                { err, userId: auth.userId },
                'Failed to process presence heartbeat',
              );
            }),
        );
      },
    );

    socket.on('disconnect', () => {
      trackOp(
        presenceTracker
          .unregisterConnection(auth.userId, socket.id, auth.role)
          .then(transition => {
            if (transition.changed && transition.snapshot) {
              emitPresenceUpdate(transition.snapshot);
            }
          })
          .catch(err => {
            logger.error(
              { err, userId: auth.userId, socketId: socket.id },
              'Failed to clean up socket presence on disconnect',
            );
          }),
      );
    });

    // Strictly server-derived rooms; client-supplied room names are never accepted
    trackOp(
      (async () => {
        await socket.join(getUserRoom(auth.userId));
        if (auth.role === 'ADMIN') {
          await socket.join(getOrgAdminsRoom(auth.organizationId));
        }

        if (!socket.connected) {
          return;
        }

        const transition = await presenceTracker.registerConnection(
          auth.userId,
          socket.id,
          auth.role,
        );
        if (transition.changed && transition.snapshot) {
          emitPresenceUpdate(transition.snapshot);
        }
      })().catch(err => {
        logger.error(
          { err, userId: auth.userId, socketId: socket.id },
          'Failed to register socket presence',
        );
      }),
    );
  });

  const sweepIntervalMs = Math.max(
    5000,
    Math.min(15000, Math.floor(env.PRESENCE_HEARTBEAT_TIMEOUT_MS / 2)),
  );

  const sweepTimer = setInterval(() => {
    presenceTracker
      .sweepExpiredHeartbeats(env.PRESENCE_HEARTBEAT_TIMEOUT_MS, socketId => {
        io.sockets.sockets.get(socketId)?.disconnect(true);
      })
      .then(evicted => {
        for (const snapshot of evicted) {
          emitPresenceUpdate(snapshot);
        }
      })
      .catch(err => {
        logger.error({ err }, 'Presence heartbeat sweep failed');
      });
  }, sweepIntervalMs);
  sweepTimer.unref();

  return {
    io,
    presenceTracker,
    reconcileStartupPresence: () => presenceTracker.reconcileOnStartup(),
    async close() {
      clearInterval(sweepTimer);
      registerAvailabilityRealtimeTransport(null);
      await new Promise<void>(resolve => {
        io.close(() => resolve());
      });
      await Promise.allSettled(Array.from(pendingOps));
    },
  };
}
