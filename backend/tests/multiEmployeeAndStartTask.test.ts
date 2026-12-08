import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Multi-Employee Assignments, Team Lead, Start Task & Notifications', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  async function seedUsers() {
    const hash = await hashPassword('Password123!');
    const admin = await prisma.user.create({
      data: {
        email: 'admin@team.test',
        passwordHash: hash,
        fullName: 'Admin User',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const rahul = await prisma.user.create({
      data: {
        email: 'rahul@team.test',
        passwordHash: hash,
        fullName: 'Rahul Sharma',
        jobTitle: 'Senior Developer',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const amit = await prisma.user.create({
      data: {
        email: 'amit@team.test',
        passwordHash: hash,
        fullName: 'Amit Kumar',
        jobTitle: 'UI Designer',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const outsider = await prisma.user.create({
      data: {
        email: 'outsider@team.test',
        passwordHash: hash,
        fullName: 'Outsider',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });

    return {
      admin,
      rahul,
      amit,
      outsider,
      adminToken: signAccessToken(admin.id, 'ADMIN', testEnv),
      rahulToken: signAccessToken(rahul.id, 'EMPLOYEE', testEnv),
      amitToken: signAccessToken(amit.id, 'EMPLOYEE', testEnv),
      outsiderToken: signAccessToken(outsider.id, 'EMPLOYEE', testEnv),
    };
  }

  it('creates multi-employee task with Team Lead, sends distinct notifications, and prevents duplicate assignments', async () => {
    const { rahul, amit, adminToken } = await seedUsers();

    // Duplicate employeeIds rejected
    const dupRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Website Redesign',
        description: 'Multi-employee test',
        assigneeIds: [rahul.id, rahul.id],
        teamLeadId: rahul.id,
        startDate: '2026-11-27T09:00:00.000Z',
        submissionDeadline: '2026-11-30T18:00:00.000Z',
      });
    expect(dupRes.status).toBe(400);

    // Invalid deadline earlier than startDate rejected
    const badDateRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Website Redesign',
        description: 'Invalid date test',
        assigneeIds: [rahul.id, amit.id],
        startDate: '2026-11-30T09:00:00.000Z',
        submissionDeadline: '2026-11-27T18:00:00.000Z',
      });
    expect(badDateRes.status).toBe(400);

    // Valid multi-employee creation with Team Lead
    const createRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Website Redesign',
        description: 'Revamp landing and dashboard',
        assigneeIds: [rahul.id, amit.id],
        teamLeadId: rahul.id,
        priority: 'HIGH',
        startDate: '2026-11-27T09:00:00.000Z',
        submissionDeadline: '2026-11-30T18:00:00.000Z',
      });
    expect(createRes.status).toBe(201);
    const task = createRes.body.data.task;
    expect(task.assignments).toHaveLength(2);
    expect(task.teamOverview.totalAssigned).toBe(2);

    // Both Team Lead and Team Member receive unified task assignment notification with task title
    const rahulNotif = await prisma.notification.findFirst({
      where: { userId: rahul.id, taskId: task.id },
    });
    const amitNotif = await prisma.notification.findFirst({
      where: { userId: amit.id, taskId: task.id },
    });
    expect(rahulNotif?.title).toBe('New Task Assigned: Website Redesign');
    expect(amitNotif?.title).toBe('New Task Assigned: Website Redesign');
  });

  it('supports assignment-specific Start Task, duplicate start rejection, individual progress/submissions, and confidentiality', async () => {
    const { rahul, amit, outsiderToken, adminToken, rahulToken, amitToken } = await seedUsers();

    const createRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'API Integration',
        description: 'Build endpoints and UI',
        assigneeIds: [rahul.id, amit.id],
        teamLeadId: rahul.id,
        startDate: '2026-11-27T09:00:00.000Z',
        submissionDeadline: '2026-12-01T18:00:00.000Z',
      });
    const taskId = createRes.body.data.task.id as string;

    // Unauthorized start rejected
    const unauthStart = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(unauthStart.status).toBe(404);

    // Amit starts his own assignment (even though Rahul is Team Lead)
    const amitStart = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${amitToken}`);
    expect(amitStart.status).toBe(200);
    expect(amitStart.body.data.status).toBe('IN_PROGRESS');

    // Duplicate start rejected
    const amitDupStart = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${amitToken}`);
    expect(amitDupStart.status).toBe(409);

    // Rahul is still NOT_STARTED independently
    const rahulDetail = await request(app)
      .get(`/api/v1/employee/tasks/${taskId}`)
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(rahulDetail.status).toBe(200);
    expect(rahulDetail.body.data.task.status).toBe('NOT_STARTED');

    // Amit submits work; Rahul must NOT see Amit's confidential submission
    const amitSubmit = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${amitToken}`)
      .send({
        completionDescription: 'Completed UI screens and tests',
        links: [{ url: 'https://github.com/org/repo/pull/1', label: 'PR' }],
      });
    expect(amitSubmit.status).toBe(201);

    const rahulAfterAmitSubmit = await request(app)
      .get(`/api/v1/employee/tasks/${taskId}`)
      .set('Authorization', `Bearer ${rahulToken}`);
    expect(rahulAfterAmitSubmit.body.data.task.submissions).toHaveLength(0);

    // Admin approves Amit's submission; parent task stays non-APPROVED until Rahul also completes
    const approveAmit = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ submissionId: amitSubmit.body.data.submission.id, closingNote: 'Great work' });
    expect(approveAmit.status).toBe(200);
    expect(approveAmit.body.data.status).not.toBe('APPROVED');
  });
});
