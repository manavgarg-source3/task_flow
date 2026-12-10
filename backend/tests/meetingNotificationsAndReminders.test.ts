import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import {
  computeMeetingReminderSpecs,
  formatMeetingDateLabel,
  formatMeetingTimeRangeLabel,
} from '../src/modules/meetings/meetingNotifications.service';
import { EmailProvider, SendEmailInput, SendEmailResult } from '../src/modules/notifications/email.provider';
import { PushProvider, SendPushInput, SendPushResult } from '../src/modules/notifications/fcm.provider';
import {
  claimDueMeetingRemindersBatch,
  runMeetingReminderCycle,
} from '../src/worker/meetingReminderWorker';
import { runOutboxCycle } from '../src/worker/outboxWorker';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

class MockEmailProvider implements EmailProvider {
  public sent: SendEmailInput[] = [];
  public failNextCount = 0;

  async sendEmail(message: SendEmailInput): Promise<SendEmailResult> {
    if (this.failNextCount > 0) {
      this.failNextCount -= 1;
      throw new Error('Simulated temporary email provider failure');
    }
    this.sent.push(message);
    return { provider: 'resend', messageId: `mock-email-${this.sent.length}` };
  }
}

class MockPushProvider implements PushProvider {
  public sent: SendPushInput[] = [];
  public failNextCount = 0;

  async sendPush(message: SendPushInput): Promise<SendPushResult> {
    if (this.failNextCount > 0) {
      this.failNextCount -= 1;
      return {
        successCount: 0,
        invalidTokens: [],
        transientErrors: ['Simulated temporary FCM failure'],
      };
    }
    this.sent.push(message);
    return {
      successCount: message.tokens.length,
      invalidTokens: [],
      transientErrors: [],
    };
  }
}

describe('Meetings Notifications, Email Invitations & Automatic Reminders (Prompt 2)', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  let adminId = '';
  let adminToken = '';
  let emp1Id = '';
  let emp1Token = '';
  let emp2Id = '';
  let emp2Token = '';
  let emp3Id = '';

  beforeAll(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  beforeEach(async () => {
    await resetTestDatabase();
    const pwdHash = await hashPassword('Pass1234!');

    const admin = await prisma.user.create({
      data: {
        email: 'admin.notify@cad.test',
        passwordHash: pwdHash,
        fullName: 'CAD Director',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;
    adminToken = signAccessToken(admin.id, admin.role, testEnv);

    const emp1 = await prisma.user.create({
      data: {
        email: 'alice.secret@cad.test',
        passwordHash: pwdHash,
        fullName: 'Alice Verma',
        jobTitle: 'Backend Engineer',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: adminId,
      },
    });
    emp1Id = emp1.id;
    emp1Token = signAccessToken(emp1.id, emp1.role, testEnv);

    const emp2 = await prisma.user.create({
      data: {
        email: 'bob.secret@cad.test',
        passwordHash: pwdHash,
        fullName: 'Bob Sharma',
        jobTitle: 'Mobile Developer',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: adminId,
      },
    });
    emp2Id = emp2.id;
    emp2Token = signAccessToken(emp2.id, emp2.role, testEnv);

    const emp3 = await prisma.user.create({
      data: {
        email: 'uninvited@cad.test',
        passwordHash: pwdHash,
        fullName: 'Cara Uninvited',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: adminId,
      },
    });
    emp3Id = emp3.id;

    await prisma.deviceToken.createMany({
      data: [
        { userId: adminId, fcmToken: 'fcm-token-admin-1', platform: 'android' },
        { userId: emp1Id, fcmToken: 'fcm-token-emp1-1', platform: 'android' },
        { userId: emp2Id, fcmToken: 'fcm-token-emp2-1', platform: 'ios' },
        { userId: emp3Id, fcmToken: 'fcm-token-emp3-1', platform: 'android' },
      ],
    });
  });

  it('creates notifications, privacy-safe individual emails, push outbox items, and deduplicates retried meeting creation', async () => {
    const futureStart = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const futureEnd = new Date(futureStart.getTime() + 60 * 60 * 1000);
    const clientRequestId = 'req-meeting-idemp-001';

    const createPayload = {
      title: 'UKRI Quarterly Sync',
      description: 'Review deliverable schedule and sprint milestones',
      startAt: futureStart.toISOString(),
      endAt: futureEnd.toISOString(),
      timeZone: 'Asia/Kolkata',
      location: 'CAD Main Hall',
      externalUrl: 'https://meet.example.com/ukri-sync',
      participantIds: [emp1Id, emp2Id],
      clientRequestId,
    };

    const res1 = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(createPayload);
    expect(res1.status).toBe(201);
    const meetingId = res1.body.data.meeting.id;

    // Retried request with same clientRequestId must be idempotent
    const res2 = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(createPayload);
    expect(res2.status).toBe(201);
    expect(res2.body.data.meeting.id).toBe(meetingId);

    // Check notifications created: 1 for emp1, 1 for emp2, 1 admin confirmation, 0 for emp3
    const notifs = await prisma.notification.findMany({ where: { meetingId } });
    expect(notifs).toHaveLength(3);
    expect(notifs.some(n => n.userId === emp3Id)).toBe(false);

    // Reminders created: 24h & 30m for admin + emp1 + emp2 = 6 total (no duplicate on retry)
    const reminders = await prisma.meetingReminder.findMany({ where: { meetingId } });
    expect(reminders).toHaveLength(6);

    // Run outbox worker with mocks -> verify individual privacy-safe emails & deep-link push
    const emailProvider = new MockEmailProvider();
    const pushProvider = new MockPushProvider();
    const outboxRes = await runOutboxCycle({ emailProvider, pushProvider });
    expect(outboxRes).toBe(6); // 3 emails + 3 pushes
    expect(emailProvider.sent).toHaveLength(3);
    expect(pushProvider.sent).toHaveLength(3);

    const emp1Email = emailProvider.sent.find(e => e.to === 'alice.secret@cad.test');
    expect(emp1Email).toBeDefined();
    expect(emp1Email!.suppressCc).toBe(true);
    expect(emp1Email!.subject).toContain('UKRI Quarterly Sync');
    expect(emp1Email!.html).toContain('CAD Main Hall');
    expect(emp1Email!.html).toContain('https://meet.example.com/ukri-sync');
    expect(emp1Email!.html).toContain('Asia/Kolkata');
    // Must NEVER leak another participant's private email address
    expect(emp1Email!.html).not.toContain('bob.secret@cad.test');
    expect(emp1Email!.text).not.toContain('bob.secret@cad.test');

    // Every push includes meetingId & MeetingDetails deep-link target
    for (const push of pushProvider.sent) {
      expect(push.data?.meetingId).toBe(meetingId);
      expect(push.data?.targetScreen).toBe('MeetingDetails');
      expect(push.tokens).not.toContain('fcm-token-emp3-1');
    }
  });

  it('schedules 24h/30m, <24h, <30m immediate, DST-aware labels, and skips past/in-progress reminders', async () => {
    const now = new Date('2030-03-10T05:00:00.000Z');

    // < 24h away (4h): schedules ONLY 30m reminder
    const specs4h = computeMeetingReminderSpecs({
      startAt: new Date(now.getTime() + 4 * 60 * 60 * 1000),
      now,
      offsetsMinutes: [1440, 30],
    });
    expect(specs4h).toHaveLength(1);
    expect(specs4h[0].reminderType).toBe('REMINDER_30M');

    // < 30m away (15m): schedules single REMINDER_IMMEDIATE
    const specs15m = computeMeetingReminderSpecs({
      startAt: new Date(now.getTime() + 15 * 60 * 1000),
      now,
      offsetsMinutes: [1440, 30],
    });
    expect(specs15m).toHaveLength(1);
    expect(specs15m[0].reminderType).toBe('REMINDER_IMMEDIATE');

    // Already started / ended: schedules 0 reminders
    const specsPast = computeMeetingReminderSpecs({
      startAt: new Date(now.getTime() - 5 * 60 * 1000),
      now,
      offsetsMinutes: [1440, 30],
    });
    expect(specsPast).toHaveLength(0);

    // DST check in America/New_York (spring forward on 2030-03-10)
    const dstDate = new Date('2030-03-10T15:00:00.000Z'); // 11:00 AM EDT (UTC-4)
    const dstEnd = new Date('2030-03-10T16:00:00.000Z');
    const formattedDate = formatMeetingDateLabel(dstDate, 'America/New_York');
    expect(formattedDate).toContain('10 Mar');
    expect(formattedDate).toContain('2030');
    expect(formatMeetingTimeRangeLabel(dstDate, dstEnd, 'America/New_York')).toContain('11:00 AM - 12:00 PM');

    // Create <30m meeting via API -> creates immediate reminders for admin + emp1
    const nearStart = new Date(Date.now() + 15 * 60 * 1000);
    const nearEnd = new Date(nearStart.getTime() + 45 * 60 * 1000);
    const nearRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Urgent Huddle',
        startAt: nearStart.toISOString(),
        endAt: nearEnd.toISOString(),
        participantIds: [emp1Id],
      });
    expect(nearRes.status).toBe(201);
    const nearId = nearRes.body.data.meeting.id;

    const nearReminders = await prisma.meetingReminder.findMany({
      where: { meetingId: nearId },
    });
    expect(nearReminders).toHaveLength(2);
    expect(nearReminders.every(r => r.reminderType === 'REMINDER_IMMEDIATE')).toBe(true);
  });

  it('invalidates old reminders on reschedule, cancels all reminders on cancellation, and manages participant additions/removals', async () => {
    const startAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);

    const createRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Project Checkpoint',
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        participantIds: [emp1Id],
      });
    expect(createRes.status).toBe(201);
    const meetingId = createRes.body.data.meeting.id;

    // Add emp2, remove emp1
    const partRes = await request(app)
      .put(`/api/v1/admin/meetings/${meetingId}/participants`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        participantIds: [emp2Id],
      });
    expect(partRes.status).toBe(200);

    // Removed emp1's reminders are cancelled & emp1 is blocked from details (403)
    const emp1Reminders = await prisma.meetingReminder.findMany({
      where: { meetingId, recipientId: emp1Id },
    });
    expect(emp1Reminders.length).toBeGreaterThan(0);
    expect(emp1Reminders.every(r => r.status === 'CANCELLED')).toBe(true);

    const emp1DetailRes = await request(app)
      .get(`/api/v1/meetings/${meetingId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(emp1DetailRes.status).toBe(403);

    // Added emp2 gets scheduled reminders & invitation notification
    const emp2Reminders = await prisma.meetingReminder.findMany({
      where: { meetingId, recipientId: emp2Id, status: 'PENDING' },
    });
    expect(emp2Reminders).toHaveLength(2);
    const emp2Notifs = await prisma.notification.findMany({
      where: { meetingId, userId: emp2Id, type: 'MEETING_SCHEDULED' },
    });
    expect(emp2Notifs).toHaveLength(1);

    // Reschedule meeting -> old v1 reminders cancelled, v2 reminders created, reschedule notifications created
    const newStart = new Date(Date.now() + 96 * 60 * 60 * 1000);
    const newEnd = new Date(newStart.getTime() + 60 * 60 * 1000);
    const reschedRes = await request(app)
      .patch(`/api/v1/admin/meetings/${meetingId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        startAt: newStart.toISOString(),
        endAt: newEnd.toISOString(),
      });
    expect(reschedRes.status).toBe(200);
    expect(reschedRes.body.data.meeting.scheduleVersion).toBe(2);

    const v1Pending = await prisma.meetingReminder.count({
      where: { meetingId, scheduleVersion: 1, status: 'PENDING' },
    });
    expect(v1Pending).toBe(0);

    const v2Pending = await prisma.meetingReminder.count({
      where: { meetingId, scheduleVersion: 2, status: 'PENDING' },
    });
    expect(v2Pending).toBe(4); // admin + emp2 x 2 offsets

    const reschedNotifs = await prisma.notification.findMany({
      where: { meetingId, type: 'MEETING_RESCHEDULED' },
    });
    expect(reschedNotifs.some(n => n.userId === adminId)).toBe(true);
    expect(reschedNotifs.some(n => n.userId === emp2Id)).toBe(true);

    // Cancel meeting -> v2 reminders cancelled, MEETING_CANCELLED notifications created
    const cancelRes = await request(app)
      .post(`/api/v1/admin/meetings/${meetingId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Team offsite conflict' });
    expect(cancelRes.status).toBe(200);

    const anyActiveReminders = await prisma.meetingReminder.count({
      where: { meetingId, status: { in: ['PENDING', 'FAILED', 'PROCESSING'] } },
    });
    expect(anyActiveReminders).toBe(0);

    const cancelNotifs = await prisma.notification.findMany({
      where: { meetingId, type: 'MEETING_CANCELLED' },
    });
    expect(cancelNotifs.some(n => n.userId === emp2Id)).toBe(true);
    expect(cancelNotifs.some(n => n.userId === adminId)).toBe(true);
  });

  it('handles worker restart lock recovery, concurrent reminder claiming, and temporary email/push provider retries', async () => {
    const startAt = new Date(Date.now() + 25 * 60 * 60 * 1000);
    const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);

    const createRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Worker Resilience Sync',
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        participantIds: [emp1Id],
      });
    expect(createRes.status).toBe(201);
    const meetingId = createRes.body.data.meeting.id;

    // Drain initial creation outbox items
    const initialEmail = new MockEmailProvider();
    const initialPush = new MockPushProvider();
    await runOutboxCycle({ emailProvider: initialEmail, pushProvider: initialPush });

    // Simulate worker restart with one stale PROCESSING 24h lock and one due PENDING 24h reminder
    const r24s = await prisma.meetingReminder.findMany({
      where: { meetingId, reminderType: 'REMINDER_24H' },
    });
    expect(r24s).toHaveLength(2);

    const staleLockTime = new Date(Date.now() - 5 * 60 * 1000);
    await prisma.meetingReminder.update({
      where: { id: r24s[0].id },
      data: {
        status: 'PROCESSING',
        lastAttemptAt: staleLockTime,
        reminderAt: new Date(Date.now() - 60_000),
      },
    });
    await prisma.meetingReminder.update({
      where: { id: r24s[1].id },
      data: {
        status: 'PENDING',
        reminderAt: new Date(Date.now() - 60_000),
      },
    });

    // Verify concurrent claiming returns disjoint sets (no double claim)
    const [claimA, claimB] = await Promise.all([
      claimDueMeetingRemindersBatch(1, new Date()),
      claimDueMeetingRemindersBatch(1, new Date()),
    ]);
    expect(claimA.length + claimB.length).toBe(1); // r24s[1] claimed once only

    // Reset r24s[1] back to due PENDING so full cycle processes both cleanly (lock recovery + pending)
    await prisma.meetingReminder.update({
      where: { id: r24s[1].id },
      data: { status: 'PENDING' },
    });

    const emailProvider = new MockEmailProvider();
    const pushProvider = new MockPushProvider();
    emailProvider.failNextCount = 1; // transient email error on first attempt
    pushProvider.failNextCount = 1; // transient FCM error on first attempt

    const cycle1 = await runMeetingReminderCycle({
      emailProvider,
      pushProvider,
      now: new Date(),
    });
    expect(cycle1.recoveredLocks).toBeGreaterThanOrEqual(1);
    expect(cycle1.sent).toBe(2);

    // Verify reminder notifications created in DB for both admin & emp1
    const remNotifs = await prisma.notification.findMany({
      where: { meetingId, type: 'MEETING_REMINDER' },
    });
    expect(remNotifs).toHaveLength(2);

    // Push & email outbox rows that failed transiently are FAILED and recover cleanly on retry
    await prisma.notificationOutbox.updateMany({
      where: { meetingId, status: 'FAILED' },
      data: { nextRetryAt: new Date(Date.now() - 1000) },
    });
    const retryCycle = await runOutboxCycle({ emailProvider, pushProvider });
    expect(retryCycle).toBeGreaterThanOrEqual(2);

    const remainingFailed = await prisma.notificationOutbox.count({
      where: { meetingId, status: { in: ['PENDING', 'FAILED'] } },
    });
    expect(remainingFailed).toBe(0);
  });
});
