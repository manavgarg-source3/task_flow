import express from 'express';
import request from 'supertest';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
  requireRole,
  requireSelfOrAdmin,
} from '../src/middleware/auth';
import { errorHandler } from '../src/middleware/errorHandler';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { sendSuccess } from '../src/utils/response';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Server-Side RBAC & Ownership Enforcement', () => {
  const testEnv = getTestEnv();
  const authenticateJwt = createAuthenticateJwt(testEnv);

  // Build an isolated test router exercising the exact RBAC middleware
  const app = express();
  app.use(express.json());
  app.get(
    '/admin-only',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
    (_req, res) => sendSuccess(res, { ok: true }),
  );
  app.post(
    '/admin-approve',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
    (_req, res) => sendSuccess(res, { approved: true }),
  );
  app.get(
    '/employees/:employeeId/data',
    authenticateJwt,
    requirePasswordChanged,
    requireSelfOrAdmin(req =>
      typeof req.params.employeeId === 'string'
        ? req.params.employeeId
        : undefined,
    ),
    (_req, res) => sendSuccess(res, { ok: true }),
  );
  app.use(errorHandler);

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('enforces Admin-only routes, approval restriction, and Employee ownership', async () => {
    const hash = await hashPassword('StrongPass123');
    const admin = await prisma.user.create({
      data: {
        email: 'admin@rbac.test',
        passwordHash: hash,
        fullName: 'Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const emp1 = await prisma.user.create({
      data: {
        email: 'emp1@rbac.test',
        passwordHash: hash,
        fullName: 'Emp 1',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const emp2 = await prisma.user.create({
      data: {
        email: 'emp2@rbac.test',
        passwordHash: hash,
        fullName: 'Emp 2',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });

    const adminToken = signAccessToken(admin.id, 'ADMIN', testEnv);
    const emp1Token = signAccessToken(emp1.id, 'EMPLOYEE', testEnv);

    // Admin allowed on Admin routes
    expect(
      (
        await request(app)
          .get('/admin-only')
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(200);

    // Employee rejected from Admin routes & approval endpoints (even if body tries to spoof role)
    const empAdminRes = await request(app)
      .get('/admin-only')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ role: 'ADMIN' });
    expect(empAdminRes.status).toBe(403);
    expect(empAdminRes.body.error.code).toBe('FORBIDDEN');

    const empApproveRes = await request(app)
      .post('/admin-approve')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ role: 'ADMIN', userId: admin.id });
    expect(empApproveRes.status).toBe(403);

    // Employee allowed on own resource, rejected on another employee's resource
    expect(
      (
        await request(app)
          .get(`/employees/${emp1.id}/data`)
          .set('Authorization', `Bearer ${emp1Token}`)
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .get(`/employees/${emp2.id}/data`)
          .set('Authorization', `Bearer ${emp1Token}`)
      ).status,
    ).toBe(403);
  });
});
