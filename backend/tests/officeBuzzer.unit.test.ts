import request from 'supertest';
import { NotificationOutbox, OutboxChannel } from '@prisma/client';
import { createApp } from '../src/app';
import { prisma } from '../src/database/prisma';
import { PushProvider, SendPushInput } from '../src/modules/notifications/fcm.provider';
import { signAccessToken } from '../src/utils/jwt';
import { processOutboxRecord } from '../src/worker/outboxWorker';
import { getTestEnv } from './helpers/testDb';

describe('Office Buzzer Service, RBAC, Rate Limiting & Worker (Mocked Prisma Unit Suite)', () => {
  const env = getTestEnv();
  const app = createApp({ env });

  const adminId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const aliceId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const bobId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const buzzerId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

  const adminToken = signAccessToken(adminId, 'ADMIN', env);
  const aliceToken = signAccessToken(aliceId, 'EMPLOYEE', env);
  const bobToken = signAccessToken(bobId, 'EMPLOYEE', env);

  const now = new Date();
  const futureExpiry = new Date(now.getTime() + 120_000);

  const usersById: Record<string, { id: string; fullName: string; role: 'ADMIN' | 'EMPLOYEE'; isActive: boolean; mustChangePassword: boolean; jobTitle: string }> = {
    [adminId]: {
      id: adminId,
      fullName: 'Manager One',
      role: 'ADMIN',
      isActive: true,
      mustChangePassword: false,
      jobTitle: 'Operations Lead',
    },
    [aliceId]: {
      id: aliceId,
      fullName: 'Alice Employee',
      role: 'EMPLOYEE',
      isActive: true,
      mustChangePassword: false,
      jobTitle: 'Engineer',
    },
    [bobId]: {
      id: bobId,
      fullName: 'Bob Employee',
      role: 'EMPLOYEE',
      isActive: true,
      mustChangePassword: false,
      jobTitle: 'Designer',
    },
  };

  function makeBuzzerRecord(overrides: Partial<{
    status: 'PENDING' | 'ACKNOWLEDGED' | 'EXPIRED' | 'CANCELLED' | 'FAILED';
    expiresAt: Date;
    acknowledgedAt: Date | null;
    cancelledAt: Date | null;
    pushSentAt: Date | null;
    failureReason: string | null;
    recipientId: string;
  }> = {}) {
    const recId = overrides.recipientId ?? aliceId;
    return {
      id: buzzerId,
      senderId: adminId,
      recipientId: recId,
      message: 'Please come to my cabin',
      status: overrides.status ?? 'PENDING',
      clientRequestId: null,
      pushSentAt: overrides.pushSentAt ?? null,
      failureReason: overrides.failureReason ?? null,
      createdAt: now,
      expiresAt: overrides.expiresAt ?? futureExpiry,
      acknowledgedAt: overrides.acknowledgedAt ?? null,
      cancelledAt: overrides.cancelledAt ?? null,
      sender: { id: adminId, fullName: 'Manager One', jobTitle: 'Operations Lead' },
      recipient: { id: recId, fullName: usersById[recId].fullName, jobTitle: usersById[recId].jobTitle, isActive: true },
      outboxEvents: [{ status: 'PENDING', sentAt: null, lastError: null }],
    };
  }

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(prisma.user, 'findUnique').mockImplementation((async (args: { where?: { id?: string } }) => {
      const id = args?.where?.id;
      if (!id || !usersById[id]) return null;
      return { ...usersById[id], notificationPref: { pushEnabled: true, buzzerEnabled: true } };
    }) as never);
    jest.spyOn(prisma.buzzerCall, 'updateMany').mockResolvedValue({ count: 0 } as never);
  });

  it('1. Authorized ADMIN can create buzzer inside DB transaction + activity + FCM outbox', async () => {
    jest.spyOn(prisma.buzzerCall, 'count').mockResolvedValue(0 as never);
    const txBuzzerCreate = jest.fn().mockResolvedValue(makeBuzzerRecord());
    const txActivityCreate = jest.fn().mockResolvedValue({ id: 'act-1' });
    const txOutboxCreate = jest.fn().mockResolvedValue({ id: 'out-1' });
    const txBuzzerFind = jest.fn().mockResolvedValue(makeBuzzerRecord());

    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        buzzerCall: { create: txBuzzerCreate, findUniqueOrThrow: txBuzzerFind },
        taskActivity: { create: txActivityCreate },
        notificationOutbox: { create: txOutboxCreate },
      })) as never);

    const res = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientId: aliceId, message: 'Please come to my cabin' });

    expect(res.status).toBe(201);
    expect(res.body.data.buzzerCall.status).toBe('PENDING');
    expect(txActivityCreate).toHaveBeenCalledTimes(1);
    expect(txOutboxCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'BUZZER_CALL',
          channel: 'FCM',
          payload: expect.objectContaining({
            title: 'Boss is calling you',
            channelId: 'office_buzzer_v2',
          }),
        }),
      }),
    );
  });

  it('2. Unauthorized employee cannot create buzzer call', async () => {
    const res = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ recipientId: bobId, message: 'Illegal call' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('3. Employee can acknowledge own buzzer safely; another employee gets 403; duplicate ack gets 409', async () => {
    // Another employee (Bob) tries to acknowledge Alice's call -> 403
    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        buzzerCall: { findUnique: jest.fn().mockResolvedValue(makeBuzzerRecord({ recipientId: aliceId })) },
      })) as never);

    const bobAck = await request(app)
      .post(`/api/v1/buzzer-calls/${buzzerId}/acknowledge`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobAck.status).toBe(403);

    // Alice acknowledges own call -> 200
    const ackedAt = new Date();
    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        buzzerCall: {
          findUnique: jest.fn().mockResolvedValue(makeBuzzerRecord({ recipientId: aliceId, status: 'PENDING' })),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(
            makeBuzzerRecord({ recipientId: aliceId, status: 'ACKNOWLEDGED', acknowledgedAt: ackedAt }),
          ),
        },
        taskActivity: { create: jest.fn().mockResolvedValue({ id: 'act-ack' }) },
      })) as never);

    const aliceAck = await request(app)
      .post(`/api/v1/buzzer-calls/${buzzerId}/acknowledge`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(aliceAck.status).toBe(200);
    expect(aliceAck.body.data.buzzerCall.status).toBe('ACKNOWLEDGED');

    // Duplicate acknowledgement -> 409 INVALID_STATE_TRANSITION
    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        buzzerCall: {
          findUnique: jest.fn().mockResolvedValue(
            makeBuzzerRecord({ recipientId: aliceId, status: 'ACKNOWLEDGED', acknowledgedAt: ackedAt }),
          ),
        },
      })) as never);

    const dupAck = await request(app)
      .post(`/api/v1/buzzer-calls/${buzzerId}/acknowledge`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(dupAck.status).toBe(409);
    expect(dupAck.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('4. Expired and cancelled buzzers cannot be acknowledged', async () => {
    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        buzzerCall: {
          findUnique: jest.fn().mockResolvedValue(
            makeBuzzerRecord({ status: 'PENDING', expiresAt: new Date(Date.now() - 5000) }),
          ),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      })) as never);

    const expAck = await request(app)
      .post(`/api/v1/buzzer-calls/${buzzerId}/acknowledge`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(expAck.status).toBe(409);

    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        buzzerCall: {
          findUnique: jest.fn().mockResolvedValue(makeBuzzerRecord({ status: 'CANCELLED' })),
        },
      })) as never);

    const cancelAck = await request(app)
      .post(`/api/v1/buzzer-calls/${buzzerId}/acknowledge`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(cancelAck.status).toBe(409);
  });

  it('5. Consecutive buzzer calls succeed without rate-limit blocking', async () => {
    jest.spyOn(prisma.buzzerCall, 'count').mockResolvedValue(10 as never);
    jest.spyOn(prisma, '$transaction').mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        buzzerCall: { create: jest.fn().mockResolvedValue(makeBuzzerRecord()), findUniqueOrThrow: jest.fn().mockResolvedValue(makeBuzzerRecord()) },
        taskActivity: { create: jest.fn().mockResolvedValue({ id: 'act-rl' }) },
        notificationOutbox: { create: jest.fn().mockResolvedValue({ id: 'out-rl' }) },
      })) as never);

    const res = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientId: aliceId });

    expect(res.status).toBe(201);
  });

  it('6. Outbox worker sends short TTL and transitions buzzer cleanly to FAILED without corruption on exhausted push failure', async () => {
    jest.spyOn(prisma.buzzerCall, 'findUnique').mockResolvedValue({
      id: buzzerId,
      status: 'PENDING',
      expiresAt: futureExpiry,
    } as never);
    jest.spyOn(prisma.deviceToken, 'findMany').mockResolvedValue([
      { fcmToken: 'tok-1' },
    ] as never);
    const buzzerUpdateSpy = jest.spyOn(prisma.buzzerCall, 'updateMany').mockResolvedValue({ count: 1 } as never);
    jest.spyOn(prisma.notificationOutbox, 'update').mockResolvedValue({} as never);

    const sentInputs: SendPushInput[] = [];
    const failingProvider: PushProvider = {
      async sendPush(input) {
        sentInputs.push(input);
        return {
          successCount: 0,
          invalidTokens: [],
          transientErrors: ['messaging/unavailable: FCM outage'],
        };
      },
    };

    const record: NotificationOutbox = {
      id: 'outbox-1',
      idempotencyKey: 'key-1',
      userId: aliceId,
      taskId: null,
      buzzerCallId: buzzerId,
      notificationId: null,
      monthlyReportDeliveryId: null,
      conversationId: null,
      messageId: null,
      meetingId: null,
      channel: OutboxChannel.FCM,
      eventType: 'BUZZER_CALL',
      status: 'PROCESSING',
      payload: {
        title: 'Boss is calling you',
        body: 'Your manager is calling you. Open TaskFlow to respond.',
        channelId: 'office_buzzer_v2',
        sound: 'office_buzzer',
        ttlSeconds: 120,
        data: { type: 'BUZZER_CALL', buzzerId },
      },
      attempts: 4,
      maxAttempts: 5,
      nextRetryAt: now,
      lastAttemptAt: now,
      lastError: null,
      sentAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const status = await processOutboxRecord(record, { pushProvider: failingProvider });
    expect(status).toBe('DEAD_LETTER');
    expect(sentInputs[0].android?.channelId).toBe('office_buzzer_v2');
    expect(sentInputs[0].android?.ttlSeconds).toBeLessThanOrEqual(120);
    expect(buzzerUpdateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: buzzerId, status: 'PENDING' },
        data: expect.objectContaining({ status: 'FAILED' }),
      }),
    );
  });
});
