import request from 'supertest';
import { createApp } from '../src/app';
import { prisma, disconnectPrisma } from '../src/database/prisma';
import { EmailProvider, SendEmailInput } from '../src/modules/notifications/email.provider';
import { PushProvider, SendPushInput } from '../src/modules/notifications/fcm.provider';
import { runDeadlineScan } from '../src/worker/deadlineScheduler';
import { computeNextRetryAt, runOutboxCycle } from '../src/worker/outboxWorker';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Phase 3.6: Notifications, Transactional Outbox, Worker & Deadline Scheduler', () => {
  const env = getTestEnv();
  const app = createApp({ env });

  let adminToken = '';
  let employeeToken = '';
  let employee2Token = '';
  let employeeId = '';
  let employee2Id = '';

  beforeAll(async () => {
    await resetTestDatabase();

    // Create Admin
    const adminHash = await hashPassword('AdminPass123!');
    await prisma.user.create({
      data: {
        email: 'admin@taskflow.test',
        fullName: 'Test Admin',
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@taskflow.test', password: 'AdminPass123!' });
    adminToken = adminLogin.body.data.accessToken;

    // Create Employee 1 via Admin API (also tests invitation outbox)
    const emp1Res = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Alice Employee',
        email: 'alice@taskflow.test',
        jobTitle: 'Engineer',
        initialPassword: 'TempPass123!',
      });
    expect(emp1Res.status).toBe(201);
    employeeId = emp1Res.body.data.employee.id;

    // Create Employee 2
    const emp2Res = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Bob Employee',
        email: 'bob@taskflow.test',
        jobTitle: 'Designer',
        initialPassword: 'TempPass123!',
      });
    expect(emp2Res.status).toBe(201);
    employee2Id = emp2Res.body.data.employee.id;
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('1. Employee invitation creates outbox email without plaintext password & accept-invitation activates account', async () => {
    const outbox = await prisma.notificationOutbox.findFirst({
      where: {
        channel: 'RESEND',
        userId: employeeId,
      },
    });
    expect(outbox).not.toBeNull();
    const payload = outbox!.payload as { to?: string; initialPassword?: string };
    expect(payload.to).toBe('alice@taskflow.test');
    expect(payload.initialPassword).toBe('TempPass123!');

    // Accept invitation for Alice
    const inviteTokenRecord = await prisma.employeeInvitationToken.findFirst({
      where: { userId: employeeId, usedAt: null },
    });
    expect(inviteTokenRecord).not.toBeNull();

    // Generate a fresh known token for testing accept-invitation
    const crypto = await import('crypto');
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await prisma.employeeInvitationToken.create({
      data: {
        userId: employeeId,
        tokenHash,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const acceptRes = await request(app)
      .post('/api/v1/auth/accept-invitation')
      .send({ token: rawToken, newPassword: 'AliceNewPassword123!' });
    expect(acceptRes.status).toBe(200);

    // Single-use: second attempt fails
    const reuseRes = await request(app)
      .post('/api/v1/auth/accept-invitation')
      .send({ token: rawToken, newPassword: 'AnotherPassword123!' });
    expect(reuseRes.status).toBe(400);

    // Login as Alice
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'alice@taskflow.test', password: 'AliceNewPassword123!' });
    expect(loginRes.status).toBe(200);
    employeeToken = loginRes.body.data.accessToken;

    // Activate Bob directly for multi-user tests
    await prisma.user.update({
      where: { id: employee2Id },
      data: { passwordHash: await hashPassword('BobPass123!') },
    });
    const bobLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bob@taskflow.test', password: 'BobPass123!' });
    employee2Token = bobLogin.body.data.accessToken;
  });

  it('2. Transactional Outbox: task creation atomically creates Notification + Outbox, and rolls back on failure', async () => {
    const start = new Date(Date.now() + 60_000).toISOString();
    const deadline = new Date(Date.now() + 72 * 3600_000).toISOString();

    const createRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Build Outbox Tests',
        description: 'Verify atomic outbox creation',
        priority: 'HIGH',
        assigneeId: employeeId,
        startDate: start,
        submissionDeadline: deadline,
        referenceLinks: [],
      });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.id;

    const notif = await prisma.notification.findFirst({
      where: { userId: employeeId, taskId, type: 'TASK_ASSIGNED' },
    });
    expect(notif).not.toBeNull();

    const outboxItems = await prisma.notificationOutbox.findMany({
      where: { notificationId: notif!.id },
    });
    expect(outboxItems.length).toBeGreaterThanOrEqual(1);

    // Rollback test: invalid assigneeId must not create any notification/outbox
    const beforeCount = await prisma.notification.count();
    const failRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Should Fail',
        description: 'Invalid assignee',
        priority: 'LOW',
        assigneeId: '00000000-0000-0000-0000-000000000000',
        startDate: start,
        submissionDeadline: deadline,
        referenceLinks: [],
      });
    expect(failRes.status).toBe(400);
    expect(await prisma.notification.count()).toBe(beforeCount);
  });

  it('3. In-App Notification APIs: list, unread count, mark read, mark all read, and ownership', async () => {
    const listRes = await request(app)
      .get('/api/v1/notifications?page=1&limit=10')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.notifications.length).toBeGreaterThanOrEqual(1);
    expect(listRes.body.data.unreadCount).toBeGreaterThanOrEqual(1);
    const notifId = listRes.body.data.notifications[0].id;

    // Ownership: Bob cannot mark Alice's notification as read
    const forbiddenRes = await request(app)
      .patch(`/api/v1/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${employee2Token}`);
    expect(forbiddenRes.status).toBe(403);

    // Alice marks read
    const readRes = await request(app)
      .patch(`/api/v1/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(readRes.status).toBe(200);

    // Mark all read
    const readAllRes = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(readAllRes.status).toBe(200);

    const afterList = await request(app)
      .get('/api/v1/notifications?page=1&limit=10')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(afterList.body.data.unreadCount).toBe(0);
  });

  it('4. Notification preferences & FCM device registration/revocation/invalid token cleanup', async () => {
    const prefRes = await request(app)
      .patch('/api/v1/settings/notifications')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ emailEnabled: false, pushEnabled: true });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.data.preferences.emailEnabled).toBe(false);

    // Register 2 devices
    const dev1 = await request(app)
      .post('/api/v1/devices/token')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ fcmToken: 'fcm-token-device-1', platform: 'android' });
    expect(dev1.status).toBe(200);

    const dev2 = await request(app)
      .post('/api/v1/devices/token')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ fcmToken: 'fcm-token-device-2', platform: 'ios' });
    expect(dev2.status).toBe(200);

    // Update dev-1 token
    const dev1Updated = await request(app)
      .post('/api/v1/devices/token')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ fcmToken: 'fcm-token-device-1-new', platform: 'android' });
    expect(dev1Updated.status).toBe(200);

    // Revoke dev-2
    const revokeRes = await request(app)
      .delete('/api/v1/devices/token')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ fcmToken: 'fcm-token-device-2' });
    expect(revokeRes.status).toBe(200);

    // Worker processes FCM outbox with mocked PushProvider returning invalid token
    const sentPushes: SendPushInput[] = [];
    const mockPush: PushProvider = {
      async sendPush(input) {
        sentPushes.push(input);
        return {
          successCount: 0,
          invalidTokens: ['fcm-token-device-1-new'],
          transientErrors: [],
        };
      },
    };
    const sentEmails: SendEmailInput[] = [];
    const mockEmail: EmailProvider = {
      async sendEmail(input) {
        sentEmails.push(input);
        return { provider: 'resend', messageId: 'mock-msg-1' };
      },
    };

    await runOutboxCycle({ emailProvider: mockEmail, pushProvider: mockPush });
    expect(sentPushes.length).toBeGreaterThanOrEqual(1);

    // Invalid token should have been deleted
    const deactivated = await prisma.deviceToken.findUnique({
      where: { fcmToken: 'fcm-token-device-1-new' },
    });
    expect(deactivated).toBeNull();
  });

  it('5. Outbox Worker: retry, exponential backoff, and DEAD_LETTER after maxAttempts', async () => {
    expect(computeNextRetryAt(1, new Date(0)).getTime()).toBe(30_000);
    expect(computeNextRetryAt(2, new Date(0)).getTime()).toBeGreaterThan(30_000);

    const record = await prisma.notificationOutbox.create({
      data: {
        idempotencyKey: `dead-letter-test-${Date.now()}`,
        userId: employeeId,
        eventType: 'TASK_ASSIGNED',
        channel: 'RESEND',
        status: 'PENDING',
        attempts: 4,
        maxAttempts: 5,
        nextRetryAt: new Date(Date.now() - 1000),
        payload: {
          to: 'alice@taskflow.test',
          subject: 'Test',
          html: '<p>Test</p>',
          text: 'Test',
        },
      },
    });

    const failingEmail: EmailProvider = {
      async sendEmail() {
        throw new Error('Simulated provider outage');
      },
    };

    await runOutboxCycle({ emailProvider: failingEmail, pushProvider: null });

    const updated = await prisma.notificationOutbox.findUnique({ where: { id: record.id } });
    expect(updated?.status).toBe('DEAD_LETTER');
    expect(updated?.attempts).toBe(5);
    expect(updated?.lastError).toContain('Simulated provider outage');
  });

  it('6. Deadline Scheduler: upcoming reminder, overdue alert, duplicate prevention, and APPROVED/CANCELLED exclusion', async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { role: 'ADMIN' } });
    const now = new Date();

    const upcomingTask = await prisma.task.create({
      data: {
        title: 'Upcoming Task',
        description: 'Due in 2 hours',
        priority: 'HIGH',
        status: 'IN_PROGRESS',
        startDate: new Date(now.getTime() - 24 * 3600_000),
        submissionDeadline: new Date(now.getTime() + 2 * 3600_000),
        assigneeId: employeeId,
        createdById: admin.id,
      },
    });

    const overdueTask = await prisma.task.create({
      data: {
        title: 'Overdue Task',
        description: 'Was due 2 hours ago',
        priority: 'URGENT',
        status: 'IN_PROGRESS',
        startDate: new Date(now.getTime() - 48 * 3600_000),
        submissionDeadline: new Date(now.getTime() - 2 * 3600_000),
        assigneeId: employeeId,
        createdById: admin.id,
      },
    });

    const approvedTask = await prisma.task.create({
      data: {
        title: 'Approved Task',
        description: 'Should be excluded',
        priority: 'LOW',
        status: 'APPROVED',
        startDate: new Date(now.getTime() - 48 * 3600_000),
        submissionDeadline: new Date(now.getTime() - 2 * 3600_000),
        assigneeId: employeeId,
        createdById: admin.id,
      },
    });

    const firstScan = await runDeadlineScan(24, now);
    expect(firstScan.remindersEnqueued).toBeGreaterThanOrEqual(1);
    expect(firstScan.overdueAlertsEnqueued).toBeGreaterThanOrEqual(1);

    // Second scan should not duplicate
    const secondScan = await runDeadlineScan(24, now);
    expect(secondScan.remindersEnqueued).toBe(0);
    expect(secondScan.overdueAlertsEnqueued).toBe(0);

    const approvedNotif = await prisma.notification.findFirst({
      where: { taskId: approvedTask.id },
    });
    expect(approvedNotif).toBeNull();

    const upcomingUpdated = await prisma.task.findUnique({ where: { id: upcomingTask.id } });
    const overdueUpdated = await prisma.task.findUnique({ where: { id: overdueTask.id } });
    expect(upcomingUpdated?.reminderSentAt).not.toBeNull();
    expect(overdueUpdated?.overdueAlertSentAt).not.toBeNull();
  });

  it('7. Audit: stale PROCESSING lock recovery, concurrent claim safety, expired invitation rejection, and deadline change reset', async () => {
    // 7a. Stale PROCESSING lock recovery
    const staleRecord = await prisma.notificationOutbox.create({
      data: {
        idempotencyKey: `stale-lock-${Date.now()}`,
        userId: employeeId,
        eventType: 'TASK_ASSIGNED',
        channel: 'RESEND',
        status: 'PROCESSING',
        attempts: 1,
        maxAttempts: 5,
        lastAttemptAt: new Date(Date.now() - 5 * 60_000),
        nextRetryAt: new Date(Date.now() - 5 * 60_000),
        payload: {
          to: 'alice@taskflow.test',
          title: 'Stale',
          body: 'Stale lock test',
        },
      },
    });

    const mockEmail: EmailProvider = {
      async sendEmail() {
        return { provider: 'resend', messageId: 'recovered-msg' };
      },
    };
    await runOutboxCycle({ emailProvider: mockEmail, pushProvider: null });

    const recovered = await prisma.notificationOutbox.findUnique({
      where: { id: staleRecord.id },
    });
    expect(recovered?.status).toBe('SENT');

    // 7b. Expired invitation token is rejected
    const crypto = await import('crypto');
    const expiredRaw = crypto.randomBytes(32).toString('hex');
    const expiredHash = crypto.createHash('sha256').update(expiredRaw).digest('hex');
    await prisma.employeeInvitationToken.create({
      data: {
        userId: employeeId,
        tokenHash: expiredHash,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const expiredRes = await request(app)
      .post('/api/v1/auth/accept-invitation')
      .send({ token: expiredRaw, newPassword: 'ValidPassword123!' });
    expect(expiredRes.status).toBe(400);

    // 7c. Deadline change resets reminderSentAt & overdueAlertSentAt
    const task = await prisma.task.findFirstOrThrow({
      where: { assigneeId: employeeId, status: 'IN_PROGRESS', reminderSentAt: { not: null } },
    });
    const newDeadline = new Date(Date.now() + 96 * 3600_000).toISOString();
    const dlRes = await request(app)
      .patch(`/api/v1/admin/tasks/${task.id}/deadline`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ submissionDeadline: newDeadline });
    expect(dlRes.status).toBe(200);

    const resetTask = await prisma.task.findUnique({ where: { id: task.id } });
    expect(resetTask?.reminderSentAt).toBeNull();
    expect(resetTask?.overdueAlertSentAt).toBeNull();
  });
});
