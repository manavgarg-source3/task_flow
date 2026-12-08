import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { PushProvider } from '../src/modules/notifications/fcm.provider';
import {
  generateOccurrenceSlots,
  getZonedDateParts,
} from '../src/modules/personalTasks/recurrenceEngine';
import { hashPassword } from '../src/utils/password';
import { runPersonalRecurrenceCycle } from '../src/worker/personalRecurrenceWorker';
import {
  recoverStalePersonalReminderLocks,
  runPersonalReminderCycle,
} from '../src/worker/personalReminderWorker';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Personal Productivity Phase 2 — Recurrence, Occurrences & Reminders', () => {
  const env = getTestEnv();
  const app = createApp({ env });

  let adminToken = '';
  let adminId = '';
  let emp1Token = '';
  let emp1Id = '';
  let emp2Token = '';

  beforeEach(async () => {
    await resetTestDatabase();

    const adminHash = await hashPassword('Password@123');
    const admin = await prisma.user.create({
      data: {
        email: 'admin.p2@taskflow.test',
        fullName: 'Phase2 Admin',
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;

    const empHash = await hashPassword('EmpStrong@123');
    const emp1 = await prisma.user.create({
      data: {
        email: 'emp1.p2@taskflow.test',
        fullName: 'Emp One',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    emp1Id = emp1.id;

    await prisma.user.create({
      data: {
        email: 'emp2.p2@taskflow.test',
        fullName: 'Emp Two',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });

    const la = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin.p2@taskflow.test', password: 'Password@123' });
    adminToken = la.body.data.accessToken;

    const l1 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'emp1.p2@taskflow.test', password: 'EmpStrong@123' });
    emp1Token = l1.body.data.accessToken;

    const l2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'emp2.p2@taskflow.test', password: 'EmpStrong@123' });
    emp2Token = l2.body.data.accessToken;
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  describe('Pure Recurrence Engine — Calendar, Leap Year, Month-End & DST', () => {
    it('generates daily, weekly multi-day, monthly 31st clamp/skip, leap-year Feb 29, custom, and DST-safe wall-clock slots', () => {
      // 1. Daily every 2 days
      const dailySlots = generateOccurrenceSlots(
        {
          frequency: 'DAILY',
          interval: 2,
          weekdays: [],
          timeOfDayMinutes: 9 * 60,
          startDate: new Date('2026-12-01T09:00:00.000Z'),
          endDate: new Date('2026-12-07T23:59:59.000Z'),
          timezone: 'UTC',
        },
        { windowEnd: new Date('2026-12-31T23:59:59.000Z') },
      );
      expect(dailySlots.map(s => s.scheduledFor.toISOString())).toEqual([
        '2026-12-01T09:00:00.000Z',
        '2026-12-03T09:00:00.000Z',
        '2026-12-05T09:00:00.000Z',
        '2026-12-07T09:00:00.000Z',
      ]);

      // 2. Weekly Mon/Wed/Fri every 2 weeks
      const weeklySlots = generateOccurrenceSlots(
        {
          frequency: 'WEEKLY',
          interval: 2,
          weekdays: [1, 3, 5],
          timeOfDayMinutes: 8 * 60 + 30,
          startDate: new Date('2026-12-07T08:30:00.000Z'), // Mon
          endDate: new Date('2026-12-25T23:59:59.000Z'),
          timezone: 'UTC',
        },
        { windowEnd: new Date('2027-01-10T00:00:00.000Z') },
      );
      expect(weeklySlots.map(s => s.scheduledFor.toISOString().slice(0, 10))).toEqual([
        '2026-12-07',
        '2026-12-09',
        '2026-12-11',
        '2026-12-21',
        '2026-12-23',
        '2026-12-25',
      ]);

      // 3. Monthly on the 31st across leap year 2028 (Feb has 29) & non-leap 2027 (Feb has 28)
      const leapClamp = generateOccurrenceSlots(
        {
          frequency: 'MONTHLY',
          interval: 1,
          weekdays: [],
          dayOfMonth: 31,
          monthlyRule: 'CLAMP_TO_MONTH_END',
          timeOfDayMinutes: 10 * 60,
          startDate: new Date('2028-01-31T10:00:00.000Z'),
          endDate: new Date('2028-05-05T00:00:00.000Z'),
          timezone: 'UTC',
        },
        { windowEnd: new Date('2028-06-01T00:00:00.000Z') },
      );
      expect(leapClamp.map(s => s.scheduledFor.toISOString().slice(0, 10))).toEqual([
        '2028-01-31',
        '2028-02-29',
        '2028-03-31',
        '2028-04-30',
      ]);

      const skipMissing = generateOccurrenceSlots(
        {
          frequency: 'MONTHLY',
          interval: 1,
          weekdays: [],
          dayOfMonth: 31,
          monthlyRule: 'SKIP_MISSING_DAY',
          timeOfDayMinutes: 10 * 60,
          startDate: new Date('2027-01-31T10:00:00.000Z'),
          endDate: new Date('2027-06-01T00:00:00.000Z'),
          timezone: 'UTC',
        },
        { windowEnd: new Date('2027-06-01T00:00:00.000Z') },
      );
      expect(skipMissing.map(s => s.scheduledFor.toISOString().slice(0, 10))).toEqual([
        '2027-01-31',
        '2027-03-31',
        '2027-05-31',
      ]);

      // 4. Custom every 10 days
      const customSlots = generateOccurrenceSlots(
        {
          frequency: 'CUSTOM',
          customUnit: 'DAYS',
          interval: 10,
          weekdays: [],
          timeOfDayMinutes: 7 * 60,
          startDate: new Date('2026-12-01T07:00:00.000Z'),
          endDate: new Date('2026-12-25T00:00:00.000Z'),
          timezone: 'UTC',
        },
        { windowEnd: new Date('2026-12-31T00:00:00.000Z') },
      );
      expect(customSlots.map(s => s.scheduledFor.toISOString().slice(0, 10))).toEqual([
        '2026-12-01',
        '2026-12-11',
        '2026-12-21',
      ]);

      // 5. DST preservation in America/New_York across March 8, 2026 spring-forward
      const dstSlots = generateOccurrenceSlots(
        {
          frequency: 'DAILY',
          interval: 1,
          weekdays: [],
          timeOfDayMinutes: 9 * 60, // Always 09:00 local wall clock
          startDate: new Date('2026-03-07T14:00:00.000Z'), // Mar 7 09:00 EST (UTC-5)
          endDate: new Date('2026-03-09T20:00:00.000Z'),
          timezone: 'America/New_York',
        },
        { windowEnd: new Date('2026-03-10T00:00:00.000Z') },
      );
      expect(dstSlots).toHaveLength(3);
      for (const slot of dstSlots) {
        const local = getZonedDateParts(slot.scheduledFor, 'America/New_York');
        expect(local.hour).toBe(9);
        expect(local.minute).toBe(0);
      }
      // Mar 7 is UTC-5 (14:00Z), Mar 8 & 9 are UTC-4 EDT (13:00Z)
      expect(dstSlots[0].scheduledFor.toISOString()).toBe('2026-03-07T14:00:00.000Z');
      expect(dstSlots[1].scheduledFor.toISOString()).toBe('2026-03-08T13:00:00.000Z');
      expect(dstSlots[2].scheduledFor.toISOString()).toBe('2026-03-09T13:00:00.000Z');
    });
  });

  describe('Recurrence API, Independent Occurrences, Edit Scopes & History Preservation', () => {
    it('creates recurrence, preserves independent occurrence completions, handles pause/resume & edit scopes cleanly', async () => {
      // Create task WITHOUT auto reminders first
      const taskRes = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ title: 'Read 30 mins', priority: 'HIGH', estimatedDurationMinutes: 30 });
      expect(taskRes.status).toBe(201);
      const taskId = taskRes.body.data.task.id;

      // Verify zero reminders created automatically
      const upBefore = await request(app)
        .get('/api/v1/personal-tasks/reminders/upcoming')
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(upBefore.body.data.reminders).toHaveLength(0);

      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      tomorrow.setUTCHours(9, 0, 0, 0);
      const end7d = new Date(tomorrow.getTime() + 6 * 24 * 60 * 60 * 1000);

      const recRes = await request(app)
        .post(`/api/v1/personal-tasks/${taskId}/recurrence`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          frequency: 'DAILY',
          interval: 1,
          timeOfDayMinutes: 540,
          durationMinutes: 30,
          startDate: tomorrow.toISOString(),
          endDate: end7d.toISOString(),
          timezone: 'UTC',
          horizonDays: 14,
          defaultReminders: [{ offsetType: 'MINUTES_15' }],
        });
      expect(recRes.status).toBe(201);
      expect(recRes.body.data.generatedOccurrences).toBeGreaterThanOrEqual(6);

      // List occurrences
      const listRes = await request(app)
        .get(`/api/v1/personal-tasks/occurrences?taskId=${taskId}`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(listRes.status).toBe(200);
      const occs = listRes.body.data.occurrences;
      expect(occs.length).toBeGreaterThanOrEqual(6);
      expect(occs[0].reminders).toHaveLength(1);

      // Completing first occurrence MUST NOT mark second occurrence or parent task completed
      const compRes = await request(app)
        .post(`/api/v1/personal-tasks/occurrences/${occs[0].id}/complete`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ notes: 'Read chapter 1' });
      expect(compRes.status).toBe(200);
      expect(compRes.body.data.occurrence.status).toBe('COMPLETED');
      expect(compRes.body.data.occurrence.reminders[0].status).toBe('CANCELLED');

      const secondDetail = await request(app)
        .get(`/api/v1/personal-tasks/occurrences/${occs[1].id}`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(secondDetail.status).toBe(200);
      expect(secondDetail.body.data.occurrence.status).toBe('PENDING');
      expect(secondDetail.body.data.previousOccurrences).toHaveLength(1);
      expect(secondDetail.body.data.upcomingOccurrences.length).toBeGreaterThanOrEqual(1);

      // Skip second occurrence & verify history retained
      const skipRes = await request(app)
        .post(`/api/v1/personal-tasks/occurrences/${occs[1].id}/skip`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({});
      expect(skipRes.status).toBe(200);
      expect(skipRes.body.data.occurrence.status).toBe('SKIPPED');

      // Reschedule THIS_ONLY on third occurrence
      const shiftedThird = new Date(new Date(occs[2].scheduledFor).getTime() + 2 * 60 * 60 * 1000);
      const reschedRes = await request(app)
        .patch(`/api/v1/personal-tasks/occurrences/${occs[2].id}/reschedule`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          scope: 'THIS_ONLY',
          scheduledFor: shiftedThird.toISOString(),
          title: 'Read special chapter',
        });
      expect(reschedRes.status).toBe(200);
      expect(reschedRes.body.data.occurrence.isCustomized).toBe(true);
      expect(reschedRes.body.data.occurrence.title).toBe('Read special chapter');

      // Update ENTIRE_SERIES -> completed, skipped & customized occurrences must remain preserved!
      const updateSeries = await request(app)
        .patch(`/api/v1/personal-tasks/${taskId}/recurrence`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          scope: 'ENTIRE_SERIES',
          interval: 2,
          timeOfDayMinutes: 600,
        });
      expect(updateSeries.status).toBe(200);

      const postUpdateList = await request(app)
        .get(`/api/v1/personal-tasks/occurrences?taskId=${taskId}`)
        .set('Authorization', `Bearer ${emp1Token}`);
      interface OccRow {
        id: string;
        status: string;
        isCustomized: boolean;
        scheduledFor: string;
      }
      const postIds = new Map<string, OccRow>(
        (postUpdateList.body.data.occurrences as OccRow[]).map(o => [o.id, o]),
      );
      expect(postIds.get(occs[0].id)?.status).toBe('COMPLETED');
      expect(postIds.get(occs[1].id)?.status).toBe('SKIPPED');
      expect(postIds.get(occs[2].id)?.isCustomized).toBe(true);

      // Update THIS_AND_FUTURE starting from occs[3] -> preserves completed/skipped/customized earlier slots
      const futureList = (postUpdateList.body.data.occurrences as OccRow[]).filter(
        o => o.status === 'PENDING' && !o.isCustomized,
      );
      if (futureList.length > 0) {
        const splitUpdate = await request(app)
          .patch(`/api/v1/personal-tasks/${taskId}/recurrence`)
          .set('Authorization', `Bearer ${emp1Token}`)
          .send({
            scope: 'THIS_AND_FUTURE',
            effectiveFromOccurrenceId: futureList[0].id,
            timeOfDayMinutes: 660,
          });
        expect(splitUpdate.status).toBe(200);
      }

      // Pause & Resume
      const pauseRes = await request(app)
        .post(`/api/v1/personal-tasks/${taskId}/recurrence/pause`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(pauseRes.status).toBe(200);
      expect(pauseRes.body.data.recurrence.isActive).toBe(false);

      const resumeRes = await request(app)
        .post(`/api/v1/personal-tasks/${taskId}/recurrence/resume`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(resumeRes.status).toBe(200);
      expect(resumeRes.body.data.recurrence.isActive).toBe(true);

      // Delete recurrence series -> preserves completed/skipped historical records
      const stopRes = await request(app)
        .delete(`/api/v1/personal-tasks/${taskId}/recurrence`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(stopRes.status).toBe(200);
      expect(stopRes.body.data.historicalOccurrencesPreserved).toBe(true);

      const remainingOccs = await prisma.personalTaskOccurrence.findMany({
        where: { personalTaskId: taskId },
      });
      expect(remainingOccs.some(o => o.id === occs[0].id && o.status === 'COMPLETED')).toBe(true);
    });
  });

  describe('Reminders — CRUD, Snooze, Dismiss & Retry/Dead-Letter Worker + Concurrency', () => {
    it('supports full reminder lifecycle, worker retry/dead-letter, stale lock recovery, and duplicate prevention under concurrent workers', async () => {
      // Catch-up & concurrent worker duplicate prevention
      const pastStart = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      pastStart.setUTCHours(8, 0, 0, 0);
      const taskRes = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ title: 'Catch-up Habit' });
      const taskId = taskRes.body.data.task.id;

      const rec = await prisma.personalTaskRecurrence.create({
        data: {
          personalTaskId: taskId,
          ownerId: emp1Id,
          frequency: 'DAILY',
          interval: 1,
          weekdays: [],
          timeOfDayMinutes: 480,
          startDate: pastStart,
          timezone: 'UTC',
          horizonDays: 5,
          isActive: true,
        },
      });

      // Run two worker cycles concurrently -> must never throw or create duplicate occurrences
      const [c1, c2] = await Promise.all([
        runPersonalRecurrenceCycle({ defaultHorizonDays: 5 }),
        runPersonalRecurrenceCycle({ defaultHorizonDays: 5 }),
      ]);
      expect(c1.errors + c2.errors).toBe(0);
      expect(c1.claimedRecurrences + c2.claimedRecurrences).toBe(1);

      const generated = await prisma.personalTaskOccurrence.findMany({
        where: { recurrenceId: rec.id },
        orderBy: { scheduledFor: 'asc' },
      });
      expect(generated.length).toBeGreaterThanOrEqual(4); // Caught up past days + future days

      // Create, update, snooze, and dismiss reminder
      const futureOcc = generated[generated.length - 1];
      const remRes = await request(app)
        .post(`/api/v1/personal-tasks/occurrences/${futureOcc.id}/reminders`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ offsetType: 'MINUTES_15' });
      expect(remRes.status).toBe(201);
      const reminderId = remRes.body.data.reminder.id;

      // Update offset
      const patchRem = await request(app)
        .patch(`/api/v1/personal-tasks/reminders/${reminderId}`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ offsetType: 'HOURS_1' });
      expect(patchRem.status).toBe(200);
      expect(patchRem.body.data.reminder.offsetType).toBe('HOURS_1');

      // Snooze
      const snoozeRes = await request(app)
        .post(`/api/v1/personal-tasks/reminders/${reminderId}/snooze`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ minutes: 10 });
      expect(snoozeRes.status).toBe(200);
      expect(snoozeRes.body.data.reminder.status).toBe('SNOOZED');

      // Dismiss
      const dismissRes = await request(app)
        .post(`/api/v1/personal-tasks/reminders/${reminderId}/dismiss`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(dismissRes.status).toBe(200);
      expect(dismissRes.body.data.reminder.status).toBe('DISMISSED');

      // Worker Retry + Dead Letter test with failing PushProvider
      await prisma.deviceToken.create({
        data: {
          userId: emp1Id,
          fcmToken: 'test-device-token-123456',
          platform: 'android',
        },
      });
      const dueReminder = await prisma.personalTaskReminder.create({
        data: {
          occurrenceId: futureOcc.id,
          ownerId: emp1Id,
          offsetType: 'CUSTOM',
          reminderAt: new Date(Date.now() - 30_000),
          status: 'PENDING',
          maxAttempts: 2,
        },
      });

      const failingPush: PushProvider = {
        sendPush: async () => {
          throw new Error('Simulated FCM outage');
        },
      };

      const cycle1 = await runPersonalReminderCycle({ pushProvider: failingPush });
      expect(cycle1.failed).toBe(1);
      let row = await prisma.personalTaskReminder.findUniqueOrThrow({
        where: { id: dueReminder.id },
      });
      expect(row.status).toBe('FAILED');
      expect(row.attempts).toBe(1);

      // Force nextRetryAt into past to exercise attempt 2 -> DEAD_LETTER
      await prisma.personalTaskReminder.update({
        where: { id: dueReminder.id },
        data: { nextRetryAt: new Date(Date.now() - 1000) },
      });
      const cycle2 = await runPersonalReminderCycle({ pushProvider: failingPush });
      expect(cycle2.deadLettered).toBe(1);
      row = await prisma.personalTaskReminder.findUniqueOrThrow({
        where: { id: dueReminder.id },
      });
      expect(row.status).toBe('DEAD_LETTER');

      // Stale lock recovery test
      const stale = await prisma.personalTaskReminder.create({
        data: {
          occurrenceId: futureOcc.id,
          ownerId: emp1Id,
          offsetType: 'AT_TIME',
          reminderAt: new Date(Date.now() - 5000),
          status: 'PROCESSING',
          lastAttemptAt: new Date(Date.now() - 5 * 60 * 1000),
        },
      });
      const recovered = await recoverStalePersonalReminderLocks(2);
      expect(recovered).toBe(1);
      const staleAfter = await prisma.personalTaskReminder.findUniqueOrThrow({
        where: { id: stale.id },
      });
      expect(staleAfter.status).toBe('FAILED');
    });
  });

  describe('Strict Cross-User & Admin-vs-Employee Privacy Isolation', () => {
    it('forbids Admin and other Employees from reading or mutating personal recurrences, occurrences, or reminders and keeps org feeds clean', async () => {
      const taskRes = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          title: 'Private Medical Appointment',
          startAt: new Date(Date.now() + 3600_000).toISOString(),
          dueAt: new Date(Date.now() + 7200_000).toISOString(),
          reminders: [{ offsetType: 'MINUTES_15' }],
        });
      expect(taskRes.status).toBe(201);
      const taskId = taskRes.body.data.task.id;

      const recRes = await request(app)
        .post(`/api/v1/personal-tasks/${taskId}/recurrence`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          frequency: 'WEEKLY',
          interval: 1,
          weekdays: [1],
          timeOfDayMinutes: 600,
          startDate: new Date(Date.now() + 86400_000).toISOString(),
          timezone: 'UTC',
        });
      expect(recRes.status).toBe(201);

      const empOccs = await request(app)
        .get(`/api/v1/personal-tasks/occurrences?taskId=${taskId}`)
        .set('Authorization', `Bearer ${emp1Token}`);
      const occId = empOccs.body.data.occurrences[0].id;

      const remCreate = await request(app)
        .post(`/api/v1/personal-tasks/occurrences/${occId}/reminders`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ offsetType: 'MINUTES_10' });
      const remId = remCreate.body.data.reminder.id;

      // Admin trying to view/mutate Emp1 recurrence, occurrence, or reminder -> 403 FORBIDDEN
      for (const reqPromise of [
        request(app)
          .get(`/api/v1/personal-tasks/${taskId}/recurrence`)
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .post(`/api/v1/personal-tasks/${taskId}/recurrence/pause`)
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .get(`/api/v1/personal-tasks/occurrences/${occId}`)
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .post(`/api/v1/personal-tasks/occurrences/${occId}/complete`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({}),
        request(app)
          .post(`/api/v1/personal-tasks/reminders/${remId}/snooze`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ minutes: 5 }),
        request(app)
          .get(`/api/v1/personal-tasks/occurrences/${occId}`)
          .set('Authorization', `Bearer ${emp2Token}`),
      ]) {
        const res = await reqPromise;
        expect(res.status).toBe(403);
      }

      // Admin's own personal recurrence remains private to Admin (`adminId`)
      const adminPersonal = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Admin Own Reflection' });
      expect(adminPersonal.status).toBe(201);
      expect(adminId).toBeTruthy();

      // Org endpoints never contain personal task or reminder data
      const orgTasks = await request(app)
        .get('/api/v1/admin/tasks')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(orgTasks.body.data.tasks).toHaveLength(0);

      const orgActivity = await request(app)
        .get('/api/v1/admin/activity')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(JSON.stringify(orgActivity.body)).not.toContain('Medical Appointment');

      const perf = await request(app)
        .get(`/api/v1/admin/employees/${emp1Id}/performance`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(perf.body.data.metrics.totalTasks).toBe(0);
    });
  });
});
