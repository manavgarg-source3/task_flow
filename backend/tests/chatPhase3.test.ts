import http from 'http';
import request from 'supertest';
import { io as createClient, Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { PushProvider, SendPushInput } from '../src/modules/notifications/fcm.provider';
import {
  createSocketServer,
  RealtimeServerHandle,
} from '../src/realtime/socketServer';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { runOutboxCycle } from '../src/worker/outboxWorker';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

function connectSocket(url: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createClient(url, {
      auth: { token },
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
      if (predicate && !predicate(payload)) return;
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
    timer.unref();
    socket.emit(eventName, payload, (res: TRes) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

describe('Chat Phase 3: Replies, Edit/Delete, Reactions, Search, Preferences, Push & Suppression', () => {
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
    delete process.env.ENABLE_TEST_RATE_LIMIT;
    while (openSockets.length > 0) {
      openSockets.pop()?.disconnect();
    }
    await new Promise(resolve => setTimeout(resolve, 60));
    await resetTestDatabase();
  });

  afterAll(async () => {
    delete process.env.ENABLE_TEST_RATE_LIMIT;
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
        email: 'admin-p3@chat.test',
        passwordHash: hash,
        fullName: 'Alice Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const emp1 = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'emp1-p3@chat.test',
        passwordHash: hash,
        fullName: 'Rahul Dev',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const emp2 = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'emp2-p3@chat.test',
        passwordHash: hash,
        fullName: 'Priya QA',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });

    return {
      admin,
      emp1,
      emp2,
      tokens: {
        admin: signAccessToken(admin.id, 'ADMIN', env),
        emp1: signAccessToken(emp1.id, 'EMPLOYEE', env),
        emp2: signAccessToken(emp2.id, 'EMPLOYEE', env),
      },
    };
  }

  async function openAuthedSocket(token: string): Promise<Socket> {
    const sock = await connectSocket(baseUrl, token);
    openSockets.push(sock);
    return sock;
  }

  it('supports replies, 15-minute edit window + history, soft-delete privacy, context jump, and real-time events', async () => {
    const { admin, emp1, emp2, tokens } = await seedActors();

    const direct1 = await request(app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ employeeId: emp1.id });
    const conv1Id = direct1.body.data.conversation.id as string;

    const direct2 = await request(app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ employeeId: emp2.id });
    const conv2Id = direct2.body.data.conversation.id as string;

    const adminSock = await openAuthedSocket(tokens.admin);
    const empSock = await openAuthedSocket(tokens.emp1);

    // Send parent message
    const parentRes = await request(app)
      .post(`/api/v1/conversations/${conv1Id}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Please deploy build 42 to staging.' });
    expect(parentRes.status).toBe(201);
    const parentId = parentRes.body.data.message.id as string;

    // Cross-conversation reply rejected
    const crossReply = await request(app)
      .post(`/api/v1/conversations/${conv2Id}/messages`)
      .set('Authorization', `Bearer ${tokens.emp2}`)
      .send({ content: 'Cross chat attempt', replyToMessageId: parentId });
    expect(crossReply.status).toBe(400);

    // Unauthorized reply in conv1 rejected
    const unauthReply = await request(app)
      .post(`/api/v1/conversations/${conv1Id}/messages`)
      .set('Authorization', `Bearer ${tokens.emp2}`)
      .send({ content: 'Unauthorized reply', replyToMessageId: parentId });
    expect(unauthReply.status).toBe(403);

    // Valid reply from emp1
    const replyRes = await request(app)
      .post(`/api/v1/conversations/${conv1Id}/messages`)
      .set('Authorization', `Bearer ${tokens.emp1}`)
      .send({ content: 'Deploying now!', replyToMessageId: parentId });
    expect(replyRes.status).toBe(201);
    const replyId = replyRes.body.data.message.id as string;
    expect(replyRes.body.data.message.replyTo).toEqual({
      id: parentId,
      senderId: admin.id,
      senderName: 'Alice Admin',
      senderType: 'USER',
      messageType: 'TEXT',
      isDeleted: false,
      previewText: 'Please deploy build 42 to staging.',
    });

    // Other user cannot edit parent message (403)
    const otherEdit = await request(app)
      .patch(`/api/v1/conversations/${conv1Id}/messages/${parentId}`)
      .set('Authorization', `Bearer ${tokens.emp1}`)
      .send({ content: 'Hijacked edit' });
    expect(otherEdit.status).toBe(403);

    // Original sender edits parent within 15 minutes -> emits chat:message:edited & saves history
    const editedEvtPromise = waitForEvent<{
      conversationId: string;
      message: { id: string; content: string; editedAt: string };
    }>(empSock, 'chat:message:edited', p => p.message.id === parentId);

    const editRes = await request(app)
      .patch(`/api/v1/conversations/${conv1Id}/messages/${parentId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Please deploy build 43 to staging.' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.message.content).toBe(
      'Please deploy build 43 to staging.',
    );
    expect(editRes.body.data.message.editedAt).toBeTruthy();

    const editedEvt = await editedEvtPromise;
    expect(editedEvt.message.content).toBe(
      'Please deploy build 43 to staging.',
    );

    const editHistory = await prisma.messageEditHistory.findMany({
      where: { messageId: parentId },
    });
    expect(editHistory).toHaveLength(1);
    expect(editHistory[0].previousContent).toBe(
      'Please deploy build 42 to staging.',
    );

    // Reply context reflects updated parent content
    const aroundRes = await request(app)
      .get(
        `/api/v1/conversations/${conv1Id}/messages?aroundMessageId=${replyId}&limit=10`,
      )
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(aroundRes.status).toBe(200);
    const loadedReply = aroundRes.body.data.messages.find(
      (m: { id: string }) => m.id === replyId,
    );
    expect(loadedReply.replyTo.previewText).toBe(
      'Please deploy build 43 to staging.',
    );

    // Edit past 15-minute window is blocked server-side (409 EDIT_WINDOW_EXPIRED)
    const sixteenMinsAgo = new Date(Date.now() - 16 * 60 * 1000);
    await prisma.message.update({
      where: { id: parentId },
      data: { createdAt: sixteenMinsAgo },
    });
    const expiredEdit = await request(app)
      .patch(`/api/v1/conversations/${conv1Id}/messages/${parentId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Too late to edit' });
    expect(expiredEdit.status).toBe(409);
    expect(expiredEdit.body.error.code).toBe('EDIT_WINDOW_EXPIRED');

    // Other user cannot delete message (403)
    const otherDel = await request(app)
      .delete(`/api/v1/conversations/${conv1Id}/messages/${parentId}`)
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(otherDel.status).toBe(403);

    // Sender soft-deletes parent message -> broadcasts chat:message:deleted & scrubs visible text
    const deletedEvtPromise = waitForEvent<{
      conversationId: string;
      messageId: string;
    }>(empSock, 'chat:message:deleted', p => p.messageId === parentId);

    const delRes = await request(app)
      .delete(`/api/v1/conversations/${conv1Id}/messages/${parentId}`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.message.isDeleted).toBe(true);
    expect(delRes.body.data.message.content).toBe('This message was deleted');
    await deletedEvtPromise;

    // Deleted message cannot be edited
    const editDeleted = await request(app)
      .patch(`/api/v1/conversations/${conv1Id}/messages/${parentId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Try editing deleted' });
    expect(editDeleted.status).toBe(409);

    // Reply referencing deleted parent stays valid with deleted placeholder (zero leak)
    const msgsAfterDelete = await request(app)
      .get(`/api/v1/conversations/${conv1Id}/messages`)
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(msgsAfterDelete.status).toBe(200);
    const parentAfter = msgsAfterDelete.body.data.messages.find(
      (m: { id: string }) => m.id === parentId,
    );
    const replyAfter = msgsAfterDelete.body.data.messages.find(
      (m: { id: string }) => m.id === replyId,
    );
    expect(parentAfter.content).toBe('This message was deleted');
    expect(parentAfter.isDeleted).toBe(true);
    expect(replyAfter.replyTo.isDeleted).toBe(true);
    expect(replyAfter.replyTo.previewText).toBe('This message was deleted');

    // System message cannot be edited or deleted (create a task for TASK_ASSIGNED system msg)
    const taskRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        title: 'System Event Policy Task',
        description: 'Testing immutable system events',
        priority: 'MEDIUM',
        assigneeId: emp1.id,
        startDate: '2026-12-09T09:00:00.000Z',
        submissionDeadline: '2026-12-12T18:00:00.000Z',
      });
    const taskConvRes = await request(app)
      .get(`/api/v1/tasks/${taskRes.body.data.task.id}/conversation`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    const taskConvId = taskConvRes.body.data.conversation.id as string;
    const taskMsgsRes = await request(app)
      .get(`/api/v1/conversations/${taskConvId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    const sysMsgId = taskMsgsRes.body.data.messages[0].id as string;

    expect(
      (
        await request(app)
          .patch(`/api/v1/conversations/${taskConvId}/messages/${sysMsgId}`)
          .set('Authorization', `Bearer ${tokens.admin}`)
          .send({ content: 'Modify system' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/v1/conversations/${taskConvId}/messages/${sysMsgId}`)
          .set('Authorization', `Bearer ${tokens.admin}`)
      ).status,
    ).toBe(403);

    adminSock.disconnect();
    empSock.disconnect();
  });

  it('manages emoji reactions with validation, deduplication, real-time sync, and deletion/system guards', async () => {
    const { emp1, tokens } = await seedActors();
    const directRes = await request(app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ employeeId: emp1.id });
    const convId = directRes.body.data.conversation.id as string;

    const adminSock = await openAuthedSocket(tokens.admin);
    const msgRes = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Ship it!' });
    const msgId = msgRes.body.data.message.id as string;

    // Unsupported emoji rejected
    const badEmoji = await request(app)
      .post(`/api/v1/conversations/${convId}/messages/${msgId}/reactions`)
      .set('Authorization', `Bearer ${tokens.emp1}`)
      .send({ emoji: 'INVALID' });
    expect(badEmoji.status).toBe(400);

    // Non-participant rejected
    const outsiderReact = await request(app)
      .post(`/api/v1/conversations/${convId}/messages/${msgId}/reactions`)
      .set('Authorization', `Bearer ${tokens.emp2}`)
      .send({ emoji: '👍' });
    expect(outsiderReact.status).toBe(403);

    // Valid reaction + duplicate prevention + broadcast
    const reactEvtPromise = waitForEvent<{
      conversationId: string;
      messageId: string;
      reactions: Array<{ emoji: string; count: number }>;
    }>(adminSock, 'chat:message:reaction_updated', p => p.messageId === msgId);

    const r1 = await request(app)
      .post(`/api/v1/conversations/${convId}/messages/${msgId}/reactions`)
      .set('Authorization', `Bearer ${tokens.emp1}`)
      .send({ emoji: '👍' });
    expect(r1.status).toBe(200);
    expect(r1.body.data.reactions).toEqual([
      {
        emoji: '👍',
        count: 1,
        users: [{ id: emp1.id, fullName: 'Rahul Dev' }],
      },
    ]);
    await reactEvtPromise;

    // Duplicate same emoji from same user does not duplicate
    const rDup = await request(app)
      .post(`/api/v1/conversations/${convId}/messages/${msgId}/reactions`)
      .set('Authorization', `Bearer ${tokens.emp1}`)
      .send({ emoji: '👍' });
    expect(rDup.body.data.reactions[0].count).toBe(1);

    // Second user reacts with same emoji
    const r2 = await request(app)
      .post(`/api/v1/conversations/${convId}/messages/${msgId}/reactions`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ emoji: '👍' });
    expect(r2.body.data.reactions[0].count).toBe(2);

    // Remove reaction
    const rDel = await request(app)
      .delete(
        `/api/v1/conversations/${convId}/messages/${msgId}/reactions?emoji=${encodeURIComponent('👍')}`,
      )
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(rDel.status).toBe(200);
    expect(rDel.body.data.reactions[0].count).toBe(1);

    // Soft-deleted message rejects new reactions
    await request(app)
      .delete(`/api/v1/conversations/${convId}/messages/${msgId}`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    const reactDeleted = await request(app)
      .post(`/api/v1/conversations/${convId}/messages/${msgId}/reactions`)
      .set('Authorization', `Bearer ${tokens.emp1}`)
      .send({ emoji: '❤️' });
    expect(reactDeleted.status).toBe(409);
  });

  it('enforces authorized conversation message search, deleted exclusion, pagination, and search rate limits', async () => {
    const { emp1, emp2, tokens } = await seedActors();
    const conv1 = (
      await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({ employeeId: emp1.id })
    ).body.data.conversation.id as string;
    const conv2 = (
      await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({ employeeId: emp2.id })
    ).body.data.conversation.id as string;

    await request(app)
      .post(`/api/v1/conversations/${conv1}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'SecretProject Alpha deployment tomorrow' });
    const toDelete = await request(app)
      .post(`/api/v1/conversations/${conv1}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'SecretProject DeletedSecret text' });
    await request(app)
      .delete(
        `/api/v1/conversations/${conv1}/messages/${toDelete.body.data.message.id}`,
      )
      .set('Authorization', `Bearer ${tokens.admin}`);

    await request(app)
      .post(`/api/v1/conversations/${conv2}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'SecretProject Beta private for emp2' });

    // emp1 search sees only conv1 match and NEVER sees deleted or conv2 matches
    const emp1Search = await request(app)
      .get('/api/v1/conversations/search?q=SecretProject')
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(emp1Search.status).toBe(200);
    expect(emp1Search.body.data.results).toHaveLength(1);
    expect(emp1Search.body.data.results[0].preview).toContain('Alpha');

    // Search for deleted term returns 0 results
    const deletedSearch = await request(app)
      .get('/api/v1/conversations/search?q=DeletedSecret')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(deletedSearch.status).toBe(200);
    expect(deletedSearch.body.data.results).toHaveLength(0);

    // Unauthorized conversationId filter rejected
    const forbiddenFilter = await request(app)
      .get(`/api/v1/conversations/search?q=SecretProject&conversationId=${conv2}`)
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(forbiddenFilter.status).toBe(403);

    // Too-short query rejected
    const shortQ = await request(app)
      .get('/api/v1/conversations/search?q=a')
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(shortQ.status).toBe(400);

    // Rate limiting works cleanly
    process.env.ENABLE_TEST_RATE_LIMIT = 'true';
    const rlApp = createApp({ env });
    let hit429 = false;
    for (let i = 0; i < 62; i += 1) {
      const res = await request(rlApp)
        .get('/api/v1/conversations/search?q=SecretProject')
        .set('Authorization', `Bearer ${tokens.emp1}`);
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });

  it('enqueues FCM chat pushes with preference, active-viewing, removed-participant, retry & invalid-token handling', async () => {
    const { admin, emp1, emp2, tokens } = await seedActors();

    // Register device tokens
    await prisma.deviceToken.createMany({
      data: [
        { userId: emp1.id, fcmToken: 'valid-emp1-token', platform: 'android' },
        { userId: emp1.id, fcmToken: 'stale-emp1-token', platform: 'ios' },
        { userId: emp2.id, fcmToken: 'valid-emp2-token', platform: 'android' },
      ],
    });

    const convId = (
      await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({ employeeId: emp1.id })
    ).body.data.conversation.id as string;

    // 1. Direct message when recipient is NOT viewing -> enqueues CHAT_DIRECT_MESSAGE outbox event
    const send1 = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Review needed!', clientMessageId: 'push-idem-1' });
    expect(send1.status).toBe(201);

    // Retry with same clientMessageId -> zero duplicate outbox rows
    await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Review needed!', clientMessageId: 'push-idem-1' });

    const outboxAfterDirect = await prisma.notificationOutbox.findMany({
      where: { messageId: send1.body.data.message.id },
    });
    expect(outboxAfterDirect).toHaveLength(1);
    expect(outboxAfterDirect[0].userId).toBe(emp1.id);
    expect(outboxAfterDirect[0].eventType).toBe('CHAT_DIRECT_MESSAGE');
    expect((outboxAfterDirect[0].payload as Record<string, unknown>).title).toBe(
      'Alice Admin',
    );

    // 2. Worker handles transient failure -> FAILED backoff -> retry SENT + invalid token pruned
    const sentInputs: SendPushInput[] = [];
    const flakyProvider: PushProvider = {
      sendPush: jest
        .fn()
        .mockResolvedValueOnce({
          successCount: 0,
          invalidTokens: [],
          transientErrors: ['messaging/unavailable: temporary outage'],
        })
        .mockImplementationOnce(async input => {
          sentInputs.push(input);
          return {
            successCount: 1,
            invalidTokens: ['stale-emp1-token'],
            transientErrors: [],
          };
        }),
    };

    await runOutboxCycle({ pushProvider: flakyProvider });
    const afterFirstTry = await prisma.notificationOutbox.findUniqueOrThrow({
      where: { id: outboxAfterDirect[0].id },
    });
    expect(afterFirstTry.status).toBe('FAILED');

    // Force immediate retry readiness and process again
    await prisma.notificationOutbox.update({
      where: { id: afterFirstTry.id },
      data: { nextRetryAt: new Date(Date.now() - 1000) },
    });
    await runOutboxCycle({ pushProvider: flakyProvider });

    const afterRetry = await prisma.notificationOutbox.findUniqueOrThrow({
      where: { id: afterFirstTry.id },
    });
    expect(afterRetry.status).toBe('SENT');
    expect(sentInputs[0].android?.channelId).toBe('chat_messages');
    const remainingTokens = await prisma.deviceToken.findMany({
      where: { userId: emp1.id },
    });
    expect(remainingTokens.map(t => t.fcmToken)).toEqual(['valid-emp1-token']);

    // 3. Preference independence: disable chatDirectPushEnabled while keeping deadlineReminders & chatTaskPushEnabled ON
    const prefUpdate = await request(app)
      .patch('/api/v1/settings/notifications')
      .set('Authorization', `Bearer ${tokens.emp1}`)
      .send({ chatDirectPushEnabled: false });
    expect(prefUpdate.status).toBe(200);
    expect(prefUpdate.body.data.preferences.deadlineReminders).toBe(true);
    expect(prefUpdate.body.data.preferences.chatTaskPushEnabled).toBe(true);

    const directDisabledSend = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Muted direct notification test' });
    const mutedOutbox = await prisma.notificationOutbox.findMany({
      where: { messageId: directDisabledSend.body.data.message.id },
    });
    expect(mutedOutbox).toHaveLength(0);

    // 4. Task discussion active viewing suppression + removed participant suppression
    const taskRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        title: 'Push Suppression Task',
        description: 'Verify chat push suppression',
        priority: 'MEDIUM',
        assigneeIds: [emp1.id, emp2.id],
        teamLeadId: emp1.id,
        startDate: '2026-12-09T09:00:00.000Z',
        submissionDeadline: '2026-12-12T18:00:00.000Z',
      });
    const taskId = taskRes.body.data.task.id as string;
    const taskConvId = (
      await request(app)
        .get(`/api/v1/tasks/${taskId}/conversation`)
        .set('Authorization', `Bearer ${tokens.admin}`)
    ).body.data.conversation.id as string;

    // emp1 connects and actively views taskConvId; emp2 is NOT viewing
    const emp1Sock = await openAuthedSocket(tokens.emp1);
    const joinAck = await emitWithAck<{ ok: boolean }>(
      emp1Sock,
      'chat:conversation:join',
      { conversationId: taskConvId },
    );
    expect(joinAck.ok).toBe(true);

    const taskMsg = await request(app)
      .post(`/api/v1/conversations/${taskConvId}/messages`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ content: 'Please review task requirements' });
    const taskOutbox = await prisma.notificationOutbox.findMany({
      where: { messageId: taskMsg.body.data.message.id },
    });
    // emp1 suppressed (actively viewing); only emp2 gets queued
    expect(taskOutbox.map(o => o.userId)).toEqual([emp2.id]);
    expect(taskOutbox[0].eventType).toBe('CHAT_TASK_MESSAGE');

    // Remove emp2 before outboxWorker runs -> worker suppresses push for removed participant
    await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/assignments`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ removeEmployeeIds: [emp2.id] });

    const spyPush: PushProvider = {
      sendPush: jest.fn(async () => ({
        successCount: 1,
        invalidTokens: [],
        transientErrors: [],
      })),
    };
    await runOutboxCycle({ pushProvider: spyPush });
    expect(spyPush.sendPush).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ conversationId: taskConvId }),
      }),
    );

    const emp2OutboxAfter = await prisma.notificationOutbox.findUniqueOrThrow({
      where: { id: taskOutbox[0].id },
    });
    expect(emp2OutboxAfter.status).toBe('SENT');
    expect(emp2OutboxAfter.lastError).toContain('revoked');
    expect(admin.id).not.toBe(emp2.id);
  });

  it('lists role-isolated direct chat contacts and supports unreadOnly inbox filtering', async () => {
    const { admin, emp1, emp2, tokens } = await seedActors();
    const otherOrgAdmin = await prisma.user.create({
      data: {
        email: 'other-org-admin@taskflow.local',
        passwordHash: await hashPassword('Password123!'),
        fullName: 'Other Org Admin',
        role: 'ADMIN',
        organizationId: '00000000-0000-0000-0000-000000000099',
        mustChangePassword: false,
      },
    });

    const empContactsRes = await request(app)
      .get('/api/v1/conversations/contacts')
      .set('Authorization', `Bearer ${tokens.emp1}`);
    expect(empContactsRes.status).toBe(200);
    const empContactIds = (empContactsRes.body.data.contacts as Array<{ id: string }>).map(
      c => c.id,
    );
    expect(empContactIds).toContain(admin.id);
    expect(empContactIds).not.toContain(emp2.id);
    expect(empContactIds).not.toContain(otherOrgAdmin.id);

    const adminContactsRes = await request(app)
      .get('/api/v1/conversations/contacts')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(adminContactsRes.status).toBe(200);
    const adminContactIds = (adminContactsRes.body.data.contacts as Array<{ id: string }>).map(
      c => c.id,
    );
    expect(adminContactIds).toEqual(expect.arrayContaining([emp1.id, emp2.id]));
    expect(adminContactIds).not.toContain(admin.id);

    const dm1 = (
      await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({ employeeId: emp1.id })
    ).body.data.conversation.id as string;
    const dm2 = (
      await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .send({ employeeId: emp2.id })
    ).body.data.conversation.id as string;

    await request(app)
      .post(`/api/v1/conversations/${dm1}/messages`)
      .set('Authorization', `Bearer ${tokens.emp1}`)
      .send({ content: 'Unread from emp1' });
    await request(app)
      .post(`/api/v1/conversations/${dm2}/messages`)
      .set('Authorization', `Bearer ${tokens.emp2}`)
      .send({ content: 'Read from emp2' });
    await request(app)
      .post(`/api/v1/conversations/${dm2}/read`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({});

    const unreadInbox = await request(app)
      .get('/api/v1/conversations?unreadOnly=true')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(unreadInbox.status).toBe(200);
    const unreadIds = (unreadInbox.body.data.conversations as Array<{ id: string }>).map(
      c => c.id,
    );
    expect(unreadIds).toEqual([dm1]);
  });
});
