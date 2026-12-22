import request from 'supertest';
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
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import {
  closeExpiredSubmissionWindows,
  runMeetingSubmissionWindowCycle,
} from '../src/worker/meetingSubmissionWindowWorker';
import { runOutboxCycle } from '../src/worker/outboxWorker';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

class MockEmailProvider implements EmailProvider {
  public sent: SendEmailInput[] = [];
  public failNextCount = 0;

  async sendEmail(message: SendEmailInput): Promise<SendEmailResult> {
    if (this.failNextCount > 0) {
      this.failNextCount -= 1;
      throw new Error('Simulated temporary email provider outage');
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
        transientErrors: ['Simulated transient FCM failure'],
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

describe('Meeting Lifecycle, Agenda Submissions, Auto-Closure & Consolidated Report', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  let adminId = '';
  let adminToken = '';
  let otherOrgAdminToken = '';
  let emp1Id = '';
  let emp1Token = '';
  let emp2Id = '';
  let emp2Token = '';
  let emp3Id = '';
  let emp3Token = '';
  let departmentId = '';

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
        email: 'admin.agenda@cad.test',
        passwordHash: pwdHash,
        fullName: 'Director Admin',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;
    adminToken = signAccessToken(admin.id, admin.role, testEnv);

    const otherOrgAdmin = await prisma.user.create({
      data: {
        organizationId: '00000000-0000-0000-0000-000000000099',
        email: 'admin.other@other.test',
        passwordHash: pwdHash,
        fullName: 'Other Org Admin',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    otherOrgAdminToken = signAccessToken(
      otherOrgAdmin.id,
      otherOrgAdmin.role,
      testEnv,
    );

    const emp1 = await prisma.user.create({
      data: {
        email: 'alice.agenda@cad.test',
        passwordHash: pwdHash,
        fullName: 'Alice Verma',
        jobTitle: 'Senior Engineer',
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
        email: 'bob.agenda@cad.test',
        passwordHash: pwdHash,
        fullName: 'Bob Sharma',
        jobTitle: 'Product Lead',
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
        email: 'cara.uninvited@cad.test',
        passwordHash: pwdHash,
        fullName: 'Cara Uninvited',
        jobTitle: 'QA Analyst',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: adminId,
      },
    });
    emp3Id = emp3.id;
    emp3Token = signAccessToken(emp3.id, emp3.role, testEnv);

    const dept = await prisma.team.create({
      data: {
        name: 'Engineering Division',
        normalizedName: 'engineering division',
        status: 'ACTIVE',
        createdById: adminId,
        memberships: {
          create: [
            {
              employeeId: emp1Id,
              addedById: adminId,
              isPrimary: true,
              isActive: true,
            },
            {
              employeeId: emp2Id,
              addedById: adminId,
              isPrimary: true,
              isActive: true,
            },
          ],
        },
      },
    });
    departmentId = dept.id;

    await prisma.deviceToken.createMany({
      data: [
        { userId: adminId, fcmToken: 'fcm-agenda-admin', platform: 'android' },
        { userId: emp1Id, fcmToken: 'fcm-agenda-emp1', platform: 'android' },
        { userId: emp2Id, fcmToken: 'fcm-agenda-emp2', platform: 'ios' },
      ],
    });
  });

  it('manages draft creation/update, hides drafts from employees, validates dates/RBAC, and publishes idempotently', async () => {
    const now = Date.now();
    const startAt = new Date(now + 48 * 60 * 60 * 1000).toISOString();
    const endAt = new Date(now + 49 * 60 * 60 * 1000).toISOString();
    const opensAt = new Date(now - 60 * 1000).toISOString();
    const closesAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();

    // Employee cannot create draft meeting
    const empForbidden = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Forbidden Draft',
        startAt,
        endAt,
        participantIds: [emp1Id],
      });
    expect(empForbidden.status).toBe(403);

    // Invalid submission window (closesAt > startAt) rejected
    const invalidWindow = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Invalid Submission Window',
        startAt,
        endAt,
        submissionOpensAt: opensAt,
        submissionClosesAt: endAt,
        participantIds: [emp1Id],
      });
    expect(invalidWindow.status).toBe(400);

    // Invalid submission window (closesAt <= opensAt) rejected
    const invertedWindow = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Inverted Submission Window',
        startAt,
        endAt,
        submissionOpensAt: closesAt,
        submissionClosesAt: opensAt,
        participantIds: [emp1Id],
      });
    expect(invertedWindow.status).toBe(400);

    // Create draft meeting
    const draftRes = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Q4 Architecture Review',
        objective: 'Align on Q4 backend deliverables',
        description: 'Review system architecture and bottlenecks',
        departmentId,
        location: 'Boardroom A',
        meetingLink: 'https://meet.example.com/q4-arch',
        startAt,
        endAt,
        submissionOpensAt: opensAt,
        submissionClosesAt: closesAt,
        participantIds: [emp1Id],
      });
    expect(draftRes.status).toBe(201);
    const draft = draftRes.body.data.meeting;
    expect(draft.status).toBe('DRAFT');
    expect(draft.submissionStatus).toBe('NOT_OPEN');
    expect(draft.objective).toBe('Align on Q4 backend deliverables');
    expect(draft.departmentId).toBe(departmentId);
    expect(draft.meetingLink).toBe('https://meet.example.com/q4-arch');

    // Draft MUST NOT send notifications or reminders
    expect(
      await prisma.notification.count({ where: { meetingId: draft.id } }),
    ).toBe(0);
    expect(
      await prisma.meetingReminder.count({ where: { meetingId: draft.id } }),
    ).toBe(0);

    // Draft MUST NOT be visible to employees across any endpoint
    const myDrafts = await request(app)
      .get('/api/v1/meetings/my')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(myDrafts.status).toBe(200);
    expect(myDrafts.body.data.meetings).toHaveLength(0);

    const empDraftDetail = await request(app)
      .get(`/api/v1/meetings/my/${draft.id}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(empDraftDetail.status).toBe(404);

    const sharedDraftDetail = await request(app)
      .get(`/api/v1/meetings/${draft.id}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sharedDraftDetail.status).toBe(404);

    const draftSubmitRes = await request(app)
      .post(`/api/v1/meetings/${draft.id}/submissions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        submissionType: 'AGENDA',
        title: 'Cannot submit to draft',
        description: 'Should fail',
      });
    expect(draftSubmitRes.status).toBe(404);

    // Update draft silently (add emp2)
    const patchDraft = await request(app)
      .patch(`/api/v1/meetings/${draft.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Q4 Architecture & Scale Review',
        participantIds: [emp1Id, emp2Id],
      });
    expect(patchDraft.status).toBe(200);
    expect(patchDraft.body.data.meeting.participantCount).toBe(2);
    expect(
      await prisma.notification.count({ where: { meetingId: draft.id } }),
    ).toBe(0);

    // Cross-org admin cannot publish
    const crossOrgPublish = await request(app)
      .post(`/api/v1/meetings/${draft.id}/publish`)
      .set('Authorization', `Bearer ${otherOrgAdminToken}`);
    expect(crossOrgPublish.status).toBe(404);

    // Publish draft -> transitions to SCHEDULED + OPEN, queues notifications & reminders
    const pub1 = await request(app)
      .post(`/api/v1/meetings/${draft.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pub1.status).toBe(200);
    expect(pub1.body.data.meeting.status).toBe('SCHEDULED');
    expect(pub1.body.data.meeting.submissionStatus).toBe('OPEN');
    expect(pub1.body.data.meeting.publishedAt).toBeTruthy();

    // Idempotent publish retry MUST NOT duplicate notifications or reminders
    const pub2 = await request(app)
      .post(`/api/v1/meetings/${draft.id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pub2.status).toBe(200);

    const notifs = await prisma.notification.findMany({
      where: { meetingId: draft.id },
    });
    expect(notifs).toHaveLength(3); // emp1, emp2, admin confirmation

    // Outbox delivery sends Phase F invitation email with deadline
    const emailProvider = new MockEmailProvider();
    const pushProvider = new MockPushProvider();
    await runOutboxCycle({ emailProvider, pushProvider });
    const emp1Email = emailProvider.sent.find(
      e => e.to === 'alice.agenda@cad.test',
    );
    expect(emp1Email).toBeDefined();
    expect(emp1Email!.subject).toBe(
      'New Meeting Scheduled — Q4 Architecture & Scale Review',
    );
    expect(emp1Email!.text).toContain('Agenda submission closes:');
  });

  it('supports employee agenda submissions CRUD, isolates private submissions, and enforces deadline server-side', async () => {
    const now = Date.now();
    const startAt = new Date(now + 48 * 60 * 60 * 1000).toISOString();
    const endAt = new Date(now + 49 * 60 * 60 * 1000).toISOString();
    const opensAt = new Date(now - 60 * 1000).toISOString();
    const closesAt = new Date(now + 6 * 60 * 60 * 1000).toISOString();

    const createRes = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Product Roadmap Sync',
        objective: 'Gather agenda topics from engineering & product',
        departmentId,
        startAt,
        endAt,
        submissionOpensAt: opensAt,
        submissionClosesAt: closesAt,
        participantIds: [emp1Id, emp2Id],
      });
    const meetingId = createRes.body.data.meeting.id;

    await request(app)
      .post(`/api/v1/meetings/${meetingId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);

    // Uninvited employee (emp3) rejected
    const uninvitedDetail = await request(app)
      .get(`/api/v1/meetings/my/${meetingId}`)
      .set('Authorization', `Bearer ${emp3Token}`);
    expect(uninvitedDetail.status).toBe(403);

    const uninvitedSubmit = await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp3Token}`)
      .send({
        submissionType: 'AGENDA',
        title: 'Uninvited Topic',
        description: 'Should be blocked',
      });
    expect(uninvitedSubmit.status).toBe(403);

    // emp1 creates 2 submissions (AGENDA & SUGGESTION) + attachment ref
    const sub1Res = await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        submissionType: 'AGENDA',
        title: 'API Latency Optimization',
        description: 'Discuss DB query indexing and caching strategy',
        category: 'Performance',
        attachments: [
          { url: 'https://docs.example.com/latency-bench', label: 'Benchmark' },
        ],
        clientRequestId: 'sub-req-idemp-001',
      });
    expect(sub1Res.status).toBe(201);
    const sub1Id = sub1Res.body.data.submission.id;

    // Idempotent retry
    const sub1Dup = await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        submissionType: 'AGENDA',
        title: 'API Latency Optimization',
        description: 'Discuss DB query indexing and caching strategy',
        clientRequestId: 'sub-req-idemp-001',
      });
    expect(sub1Dup.status).toBe(201);
    expect(sub1Dup.body.data.submission.id).toBe(sub1Id);

    // Unsafe attachment URL rejected
    const badAttach = await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        submissionType: 'SUGGESTION',
        title: 'Bad link',
        description: 'Testing link security',
        attachments: [{ url: 'javascript:alert(1)' }],
      });
    expect(badAttach.status).toBe(400);

    const sub2Res = await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        submissionType: 'SUGGESTION',
        title: 'Reduce standup duration',
        description: 'Async updates twice a week',
      });
    expect(sub2Res.status).toBe(201);
    const sub2Id = sub2Res.body.data.submission.id;

    // emp2 submits a DISCUSSION_POINT
    const sub3Res = await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp2Token}`)
      .send({
        submissionType: 'DISCUSSION_POINT',
        title: 'Mobile Offline Queue',
        description: 'Handle intermittent network gracefully',
      });
    expect(sub3Res.status).toBe(201);

    // emp1's /meetings/my/:meetingId and /my-submissions MUST NOT expose emp2's submission
    const emp1MyDetail = await request(app)
      .get(`/api/v1/meetings/my/${meetingId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(emp1MyDetail.status).toBe(200);
    expect(emp1MyDetail.body.data.mySubmissions).toHaveLength(2);
    expect(
      emp1MyDetail.body.data.mySubmissions.some(
        (s: { employeeId: string }) => s.employeeId === emp2Id,
      ),
    ).toBe(false);

    const emp1MySubs = await request(app)
      .get(`/api/v1/meetings/${meetingId}/my-submissions`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(emp1MySubs.status).toBe(200);
    expect(emp1MySubs.body.data.submissions).toHaveLength(2);

    // emp2 CANNOT edit or delete emp1's submission
    const crossEdit = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/submissions/${sub1Id}`)
      .set('Authorization', `Bearer ${emp2Token}`)
      .send({ title: 'Hijacked' });
    expect(crossEdit.status).toBe(403);

    const crossDelete = await request(app)
      .delete(`/api/v1/meetings/${meetingId}/submissions/${sub1Id}`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(crossDelete.status).toBe(403);

    // emp1 edits sub1 and deletes sub2 before deadline
    const origSubmittedAt = sub1Res.body.data.submission.submittedAt;
    const editRes = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/submissions/${sub1Id}`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ title: 'API & DB Latency Optimization' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.submission.title).toBe(
      'API & DB Latency Optimization',
    );
    expect(editRes.body.data.submission.submittedAt).toBe(origSubmittedAt);

    const delRes = await request(app)
      .delete(`/api/v1/meetings/${meetingId}/submissions/${sub2Id}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(delRes.status).toBe(200);

    // Simulate deadline passed in DB WITHOUT running worker -> server MUST STILL reject!
    await prisma.meeting.update({
      where: { id: meetingId },
      data: {
        submissionClosesAt: new Date(Date.now() - 10_000),
        submissionStatus: 'OPEN',
      },
    });

    const lateSubmit = await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        submissionType: 'AGENDA',
        title: 'Late submission',
        description: 'Must be rejected even before worker runs',
      });
    expect(lateSubmit.status).toBe(400);

    const lateEdit = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/submissions/${sub1Id}`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ title: 'Late edit' });
    expect(lateEdit.status).toBe(400);

    const lateDelete = await request(app)
      .delete(`/api/v1/meetings/${meetingId}/submissions/${sub1Id}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(lateDelete.status).toBe(400);
  });

  it('auto-closes expired windows atomically (concurrent-safe + delayed recovery), sends reminders once, and generates accurate consolidated reports', async () => {
    const now = Date.now();
    const startAt = new Date(now + 48 * 60 * 60 * 1000).toISOString();
    const endAt = new Date(now + 49 * 60 * 60 * 1000).toISOString();
    const opensAt = new Date(now - 2 * 60 * 60 * 1000).toISOString();
    const closesAt = new Date(now + 60 * 60 * 1000).toISOString(); // within 2h reminder window

    const createRes = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Quarterly Engineering Townhall',
        objective: 'Consolidate team topics for Q4',
        departmentId,
        startAt,
        endAt,
        submissionOpensAt: opensAt,
        submissionClosesAt: closesAt,
        participantIds: [emp1Id, emp2Id, emp3Id], // 3 invited
      });
    const meetingId = createRes.body.data.meeting.id;

    await request(app)
      .post(`/api/v1/meetings/${meetingId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);

    // emp1 submits 2 items; emp2 submits 1 item; emp3 does NOT submit
    const s1 = await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        submissionType: 'AGENDA',
        title: 'CI/CD Pipeline Speedup',
        description: 'Parallelize test runners',
      });
    const s1Id = s1.body.data.submission.id;

    await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        submissionType: 'SUGGESTION',
        title: 'Weekly Tech Talks',
        description: '30-minute internal sharing sessions',
      });

    await request(app)
      .post(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${emp2Token}`)
      .send({
        submissionType: 'DISCUSSION_POINT',
        title: '=HYPERLINK("http://evil.example","FormulaCheck")',
        description: 'Verify CSV injection escaping and discussion tracking',
      });

    // Clear initial publish outbox & notifications tracking check
    const emailProvider = new MockEmailProvider();
    const pushProvider = new MockPushProvider();
    await runOutboxCycle({ emailProvider, pushProvider });
    emailProvider.sent = [];
    pushProvider.sent = [];

    // Run worker cycle BEFORE deadline -> sends submission reminder ONCE
    const remCycle1 = await runMeetingSubmissionWindowCycle({
      emailProvider,
      pushProvider,
      reminderMinutes: 120,
      now: new Date(now),
    });
    expect(remCycle1.remindersSent).toBe(1);
    expect(remCycle1.closed).toBe(0);

    // Running again MUST NOT send repeated reminders
    const remCycle2 = await runMeetingSubmissionWindowCycle({
      emailProvider,
      pushProvider,
      reminderMinutes: 120,
      now: new Date(now + 60_000),
    });
    expect(remCycle2.remindersSent).toBe(0);
    expect(
      await prisma.notification.count({
        where: { meetingId, type: 'MEETING_SUBMISSION_REMINDER' },
      }),
    ).toBe(3);

    // Simulate delayed scheduler recovery (worker runs 3 hours AFTER deadline)
    const afterDeadline = new Date(new Date(closesAt).getTime() + 3 * 60 * 60 * 1000);
    emailProvider.sent = [];
    pushProvider.sent = [];

    // Concurrent worker execution MUST close atomically once with zero duplicates
    const [closeA, closeB] = await Promise.all([
      closeExpiredSubmissionWindows('Asia/Kolkata', 25, afterDeadline),
      closeExpiredSubmissionWindows('Asia/Kolkata', 25, afterDeadline),
    ]);
    expect(closeA + closeB).toBe(1);

    // Dispatch outbox with a transient email failure to verify retry handling
    emailProvider.failNextCount = 1;
    await runOutboxCycle({ emailProvider, pushProvider, batchSize: 50 });
    await prisma.notificationOutbox.updateMany({
      where: { meetingId, status: 'FAILED' },
      data: { nextRetryAt: new Date(Date.now() - 1000) },
    });
    await runOutboxCycle({ emailProvider, pushProvider, batchSize: 50 });

    const closedNotifs = await prisma.notification.findMany({
      where: { meetingId, type: 'MEETING_SUBMISSION_CLOSED' },
    });
    expect(closedNotifs).toHaveLength(3); // emp1, emp2, emp3

    const reportReadyNotifs = await prisma.notification.findMany({
      where: { meetingId, type: 'MEETING_REPORT_READY' },
    });
    expect(reportReadyNotifs).toHaveLength(1); // organizer admin

    const adminReportEmail = emailProvider.sent.find(
      e =>
        e.to === 'admin.agenda@cad.test' &&
        e.subject.startsWith('Meeting Agenda Report Ready'),
    );
    expect(adminReportEmail).toBeDefined();
    expect(adminReportEmail!.text).toContain('Invited Participants: 3');
    expect(adminReportEmail!.text).toContain('Employees Participated: 2');
    expect(adminReportEmail!.text).toContain('Total Submissions: 3');

    // Admin reviews s1 -> preserves original title/description and records immutable review history
    const r1 = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/submissions/${s1Id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reviewStatus: 'UNDER_REVIEW',
        remarks: 'Checking with DevOps lead',
      });
    expect(r1.status).toBe(200);

    const r2 = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/submissions/${s1Id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reviewStatus: 'SHORTLISTED',
        remarks: 'Confirmed for Q4 agenda',
      });
    expect(r2.status).toBe(200);
    expect(r2.body.data.submission.title).toBe('CI/CD Pipeline Speedup');
    expect(r2.body.data.submission.description).toBe('Parallelize test runners');
    expect(r2.body.data.submission.reviewHistory).toHaveLength(2);
    expect(r2.body.data.submission.reviewHistory[0].newStatus).toBe('SHORTLISTED');
    expect(r2.body.data.submission.reviewHistory[1].newStatus).toBe('UNDER_REVIEW');

    // Employee CANNOT review submissions
    const empReviewAttempt = await request(app)
      .patch(`/api/v1/meetings/${meetingId}/submissions/${s1Id}/review`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ reviewStatus: 'SHORTLISTED' });
    expect(empReviewAttempt.status).toBe(403);

    // Consolidated Admin Report verification (emp1 submitted 2 items -> counts ONCE!)
    const reportRes = await request(app)
      .get(`/api/v1/meetings/${meetingId}/report?page=1&limit=2`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reportRes.status).toBe(200);
    const { summary, submissions } = reportRes.body.data;
    expect(summary.totalInvitedParticipants).toBe(3);
    expect(summary.employeesSubmittedCount).toBe(2);
    expect(summary.employeesNotSubmittedCount).toBe(1);
    expect(summary.totalSubmissions).toBe(3);
    expect(summary.countsByType).toEqual({
      AGENDA: 1,
      SUGGESTION: 1,
      DISCUSSION_POINT: 1,
    });
    expect(summary.notSubmittedEmployees.map((e: { employeeId: string }) => e.employeeId)).toEqual([
      emp3Id,
    ]);
    expect(submissions).toHaveLength(2);
    expect(reportRes.body.meta.total).toBe(3);
    expect(reportRes.body.meta.hasMore).toBe(true);

    // CSV export escapes formula injection
    const csvRes = await request(app)
      .get(`/api/v1/meetings/${meetingId}/report?format=csv`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain(`"'=HYPERLINK`);

    // Reopen submission window with reason & new future deadline
    const newDeadline = new Date(now + 12 * 60 * 60 * 1000).toISOString();
    const reopenRes = await request(app)
      .post(`/api/v1/meetings/${meetingId}/reopen-submissions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Allow late QA feedback',
        submissionClosesAt: newDeadline,
      });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.meeting.submissionStatus).toBe('OPEN');

    // Early closure requires confirmation
    const noConfirmClose = await request(app)
      .post(`/api/v1/meetings/${meetingId}/close-submissions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ confirm: false });
    expect(noConfirmClose.status).toBe(400);

    const earlyCloseRes = await request(app)
      .post(`/api/v1/meetings/${meetingId}/close-submissions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ confirm: true, reason: 'All teams submitted' });
    expect(earlyCloseRes.status).toBe(200);
    expect(earlyCloseRes.body.data.meeting.submissionStatus).toBe('CLOSED');

    // Cancel meeting preserves submissions & blocks reopening
    const cancelRes = await request(app)
      .post(`/api/v1/meetings/${meetingId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Postponed to next quarter' });
    expect(cancelRes.status).toBe(200);

    const reopenCancelled = await request(app)
      .post(`/api/v1/meetings/${meetingId}/reopen-submissions`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Should fail',
        submissionClosesAt: new Date(now + 20 * 60 * 60 * 1000).toISOString(),
      });
    expect(reopenCancelled.status).toBe(400);

    // Submissions preserved after cancellation
    const preservedSubs = await request(app)
      .get(`/api/v1/meetings/${meetingId}/submissions`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(preservedSubs.status).toBe(200);
    expect(preservedSubs.body.data.submissions).toHaveLength(3);
  });
});
