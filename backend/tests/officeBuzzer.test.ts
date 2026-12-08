import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { PushProvider, SendPushInput } from '../src/modules/notifications/fcm.provider';
import { hashPassword } from '../src/utils/password';
import { runOutboxCycle } from '../src/worker/outboxWorker';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Office Buzzer / Employee Calling System', () => {
  const env = getTestEnv();
  const app = createApp({ env });

  let adminToken = '';
  let adminId = '';
  let aliceToken = '';
  let aliceId = '';
  let bobToken = '';
  let bobId = '';

  beforeAll(async () => {
    await resetTestDatabase();

    const adminHash = await hashPassword('AdminPass123!');
    const admin = await prisma.user.create({
      data: {
        email: 'buzzer.admin@taskflow.test',
        fullName: 'Manager One',
        jobTitle: 'Operations Lead',
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'buzzer.admin@taskflow.test', password: 'AdminPass123!' });
    adminToken = adminLogin.body.data.accessToken;

    const empHash = await hashPassword('EmpPass123!');
    const alice = await prisma.user.create({
      data: {
        email: 'alice.buzzer@taskflow.test',
        fullName: 'Alice Employee',
        jobTitle: 'Engineer',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    aliceId = alice.id;

    const bob = await prisma.user.create({
      data: {
        email: 'bob.buzzer@taskflow.test',
        fullName: 'Bob Employee',
        jobTitle: 'Designer',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    bobId = bob.id;

    const aliceLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'alice.buzzer@taskflow.test', password: 'EmpPass123!' });
    aliceToken = aliceLogin.body.data.accessToken;

    const bobLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bob.buzzer@taskflow.test', password: 'EmpPass123!' });
    bobToken = bobLogin.body.data.accessToken;

    await request(app)
      .post('/api/v1/devices/token')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ fcmToken: 'alice-mock-fcm-token-123456', platform: 'android' });
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('1. Authorized sender (ADMIN) can create buzzer and records activity + FCM outbox transactionally', async () => {
    const res = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        recipientId: aliceId,
        message: 'Please come to my cabin',
        clientRequestId: 'test-buzzer-req-1',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.buzzerCall.status).toBe('PENDING');
    expect(res.body.data.buzzerCall.recipientId).toBe(aliceId);
    expect(res.body.data.buzzerCall.message).toBe('Please come to my cabin');
    expect(res.body.data.buzzerCall.pushDispatched).toBe(false);

    const outbox = await prisma.notificationOutbox.findFirst({
      where: { buzzerCallId: res.body.data.buzzerCall.id },
    });
    expect(outbox).not.toBeNull();
    expect(outbox!.eventType).toBe('BUZZER_CALL');
    expect(outbox!.channel).toBe('FCM');

    const payload = outbox!.payload as {
      title?: string;
      body?: string;
      channelId?: string;
      data?: Record<string, string>;
    };
    expect(payload.title).toBe('Boss is calling you');
    expect(payload.channelId).toBe('office_buzzer_v2');
    // Privacy: sensitive note or access tokens must not leak onto lock-screen body
    expect(payload.body).not.toContain('Please come to my cabin');
    expect(payload.data?.buzzerId).toBe(res.body.data.buzzerCall.id);

    const activity = await prisma.taskActivity.findFirst({
      where: { actorId: adminId, type: 'BUZZER_SENT' },
      orderBy: { createdAt: 'desc' },
    });
    expect(activity).not.toBeNull();
  });

  it('2. Unauthorized employee cannot create buzzer call', async () => {
    const res = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ recipientId: bobId, message: 'Unauthorized call' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('3. Employee can view own received buzzer, cannot acknowledge another employee buzzer, and duplicate acknowledgement is safe', async () => {
    const createRes = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientId: aliceId, message: 'Quick review' });
    expect(createRes.status).toBe(201);
    const buzzerId = createRes.body.data.buzzerCall.id;

    // Bob cannot view or acknowledge Alice's call
    const bobView = await request(app)
      .get(`/api/v1/buzzer-calls/${buzzerId}`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobView.status).toBe(403);

    const bobAck = await request(app)
      .post(`/api/v1/buzzer-calls/${buzzerId}/acknowledge`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobAck.status).toBe(403);

    // Alice sees it in /received
    const aliceList = await request(app)
      .get('/api/v1/buzzer-calls/received')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(aliceList.status).toBe(200);
    expect(
      aliceList.body.data.buzzerCalls.some((b: { id: string }) => b.id === buzzerId),
    ).toBe(true);

    // Alice acknowledges once -> 200
    const ackRes = await request(app)
      .post(`/api/v1/buzzer-calls/${buzzerId}/acknowledge`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(ackRes.status).toBe(200);
    expect(ackRes.body.data.buzzerCall.status).toBe('ACKNOWLEDGED');
    expect(ackRes.body.data.buzzerCall.acknowledgedAt).toBeTruthy();

    // Duplicate acknowledgement -> 409 INVALID_STATE_TRANSITION (safe, no mutation)
    const dupAckRes = await request(app)
      .post(`/api/v1/buzzer-calls/${buzzerId}/acknowledge`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(dupAckRes.status).toBe(409);
    expect(dupAckRes.body.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('4. Cancelled and expired buzzer calls cannot be acknowledged', async () => {
    const cancelCreate = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientId: bobId, message: 'Hold on' });
    expect(cancelCreate.status).toBe(201);
    const cancelledId = cancelCreate.body.data.buzzerCall.id;

    const cancelRes = await request(app)
      .post(`/api/v1/buzzer-calls/${cancelledId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.buzzerCall.status).toBe('CANCELLED');

    const ackCancelled = await request(app)
      .post(`/api/v1/buzzer-calls/${cancelledId}/acknowledge`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(ackCancelled.status).toBe(409);

    // Expired buzzer call
    const expiredCreate = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientId: bobId });
    expect(expiredCreate.status).toBe(201);
    const expiredId = expiredCreate.body.data.buzzerCall.id;

    await prisma.buzzerCall.update({
      where: { id: expiredId },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });

    const ackExpired = await request(app)
      .post(`/api/v1/buzzer-calls/${expiredId}/acknowledge`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(ackExpired.status).toBe(409);

    const checkExpired = await prisma.buzzerCall.findUnique({
      where: { id: expiredId },
    });
    expect(checkExpired?.status).toBe('EXPIRED');
  });

  it('5. Multiple consecutive buzzer calls are allowed without rate-limit blocking', async () => {
    const thirdRes = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientId: bobId });
    expect(thirdRes.status).toBe(201);

    const fourthRes = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientId: bobId });
    expect(fourthRes.status).toBe(201);
  });

  it('6. Outbox worker dispatches FCM with short TTL and handles push failure without corrupting buzzer record', async () => {
    // Clean recent Alice calls to stay under rate limit
    await prisma.buzzerCall.deleteMany({ where: { recipientId: aliceId } });

    const createRes = await request(app)
      .post('/api/v1/buzzer-calls')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ recipientId: aliceId, message: 'Testing push failure safety' });
    expect(createRes.status).toBe(201);
    const buzzerId = createRes.body.data.buzzerCall.id;

    // Force final attempt on outbox item so failure transitions cleanly to DEAD_LETTER -> FAILED
    await prisma.notificationOutbox.updateMany({
      where: { buzzerCallId: buzzerId },
      data: { attempts: 4, maxAttempts: 5 },
    });

    const sentInputs: SendPushInput[] = [];
    const failingPushProvider: PushProvider = {
      async sendPush(input) {
        sentInputs.push(input);
        return {
          successCount: 0,
          invalidTokens: [],
          transientErrors: ['messaging/internal-error: FCM unavailable'],
        };
      },
    };

    const processed = await runOutboxCycle({ pushProvider: failingPushProvider });
    expect(processed).toBeGreaterThanOrEqual(1);
    expect(sentInputs.length).toBeGreaterThanOrEqual(1);
    expect(sentInputs[0].android?.channelId).toBe('office_buzzer_v2');
    expect(sentInputs[0].android?.sound).toBe('office_buzzer');
    expect(sentInputs[0].android?.ttlSeconds).toBeLessThanOrEqual(120);

    const record = await prisma.buzzerCall.findUnique({
      where: { id: buzzerId },
    });
    expect(record).not.toBeNull();
    expect(record!.status).toBe('FAILED');
    expect(record!.failureReason).toContain('FCM unavailable');
  });
});
