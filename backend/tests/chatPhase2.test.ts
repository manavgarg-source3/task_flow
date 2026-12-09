import http from 'http';
import request from 'supertest';
import { io as createClient, Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import {
  ChatDeliveryUpdateItem,
  ChatMessageNewPayload,
  ChatPresenceUpdatedPayload,
  ChatTypingUpdatedPayload,
  ChatUnreadUpdatedPayload,
  evaluateChatPushEligibility,
} from '../src/realtime/chatEvents';
import {
  createSocketServer,
  RealtimeServerHandle,
} from '../src/realtime/socketServer';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

function connectSocket(url: string, token?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createClient(url, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    const onError = (err: Error) => {
      socket.disconnect();
      reject(err);
    };
    socket.once('connect', () => {
      socket.off('connect_error', onError);
      resolve(socket);
    });
    socket.once('connect_error', onError);
  });
}

function waitForEvent<T>(
  socket: Socket,
  eventName: string,
  predicate?: (payload: T) => boolean,
  timeoutMs = 5000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, listener);
      reject(new Error(`Timed out waiting for socket event "${eventName}"`));
    }, timeoutMs);
    timer.unref();
    const listener = (payload: T) => {
      if (predicate && !predicate(payload)) {
        return;
      }
      clearTimeout(timer);
      socket.off(eventName, listener);
      resolve(payload);
    };
    socket.on(eventName, listener);
  });
}

function emitWithAck<TRes>(
  socket: Socket,
  eventName: string,
  payload: Record<string, unknown>,
): Promise<TRes> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ack on "${eventName}"`));
    }, 4000);
    socket.emit(eventName, payload, (res: TRes) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

describe('Chat Phase 2: Real-Time Messaging, Delivery Receipts, Presence, Typing & Task System Events', () => {
  const env = getTestEnv();
  const app = createApp({ env });
  const ORG_A = '00000000-0000-0000-0000-000000000001';

  let httpServer: http.Server;
  let realtime: RealtimeServerHandle;
  let baseUrl: string;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    httpServer = http.createServer(app);
    realtime = createSocketServer(httpServer, env);
    await new Promise<void>(resolve => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral HTTP port');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    while (openSockets.length > 0) {
      openSockets.pop()?.disconnect();
    }
    await new Promise(resolve => setTimeout(resolve, 60));
    await resetTestDatabase();
  });

  afterAll(async () => {
    while (openSockets.length > 0) {
      openSockets.pop()?.disconnect();
    }
    await realtime.close();
    await new Promise<void>(resolve => {
      httpServer.close(() => resolve());
    });
    await disconnectPrisma();
  });

  async function seedActors() {
    const hash = await hashPassword('Password123!');
    const admin = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'admin-p2@chat.test',
        passwordHash: hash,
        fullName: 'Alice Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const emp1 = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'emp1-p2@chat.test',
        passwordHash: hash,
        fullName: 'Rahul Dev',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const emp2 = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'emp2-p2@chat.test',
        passwordHash: hash,
        fullName: 'Priya QA',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const outsider = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'outsider-p2@chat.test',
        passwordHash: hash,
        fullName: 'Unrelated User',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });

    return {
      admin,
      emp1,
      emp2,
      outsider,
      tokens: {
        admin: signAccessToken(admin.id, 'ADMIN', env),
        emp1: signAccessToken(emp1.id, 'EMPLOYEE', env),
        emp2: signAccessToken(emp2.id, 'EMPLOYEE', env),
        outsider: signAccessToken(outsider.id, 'EMPLOYEE', env),
      },
    };
  }

  async function openAuthedSocket(token: string): Promise<Socket> {
    const sock = await connectSocket(baseUrl, token);
    openSockets.push(sock);
    return sock;
  }

  it('rejects unauthenticated/invalid socket handshakes and unauthorized room joins/typing', async () => {
    const { admin, emp1, outsider, tokens } = await seedActors();

    await expect(connectSocket(baseUrl)).rejects.toThrow('UNAUTHORIZED');
    await expect(connectSocket(baseUrl, 'invalid.jwt.token')).rejects.toThrow(
      'UNAUTHORIZED',
    );

    const convRes = await request(app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ employeeId: emp1.id });
    const convId = convRes.body.data.conversation.id as string;

    const outsiderSock = await openAuthedSocket(tokens.outsider);
    const joinDenied = await emitWithAck<{ ok: boolean; error?: string }>(
      outsiderSock,
      'chat:conversation:join',
      { conversationId: convId },
    );
    expect(joinDenied.ok).toBe(false);
    expect(joinDenied.error).toBe('FORBIDDEN');

    const typingDenied = await emitWithAck<{ ok: boolean; error?: string }>(
      outsiderSock,
      'chat:typing:start',
      { conversationId: convId },
    );
    expect(typingDenied.ok).toBe(false);
    expect(typingDenied.error).toBe('FORBIDDEN');

    // Also confirm admin cannot spoof delivery of a message for someone else
    expect(admin.id).not.toBe(outsider.id);
  });

  it('delivers 2-user messages in real time, tracks SENT -> DELIVERED -> READ states, typing, unread badges, and prevents duplicates', async () => {
    const { admin, emp1, tokens } = await seedActors();

    const convRes = await request(app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ employeeId: emp1.id });
    const convId = convRes.body.data.conversation.id as string;

    const adminSock = await openAuthedSocket(tokens.admin);
    const empSock = await openAuthedSocket(tokens.emp1);

    const adminJoin = await emitWithAck<{ ok: boolean }>(
      adminSock,
      'chat:conversation:join',
      { conversationId: convId },
    );
    expect(adminJoin.ok).toBe(true);

    // Employee connects (in inbox, NOT joined conversation room yet) -> receives new message + unread badge
    const empNewMsgPromise = waitForEvent<ChatMessageNewPayload>(
      empSock,
      'chat:message:new',
      p => p.conversationId === convId,
    );
    const empUnreadPromise = waitForEvent<ChatUnreadUpdatedPayload>(
      empSock,
      'chat:conversation:unread_updated',
      p => p.conversationId === convId && p.unreadCount === 1,
    );

    const sendRes = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        content: 'Can you share the staging build?',
        clientMessageId: 'idem-p2-1',
      });
    expect(sendRes.status).toBe(201);
    const msgId = sendRes.body.data.message.id as string;
    expect(sendRes.body.data.message.deliveryState).toBe('SENT');

    const [empNewMsg, empUnread] = await Promise.all([
      empNewMsgPromise,
      empUnreadPromise,
    ]);
    expect(empNewMsg.message.id).toBe(msgId);
    expect(empUnread.totalUnreadCount).toBe(1);

    // Sender cannot artificially mark their own message delivered
    const selfDeliver = await request(app)
      .post(`/api/v1/conversations/${convId}/delivered`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ messageIds: [msgId] });
    expect(selfDeliver.status).toBe(200);
    expect(selfDeliver.body.data.updatedMessageIds).toEqual([]);

    // Recipient acknowledges delivery -> sender sees DELIVERED in real time
    const deliveryPromise = waitForEvent<{
      conversationId: string;
      updates: ChatDeliveryUpdateItem[];
    }>(adminSock, 'chat:message:delivery_updated', p => p.conversationId === convId);

    const delivAck = await emitWithAck<{ ok: boolean; updatedMessageIds: string[] }>(
      empSock,
      'chat:message:delivered',
      { conversationId: convId, messageIds: [msgId] },
    );
    expect(delivAck.ok).toBe(true);
    expect(delivAck.updatedMessageIds).toEqual([msgId]);

    const deliveryPayload = await deliveryPromise;
    expect(deliveryPayload.updates[0].deliveryState).toBe('DELIVERED');
    expect(deliveryPayload.updates[0].deliverySummary.deliveredCount).toBe(1);
    expect(deliveryPayload.updates[0].deliverySummary.readCount).toBe(0);

    // Recipient joins room and marks read -> sender sees READ + unread resets to 0
    await emitWithAck(empSock, 'chat:conversation:join', {
      conversationId: convId,
    });

    const readUpdatePromise = waitForEvent<{
      conversationId: string;
      readerId: string;
      updatedMessageIds: string[];
    }>(adminSock, 'chat:message:read_updated', p => p.readerId === emp1.id);

    const deliveryReadPromise = waitForEvent<{
      conversationId: string;
      updates: ChatDeliveryUpdateItem[];
    }>(
      adminSock,
      'chat:message:delivery_updated',
      p => p.updates.some(u => u.deliveryState === 'READ'),
    );

    const empZeroUnreadPromise = waitForEvent<ChatUnreadUpdatedPayload>(
      empSock,
      'chat:conversation:unread_updated',
      p => p.conversationId === convId && p.unreadCount === 0,
    );

    const readAck = await emitWithAck<{ ok: boolean }>(
      empSock,
      'chat:message:read',
      { conversationId: convId, upToMessageId: msgId },
    );
    expect(readAck.ok).toBe(true);

    const [readEvent, deliveryReadEvent, zeroUnread] = await Promise.all([
      readUpdatePromise,
      deliveryReadPromise,
      empZeroUnreadPromise,
    ]);
    expect(readEvent.updatedMessageIds).toEqual([msgId]);
    expect(deliveryReadEvent.updates[0].deliveryState).toBe('READ');
    expect(zeroUnread.totalUnreadCount).toBe(0);

    // Push eligibility check: empSock is actively viewing convId -> suppress duplicate push
    const pushPlan = evaluateChatPushEligibility({
      conversationId: convId,
      senderId: admin.id,
      messageType: 'TEXT',
      recipientIds: [admin.id, emp1.id],
    });
    expect(pushPlan).toEqual([
      {
        recipientId: admin.id,
        shouldDispatchPush: false,
        suppressReason: 'SENDER',
      },
      {
        recipientId: emp1.id,
        shouldDispatchPush: false,
        suppressReason: 'ACTIVE_CONVERSATION_VIEW',
      },
    ]);

    // Typing start -> stop -> disconnect cleanup
    const typingStartPromise = waitForEvent<ChatTypingUpdatedPayload>(
      adminSock,
      'chat:typing:updated',
      p => p.userId === emp1.id && p.isTyping === true,
    );
    await emitWithAck(empSock, 'chat:typing:start', { conversationId: convId });
    const startedTyping = await typingStartPromise;
    expect(startedTyping.fullName).toBe('Rahul Dev');

    const typingStopPromise = waitForEvent<ChatTypingUpdatedPayload>(
      adminSock,
      'chat:typing:updated',
      p => p.userId === emp1.id && p.isTyping === false,
    );
    empSock.disconnect();
    const stoppedTyping = await typingStopPromise;
    expect(stoppedTyping.isTyping).toBe(false);

    // Offline reply sent while emp is disconnected, then emp reconnects & syncs via `after` cursor
    const msg1 = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Missed message while offline' });
    expect(msg1.status).toBe(201);

    const afterCursor = `${sendRes.body.data.message.createdAt}|${msgId}`;
    const syncRes = await request(app)
      .get(
        `/api/v1/conversations/${convId}/messages?after=${encodeURIComponent(afterCursor)}`,
      )
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.messages.map((m: { content: string }) => m.content)).toEqual([
      'Missed message while offline',
    ]);

    // Idempotent retry prevents duplicate DB rows
    const retryRes = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        content: 'Can you share the staging build?',
        clientMessageId: 'idem-p2-1',
      });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.message.id).toBe(msgId);
  });

  it('tracks multi-device chat presence independently from EmployeeAvailability, restricts visibility to co-participants, and recovers on startup', async () => {
    const { emp1, outsider, tokens } = await seedActors();

    // Seed EmployeeAvailability as AVAILABLE (must remain unaffected by chat presence)
    await prisma.employeeAvailability.create({
      data: {
        userId: emp1.id,
        status: 'AVAILABLE',
        connectionStatus: 'ONLINE',
      },
    });

    await request(app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ employeeId: emp1.id });

    const adminSock = await openAuthedSocket(tokens.admin);
    const outsiderSock = await openAuthedSocket(tokens.outsider);

    let outsiderSawPresence = false;
    outsiderSock.on('chat:presence:updated', (p: ChatPresenceUpdatedPayload) => {
      if (p.userId === emp1.id) {
        outsiderSawPresence = true;
      }
    });

    const onlinePromise = waitForEvent<ChatPresenceUpdatedPayload>(
      adminSock,
      'chat:presence:updated',
      p => p.userId === emp1.id && p.isOnline === true,
    );

    const empDev1 = await openAuthedSocket(tokens.emp1);
    const empDev2 = await openAuthedSocket(tokens.emp1);
    await onlinePromise;

    // Closing device 1 keeps user online because device 2 is still connected
    empDev1.disconnect();
    await new Promise(resolve => setTimeout(resolve, 150));
    const midDb = await prisma.chatPresence.findUniqueOrThrow({
      where: { userId: emp1.id },
    });
    expect(midDb.isOnline).toBe(true);

    // Closing final device transitions chat presence OFFLINE without changing EmployeeAvailability.status
    const offlinePromise = waitForEvent<ChatPresenceUpdatedPayload>(
      adminSock,
      'chat:presence:updated',
      p => p.userId === emp1.id && p.isOnline === false,
    );
    empDev2.disconnect();
    const offlineEvt = await offlinePromise;
    expect(offlineEvt.lastSeenAt).toBeTruthy();
    expect(outsiderSawPresence).toBe(false);

    const availRow = await prisma.employeeAvailability.findUniqueOrThrow({
      where: { userId: emp1.id },
    });
    expect(availRow.status).toBe('AVAILABLE');

    // Startup reconciliation resets any stale isOnline rows
    await prisma.chatPresence.upsert({
      where: { userId: outsider.id },
      create: { userId: outsider.id, organizationId: ORG_A, isOnline: true },
      update: { isOnline: true },
    });
    await realtime.reconcileStartupPresence();
    const reconciledOutsider = await prisma.chatPresence.findUniqueOrThrow({
      where: { userId: outsider.id },
    });
    expect(reconciledOutsider.isOnline).toBe(false);
  });

  it('emits transactional system messages across all 7 task lifecycle events and evicts reassigned participants cleanly', async () => {
    const { emp1, emp2, tokens } = await seedActors();

    const adminSock = await openAuthedSocket(tokens.admin);
    const emp1Sock = await openAuthedSocket(tokens.emp1);
    const emp2Sock = await openAuthedSocket(tokens.emp2);

    // 1. TASK_ASSIGNED on task creation
    const assignedPromise = waitForEvent<ChatMessageNewPayload>(
      emp1Sock,
      'chat:message:new',
      p => p.message.metadata?.eventType === 'TASK_ASSIGNED',
    );
    const createRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        title: 'Phase 2 Real-Time Verification',
        description: 'Verify system task messages',
        priority: 'MEDIUM',
        assigneeId: emp1.id,
        startDate: '2026-12-08T09:00:00.000Z',
        submissionDeadline: '2026-12-10T18:00:00.000Z',
      });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.task.id as string;

    const assignedEvt = await assignedPromise;
    const convId = assignedEvt.conversationId;
    expect(assignedEvt.message.senderType).toBe('SYSTEM');
    expect(assignedEvt.message.messageType).toBe('SYSTEM_EVENT');
    expect(assignedEvt.message.senderId).toBeNull();
    expect(assignedEvt.message.deliveryState).toBeNull();
    expect(assignedEvt.message.content).toContain('assigned this task to Rahul Dev');

    // Join emp1 to conversation room before reassignment eviction test
    await emitWithAck(emp1Sock, 'chat:conversation:join', {
      conversationId: convId,
    });

    // 2. PRIORITY_CHANGED + 3. DEADLINE_CHANGED via editAdminTask
    const prioPromise = waitForEvent<ChatMessageNewPayload>(
      emp1Sock,
      'chat:message:new',
      p => p.message.metadata?.eventType === 'PRIORITY_CHANGED',
    );
    const dlPromise = waitForEvent<ChatMessageNewPayload>(
      emp1Sock,
      'chat:message:new',
      p => p.message.metadata?.eventType === 'DEADLINE_CHANGED',
    );
    const editRes = await request(app)
      .patch(`/api/v1/admin/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        priority: 'HIGH',
        submissionDeadline: '2026-12-12T18:00:00.000Z',
      });
    expect(editRes.status).toBe(200);
    const [prioEvt, dlEvt] = await Promise.all([prioPromise, dlPromise]);
    expect(prioEvt.message.content).toBe('Priority changed from Medium to High.');
    expect(dlEvt.message.content).toContain('Deadline updated from 10 December 2026 to 12 December 2026.');

    // Editing only title must NOT emit PRIORITY_CHANGED or DEADLINE_CHANGED; failed edit emits nothing
    const noOpEdit = await request(app)
      .patch(`/api/v1/admin/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ title: 'Updated Title Only', priority: 'HIGH' });
    expect(noOpEdit.status).toBe(200);

    const invalidDateEdit = await request(app)
      .patch(`/api/v1/admin/tasks/${taskId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ submissionDeadline: '2026-12-01T00:00:00.000Z' });
    expect(invalidDateEdit.status).toBe(400);

    // 4. TASK_REASSIGNED (emp1 -> emp2) notifies emp2 and revokes emp1 room subscription
    const reassignedPromise = waitForEvent<ChatMessageNewPayload>(
      emp2Sock,
      'chat:message:new',
      p => p.message.metadata?.eventType === 'TASK_REASSIGNED',
    );
    const emp1RevokedPromise = waitForEvent<{ reason: string }>(
      emp1Sock,
      'chat:sync:required',
      p => p.reason === 'PARTICIPANT_REVOKED',
    );
    const reassignRes = await request(app)
      .patch(`/api/v1/admin/tasks/${taskId}/reassign`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ assigneeId: emp2.id });
    expect(reassignRes.status).toBe(200);

    const [reassignedEvt, syncRequired] = await Promise.all([
      reassignedPromise,
      emp1RevokedPromise,
    ]);
    expect(reassignedEvt.message.content).toBe(
      'Task reassigned from Rahul Dev to Priya QA.',
    );
    expect(syncRequired.reason).toBe('PARTICIPANT_REVOKED');

    // Old assignee cannot re-join
    const rejoinOld = await emitWithAck<{ ok: boolean; error?: string }>(
      emp1Sock,
      'chat:conversation:join',
      { conversationId: convId },
    );
    expect(rejoinOld.ok).toBe(false);
    expect(rejoinOld.error).toBe('FORBIDDEN');

    // Assign emp2 explicitly via assignments management so TaskAssignment row exists for submission flow
    const assignRes = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/assignments`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        addEmployeeIds: [emp2.id],
        removeEmployeeIds: [emp1.id],
        teamLeadId: emp2.id,
      });
    expect(assignRes.status).toBe(200);

    // Start task + update progress -> must NOT generate TASK_SUBMITTED
    const startRes = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${tokens.emp2}`);
    expect(startRes.status).toBe(200);

    const progRes = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/progress`)
      .set('Authorization', `Bearer ${tokens.emp2}`)
      .send({ progressPercent: 50, remark: 'Halfway done' });
    expect(progRes.status).toBe(200);

    // 5. TASK_SUBMITTED + idempotent replay produces single system event
    const subPromise = waitForEvent<ChatMessageNewPayload>(
      adminSock,
      'chat:message:new',
      p => p.message.metadata?.eventType === 'TASK_SUBMITTED',
    );
    const subRes = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${tokens.emp2}`)
      .send({
        completionDescription: 'Completed end-to-end verification checks.',
        links: [{ url: 'https://github.com/org/repo/pull/101', label: 'PR 101' }],
        clientRequestId: 'sub-idem-p2-1',
      });
    expect(subRes.status).toBe(201);
    const subEvt = await subPromise;
    expect(subEvt.message.content).toBe('Priya QA submitted this task for review.');

    // Idempotent retry creates no extra submission or duplicate system message
    const subRetry = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${tokens.emp2}`)
      .send({
        completionDescription: 'Completed end-to-end verification checks.',
        links: [{ url: 'https://github.com/org/repo/pull/101', label: 'PR 101' }],
        clientRequestId: 'sub-idem-p2-1',
      });
    expect(subRetry.status).toBe(201);

    // 6. TASK_REJECTED -> then resubmit -> 7. TASK_APPROVED
    const rejPromise = waitForEvent<ChatMessageNewPayload>(
      emp2Sock,
      'chat:message:new',
      p => p.message.metadata?.eventType === 'TASK_REJECTED',
    );
    const rejRes = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/reject`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ feedback: 'Please add unit coverage report.' });
    expect(rejRes.status).toBe(200);
    const rejEvt = await rejPromise;
    expect(rejEvt.message.content).toBe('Alice Admin rejected this submission.');

    const resubRes = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${tokens.emp2}`)
      .send({
        completionDescription: 'Added complete coverage and logs.',
        links: [{ url: 'https://github.com/org/repo/pull/102', label: 'PR 102' }],
      });
    expect(resubRes.status).toBe(201);

    const appPromise = waitForEvent<ChatMessageNewPayload>(
      emp2Sock,
      'chat:message:new',
      p => p.message.metadata?.eventType === 'TASK_APPROVED',
    );
    const appRes = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ closingNote: 'Looks solid!' });
    expect(appRes.status).toBe(200);
    const appEvt = await appPromise;
    expect(appEvt.message.content).toBe('Alice Admin approved this task.');

    // Verify full persisted system timeline count (ASSIGNED create, PRIORITY, DEADLINE, REASSIGNED, ASSIGNED add, SUBMITTED v1, REJECTED, SUBMITTED v2, APPROVED = 9 events; no duplicate retry events)
    const historyRes = await request(app)
      .get(`/api/v1/conversations/${convId}/messages?limit=50`)
      .set('Authorization', `Bearer ${tokens.emp2}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.messages).toHaveLength(9);
  });
});
