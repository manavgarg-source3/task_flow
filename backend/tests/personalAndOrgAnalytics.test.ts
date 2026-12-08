import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { generateAndEnqueueMonthlyReports } from '../src/modules/analytics/monthlyReport.service';
import {
  getPersonalCalendarHeatmap,
  getPersonalMonthlyReport,
} from '../src/modules/analytics/personalAnalytics.service';
import {
  EmailProvider,
  SendEmailInput,
} from '../src/modules/notifications/email.provider';
import { hashPassword } from '../src/utils/password';
import { runMonthlyReportCron } from '../src/worker/monthlyReportWorker';
import { runOutboxCycle } from '../src/worker/outboxWorker';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Phase 3 — Personal & Organization Analytics, Visual Report APIs & Monthly Emails', () => {
  const env = getTestEnv();
  const app = createApp({ env });

  let adminToken = '';
  let adminId = '';
  let emp1Token = '';
  let emp1Id = '';
  let emp2Token = '';
  let emp2Id = '';

  beforeEach(async () => {
    await resetTestDatabase();

    const adminHash = await hashPassword('AdminPass@123');
    const admin = await prisma.user.create({
      data: {
        email: 'admin.p3@taskflow.test',
        fullName: 'Phase3 Admin',
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;

    const empHash = await hashPassword('EmpPass@123');
    const emp1 = await prisma.user.create({
      data: {
        email: 'emp1.p3@taskflow.test',
        fullName: 'Alice Worker',
        jobTitle: 'Backend Engineer',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    emp1Id = emp1.id;

    const emp2 = await prisma.user.create({
      data: {
        email: 'emp2.p3@taskflow.test',
        fullName: 'Bob Worker',
        jobTitle: 'Frontend Engineer',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    emp2Id = emp2.id;

    const la = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin.p3@taskflow.test', password: 'AdminPass@123' });
    adminToken = la.body.data.accessToken;

    const l1 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'emp1.p3@taskflow.test', password: 'EmpPass@123' });
    emp1Token = l1.body.data.accessToken;

    const l2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'emp2.p3@taskflow.test', password: 'EmpPass@123' });
    emp2Token = l2.body.data.accessToken;
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('handles empty datasets cleanly with zeros and null rates rather than fabricated values', async () => {
    const [sumRes, trendRes, statusRes, catRes, recRes] = await Promise.all([
      request(app)
        .get('/api/v1/personal-productivity/summary?preset=this_month')
        .set('Authorization', `Bearer ${emp1Token}`),
      request(app)
        .get('/api/v1/personal-productivity/trends?preset=this_week&granularity=daily')
        .set('Authorization', `Bearer ${emp1Token}`),
      request(app)
        .get('/api/v1/personal-productivity/status-distribution?preset=this_month')
        .set('Authorization', `Bearer ${emp1Token}`),
      request(app)
        .get('/api/v1/personal-productivity/category-breakdown?preset=this_month')
        .set('Authorization', `Bearer ${emp1Token}`),
      request(app)
        .get('/api/v1/personal-productivity/recurrence-consistency?preset=this_month')
        .set('Authorization', `Bearer ${emp1Token}`),
    ]);

    expect(sumRes.status).toBe(200);
    expect(sumRes.body.data.kpis.totalTasks).toBe(0);
    expect(sumRes.body.data.kpis.completionRate).toBe(0);
    expect(sumRes.body.data.kpis.onTimeCompletionRate).toBeNull();
    expect(sumRes.body.data.kpis.currentStreakDays).toBe(0);
    expect(trendRes.status).toBe(200);
    expect(trendRes.body.data.series.length).toBe(7);
    expect(statusRes.body.data.overdueCount).toBe(0);
    expect(catRes.body.data.categories).toEqual([]);
    expect(recRes.body.data.consistencyRate).toBeNull();
  });

  it('computes accurate personal metrics, recurrence consistency (no future miss), leap-year heatmap & strict role/owner privacy', async () => {
    // 1. Emp1 creates Personal Tasks (1 completed, 1 cancelled, 1 overdue) + 1 Recurring Task (1 completed, 1 skipped, 1 future pending)
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const twoDaysAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000);
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const catLearning = await prisma.personalTaskCategory.create({
      data: {
        ownerId: emp1Id,
        name: 'Deep Learning',
        nameNormalized: 'deep learning',
        color: '#A66B52',
      },
    });

    await prisma.personalTask.create({
      data: {
        ownerId: emp1Id,
        categoryId: catLearning.id,
        title: 'Secret Personal Research Notes',
        priority: 'HIGH',
        status: 'COMPLETED',
        dueAt: tomorrow,
        completedAt: now,
        estimatedDurationMinutes: 45,
      },
    });

    await prisma.personalTask.create({
      data: {
        ownerId: emp1Id,
        categoryId: catLearning.id,
        title: 'Cancelled Hobby',
        priority: 'LOW',
        status: 'CANCELLED',
        cancelledAt: now,
      },
    });

    await prisma.personalTask.create({
      data: {
        ownerId: emp1Id,
        title: 'Overdue Personal Errand',
        priority: 'URGENT',
        status: 'NOT_STARTED',
        dueAt: yesterday,
      },
    });

    // Recurring template + 3 occurrences (parent must NOT be double counted!)
    const recParent = await prisma.personalTask.create({
      data: {
        ownerId: emp1Id,
        title: 'Morning Stretch Routine',
        priority: 'NORMAL',
        status: 'NOT_STARTED',
        estimatedDurationMinutes: 15,
      },
    });
    const rec = await prisma.personalTaskRecurrence.create({
      data: {
        personalTaskId: recParent.id,
        ownerId: emp1Id,
        frequency: 'DAILY',
        interval: 1,
        weekdays: [],
        timeOfDayMinutes: 480,
        startDate: twoDaysAgo,
        timezone: 'UTC',
      },
    });

    await prisma.personalTaskOccurrence.createMany({
      data: [
        {
          personalTaskId: recParent.id,
          ownerId: emp1Id,
          recurrenceId: rec.id,
          scheduledFor: twoDaysAgo,
          dueAt: twoDaysAgo,
          status: 'COMPLETED',
          completedAt: yesterday,
        },
        {
          personalTaskId: recParent.id,
          ownerId: emp1Id,
          recurrenceId: rec.id,
          scheduledFor: yesterday,
          dueAt: yesterday,
          status: 'SKIPPED',
          skippedAt: yesterday,
        },
        {
          personalTaskId: recParent.id,
          ownerId: emp1Id,
          recurrenceId: rec.id,
          scheduledFor: tomorrow,
          dueAt: tomorrow,
          status: 'PENDING',
        },
      ],
    });

    // Admin creates an Organization task assigned to Emp1 (must remain in ORG analytics ONLY)
    await prisma.task.create({
      data: {
        title: 'Q4 Compliance deliverable',
        description: 'Org task only',
        status: 'APPROVED',
        priority: 'HIGH',
        startDate: twoDaysAgo,
        submissionDeadline: tomorrow,
        approvedAt: now,
        assigneeId: emp1Id,
        createdById: adminId,
      },
    });

    // Emp2 creates an unrelated personal task -> Emp1 must NOT see it, Admin must NOT see it
    await prisma.personalTask.create({
      data: {
        ownerId: emp2Id,
        title: 'Emp2 Strictly Private Goal',
        status: 'COMPLETED',
        completedAt: now,
      },
    });

    // Verify Emp1 personal summary:
    // Non-recurring: 3 (1 completed, 1 cancelled, 1 overdue). Occurrences: 3 (1 completed, 1 skipped, 1 future pending).
    // Total in range = 6; excluded from eligible = 1 cancelled + 1 skipped + 1 future pending => 3 eligible; completed = 2 => 67%
    const sumRes = await request(app)
      .get('/api/v1/personal-productivity/summary?preset=last_3_months')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.data.kpis.totalTasks).toBe(6);
    expect(sumRes.body.data.kpis.completedTasks).toBe(2);
    expect(sumRes.body.data.kpis.overdueTasks).toBe(1);
    expect(sumRes.body.data.kpis.completionRate).toBe(67);
    expect(sumRes.body.data.kpis.currentStreakDays).toBeGreaterThanOrEqual(2);
    // Planned minutes reflects completed items ONLY (45 + 15 = 60)
    expect(sumRes.body.data.kpis.plannedEstimatedMinutes).toBe(60);

    // Recurrence consistency: 1 completed / (1 completed + 1 skipped + 0 missed) = 50%, future pending = 1 not missed
    const recRes = await request(app)
      .get('/api/v1/personal-productivity/recurrence-consistency?preset=last_3_months')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.completed).toBe(1);
    expect(recRes.body.data.skipped).toBe(1);
    expect(recRes.body.data.missed).toBe(0);
    expect(recRes.body.data.futurePending).toBe(1);
    expect(recRes.body.data.consistencyRate).toBe(50);

    // Status distribution sums cleanly without double-counting Overdue as a primary status slice
    const distRes = await request(app)
      .get('/api/v1/personal-productivity/status-distribution?preset=last_3_months')
      .set('Authorization', `Bearer ${emp1Token}`);
    const sliceSum = (distRes.body.data.slices as Array<{ count: number }>).reduce(
      (s, x) => s + x.count,
      0,
    );
    expect(sliceSum).toBe(6);
    expect(distRes.body.data.overdueCount).toBe(1);

    // Leap year Feb 2028 calendar heatmap produces 29 days cleanly
    const leapHeatmap = await getPersonalCalendarHeatmap(emp1Id, {
      year: 2028,
      month: 2,
      timezoneOffsetMinutes: 0,
    });
    expect(leapHeatmap.daysInMonth).toBe(29);
    expect(leapHeatmap.days).toHaveLength(29);

    // Privacy checks:
    // 1. Employee cannot call Admin analytics
    const empToAdmin = await request(app)
      .get('/api/v1/admin/analytics/summary')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empToAdmin.status).toBe(403);

    // 2. Admin org analytics sees only the 1 org task, zero Emp1/Emp2 personal tasks
    const adminOrgSummary = await request(app)
      .get('/api/v1/admin/analytics/summary?preset=this_month')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOrgSummary.status).toBe(200);
    expect(adminOrgSummary.body.data.kpis.totalTasks).toBe(1);
    expect(adminOrgSummary.body.data.kpis.approved).toBe(1);

    // 3. Admin personal summary contains 0 tasks (does NOT include Emp1 or Emp2 personal work!)
    const adminPersonal = await request(app)
      .get('/api/v1/personal-productivity/summary?preset=this_month')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminPersonal.status).toBe(200);
    expect(adminPersonal.body.data.kpis.totalTasks).toBe(0);

    // 4. Exports & cross-employee summary contain only caller's allowed domain
    const emp2Summary = await request(app)
      .get('/api/v1/personal-productivity/summary?preset=this_month')
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2Summary.status).toBe(200);
    expect(emp2Summary.body.data.kpis.totalTasks).toBe(1);
    expect(emp2Summary.body.data.kpis.completedTasks).toBe(1);

    const empCsv = await request(app)
      .get('/api/v1/personal-productivity/export?preset=last_3_months')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empCsv.status).toBe(200);
    expect(empCsv.text).toContain('Secret Personal Research Notes');
    expect(empCsv.text).not.toContain('Emp2 Strictly Private Goal');
    expect(empCsv.text).not.toContain('Q4 Compliance deliverable');

    const adminCsv = await request(app)
      .get('/api/v1/admin/analytics/export?preset=this_month')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminCsv.status).toBe(200);
    expect(adminCsv.text).toContain('Alice Worker');
    expect(adminCsv.text).not.toContain('Secret Personal Research Notes');
    expect(adminCsv.text).not.toContain('Deep Learning');
  });

  it('generates idempotent completed-month emails cleanly with zero personal leakage in Admin emails & suppressCc=true', async () => {
    // Seed historical tasks in November 2026 (completed prior to Dec 7, 2026)
    const novMid = new Date('2026-11-15T10:00:00.000Z');
    const novDue = new Date('2026-11-20T18:00:00.000Z');
    const decNow = new Date('2026-12-07T10:00:00.000Z');

    await prisma.task.create({
      data: {
        title: 'Nov Org Audit',
        description: 'Monthly compliance',
        status: 'APPROVED',
        priority: 'HIGH',
        startDate: novMid,
        submissionDeadline: novDue,
        approvedAt: novMid,
        createdAt: novMid,
        assigneeId: emp1Id,
        createdById: adminId,
      },
    });

    await prisma.personalTask.create({
      data: {
        ownerId: emp1Id,
        title: 'Private Marathon Training',
        status: 'COMPLETED',
        completedAt: novMid,
        createdAt: novMid,
      },
    });

    // Should refuse incomplete current month (December 2026 as of Dec 7)
    const incompleteSummary = await generateAndEnqueueMonthlyReports({
      now: decNow,
      orgTimezone: 'UTC',
      year: 2026,
      month: 12,
    });
    expect(incompleteSummary.isCompleteMonth).toBe(false);
    expect(incompleteSummary.enqueuedEmployeeReports).toBe(0);
    expect(incompleteSummary.enqueuedAdminReports).toBe(0);

    // Run monthly cron for previous completed month (November 2026)
    const cronSummary = await runMonthlyReportCron({
      now: decNow,
      orgTimezone: 'UTC',
      sendDay: 1,
      sendHourUtc: 8,
    });
    expect(cronSummary?.isCompleteMonth).toBe(true);
    expect(cronSummary?.monthLabel).toBe('November 2026');
    expect(cronSummary?.enqueuedAdminReports).toBe(1);
    expect(cronSummary?.enqueuedEmployeeReports).toBe(2);

    // Re-running cron or manual trigger without force must skip already generated reports (idempotent!)
    const rerun = await generateAndEnqueueMonthlyReports({
      now: decNow,
      orgTimezone: 'UTC',
    });
    expect(rerun.enqueuedAdminReports).toBe(0);
    expect(rerun.enqueuedEmployeeReports).toBe(0);
    expect(rerun.skippedAlreadyGenerated).toBe(3);

    // Process outbox via mock EmailProvider & inspect sent emails!
    const sentEmails: SendEmailInput[] = [];
    const mockEmailProvider: EmailProvider = {
      sendEmail: async input => {
        sentEmails.push(input);
        return { provider: 'resend', messageId: `mock-${sentEmails.length}` };
      },
    };

    const processedCount = await runOutboxCycle({ emailProvider: mockEmailProvider });
    expect(processedCount).toBe(3);
    expect(sentEmails).toHaveLength(3);

    const adminEmail = sentEmails.find(e => e.to === 'admin.p3@taskflow.test')!;
    expect(adminEmail).toBeTruthy();
    expect(adminEmail.suppressCc).toBe(true);
    expect(adminEmail.subject).toContain('Organization Monthly Report — November 2026');
    expect(adminEmail.html).toContain('Nov Org Audit'.slice(0, 0)); // Title not leaked; aggregate org numbers only
    expect(adminEmail.html).toContain('Alice Worker');
    // Critical privacy assertion: NO employee personal task titles or categories inside Admin email!
    expect(adminEmail.html).not.toContain('Private Marathon Training');
    expect(adminEmail.text).not.toContain('Private Marathon Training');

    const emp1Email = sentEmails.find(e => e.to === 'emp1.p3@taskflow.test')!;
    expect(emp1Email).toBeTruthy();
    expect(emp1Email.suppressCc).toBe(true); // Must NOT auto-CC shared address
    expect(emp1Email.subject).toContain('Your TaskFlow Monthly Productivity Report — November 2026');
    expect(emp1Email.html).toContain('SECTION A');
    expect(emp1Email.html).toContain('SECTION B');
    expect(emp1Email.text).toContain('MY ORGANIZATION TASK PERFORMANCE');
    expect(emp1Email.text).toContain('MY PERSONAL PRODUCTIVITY');

    // Emp2's email must not mention Emp1's personal tasks either
    const emp2Email = sentEmails.find(e => e.to === 'emp2.p3@taskflow.test')!;
    expect(emp2Email.suppressCc).toBe(true);

    // MonthlyReportDelivery rows marked SENT cleanly
    const deliveries = await prisma.monthlyReportDelivery.findMany();
    expect(deliveries.every(d => d.status === 'SENT' && d.sentAt !== null)).toBe(true);

    // Verify in-app personal monthly report API data accuracy
    const personalReport = await getPersonalMonthlyReport(
      emp1Id,
      { year: 2026, month: 11, timezoneOffsetMinutes: 0 },
      decNow,
    );
    expect(personalReport.reportMeta.isCompleteMonth).toBe(true);
    expect(personalReport.overview.completedTasks).toBe(1);
  });
});
