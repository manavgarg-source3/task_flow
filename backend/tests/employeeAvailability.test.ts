import crypto from 'crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Employee Availability & Break Management — Phase 1 Backend API & Isolation', () => {
  const env = getTestEnv();
  const app = createApp({ env });

  const ORG_A_ID = '00000000-0000-0000-0000-000000000001';
  const ORG_B_ID = '00000000-0000-0000-0000-000000000002';

  let adminAToken = '';
  let adminBToken = '';
  let aliceId = '';
  let aliceToken = '';
  let bobToken = '';
  let orgBEmpId = '';

  beforeAll(async () => {
    await resetTestDatabase();

    const adminHash = await hashPassword('AdminPass123!');
    await prisma.user.create({
      data: {
        organizationId: ORG_A_ID,
        email: 'avail.admin.a@taskflow.test',
        fullName: 'Org A Admin',
        jobTitle: 'Operations Lead',
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });

    await prisma.user.create({
      data: {
        organizationId: ORG_B_ID,
        email: 'avail.admin.b@taskflow.test',
        fullName: 'Org B Admin',
        jobTitle: 'Director',
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });

    const empHash = await hashPassword('EmpPass123!');
    const alice = await prisma.user.create({
      data: {
        organizationId: ORG_A_ID,
        email: 'alice.avail@taskflow.test',
        fullName: 'Alice Worker',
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
        organizationId: ORG_A_ID,
        email: 'bob.avail@taskflow.test',
        fullName: 'Bob Worker',
        jobTitle: 'QA Engineer',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });

    const orgBEmp = await prisma.user.create({
      data: {
        organizationId: ORG_B_ID,
        email: 'charlie.orgb@taskflow.test',
        fullName: 'Charlie OrgB',
        jobTitle: 'Designer',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    orgBEmpId = orgBEmp.id;

    const [aLogin, bLogin, aliceLogin, bobLogin] = await Promise.all([
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'avail.admin.a@taskflow.test', password: 'AdminPass123!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'avail.admin.b@taskflow.test', password: 'AdminPass123!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'alice.avail@taskflow.test', password: 'EmpPass123!' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: bob.email, password: 'EmpPass123!' }),
    ]);

    adminAToken = aLogin.body.data.accessToken;
    adminBToken = bLogin.body.data.accessToken;
    aliceToken = aliceLogin.body.data.accessToken;
    bobToken = bobLogin.body.data.accessToken;
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('1. Newly created employee initializes as UNCONFIRMED + OFFLINE and login does not auto-mark AVAILABLE', async () => {
    const createRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        fullName: 'New Hire',
        email: 'newhire.avail@taskflow.test',
        jobTitle: 'Analyst',
        initialPassword: 'TempPass123!',
      });

    expect(createRes.status).toBe(201);
    const createdId = createRes.body.data.employee.id;

    const dbAvail = await prisma.employeeAvailability.findUnique({
      where: { userId: createdId },
    });
    expect(dbAvail?.status).toBe('UNCONFIRMED');
    expect(dbAvail?.connectionStatus).toBe('OFFLINE');

    const initEvents = await prisma.employeeAvailabilityEvent.findMany({
      where: { userId: createdId },
    });
    expect(initEvents.map(e => e.eventType)).toContain('AVAILABILITY_INITIALIZED');

    // Alice already logged in via beforeAll, yet still must remain UNCONFIRMED until explicitly confirmed
    const meRes = await request(app)
      .get('/api/v1/availability/me')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.availability.workStatus).toBe('UNCONFIRMED');
    expect(meRes.body.data.activeBreak).toBeNull();
  });

  it('2. Employee marks Available and completes full break lifecycle with and without expectedReturnAt', async () => {
    const markRes = await request(app)
      .post('/api/v1/availability/me/available')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(markRes.status).toBe(200);
    expect(markRes.body.data.availability.workStatus).toBe('AVAILABLE');

    const expectedReturnAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const startRes = await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ breakType: 'LUNCH', expectedReturnAt });

    expect(startRes.status).toBe(201);
    expect(startRes.body.data.availability.workStatus).toBe('ON_BREAK');
    expect(startRes.body.data.activeBreak.breakType).toBe('LUNCH');
    expect(startRes.body.data.activeBreak.breakTypeLabel).toBe('Lunch Break');
    expect(startRes.body.data.activeBreak.expectedReturnAt).toBe(expectedReturnAt);

    // Duplicate start break must be rejected
    const dupRes = await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ breakType: 'TEA_BREAK' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('ALREADY_ON_BREAK');

    // Mark Available while on break must fail cleanly
    const availDuringBreak = await request(app)
      .post('/api/v1/availability/me/available')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(availDuringBreak.status).toBe(409);

    const backRes = await request(app)
      .post('/api/v1/availability/me/back-to-work')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(backRes.status).toBe(200);
    expect(backRes.body.data.availability.workStatus).toBe('AVAILABLE');
    expect(backRes.body.data.completedBreak.durationSeconds).toBeGreaterThanOrEqual(0);
    expect(backRes.body.data.completedBreak.returnedAt).toBeTruthy();

    // Duplicate Back to Work must fail cleanly
    const dupBackRes = await request(app)
      .post('/api/v1/availability/me/back-to-work')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(dupBackRes.status).toBe(409);
    expect(dupBackRes.body.error.code).toBe('NO_ACTIVE_BREAK');

    // Second break without expectedReturnAt preserves first session in history
    const secondBreak = await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ breakType: 'TEA_BREAK' });
    expect(secondBreak.status).toBe(201);
    expect(secondBreak.body.data.activeBreak.expectedReturnAt).toBeNull();

    const endSecond = await request(app)
      .post('/api/v1/availability/me/back-to-work')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(endSecond.status).toBe(200);

    const historyRes = await request(app)
      .get('/api/v1/availability/me/history')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.breaks.length).toBe(2);
    expect(historyRes.body.data.breaks[0].status).toBe('COMPLETED');
    expect(historyRes.body.data.breaks[1].status).toBe('COMPLETED');

    // Verify Admin in Org A received in-app + FCM outbox notifications while Org B Admin did not
    const orgANotifs = await prisma.notification.findMany({
      where: {
        type: { in: ['EMPLOYEE_BREAK_STARTED', 'EMPLOYEE_BREAK_ENDED'] },
        user: { organizationId: ORG_A_ID },
      },
    });
    const orgBNotifs = await prisma.notification.findMany({
      where: {
        type: { in: ['EMPLOYEE_BREAK_STARTED', 'EMPLOYEE_BREAK_ENDED'] },
        user: { organizationId: ORG_B_ID },
      },
    });
    expect(orgANotifs.length).toBe(4);
    expect(orgBNotifs.length).toBe(0);

    const outboxFcm = await prisma.notificationOutbox.findMany({
      where: {
        channel: 'FCM',
        eventType: { in: ['EMPLOYEE_BREAK_STARTED', 'EMPLOYEE_BREAK_ENDED'] },
      },
    });
    expect(outboxFcm.length).toBe(4);
  });

  it('3. Rejects invalid breakType and expectedReturnAt earlier than break start time', async () => {
    const invalidType = await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ breakType: 'INVALID_TYPE' });
    expect(invalidType.status).toBe(400);

    const pastTime = new Date(Date.now() - 10 * 60_000).toISOString();
    const invalidReturn = await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ breakType: 'PERSONAL', expectedReturnAt: pastTime });
    expect(invalidReturn.status).toBe(400);
  });

  it('4. Concurrent Start Break and concurrent Back to Work requests only allow one transition', async () => {
    const startPromises = [
      request(app)
        .post('/api/v1/availability/me/breaks')
        .set('Authorization', `Bearer ${bobToken}`)
        .send({ breakType: 'OTHER' }),
      request(app)
        .post('/api/v1/availability/me/breaks')
        .set('Authorization', `Bearer ${bobToken}`)
        .send({ breakType: 'LUNCH' }),
    ];

    const startResults = await Promise.all(startPromises);
    const startStatuses = startResults.map(r => r.status).sort();
    expect(startStatuses).toEqual([201, 409]);

    const backPromises = [
      request(app)
        .post('/api/v1/availability/me/back-to-work')
        .set('Authorization', `Bearer ${bobToken}`),
      request(app)
        .post('/api/v1/availability/me/back-to-work')
        .set('Authorization', `Bearer ${bobToken}`),
    ];

    const backResults = await Promise.all(backPromises);
    const backStatuses = backResults.map(r => r.status).sort();
    expect(backStatuses).toEqual([200, 409]);
  });

  it('5. Passing expected return time never auto-closes break or transitions to AVAILABLE', async () => {
    const soon = new Date(Date.now() + 250).toISOString();
    const res = await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ breakType: 'TEA_BREAK', expectedReturnAt: soon });
    expect(res.status).toBe(201);

    await new Promise(resolve => setTimeout(resolve, 400));

    const checkMe = await request(app)
      .get('/api/v1/availability/me')
      .set('Authorization', `Bearer ${bobToken}`);
    expect(checkMe.status).toBe(200);
    expect(checkMe.body.data.availability.workStatus).toBe('ON_BREAK');
    expect(checkMe.body.data.activeBreak).not.toBeNull();

    // Cleanly close Bob's break
    await request(app)
      .post('/api/v1/availability/me/back-to-work')
      .set('Authorization', `Bearer ${bobToken}`);
  });

  it('6. Enforces RBAC, organization isolation, and read-only Admin boundaries', async () => {
    // Employee blocked from Admin availability endpoints
    const empAdminList = await request(app)
      .get('/api/v1/admin/availability')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(empAdminList.status).toBe(403);

    // Admin blocked from Employee self endpoints
    const adminEmpMe = await request(app)
      .get('/api/v1/availability/me')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(adminEmpMe.status).toBe(403);

    // Admin A sees Org A employees only (not Org B employee)
    const orgAList = await request(app)
      .get('/api/v1/admin/availability')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(orgAList.status).toBe(200);
    const orgAIds = orgAList.body.data.employees.map(
      (e: { employeeId: string }) => e.employeeId,
    );
    expect(orgAIds).toContain(aliceId);
    expect(orgAIds).not.toContain(orgBEmpId);

    // Admin B cannot view Org A employee details
    const crossOrgDetail = await request(app)
      .get(`/api/v1/admin/availability/${aliceId}`)
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(crossOrgDetail.status).toBe(404);

    // Admin A can read Alice's history without any personal task data leakage
    const aliceDetail = await request(app)
      .get(`/api/v1/admin/availability/${aliceId}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(aliceDetail.status).toBe(200);
    expect(aliceDetail.body.data.history.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(aliceDetail.body.data)).not.toContain('personalTask');

    // Admin cannot mutate employee status via availability routes
    const adminMutateAttempt = await request(app)
      .post(`/api/v1/admin/availability/${aliceId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ status: 'AVAILABLE' });
    expect(adminMutateAttempt.status).toBe(404);
  });

  it('7. Deactivating employee while on break blocks actions while preserving break history', async () => {
    const empHash = await hashPassword('EmpPass123!');
    const tempEmp = await prisma.user.create({
      data: {
        organizationId: ORG_A_ID,
        email: `deact.${crypto.randomUUID().slice(0, 6)}@taskflow.test`,
        fullName: 'Deactivated MidBreak',
        passwordHash: empHash,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: tempEmp.email, password: 'EmpPass123!' });
    const empToken = loginRes.body.data.accessToken;

    const startRes = await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ breakType: 'PERSONAL' });
    expect(startRes.status).toBe(201);

    const deactRes = await request(app)
      .patch(`/api/v1/admin/employees/${tempEmp.id}/status`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ isActive: false });
    expect(deactRes.status).toBe(200);

    // Deactivated employee cannot perform availability actions
    const blockedReturn = await request(app)
      .post('/api/v1/availability/me/back-to-work')
      .set('Authorization', `Bearer ${empToken}`);
    expect(blockedReturn.status).toBe(403);
    expect(blockedReturn.body.error.code).toBe('ACCOUNT_DEACTIVATED');

    // Historical break session remains preserved in DB
    const detailAfterDeact = await request(app)
      .get(`/api/v1/admin/availability/${tempEmp.id}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(detailAfterDeact.status).toBe(200);
    expect(detailAfterDeact.body.data.history.length).toBe(1);
    expect(detailAfterDeact.body.data.employee.workStatus).toBe('ON_BREAK');
  });
});
