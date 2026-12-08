import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Task Lifecycle, Versioned Submissions & Review APIs', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  async function seedActors() {
    const hash = await hashPassword('StrongPass123');
    const admin = await prisma.user.create({
      data: {
        email: 'admin@tasks.test',
        passwordHash: hash,
        fullName: 'Elena Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const emp1 = await prisma.user.create({
      data: {
        email: 'emp1@tasks.test',
        passwordHash: hash,
        fullName: 'Marcus Vance',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const emp2 = await prisma.user.create({
      data: {
        email: 'emp2@tasks.test',
        passwordHash: hash,
        fullName: 'Priya Nair',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const inactiveEmp = await prisma.user.create({
      data: {
        email: 'inactive@tasks.test',
        passwordHash: hash,
        fullName: 'Inactive User',
        role: 'EMPLOYEE',
        isActive: false,
        mustChangePassword: false,
      },
    });

    return {
      admin,
      emp1,
      emp2,
      inactiveEmp,
      adminToken: signAccessToken(admin.id, 'ADMIN', testEnv),
      emp1Token: signAccessToken(emp1.id, 'EMPLOYEE', testEnv),
      emp2Token: signAccessToken(emp2.id, 'EMPLOYEE', testEnv),
    };
  }

  it('validates task creation dates, assignee eligibility, and blocks Employee task creation', async () => {
    const { emp1, inactiveEmp, adminToken, emp1Token } = await seedActors();

    // Employee cannot create tasks
    const empCreate = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Unauthorized',
        description: 'Desc',
        assigneeId: emp1.id,
        startDate: '2026-11-26T09:00:00.000Z',
        submissionDeadline: '2026-11-28T18:00:00.000Z',
      });
    expect(empCreate.status).toBe(403);

    // Invalid dates (deadline < startDate)
    const badDates = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Bad Dates',
        description: 'Desc',
        assigneeId: emp1.id,
        startDate: '2026-11-29T09:00:00.000Z',
        submissionDeadline: '2026-11-28T18:00:00.000Z',
      });
    expect(badDates.status).toBe(400);

    // Inactive employee rejected
    const badAssignee = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Bad Assignee',
        description: 'Desc',
        assigneeId: inactiveEmp.id,
        startDate: '2026-11-26T09:00:00.000Z',
        submissionDeadline: '2026-11-28T18:00:00.000Z',
      });
    expect(badAssignee.status).toBe(400);
  });

  it('enforces full lifecycle, immutable v1->v2 submissions, review rules, and IDOR protection', async () => {
    const { emp1, adminToken, emp1Token, emp2Token } = await seedActors();

    // 1. Admin creates task with reference link
    const createRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Q4 Vendor Audit',
        description: 'Verify Q4 supplier invoices.',
        assigneeId: emp1.id,
        priority: 'HIGH',
        startDate: '2026-11-20T09:00:00.000Z',
        submissionDeadline: '2026-11-22T18:00:00.000Z', // past -> overdue
        referenceLinks: [
          { url: 'https://docs.google.com/spreadsheets/d/123', label: 'Master Sheet' },
        ],
      });
    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.task.id as string;
    expect(createRes.body.data.task.status).toBe('NOT_STARTED');
    expect(createRes.body.data.task.isOverdue).toBe(true);

    // Arbitrary status injection on editTask rejected
    const injectStatus = await request(app)
      .patch(`/api/v1/admin/tasks/${taskId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED' });
    expect(injectStatus.status).toBe(400);

    // IDOR: emp2 cannot view or start emp1's task
    expect(
      (
        await request(app)
          .get(`/api/v1/employee/tasks/${taskId}`)
          .set('Authorization', `Bearer ${emp2Token}`)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/employee/tasks/${taskId}/start`)
          .set('Authorization', `Bearer ${emp2Token}`)
      ).status,
    ).toBe(404);

    // Cannot submit directly from NOT_STARTED
    const skipStart = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        completionDescription: 'Skipping start',
        links: [{ url: 'https://drive.google.com/file/d/1' }],
      });
    expect(skipStart.status).toBe(409);

    // 2. Employee starts task -> IN_PROGRESS
    const startRes = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.status).toBe('IN_PROGRESS');

    // 3. Employee posts progress update
    const progRes = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/progress`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ remark: 'Reconciled Hub A and B', progressPercent: 60 });
    expect(progRes.status).toBe(200);

    // 4. Employee submits v1 -> SUBMITTED (overdue becomes false while awaiting review)
    const sub1Res = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        completionDescription: 'Initial audit complete',
        progressRemarks: 'Ready for review',
        links: [{ url: 'https://docs.google.com/spreadsheets/d/v1', label: 'Audit v1' }],
      });
    expect(sub1Res.status).toBe(201);
    expect(sub1Res.body.data.submission.version).toBe(1);

    // Cannot submit again while SUBMITTED
    const dupSub = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        completionDescription: 'Duplicate submit',
        links: [{ url: 'https://docs.google.com/spreadsheets/d/v1b' }],
      });
    expect(dupSub.status).toBe(409);

    // Employee cannot approve their own submission
    const empApprove = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({});
    expect(empApprove.status).toBe(403);

    // 5. Admin rejects v1 (feedback mandatory)
    const missingFeedback = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ feedback: 'no' });
    expect(missingFeedback.status).toBe(400);

    const rejectRes = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ feedback: 'Missing Warehouse C totals.' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.status).toBe('REJECTED');

    // Duplicate review on REJECTED task rejected
    const dupReview = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(dupReview.status).toBe(409);

    // 6. Employee resubmits -> creates immutable v2 while preserving v1
    const sub2Res = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        completionDescription: 'Added Warehouse C totals',
        links: [{ url: 'https://docs.google.com/spreadsheets/d/v2', label: 'Audit v2' }],
      });
    expect(sub2Res.status).toBe(201);
    expect(sub2Res.body.data.submission.version).toBe(2);

    // 7. Admin approves v2 -> APPROVED
    const approveRes = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ closingNote: 'Verified and approved.' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('APPROVED');

    // Approved task cannot accept edits or new submissions
    const editApproved = await request(app)
      .patch(`/api/v1/admin/tasks/${taskId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Should Fail' });
    expect(editApproved.status).toBe(409);

    // Inspect Admin task details: both v1 (REJECTED) and v2 (APPROVED) preserved!
    const detailsRes = await request(app)
      .get(`/api/v1/admin/tasks/${taskId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detailsRes.status).toBe(200);
    expect(detailsRes.body.data.task.isOverdue).toBe(false);
    expect(detailsRes.body.data.task.submissions.length).toBe(2);
    expect(detailsRes.body.data.task.submissions[0].version).toBe(2);
    expect(detailsRes.body.data.task.submissions[0].decision).toBe('APPROVED');
    expect(detailsRes.body.data.task.submissions[1].version).toBe(1);
    expect(detailsRes.body.data.task.submissions[1].decision).toBe('REJECTED');
    expect(detailsRes.body.data.task.submissions[1].adminFeedback).toBe(
      'Missing Warehouse C totals.',
    );
    expect(detailsRes.body.data.task.activities.length).toBeGreaterThanOrEqual(6);
  });

  it('supports reassignment (resetting IN_PROGRESS to NOT_STARTED) and cancellation', async () => {
    const { emp1, emp2, adminToken, emp1Token } = await seedActors();

    const createRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Reassignable Task',
        description: 'Test reassignment',
        assigneeId: emp1.id,
        startDate: '2026-11-26T09:00:00.000Z',
        submissionDeadline: '2026-11-29T18:00:00.000Z',
      });
    const taskId = createRes.body.data.task.id as string;

    await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${emp1Token}`);

    // Reassign to emp2 -> resets to NOT_STARTED
    const reassignRes = await request(app)
      .patch(`/api/v1/admin/tasks/${taskId}/reassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assigneeId: emp2.id });
    expect(reassignRes.status).toBe(200);
    expect(reassignRes.body.data.task.status).toBe('NOT_STARTED');
    expect(reassignRes.body.data.task.assignee.id).toBe(emp2.id);

    // Cancel task
    const cancelRes = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'No longer needed' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.task.status).toBe('CANCELLED');
  });
});
