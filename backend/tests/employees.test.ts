import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import {
  createEmployee,
  employeeAuditRepo,
} from '../src/modules/employees/employees.service';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword, verifyPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Employee Management, Provisioning & Persistent Audit Logging', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  async function seedAdmin() {
    const hash = await hashPassword('AdminPass123');
    const admin = await prisma.user.create({
      data: {
        email: 'admin@emp.test',
        passwordHash: hash,
        fullName: 'Elena Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    return { admin, token: signAccessToken(admin.id, 'ADMIN', testEnv) };
  }

  it('creates employee with Argon2id hash, never returns password, and persists EMPLOYEE_CREATED audit', async () => {
    const { admin, token } = await seedAdmin();

    const createRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Marcus Vance',
        email: 'marcus@company.test',
        jobTitle: 'Project Specialist',
        initialPassword: 'TempPassword1',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.employee.role).toBe('EMPLOYEE');
    expect(createRes.body.data.employee.mustChangePassword).toBe(true);
    expect(createRes.body.data.employee.passwordHash).toBeUndefined();
    expect(createRes.body.data.temporaryPassword).toBeUndefined();
    expect(JSON.stringify(createRes.body)).not.toContain('TempPassword1');

    const empId = createRes.body.data.employee.id as string;

    // Stored only as Argon2id hash
    const dbEmp = await prisma.user.findUniqueOrThrow({ where: { id: empId } });
    expect(dbEmp.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(dbEmp.passwordHash, 'TempPassword1')).toBe(true);

    // Persistent audit record created & retrievable via Admin activity API
    const actRes = await request(app)
      .get('/api/v1/admin/activity?type=EMPLOYEES')
      .set('Authorization', `Bearer ${token}`);
    expect(actRes.status).toBe(200);
    expect(actRes.body.data.activities.length).toBe(1);
    expect(actRes.body.data.activities[0].type).toBe('EMPLOYEE_CREATED');
    expect(actRes.body.data.activities[0].actor.id).toBe(admin.id);
    expect(actRes.body.data.activities[0].targetUser.id).toBe(empId);

    // Duplicate email rejected
    const dupRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Marcus Clone',
        email: 'MARCUS@company.test',
        initialPassword: 'TempPassword1',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_EMAIL');
  });

  it('persists EMPLOYEE_PROFILE_UPDATED, EMPLOYEE_DEACTIVATED, and EMPLOYEE_ACTIVATED audit records', async () => {
    const { token } = await seedAdmin();

    const createRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName: 'Priya Nair',
        email: 'priya@company.test',
        jobTitle: 'Coordinator',
        initialPassword: 'TempPassword1',
      });
    const empId = createRes.body.data.employee.id as string;

    // Profile update
    const patchRes = await request(app)
      .patch(`/api/v1/admin/employees/${empId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ jobTitle: 'Senior Coordinator' });
    expect(patchRes.status).toBe(200);

    // Deactivate & re-activate
    const deactRes = await request(app)
      .patch(`/api/v1/admin/employees/${empId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isActive: false });
    expect(deactRes.status).toBe(200);

    const actRes = await request(app)
      .patch(`/api/v1/admin/employees/${empId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isActive: true });
    expect(actRes.status).toBe(200);

    const auditFeed = await request(app)
      .get('/api/v1/admin/activity?type=EMPLOYEES')
      .set('Authorization', `Bearer ${token}`);
    const types = auditFeed.body.data.activities.map(
      (a: { type: string }) => a.type,
    );
    expect(types).toEqual([
      'EMPLOYEE_ACTIVATED',
      'EMPLOYEE_DEACTIVATED',
      'EMPLOYEE_PROFILE_UPDATED',
      'EMPLOYEE_CREATED',
    ]);
  });

  it('rolls back employee creation if audit record creation fails', async () => {
    const { admin } = await seedAdmin();
    jest
      .spyOn(employeeAuditRepo, 'create')
      .mockRejectedValueOnce(new Error('Simulated audit DB failure'));

    await expect(
      createEmployee(
        {
          fullName: 'Rollback User',
          email: 'rollback@company.test',
          initialPassword: 'TempPassword1',
        },
        admin.id,
      ),
    ).rejects.toThrow('Simulated audit DB failure');

    // User must NOT exist in DB after transaction rollback
    const count = await prisma.user.count({
      where: { email: 'rollback@company.test' },
    });
    expect(count).toBe(0);
  });

  it('enforces first-login password setup and revokes sessions on deactivation', async () => {
    const { token: adminToken } = await seedAdmin();

    const createRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'David Chen',
        email: 'david@company.test',
        initialPassword: 'TempPassword1',
      });
    const empId = createRes.body.data.employee.id as string;

    // First login -> mustChangePassword = true -> blocked from normal protected routes
    const empLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'david@company.test',
      password: 'TempPassword1',
    });
    expect(empLogin.status).toBe(200);
    expect(empLogin.body.data.user.mustChangePassword).toBe(true);

    const blockedTasks = await request(app)
      .get('/api/v1/employee/tasks')
      .set('Authorization', `Bearer ${empLogin.body.data.accessToken}`);
    expect(blockedTasks.status).toBe(403);
    expect(blockedTasks.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Complete password setup
    await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${empLogin.body.data.accessToken}`)
      .send({ currentPassword: 'TempPassword1', newPassword: 'DavidStrong9' });

    const activeLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'david@company.test',
      password: 'DavidStrong9',
    });
    const empToken = activeLogin.body.data.accessToken as string;
    const empRefresh = activeLogin.body.data.refreshToken as string;

    // Employee cannot create another employee
    const forbiddenRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        fullName: 'Hacker',
        email: 'hack@company.test',
        initialPassword: 'TempPassword1',
      });
    expect(forbiddenRes.status).toBe(403);

    // Admin deactivates David
    await request(app)
      .patch(`/api/v1/admin/employees/${empId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });

    const meBlocked = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${empToken}`);
    expect(meBlocked.status).toBe(403);
    expect(meBlocked.body.error.code).toBe('ACCOUNT_DEACTIVATED');

    const refreshBlocked = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: empRefresh });
    expect(refreshBlocked.status).toBe(401);
  });
});
