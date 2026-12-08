import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Authentication, Sessions & First-Login Password Setup', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  async function seedUsers() {
    const adminHash = await hashPassword('AdminPass123');
    const empHash = await hashPassword('TempPass123');
    const disabledHash = await hashPassword('DisabledPass123');

    const admin = await prisma.user.create({
      data: {
        email: 'admin@taskflow.test',
        passwordHash: adminHash,
        fullName: 'Elena Admin',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });

    const employee = await prisma.user.create({
      data: {
        email: 'marcus@taskflow.test',
        passwordHash: empHash,
        fullName: 'Marcus Employee',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: true,
      },
    });

    const disabled = await prisma.user.create({
      data: {
        email: 'disabled@taskflow.test',
        passwordHash: disabledHash,
        fullName: 'Disabled User',
        role: 'EMPLOYEE',
        isActive: false,
        mustChangePassword: false,
      },
    });

    return { admin, employee, disabled };
  }

  it('logs in Admin and Employee, returning tokens without passwordHash', async () => {
    await seedUsers();

    const adminRes = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@taskflow.test',
      password: 'AdminPass123',
      deviceId: 'ios-1',
    });

    expect(adminRes.status).toBe(200);
    expect(adminRes.body.success).toBe(true);
    expect(adminRes.body.data.accessToken).toBeDefined();
    expect(adminRes.body.data.refreshToken).toBeDefined();
    expect(adminRes.body.data.user.role).toBe('ADMIN');
    expect(adminRes.body.data.user.passwordHash).toBeUndefined();

    const empRes = await request(app).post('/api/v1/auth/login').send({
      email: 'marcus@taskflow.test',
      password: 'TempPass123',
    });

    expect(empRes.status).toBe(200);
    expect(empRes.body.data.user.role).toBe('EMPLOYEE');
    expect(empRes.body.data.user.mustChangePassword).toBe(true);
  });

  it('rejects invalid credentials, missing credentials, and disabled accounts', async () => {
    await seedUsers();

    const missingRes = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@taskflow.test',
    });
    expect(missingRes.status).toBe(400);
    expect(missingRes.body.error.code).toBe('VALIDATION_ERROR');

    const badPassRes = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@taskflow.test',
      password: 'WrongPassword1',
    });
    expect(badPassRes.status).toBe(401);
    expect(badPassRes.body.error.code).toBe('UNAUTHORIZED');

    const disabledRes = await request(app).post('/api/v1/auth/login').send({
      email: 'disabled@taskflow.test',
      password: 'DisabledPass123',
    });
    expect(disabledRes.status).toBe(403);
    expect(disabledRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');
  });

  it('rejects expired and invalid access tokens', async () => {
    const { admin } = await seedUsers();

    const expiredToken = jwt.sign(
      { role: 'ADMIN' },
      testEnv.JWT_ACCESS_SECRET,
      {
        subject: admin.id,
        issuer: testEnv.JWT_ISSUER,
        audience: testEnv.JWT_AUDIENCE,
        expiresIn: '-10s',
      },
    );

    const expRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expRes.status).toBe(401);
    expect(expRes.body.error.code).toBe('TOKEN_EXPIRED');

    const invalidRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not-a-valid-jwt');
    expect(invalidRes.status).toBe(401);
    expect(invalidRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rotates refresh tokens and revokes all sessions on token reuse', async () => {
    const { admin } = await seedUsers();

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@taskflow.test',
      password: 'AdminPass123',
      deviceId: 'android-1',
    });
    const rt1 = loginRes.body.data.refreshToken as string;

    // Verify plaintext refresh token is not stored in DB
    const storedTokens = await prisma.refreshToken.findMany({
      where: { userId: admin.id },
    });
    expect(storedTokens.length).toBe(1);
    expect(storedTokens[0].tokenHash).not.toBe(rt1);

    // Rotate rt1 -> rt2
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rt1 });
    expect(refreshRes.status).toBe(200);
    const rt2 = refreshRes.body.data.refreshToken as string;
    expect(rt2).not.toBe(rt1);

    // Reuse rt1 -> triggers reuse detection and revokes rt2 as well!
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rt1 });
    expect(reuseRes.status).toBe(401);

    const retryRt2 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rt2 });
    expect(retryRt2.status).toBe(401);
  });

  it('supports logout, logout-all, and session revocation', async () => {
    await seedUsers();

    const login1 = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@taskflow.test',
      password: 'AdminPass123',
      deviceId: 'device-1',
    });
    const login2 = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@taskflow.test',
      password: 'AdminPass123',
      deviceId: 'device-2',
    });

    const sessionsRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${login1.body.data.accessToken}`);
    expect(sessionsRes.status).toBe(200);
    expect(sessionsRes.body.data.sessions.length).toBe(2);

    // Logout device-1
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${login1.body.data.accessToken}`)
      .send({ refreshToken: login1.body.data.refreshToken });
    expect(logoutRes.status).toBe(200);

    // Individual session revocation on device-2
    const remainingSessions = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${login2.body.data.accessToken}`);
    expect(remainingSessions.body.data.sessions.length).toBe(1);
    const device2SessionId = remainingSessions.body.data.sessions[0].id as string;

    // Login a 3rd session, then call logout-all
    const login3 = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@taskflow.test',
      password: 'AdminPass123',
      deviceId: 'device-3',
    });

    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${login3.body.data.accessToken}`);
    expect(logoutAllRes.status).toBe(200);
    expect(logoutAllRes.body.data.revokedCount).toBe(2);

    // Revoking already-revoked session returns 404
    const revokeAgain = await request(app)
      .delete(`/api/v1/auth/sessions/${device2SessionId}`)
      .set('Authorization', `Bearer ${login2.body.data.accessToken}`);
    expect(revokeAgain.status).toBe(404);

    // device-1 refresh token is revoked
    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login1.body.data.refreshToken });
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('enforces mandatory first-login password setup and password policy', async () => {
    await seedUsers();

    const empLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'marcus@taskflow.test',
      password: 'TempPass123',
    });
    const token = empLogin.body.data.accessToken as string;

    // Blocked from normal protected resources before completing password setup
    const blockedRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${token}`);
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Weak password rejected
    const weakRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'TempPass123', newPassword: 'weak' });
    expect(weakRes.status).toBe(400);
    expect(weakRes.body.error.code).toBe('VALIDATION_ERROR');

    // Valid password change succeeds and clears mustChangePassword
    const okRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'TempPass123', newPassword: 'NewStrongPass9' });
    expect(okRes.status).toBe(200);

    // Can now log in with new password and access protected routes
    const newLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'marcus@taskflow.test',
      password: 'NewStrongPass9',
    });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.data.user.mustChangePassword).toBe(false);

    const sessionsOk = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${newLogin.body.data.accessToken}`);
    expect(sessionsOk.status).toBe(200);
  });
});
