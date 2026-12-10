import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { AppEnv } from '../config/env';
import { prisma } from '../database/prisma';
import {
  AuthenticatedSessionUser,
  verifyAuthenticatedToken,
} from '../middleware/auth';
import {
  socketDeliveredSchema,
  socketJoinLeaveSchema,
  socketReadSchema,
} from '../modules/chat/chat.schema';
import {
  acknowledgeMessagesDelivered,
  canUserSubscribeToConversation,
  getChatCoParticipantIds,
  markConversationRead,
} from '../modules/chat/chat.service';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import {
  AvailabilityRealtimeEventName,
  AvailabilityRealtimeEventPayload,
  buildAvailabilityEventPayload,
  registerAvailabilityRealtimeTransport,
} from './availabilityEvents';
import {
  getConversationRoom,
  makeChatEventMeta,
  registerChatRealtimeTransport,
} from './chatEvents';
import {
  registerTeamRealtimeTransport,
  TeamRealtimeEventName,
  TeamRealtimeEventPayload,
} from './teamEvents';
import {
  MeetingRealtimeEventName,
  MeetingRealtimeEventPayload,
  registerMeetingRealtimeTransport,
} from './meetingEvents';
import {
  ChatPresenceSnapshot,
  ChatPresenceTracker,
  ChatTypingTransition,
} from './chatPresenceTracker';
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
  chatPresenceTracker: ChatPresenceTracker;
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
  const chatPresenceTracker = new ChatPresenceTracker();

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

      const profile = await prisma.user.findUnique({
        where: { id: authUser.userId },
        select: { fullName: true },
      });

      socket.data.auth = authUser;
      socket.data.fullName = profile?.fullName ?? 'User';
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
      sessionStartedAt: snapshot.sessionStartedAt,
      lastHeartbeatAt: snapshot.lastHeartbeatAt,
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

  registerTeamRealtimeTransport({
    emitTeamEvent(
      eventName: TeamRealtimeEventName,
      payload: TeamRealtimeEventPayload,
    ) {
      io.to(getOrgAdminsRoom(payload.organizationId)).emit(eventName, payload);
      if (payload.affectedEmployeeIds && payload.affectedEmployeeIds.length > 0) {
        const rooms = Array.from(new Set(payload.affectedEmployeeIds)).map(getUserRoom);
        io.to(rooms).emit(eventName, payload);
      }
    },
  });

  registerMeetingRealtimeTransport({
    emitMeetingEvent(
      eventName: MeetingRealtimeEventName,
      payload: MeetingRealtimeEventPayload,
    ) {
      io.to(getOrgAdminsRoom(payload.organizationId)).emit(eventName, payload);
      const targetUserIds = new Set<string>([
        ...payload.participantUserIds,
        ...(payload.previousParticipantUserIds ?? []),
      ]);
      if (targetUserIds.size > 0) {
        io.to(Array.from(targetUserIds).map(getUserRoom)).emit(eventName, payload);
      }
    },
  });

  const emitChatTypingTransition = (transition: ChatTypingTransition) => {
    io.to(getConversationRoom(transition.conversationId)).emit(
      'chat:typing:updated',
      {
        ...makeChatEventMeta(),
        conversationId: transition.conversationId,
        userId: transition.userId,
        fullName: transition.fullName,
        role: transition.role,
        isTyping: transition.isTyping,
        expiresAt: transition.expiresAt,
      },
    );
  };

  const emitChatPresenceSnapshot = async (snapshot: ChatPresenceSnapshot) => {
    const coParticipants = await getChatCoParticipantIds(
      snapshot.userId,
      snapshot.organizationId,
    );
    if (coParticipants.length === 0) return;
    io.to(coParticipants.map(getUserRoom)).emit('chat:presence:updated', {
      ...makeChatEventMeta(),
      userId: snapshot.userId,
      isOnline: snapshot.isOnline,
      lastSeenAt: snapshot.lastSeenAt,
    });
  };

  registerChatRealtimeTransport({
    emitMessageCreated({ conversationId, participantUserIds, message }) {
      if (participantUserIds.length === 0) return;
      io.to(participantUserIds.map(getUserRoom)).emit('chat:message:new', {
        ...makeChatEventMeta(),
        conversationId,
        message,
      });
    },
    emitMessageEdited({ conversationId, participantUserIds, message }) {
      if (participantUserIds.length === 0) return;
      io.to(participantUserIds.map(getUserRoom)).emit('chat:message:edited', {
        ...makeChatEventMeta(),
        conversationId,
        message,
      });
    },
    emitMessageDeleted({
      conversationId,
      participantUserIds,
      messageId,
      deletedAt,
      deletedById,
    }) {
      if (participantUserIds.length === 0) return;
      io.to(participantUserIds.map(getUserRoom)).emit('chat:message:deleted', {
        ...makeChatEventMeta(),
        conversationId,
        messageId,
        deletedAt,
        deletedById,
      });
    },
    emitMessageReactionUpdated({
      conversationId,
      participantUserIds,
      messageId,
      reactions,
    }) {
      if (participantUserIds.length === 0) return;
      io.to(participantUserIds.map(getUserRoom)).emit(
        'chat:message:reaction_updated',
        {
          ...makeChatEventMeta(),
          conversationId,
          messageId,
          reactions,
        },
      );
    },
    emitDeliveryUpdated({ conversationId, recipientId, updates }) {
      io.to(getConversationRoom(conversationId)).emit(
        'chat:message:delivery_updated',
        {
          ...makeChatEventMeta(),
          conversationId,
          recipientId,
          updates,
        },
      );
    },
    emitReadUpdated({ conversationId, readerId, lastReadAt, updatedMessageIds }) {
      io.to(getConversationRoom(conversationId)).emit(
        'chat:message:read_updated',
        {
          ...makeChatEventMeta(),
          conversationId,
          readerId,
          lastReadAt,
          updatedMessageIds,
        },
      );
    },
    emitUnreadUpdated({ userId, conversationId, unreadCount, totalUnreadCount }) {
      io.to(getUserRoom(userId)).emit('chat:conversation:unread_updated', {
        ...makeChatEventMeta(),
        conversationId,
        unreadCount,
        totalUnreadCount,
      });
    },
    emitConversationUpdated({
      participantUserIds,
      conversationId,
      conversation,
    }) {
      if (participantUserIds.length === 0) return;
      io.to(participantUserIds.map(getUserRoom)).emit(
        'chat:conversation:updated',
        {
          ...makeChatEventMeta(),
          conversationId,
          conversation,
        },
      );
    },
    revokeConversationParticipants({ conversationId, userIds }) {
      const room = getConversationRoom(conversationId);
      for (const uid of userIds) {
        io.in(getUserRoom(uid)).socketsLeave(room);
        io.to(getUserRoom(uid)).emit('chat:sync:required', {
          ...makeChatEventMeta(),
          reason: 'PARTICIPANT_REVOKED',
        });
      }
    },
    isUserActivelyViewingConversation(userId: string, conversationId: string) {
      return chatPresenceTracker.isUserViewingConversation(userId, conversationId);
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
          Promise.all([
            presenceTracker.recordHeartbeat(auth.userId, socket.id, auth.role),
            chatPresenceTracker.recordHeartbeat(auth.userId, socket.id),
          ])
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

    socket.on(
      'chat:conversation:join',
      (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; conversationId?: string; error?: string }) => void,
      ) => {
        const parsed = socketJoinLeaveSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        const { conversationId } = parsed.data;
        trackOp(
          (async () => {
            const allowed = await canUserSubscribeToConversation(
              conversationId,
              auth,
            );
            if (!allowed) {
              ack?.({ ok: false, error: 'FORBIDDEN' });
              return;
            }
            if (!socket.connected) {
              ack?.({ ok: false, error: 'DISCONNECTED' });
              return;
            }
            await socket.join(getConversationRoom(conversationId));
            chatPresenceTracker.markConversationJoined(
              auth.userId,
              socket.id,
              conversationId,
            );
            ack?.({ ok: true, conversationId });
          })().catch(err => {
            logger.warn(
              { err, userId: auth.userId, conversationId },
              'Failed chat:conversation:join',
            );
            ack?.({ ok: false, error: 'INTERNAL_ERROR' });
          }),
        );
      },
    );

    socket.on(
      'chat:conversation:leave',
      (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; conversationId?: string; error?: string }) => void,
      ) => {
        const parsed = socketJoinLeaveSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        const { conversationId } = parsed.data;
        trackOp(
          (async () => {
            await socket.leave(getConversationRoom(conversationId));
            const cleared = chatPresenceTracker.markConversationLeft(
              auth.userId,
              socket.id,
              conversationId,
            );
            if (cleared?.changed) {
              emitChatTypingTransition(cleared);
            }
            ack?.({ ok: true, conversationId });
          })().catch(() => {
            ack?.({ ok: false, error: 'INTERNAL_ERROR' });
          }),
        );
      },
    );

    socket.on(
      'chat:message:delivered',
      (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; updatedMessageIds?: string[]; error?: string }) => void,
      ) => {
        const parsed = socketDeliveredSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        trackOp(
          acknowledgeMessagesDelivered(
            parsed.data.conversationId,
            auth,
            parsed.data.messageIds,
          )
            .then(result => {
              ack?.({ ok: true, updatedMessageIds: result.updatedMessageIds });
            })
            .catch(err => {
              const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
              ack?.({ ok: false, error: code });
            }),
        );
      },
    );

    socket.on(
      'chat:message:read',
      (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; lastReadAt?: string; error?: string }) => void,
      ) => {
        const parsed = socketReadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        trackOp(
          markConversationRead(
            parsed.data.conversationId,
            auth,
            parsed.data.upToMessageId,
          )
            .then(result => {
              ack?.({ ok: true, lastReadAt: result.lastReadAt });
            })
            .catch(err => {
              const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
              ack?.({ ok: false, error: code });
            }),
        );
      },
    );

    socket.on(
      'chat:typing:start',
      (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; error?: string }) => void,
      ) => {
        const parsed = socketJoinLeaveSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        const { conversationId } = parsed.data;
        trackOp(
          (async () => {
            const allowed = await canUserSubscribeToConversation(
              conversationId,
              auth,
            );
            if (!allowed) {
              ack?.({ ok: false, error: 'FORBIDDEN' });
              return;
            }
            const fullName =
              typeof socket.data.fullName === 'string'
                ? socket.data.fullName
                : 'User';
            const transition = chatPresenceTracker.startTyping(
              conversationId,
              {
                userId: auth.userId,
                fullName,
                role: auth.role,
              },
              expired => emitChatTypingTransition(expired),
            );
            emitChatTypingTransition(transition);
            ack?.({ ok: true });
          })().catch(() => {
            ack?.({ ok: false, error: 'INTERNAL_ERROR' });
          }),
        );
      },
    );

    socket.on(
      'chat:typing:stop',
      (
        rawPayload: unknown,
        ack?: (res: { ok: boolean; error?: string }) => void,
      ) => {
        const parsed = socketJoinLeaveSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        const { conversationId } = parsed.data;
        const transition = chatPresenceTracker.stopTyping(
          conversationId,
          auth.userId,
        );
        if (transition?.changed) {
          emitChatTypingTransition(transition);
        }
        ack?.({ ok: true });
      },
    );

    socket.on('disconnect', () => {
      trackOp(
        Promise.all([
          presenceTracker
            .unregisterConnection(auth.userId, socket.id, auth.role)
            .then(transition => {
              if (transition.changed && transition.snapshot) {
                emitPresenceUpdate(transition.snapshot);
              }
            }),
          chatPresenceTracker
            .unregisterConnection(auth.userId, auth.organizationId, socket.id)
            .then(async chatResult => {
              for (const cleared of chatResult.clearedTyping) {
                emitChatTypingTransition(cleared);
              }
              if (chatResult.changed && chatResult.snapshot) {
                await emitChatPresenceSnapshot(chatResult.snapshot);
              }
            }),
        ])
          .then(() => undefined)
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

        const [transition, chatTransition] = await Promise.all([
          presenceTracker.registerConnection(auth.userId, socket.id, auth.role),
          chatPresenceTracker.registerConnection(
            auth.userId,
            auth.organizationId,
            socket.id,
          ),
        ]);
        if (transition.changed && transition.snapshot) {
          emitPresenceUpdate(transition.snapshot);
        }
        if (chatTransition.changed) {
          await emitChatPresenceSnapshot(chatTransition.snapshot);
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
    chatPresenceTracker,
    async reconcileStartupPresence() {
      const [availCount, chatCount] = await Promise.all([
        presenceTracker.reconcileOnStartup(),
        chatPresenceTracker.reconcileOnStartup(),
      ]);
      return availCount + chatCount;
    },
    async close() {
      clearInterval(sweepTimer);
      chatPresenceTracker.clearAllTypingTimers();
      registerAvailabilityRealtimeTransport(null);
      registerChatRealtimeTransport(null);
      registerTeamRealtimeTransport(null);
      registerMeetingRealtimeTransport(null);
      await new Promise<void>(resolve => {
        io.close(() => resolve());
      });
      await Promise.allSettled(Array.from(pendingOps));
    },
  };
}
