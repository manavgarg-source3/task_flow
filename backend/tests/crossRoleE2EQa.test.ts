import http from 'http';
import request from 'supertest';
import { io as createClientSocket, Socket as ClientSocket } from 'socket.io-client';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import {
  EmailProvider,
  SendEmailInput,
  SendEmailResult,
} from '../src/modules/notifications/email.provider';
import {
  PushProvider,
  SendPushInput,
  SendPushResult,
} from '../src/modules/notifications/fcm.provider';
import { createSocketServer, RealtimeServerHandle } from '../src/realtime/socketServer';
import { registerMeetingRealtimeTransport } from '../src/realtime/meetingEvents';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { runDeadlineScan } from '../src/worker/deadlineScheduler';
import { runMeetingSubmissionWindowCycle } from '../src/worker/meetingSubmissionWindowWorker';
import { runOutboxCycle } from '../src/worker/outboxWorker';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

class MockEmailProvider implements EmailProvider {
  public sent: SendEmailInput[] = [];
  public failNextCount = 0;

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    if (this.failNextCount > 0) {
      this.failNextCount -= 1;
      throw new Error('Simulated temporary email provider failure');
    }
    this.sent.push(messageWithSafeClone(input));
    return { provider: 'resend', messageId: `qa-email-${this.sent.length}` };
  }
}

function messageWithSafeClone(input: SendEmailInput): SendEmailInput {
  return { ...input };
}

class MockPushProvider implements PushProvider {
  public sent: SendPushInput[] = [];
  public failNextCount = 0;

  async sendPush(input: SendPushInput): Promise<SendPushResult> {
    if (this.failNextCount > 0) {
      this.failNextCount -= 1;
      return {
        successCount: 0,
        invalidTokens: [],
        transientErrors: ['Simulated transient push error'],
      };
    }
    this.sent.push({ ...input, tokens: [...input.tokens], data: { ...input.data } });
    return {
      successCount: input.tokens.length,
      invalidTokens: [],
      transientErrors: [],
    };
  }
}

function connectSocket(port: number, token: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const client = createClientSocket(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    const timer = setTimeout(() => {
      client.disconnect();
      reject(new Error('Timed out connecting QA socket'));
    }, 5000);
    client.once('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.once('connect_error', err => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('TaskFlow Complete Cross-Role End-to-End QA (Admin <-> Employee)', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  let server!: http.Server;
  let realtime!: RealtimeServerHandle;
  let port = 0;

  beforeAll(async () => {
    await resetTestDatabase();
    server = http.createServer(app);
    realtime = createSocketServer(server, testEnv);
    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    registerMeetingRealtimeTransport(null);
    if (realtime) {
      await realtime.close();
    }
    if (server && server.listening) {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
    await disconnectPrisma();
  });

  async function seedActors() {
    const pwdHash = await hashPassword('QaPass@2026');
    const admin = await prisma.user.create({
      data: {
        email: 'qa.admin@cad.test',
        passwordHash: pwdHash,
        fullName: 'QA Admin',
        role: 'ADMIN',
        jobTitle: 'Director',
        mustChangePassword: false,
      },
    });
    const emp1 = await prisma.user.create({
      data: {
        email: 'qa.emp1@cad.test',
        passwordHash: pwdHash,
        fullName: 'QA Invited One',
        role: 'EMPLOYEE',
        jobTitle: 'Engineer',
        mustChangePassword: false,
      },
    });
    const emp2 = await prisma.user.create({
      data: {
        email: 'qa.emp2@cad.test',
        passwordHash: pwdHash,
        fullName: 'QA Invited Two',
        role: 'EMPLOYEE',
        jobTitle: 'Analyst',
        mustChangePassword: false,
      },
    });
    const emp3 = await prisma.user.create({
      data: {
        email: 'qa.outsider@cad.test',
        passwordHash: pwdHash,
        fullName: 'QA Outsider',
        role: 'EMPLOYEE',
        jobTitle: 'Specialist',
        mustChangePassword: false,
      },
    });

    const team = await prisma.team.create({
      data: {
        name: 'QA Engineering',
        normalizedName: 'qa engineering',
        description: 'Cross-role QA team',
        createdById: admin.id,
        leadEmployeeId: emp1.id,
      },
    });
    await prisma.teamMembership.createMany({
      data: [
        { teamId: team.id, employeeId: emp1.id, isPrimary: true, addedById: admin.id },
        { teamId: team.id, employeeId: emp2.id, isPrimary: true, addedById: admin.id },
      ],
    });

    await prisma.deviceToken.createMany({
      data: [
        { userId: admin.id, fcmToken: 'qa-fcm-admin-1', platform: 'ANDROID' },
        { userId: emp1.id, fcmToken: 'qa-fcm-emp1-1', platform: 'ANDROID' },
        { userId: emp2.id, fcmToken: 'qa-fcm-emp2-1', platform: 'ANDROID' },
      ],
    });

    return { admin, emp1, emp2, emp3, team };
  }

  it('1. Verifies full auth lifecycle, token rotation/logout, RBAC, and strict cross-role privacy boundaries', async () => {
    const { admin, emp1, emp2, emp3 } = await seedActors();

    // Real login flow for Admin & Employee
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: 'QaPass@2026' });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.data.accessToken as string;

    const empLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: emp1.email, password: 'QaPass@2026' });
    expect(empLogin.status).toBe(200);
    const empToken = empLogin.body.data.accessToken as string;
    const empRefresh = empLogin.body.data.refreshToken as string;

    // Refresh rotates refresh token; reusing old refresh fails
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: empRefresh });
    expect(refreshRes.status).toBe(200);
    const rotatedRefresh = refreshRes.body.data.refreshToken as string;
    expect(rotatedRefresh).not.toBe(empRefresh);

    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: empRefresh });
    expect(reuseRes.status).toBe(401);

    // Invalid/tampered JWT rejected
    const badJwt = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(badJwt.status).toBe(401);

    // Employee blocked from Admin APIs
    expect(
      (
        await request(app)
          .get('/api/v1/admin/dashboard')
          .set('Authorization', `Bearer ${empToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/admin/meetings')
          .set('Authorization', `Bearer ${empToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/admin/employees')
          .set('Authorization', `Bearer ${empToken}`)
          .send({ fullName: 'X', email: 'x@cad.test', password: 'Password123!' })
      ).status,
    ).toBe(403);

    // Create private PersonalTask as emp1; verify Admin & emp3 cannot inspect or modify it
    const ptCreate = await request(app)
      .post('/api/v1/personal-tasks')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ title: 'Private medical appointment', priority: 'HIGH' });
    expect(ptCreate.status).toBe(201);
    const privateTaskId = ptCreate.body.data.task.id as string;

    const adminReadPrivate = await request(app)
      .get(`/api/v1/personal-tasks/${privateTaskId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect([403, 404]).toContain(adminReadPrivate.status);

    const outsiderToken = signAccessToken(emp3.id, 'EMPLOYEE', testEnv);
    const outsiderCompletePrivate = await request(app)
      .post(`/api/v1/personal-tasks/${privateTaskId}/complete`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect([403, 404]).toContain(outsiderCompletePrivate.status);

    // Admin org tasks and dashboard never leak private personal task
    const adminTasks = await request(app)
      .get('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminTasks.status).toBe(200);
    expect(JSON.stringify(adminTasks.body)).not.toContain('Private medical appointment');

    // Re-login emp2 to verify clean logout invalidates refresh token
    const emp2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: emp2.email, password: 'QaPass@2026' });
    const emp2Access = emp2Login.body.data.accessToken as string;
    const emp2Refresh = emp2Login.body.data.refreshToken as string;
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${emp2Access}`)
      .send({ refreshToken: emp2Refresh });
    expect(logoutRes.status).toBe(200);
    const postLogoutRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: emp2Refresh });
    expect(postLogoutRefresh.status).toBe(401);
  });

  it('2. Executes full Admin -> Employee -> Admin Meeting lifecycle with Socket.IO, Outbox Email/Push, Review, Auto-Closure & CSV Report', async () => {
    const { admin, emp1, emp2, emp3, team } = await seedActors();
    const adminToken = signAccessToken(admin.id, 'ADMIN', testEnv);
    const emp1Token = signAccessToken(emp1.id, 'EMPLOYEE', testEnv);
    const emp2Token = signAccessToken(emp2.id, 'EMPLOYEE', testEnv);
    const outsiderToken = signAccessToken(emp3.id, 'EMPLOYEE', testEnv);

    const emailProvider = new MockEmailProvider();
    const pushProvider = new MockPushProvider();

    const adminSocket = await connectSocket(port, adminToken);
    const emp1Socket = await connectSocket(port, emp1Token);
    const outsiderSocket = await connectSocket(port, outsiderToken);

    const emp1Events: Array<{ event: string; payload: unknown }> = [];
    const outsiderEvents: Array<{ event: string; payload: unknown }> = [];
    emp1Socket.on('meeting:published', payload =>
      emp1Events.push({ event: 'meeting:published', payload }),
    );
    emp1Socket.on('meeting:submissions_closed', payload =>
      emp1Events.push({ event: 'meeting:submissions_closed', payload }),
    );
    outsiderSocket.on('meeting:published', payload =>
      outsiderEvents.push({ event: 'meeting:published', payload }),
    );

    try {
      const now = Date.now();
      const opensAt = new Date(now - 60_000).toISOString();
      const closesAt = new Date(now + 45 * 60_000).toISOString();
      const startAt = new Date(now + 4 * 60 * 60_000).toISOString();
      const endAt = new Date(now + 5 * 60 * 60_000).toISOString();

      // Admin creates DRAFT meeting
      const createRes = await request(app)
        .post('/api/v1/meetings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: 'Q1 Roadmap Review',
          description: 'Align deliverables across teams.',
          objective: 'Finalize Q1 milestones',
          departmentId: team.id,
          participantIds: [emp1.id, emp2.id],
          startAt,
          endAt,
          location: 'Conf Room A',
          externalUrl: 'https://meet.example.com/q1-roadmap',
          submissionOpensAt: opensAt,
          submissionClosesAt: closesAt,
        });
      expect(createRes.status).toBe(201);
      const meetingId = createRes.body.data.meeting.id as string;
      expect(createRes.body.data.meeting.status).toBe('DRAFT');

      // Draft must NOT be visible to employees or uninvited outsiders
      const empMyBefore = await request(app)
        .get('/api/v1/meetings/my')
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(empMyBefore.status).toBe(200);
      expect(empMyBefore.body.data.meetings).toHaveLength(0);

      // Admin publishes meeting (test idempotent second publish too)
      const pub1 = await request(app)
        .post(`/api/v1/meetings/${meetingId}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(pub1.status).toBe(200);
      expect(pub1.body.data.meeting.status).toBe('SCHEDULED');
      expect(pub1.body.data.meeting.submissionStatus).toBe('OPEN');

      const pub2 = await request(app)
        .post(`/api/v1/meetings/${meetingId}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(pub2.status).toBe(200);

      // Wait briefly for Socket.IO delivery
      await new Promise<void>(r => setTimeout(r, 120));
      expect(emp1Events.some(e => e.event === 'meeting:published')).toBe(true);
      expect(outsiderEvents).toHaveLength(0);

      // Flush Outbox and confirm zero duplicate invite emails (2 participant invites + 1 admin confirmation, even after idempotent pub2)
      await runOutboxCycle({ emailProvider, pushProvider, batchSize: 50 });
      const meetingEmails = emailProvider.sent.filter(e =>
        e.subject.includes('Q1 Roadmap Review'),
      );
      expect(meetingEmails).toHaveLength(3);
      const participantInviteEmails = meetingEmails.filter(e => e.to !== admin.email);
      expect(participantInviteEmails.map(e => e.to).sort()).toEqual(
        [emp1.email, emp2.email].sort(),
      );
      expect(pushProvider.sent.some(p => p.data?.meetingId === meetingId)).toBe(true);

      // Outsider blocked from reading or submitting
      const outsiderRead = await request(app)
        .get(`/api/v1/meetings/my/${meetingId}`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      expect([403, 404]).toContain(outsiderRead.status);
      const outsiderSub = await request(app)
        .post(`/api/v1/meetings/${meetingId}/submissions`)
        .set('Authorization', `Bearer ${outsiderToken}`)
        .send({
          submissionType: 'AGENDA',
          title: 'Sneak agenda',
          description: 'Should fail',
        });
      expect(outsiderSub.status).toBe(403);

      // Invited Employee 1 opens notifications, marks read, submits 3 items, edits 1, deletes 1
      const empNotifs = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(empNotifs.status).toBe(200);
      const inviteNotif = empNotifs.body.data.notifications.find(
        (n: { meetingId?: string }) => n.meetingId === meetingId,
      );
      expect(inviteNotif).toBeTruthy();

      const subAgenda = await request(app)
        .post(`/api/v1/meetings/${meetingId}/submissions`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          submissionType: 'AGENDA',
          title: 'API latency targets',
          description: 'Review p95 budget across services.',
          attachments: [{ url: 'https://docs.example.com/perf', label: 'Perf Doc' }],
        });
      expect(subAgenda.status).toBe(201);
      const agendaId = subAgenda.body.data.submission.id as string;

      const subSuggestion = await request(app)
        .post(`/api/v1/meetings/${meetingId}/submissions`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          submissionType: 'SUGGESTION',
          title: 'Add load test gate',
          description: 'Initial text',
        });
      expect(subSuggestion.status).toBe(201);
      const suggestionId = subSuggestion.body.data.submission.id as string;

      const subPoint = await request(app)
        .post(`/api/v1/meetings/${meetingId}/submissions`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          submissionType: 'DISCUSSION_POINT',
          title: 'Temporary point',
          description: 'Will delete before close',
        });
      expect(subPoint.status).toBe(201);
      const pointId = subPoint.body.data.submission.id as string;

      const editRes = await request(app)
        .patch(`/api/v1/meetings/${meetingId}/submissions/${suggestionId}`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ description: 'Updated suggestion description' });
      expect(editRes.status).toBe(200);
      expect(editRes.body.data.submission.description).toBe(
        'Updated suggestion description',
      );

      // Employee 2 cannot edit Employee 1's submission
      const crossEdit = await request(app)
        .patch(`/api/v1/meetings/${meetingId}/submissions/${agendaId}`)
        .set('Authorization', `Bearer ${emp2Token}`)
        .send({ title: 'Tampered' });
      expect(crossEdit.status).toBe(403);

      // Employee 1 deletes temporary discussion point
      const delRes = await request(app)
        .delete(`/api/v1/meetings/${meetingId}/submissions/${pointId}`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(delRes.status).toBe(200);

      // Employee 2 submits 1 Discussion Point so both participants submitted (3 active total)
      const emp2Sub = await request(app)
        .post(`/api/v1/meetings/${meetingId}/submissions`)
        .set('Authorization', `Bearer ${emp2Token}`)
        .send({
          submissionType: 'DISCUSSION_POINT',
          title: 'Release cadence',
          description: 'Biweekly train review',
        });
      expect(emp2Sub.status).toBe(201);

      // Admin reviews submissions & preserves original text
      const r1 = await request(app)
        .patch(`/api/v1/meetings/${meetingId}/submissions/${agendaId}/review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reviewStatus: 'UNDER_REVIEW', remarks: 'Good metric focus' });
      expect(r1.status).toBe(200);

      const r2 = await request(app)
        .patch(`/api/v1/meetings/${meetingId}/submissions/${agendaId}/review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reviewStatus: 'SHORTLISTED', remarks: 'Included in slide deck' });
      expect(r2.status).toBe(200);
      expect(r2.body.data.submission.title).toBe('API latency targets');
      expect(r2.body.data.submission.reviewHistory).toHaveLength(2);

      // Auto-closure worker closes window cleanly when past deadline, emits Socket.IO & report email
      emailProvider.sent = [];
      const futureCloseNow = new Date(Date.parse(closesAt) + 60_000);
      const cycle = await runMeetingSubmissionWindowCycle({
        now: futureCloseNow,
        emailProvider,
        pushProvider,
      });
      expect(cycle.closed).toBe(1);

      // Idempotent second worker cycle does not double-close
      const cycle2 = await runMeetingSubmissionWindowCycle({
        now: futureCloseNow,
        emailProvider,
        pushProvider,
      });
      expect(cycle2.closed).toBe(0);

      await new Promise<void>(r => setTimeout(r, 120));
      expect(emp1Events.some(e => e.event === 'meeting:submissions_closed')).toBe(true);

      // Admin report email & participant closure emails sent
      expect(emailProvider.sent.some(e => e.to === admin.email)).toBe(true);
      expect(emailProvider.sent.some(e => e.to === emp1.email)).toBe(true);

      // Late submission & edit rejected post-closure
      const lateSub = await request(app)
        .post(`/api/v1/meetings/${meetingId}/submissions`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          submissionType: 'AGENDA',
          title: 'Too late',
          description: 'Past deadline',
        });
      expect([400, 409]).toContain(lateSub.status);

      // Consolidated JSON & CSV Report Verification
      const reportJson = await request(app)
        .get(`/api/v1/meetings/${meetingId}/report?format=json`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(reportJson.status).toBe(200);
      const summary = reportJson.body.data.summary;
      expect(summary.totalInvitedParticipants).toBe(2);
      expect(summary.employeesSubmittedCount).toBe(2);
      expect(summary.employeesNotSubmittedCount).toBe(0);
      expect(summary.countsByType).toEqual({
        AGENDA: 1,
        SUGGESTION: 1,
        DISCUSSION_POINT: 1,
      });

      const reportCsv = await request(app)
        .get(`/api/v1/meetings/${meetingId}/report?format=csv`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(reportCsv.status).toBe(200);
      expect(reportCsv.text).toContain('API latency targets');
      expect(reportCsv.text).toContain('SHORTLISTED');
      expect(reportCsv.text).not.toContain('Temporary point');

      // Reopen window -> requires reason + valid future deadline
      const newClose = new Date(Date.now() + 90 * 60_000).toISOString();
      const reopenRes = await request(app)
        .post(`/api/v1/meetings/${meetingId}/reopen-submissions`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Extra team input needed', submissionClosesAt: newClose });
      expect(reopenRes.status).toBe(200);
      expect(reopenRes.body.data.meeting.submissionStatus).toBe('OPEN');

      // Cancel meeting preserves records while stopping new submissions
      const cancelRes = await request(app)
        .post(`/api/v1/meetings/${meetingId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Rescheduling for exec visit' });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.meeting.status).toBe('CANCELLED');
      const postCancelSub = await request(app)
        .post(`/api/v1/meetings/${meetingId}/submissions`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({
          submissionType: 'AGENDA',
          title: 'After cancel',
          description: 'Must reject',
        });
      expect([400, 409]).toContain(postCancelSub.status);
    } finally {
      adminSocket.disconnect();
      emp1Socket.disconnect();
      outsiderSocket.disconnect();
    }
  });

  it('3. Verifies Organization Task lifecycle (single & collaborative batch), deadline scan, dashboard counts, My Day checkbox + outbox retry', async () => {
    const { admin, emp1, emp2, emp3 } = await seedActors();
    const adminToken = signAccessToken(admin.id, 'ADMIN', testEnv);
    const emp1Token = signAccessToken(emp1.id, 'EMPLOYEE', testEnv);
    const emp2Token = signAccessToken(emp2.id, 'EMPLOYEE', testEnv);
    const emp3Token = signAccessToken(emp3.id, 'EMPLOYEE', testEnv);

    // Individual multi-employee batch task (2 independent Task rows + AssignmentGroup)
    const batchCreate = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetType: 'MULTIPLE_EMPLOYEES',
        assigneeIds: [emp1.id, emp2.id],
        executionMode: 'INDIVIDUAL',
        title: 'Security Baseline Verification',
        description: 'Verify OWASP controls across APIs',
        priority: 'HIGH',
        startDate: new Date(Date.now() - 60 * 60_000).toISOString(),
        submissionDeadline: new Date(Date.now() + 6 * 60 * 60_000).toISOString(),
      });
    expect(batchCreate.status).toBe(201);
    const createdTaskIds = batchCreate.body.data.createdTaskIds as string[];
    expect(createdTaskIds).toHaveLength(2);
    const batchDbTasks = await prisma.task.findMany({
      where: { id: { in: createdTaskIds } },
      select: { id: true, assigneeId: true },
    });
    const emp1TaskId = batchDbTasks.find(t => t.assigneeId === emp1.id)!.id;
    const emp2TaskId = batchDbTasks.find(t => t.assigneeId === emp2.id)!.id;

    // Cross-employee protection: emp3 cannot start/progress emp1's task
    const outsiderStart = await request(app)
      .post(`/api/v1/employee/tasks/${emp1TaskId}/start`)
      .set('Authorization', `Bearer ${emp3Token}`)
      .send({});
    expect([403, 404]).toContain(outsiderStart.status);

    // emp1 starts, progresses, and submits; emp2's task stays NOT_STARTED
    expect(
      (
        await request(app)
          .post(`/api/v1/employee/tasks/${emp1TaskId}/start`)
          .set('Authorization', `Bearer ${emp1Token}`)
          .send({})
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/employee/tasks/${emp1TaskId}/progress`)
          .set('Authorization', `Bearer ${emp1Token}`)
          .send({ progressPercent: 60, remark: 'Auth verified' })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/employee/tasks/${emp1TaskId}/submit`)
          .set('Authorization', `Bearer ${emp1Token}`)
          .send({ completionDescription: 'Initial submission ready' })
      ).status,
    ).toBe(201);

    const emp2Details = await request(app)
      .get(`/api/v1/employee/tasks/${emp2TaskId}`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2Details.status).toBe(200);
    expect(emp2Details.body.data.task.status).toBe('NOT_STARTED');

    // Admin rejects with feedback -> emp1 resubmits -> Admin approves
    const rejectRes = await request(app)
      .post(`/api/v1/admin/tasks/${emp1TaskId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ feedback: 'Attach link evidence for QA' });
    expect(rejectRes.status).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/v1/employee/tasks/${emp1TaskId}/submit`)
          .set('Authorization', `Bearer ${emp1Token}`)
          .send({
            completionDescription: 'Updated with link evidence',
            links: [{ url: 'https://docs.example.com/audit', label: 'Audit' }],
          })
      ).status,
    ).toBe(201);
    const approveRes = await request(app)
      .post(`/api/v1/admin/tasks/${emp1TaskId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ closingNote: 'Verified and approved' });
    expect(approveRes.status).toBe(200);

    // Dashboard metrics reflect 1 completed, 1 notStarted
    const dashRes = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.metrics.completed).toBe(1);
    expect(dashRes.body.data.metrics.notStarted).toBe(1);

    // Admin activity feed records task lifecycle events for mobile normalization
    const actRes = await request(app)
      .get('/api/v1/admin/activity')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(actRes.status).toBe(200);
    expect(Array.isArray(actRes.body.data.activities)).toBe(true);
    expect(actRes.body.data.activities.length).toBeGreaterThanOrEqual(4);

    // Deadline scan enqueues reminder once (deduplicated) for emp2TaskId
    const scan1 = await runDeadlineScan(24, new Date());
    expect(scan1.remindersEnqueued).toBe(1);
    const scan2 = await runDeadlineScan(24, new Date());
    expect(scan2.remindersEnqueued).toBe(0);

    // Personal Productivity / My Day complete -> reopen cycle stays separate from org metrics
    const pCreate = await request(app)
      .post('/api/v1/personal-tasks')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Daily inbox zero',
        dueAt: new Date(Date.now() + 3600_000).toISOString(),
        priority: 'NORMAL',
      });
    expect(pCreate.status).toBe(201);
    const pTaskId = pCreate.body.data.task.id as string;
    const pComplete = await request(app)
      .post(`/api/v1/personal-tasks/${pTaskId}/complete`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(pComplete.status).toBe(200);
    expect(pComplete.body.data.task.status).toBe('COMPLETED');
    const pReopen = await request(app)
      .post(`/api/v1/personal-tasks/${pTaskId}/reopen`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(pReopen.status).toBe(200);
    expect(pReopen.body.data.task.status).toBe('NOT_STARTED');

    // Org analytics unaffected by PersonalTask completions
    const dashAfterPersonal = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashAfterPersonal.body.data.metrics.completed).toBe(1);

    // Outbox retry simulation on temporary email provider error
    const emailProvider = new MockEmailProvider();
    emailProvider.failNextCount = 1;
    await runOutboxCycle({ emailProvider, batchSize: 5 });
    const failedCount = await prisma.notificationOutbox.count({
      where: { status: 'FAILED', attempts: { gte: 1 } },
    });
    expect(failedCount).toBeGreaterThanOrEqual(1);
    await prisma.notificationOutbox.updateMany({
      where: { status: 'FAILED' },
      data: { nextRetryAt: new Date(Date.now() - 1000) },
    });
    await runOutboxCycle({ emailProvider, batchSize: 50 });
    expect(emailProvider.sent.length).toBeGreaterThanOrEqual(1);
  });
});
