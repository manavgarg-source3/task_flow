import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Personal Productivity Module — Phase 1', () => {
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
        email: 'pp.admin@taskflow.test',
        fullName: 'Admin Owner',
        jobTitle: 'Operations Lead',
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;

    const empHash = await hashPassword('EmpPass123!');
    const alice = await prisma.user.create({
      data: {
        email: 'pp.alice@taskflow.test',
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
        email: 'pp.bob@taskflow.test',
        fullName: 'Bob Employee',
        jobTitle: 'Designer',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    bobId = bob.id;

    const [aLogin, alLogin, bLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        email: 'pp.admin@taskflow.test',
        password: 'AdminPass123!',
      }),
      request(app).post('/api/v1/auth/login').send({
        email: 'pp.alice@taskflow.test',
        password: 'EmpPass123!',
      }),
      request(app).post('/api/v1/auth/login').send({
        email: 'pp.bob@taskflow.test',
        password: 'EmpPass123!',
      }),
    ]);

    adminToken = aLogin.body.data.accessToken;
    aliceToken = alLogin.body.data.accessToken;
    bobToken = bLogin.body.data.accessToken;
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  describe('Categories', () => {
    let customCatId = '';

    it('1. Seeds 8 default categories idempotently per user and avoids duplicates', async () => {
      const res1 = await request(app)
        .get('/api/v1/personal-tasks/categories')
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(res1.status).toBe(200);
      expect(res1.body.data.categories).toHaveLength(8);

      // Re-calling from another device does not duplicate defaults
      const res2 = await request(app)
        .get('/api/v1/personal-tasks/categories')
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(res2.status).toBe(200);
      expect(res2.body.data.categories).toHaveLength(8);
    });

    it('2. Creates, updates, enforces case-insensitive uniqueness, and protects defaults', async () => {
      const createRes = await request(app)
        .post('/api/v1/personal-tasks/categories')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ name: 'Deep Work', color: '#A66B52', icon: 'zap' });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.category.name).toBe('Deep Work');
      customCatId = createRes.body.data.category.id;

      // Case-insensitive duplicate blocked
      const dupRes = await request(app)
        .post('/api/v1/personal-tasks/categories')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ name: '  deep   work ' });
      expect(dupRes.status).toBe(409);

      // Edit category
      const patchRes = await request(app)
        .patch(`/api/v1/personal-tasks/categories/${customCatId}`)
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ name: 'Focus Blocks', color: '#75816B' });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.category.name).toBe('Focus Blocks');

      // Other user & Admin cannot edit Alice's category
      const bobPatch = await request(app)
        .patch(`/api/v1/personal-tasks/categories/${customCatId}`)
        .set('Authorization', `Bearer ${bobToken}`)
        .send({ name: 'Hacked' });
      expect(bobPatch.status).toBe(403);

      const adminPatch = await request(app)
        .patch(`/api/v1/personal-tasks/categories/${customCatId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Admin Override' });
      expect(adminPatch.status).toBe(403);

      // Default category cannot be deleted
      const listRes = await request(app)
        .get('/api/v1/personal-tasks/categories')
        .set('Authorization', `Bearer ${aliceToken}`);
      const defaultCat = listRes.body.data.categories.find(
        (c: { isDefault: boolean }) => c.isDefault,
      );
      const delDefaultRes = await request(app)
        .delete(`/api/v1/personal-tasks/categories/${defaultCat.id}`)
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(delDefaultRes.status).toBe(409);
    });

    it('3. Deleting custom category unlinks tasks to uncategorized safely', async () => {
      const taskRes = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({
          title: 'Category deletion safety check',
          categoryId: customCatId,
        });
      expect(taskRes.status).toBe(201);
      const taskId = taskRes.body.data.task.id;

      const delRes = await request(app)
        .delete(`/api/v1/personal-tasks/categories/${customCatId}`)
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.data.reassignedToUncategorized).toBe(true);

      const fetchTask = await request(app)
        .get(`/api/v1/personal-tasks/${taskId}`)
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(fetchTask.status).toBe(200);
      expect(fetchTask.body.data.task.categoryId).toBeNull();
    });
  });

  describe('Creation Validation & Privacy Isolation', () => {
    let aliceTaskId = '';

    it('4. Rejects missing title, invalid priority, invalid dates, non-owned category, and client ownerId', async () => {
      const missingTitle = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ title: '   ' });
      expect(missingTitle.status).toBe(400);

      const badPriority = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ title: 'Valid Title', priority: 'CRITICAL' });
      expect(badPriority.status).toBe(400);

      const badDates = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({
          title: 'Bad Dates',
          startAt: '2026-12-10T10:00:00.000Z',
          dueAt: '2026-12-10T09:00:00.000Z',
        });
      expect(badDates.status).toBe(400);

      const clientOwnerId = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ title: 'Attempt assign other owner', ownerId: bobId });
      expect(clientOwnerId.status).toBe(400);

      const badCat = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({
          title: 'Missing cat',
          categoryId: '11111111-1111-4111-8111-111111111111',
        });
      expect(badCat.status).toBe(400);
    });

    it('5. Creates valid personal task (including optional/past dates) & enforces strict isolation against other employees and Admin', async () => {
      const catList = await request(app)
        .get('/api/v1/personal-tasks/categories')
        .set('Authorization', `Bearer ${aliceToken}`);
      const learningCatId = catList.body.data.categories.find(
        (c: { name: string }) => c.name === 'Learning',
      ).id;

      const createRes = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({
          title: 'Learn React Native Animations',
          description: 'Read docs and practice Reanimated transitions.',
          categoryId: learningCatId,
          priority: 'URGENT',
          startAt: '2026-12-01T08:00:00.000Z',
          dueAt: '2026-12-02T18:00:00.000Z',
          estimatedDurationMinutes: 90,
          clientRequestId: 'pp-create-req-1',
        });
      expect(createRes.status).toBe(201);
      aliceTaskId = createRes.body.data.task.id;
      expect(createRes.body.data.task.priority).toBe('URGENT');
      expect(createRes.body.data.task.status).toBe('NOT_STARTED');

      // Optional dates & uncategorized allowed
      const minimalRes = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({ title: 'Exercise 20 mins' });
      expect(minimalRes.status).toBe(201);
      expect(minimalRes.body.data.task.priority).toBe('NORMAL');
      expect(minimalRes.body.data.task.dueAt).toBeNull();

      // Cross-user isolation: Bob & Admin CANNOT read, update, complete, or delete Alice's personal task
      for (const [label, token] of [
        ['Bob', bobToken],
        ['Admin', adminToken],
      ] as const) {
        const getRes = await request(app)
          .get(`/api/v1/personal-tasks/${aliceTaskId}`)
          .set('Authorization', `Bearer ${token}`);
        expect({ label, status: getRes.status }).toEqual({ label, status: 403 });

        const patchRes = await request(app)
          .patch(`/api/v1/personal-tasks/${aliceTaskId}`)
          .set('Authorization', `Bearer ${token}`)
          .send({ title: 'Tampered' });
        expect(patchRes.status).toBe(403);

        const completeRes = await request(app)
          .post(`/api/v1/personal-tasks/${aliceTaskId}/complete`)
          .set('Authorization', `Bearer ${token}`);
        expect(completeRes.status).toBe(403);

        const delRes = await request(app)
          .delete(`/api/v1/personal-tasks/${aliceTaskId}`)
          .set('Authorization', `Bearer ${token}`);
        expect(delRes.status).toBe(403);
      }

      // Personal tasks never appear in organization Task/Activity/Performance endpoints
      const adminOrgTasks = await request(app)
        .get('/api/v1/admin/tasks')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminOrgTasks.status).toBe(200);
      expect(adminOrgTasks.body.data.tasks).toHaveLength(0);

      const adminActivity = await request(app)
        .get('/api/v1/admin/activity')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminActivity.status).toBe(200);
      expect(adminActivity.body.data.activities).toHaveLength(0);

      const empPerf = await request(app)
        .get(`/api/v1/admin/employees/${aliceId}/performance`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(empPerf.status).toBe(200);
      expect(empPerf.body.data.metrics.totalTasks).toBe(0);

      // Admin can create and manage own personal tasks independently
      const adminPersonal = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Admin Personal Goal' });
      expect(adminPersonal.status).toBe(201);
      const adminList = await request(app)
        .get('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminList.body.data.tasks).toHaveLength(1);
      expect(adminList.body.data.tasks[0].title).toBe('Admin Personal Goal');
      expect(adminId).toBeTruthy();
    });
  });

  describe('Lifecycle, History & Filtering', () => {
    it('6. Supports start, complete, reopen (preserving history), cancel, invalid transitions, and delete', async () => {
      const createRes = await request(app)
        .post('/api/v1/personal-tasks')
        .set('Authorization', `Bearer ${bobToken}`)
        .send({ title: 'Draft reading notes' });
      expect(createRes.status).toBe(201);
      const id = createRes.body.data.task.id;

      // Start + duplicate idempotent start
      const start1 = await request(app)
        .post(`/api/v1/personal-tasks/${id}/start`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(start1.status).toBe(200);
      expect(start1.body.data.task.status).toBe('IN_PROGRESS');

      const startDup = await request(app)
        .post(`/api/v1/personal-tasks/${id}/start`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(startDup.status).toBe(200);

      // Complete + duplicate idempotent complete
      const complete1 = await request(app)
        .post(`/api/v1/personal-tasks/${id}/complete`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(complete1.status).toBe(200);
      expect(complete1.body.data.task.status).toBe('COMPLETED');
      expect(complete1.body.data.task.completedAt).toBeTruthy();

      const completeDup = await request(app)
        .post(`/api/v1/personal-tasks/${id}/complete`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(completeDup.status).toBe(200);

      // Cannot cancel already completed task
      const badCancel = await request(app)
        .post(`/api/v1/personal-tasks/${id}/cancel`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(badCancel.status).toBe(409);

      // Reopen preserves historical activity and clears completedAt
      const reopenRes = await request(app)
        .post(`/api/v1/personal-tasks/${id}/reopen`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(reopenRes.status).toBe(200);
      expect(reopenRes.body.data.task.status).toBe('NOT_STARTED');
      expect(reopenRes.body.data.task.completedAt).toBeNull();

      const detailRes = await request(app)
        .get(`/api/v1/personal-tasks/${id}`)
        .set('Authorization', `Bearer ${bobToken}`);
      const activityTypes = detailRes.body.data.activities.map(
        (a: { activityType: string }) => a.activityType,
      );
      expect(activityTypes).toEqual(
        expect.arrayContaining([
          'TASK_CREATED',
          'TASK_STARTED',
          'TASK_COMPLETED',
          'TASK_REOPENED',
        ]),
      );

      // Cancel then verify cannot complete directly without reopen
      const cancelRes = await request(app)
        .post(`/api/v1/personal-tasks/${id}/cancel`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.task.status).toBe('CANCELLED');

      const badComplete = await request(app)
        .post(`/api/v1/personal-tasks/${id}/complete`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(badComplete.status).toBe(409);

      // Delete own task
      const delRes = await request(app)
        .delete(`/api/v1/personal-tasks/${id}`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(delRes.status).toBe(200);
    });
  });
});
