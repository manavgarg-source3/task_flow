import http from 'http';
import request from 'supertest';
import { io as createClient, Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { expireStalePresenceSessions } from '../src/modules/availability/availability.service';
import { createSocketServer, RealtimeServerHandle } from '../src/realtime/socketServer';
import { AvailabilityRealtimeEventPayload } from '../src/realtime/availabilityEvents';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

function connectSocket(url: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const sock = createClient(url, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    sock.once('connect', () => resolve(sock));
    sock.once('connect_error', err => reject(err));
  });
}

function waitForEvent<T>(
  socket: Socket,
  eventName: string,
  predicate: (p: T) => boolean,
  timeoutMs = 4000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timeout waiting for ${eventName}`));
    }, timeoutMs);
    const handler = (payload: T) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(eventName, handler);
      resolve(payload);
    };
    socket.on(eventName, handler);
  });
}

describe('Employee Live Presence & Online/Offline Sessions', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  let httpServer: http.Server;
  let realtime: RealtimeServerHandle;
  let serverUrl = '';

  beforeAll(async () => {
    httpServer = http.createServer(app);
    realtime = createSocketServer(httpServer, testEnv);
    await new Promise<void>(resolve => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address() as { port: number };
        serverUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await realtime.close();
    await new Promise<void>(resolve => httpServer.close(() => resolve()));
    await disconnectPrisma();
  });

  async function seedAdmin(email = 'admin@cad.test') {
    const passwordHash = await hashPassword('AdminPass123!');
    const admin = await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: 'CAD Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    return { admin, token: signAccessToken(admin.id, 'ADMIN', testEnv) };
  }

  async function seedEmployee(email: string, fullName: string) {
    const passwordHash = await hashPassword('EmpPass123!');
    const employee = await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName,
        jobTitle: 'Engineer',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    return { employee, token: signAccessToken(employee.id, 'EMPLOYEE', testEnv) };
  }

  it('handles Go Online, duplicate Go Online reconciliation, Go Offline, duplicate Go Offline, and sends zero push notifications', async () => {
    await seedAdmin();
    const { employee: alice, token: aliceToken } = await seedEmployee(
      'alice@cad.test',
      'Alice Presence',
    );

    // App-open / initial fetch stays OFFLINE
    const initRes = await request(app)
      .get('/api/v1/availability/me')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(initRes.status).toBe(200);
    expect(initRes.body.data.availability.connectionStatus).toBe('OFFLINE');
    expect(initRes.body.data.availability.workStatus).toBe('UNCONFIRMED');

    // Go Online -> creates 1 active session & initializes UNCONFIRMED -> AVAILABLE
    const online1 = await request(app)
      .post('/api/v1/availability/me/presence/online')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(online1.status).toBe(200);
    expect(online1.body.data.reconciled).toBe(false);
    expect(online1.body.data.availability.connectionStatus).toBe('ONLINE');
    expect(online1.body.data.availability.workStatus).toBe('AVAILABLE');
    expect(online1.body.data.availability.sessionStartedAt).toBeTruthy();

    // Duplicate Go Online -> reconciles with existing active session (zero duplicates)
    const online2 = await request(app)
      .post('/api/v1/availability/me/presence/online')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(online2.status).toBe(200);
    expect(online2.body.data.reconciled).toBe(true);
    expect(online2.body.data.availability.sessionStartedAt).toBe(
      online1.body.data.availability.sessionStartedAt,
    );

    const activeCount = await prisma.employeePresenceSession.count({
      where: { employeeId: alice.id, status: { in: ['ONLINE', 'CONNECTION_LOST'] } },
    });
    expect(activeCount).toBe(1);

    // Partial unique index rejects duplicate active rows at DB level
    await expect(
      prisma.employeePresenceSession.create({
        data: { employeeId: alice.id, status: 'ONLINE' },
      }),
    ).rejects.toThrow();

    // Employee takes a break while Online -> Online · On Break
    await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ breakType: 'TEA_BREAK' })
      .expect(201);

    // Explicit Go Offline -> closes session cleanly without corrupting break history
    const offline1 = await request(app)
      .post('/api/v1/availability/me/presence/offline')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(offline1.status).toBe(200);
    expect(offline1.body.data.changed).toBe(true);
    expect(offline1.body.data.availability.connectionStatus).toBe('OFFLINE');

    // Duplicate Go Offline -> idempotent no-op
    const offline2 = await request(app)
      .post('/api/v1/availability/me/presence/offline')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(offline2.status).toBe(200);
    expect(offline2.body.data.changed).toBe(false);

    const endedSession = await prisma.employeePresenceSession.findFirst({
      where: { employeeId: alice.id },
    });
    expect(endedSession?.status).toBe('ENDED');
    expect(endedSession?.endReason).toBe('EXPLICIT_OFFLINE');
    expect(endedSession?.endedAt).toBeTruthy();

    // Break session remains intact
    const breakCount = await prisma.employeeBreakSession.count({
      where: { userId: alice.id, status: 'ACTIVE' },
    });
    expect(breakCount).toBe(1);

    // Zero push notifications generated for Online/Offline transitions (only 1 break notification)
    const presenceOutbox = await prisma.notificationOutbox.count({
      where: { userId: { not: alice.id } },
    });
    expect(presenceOutbox).toBe(1);
  });

  it('renews heartbeat, handles disconnect -> CONNECTION_LOST -> reconnect -> ONLINE, and expires stale sessions via worker', async () => {
    const { token: adminToken } = await seedAdmin();
    const { employee: bob, token: bobToken } = await seedEmployee(
      'bob@cad.test',
      'Bob Heartbeat',
    );

    const adminSock = await connectSocket(serverUrl, adminToken);

    // Heartbeat when OFFLINE does NOT fabricate an online session
    const noSessHb = await request(app)
      .post('/api/v1/availability/me/presence/heartbeat')
      .set('Authorization', `Bearer ${bobToken}`);
    expect(noSessHb.status).toBe(200);
    expect(noSessHb.body.data.active).toBe(false);

    // Bob connects socket (remains OFFLINE until explicit Go Online)
    const bobSock1 = await connectSocket(serverUrl, bobToken);
    const waitOnline = waitForEvent<AvailabilityRealtimeEventPayload>(
      adminSock,
      'employee:presence:updated',
      p => p.employeeId === bob.id && p.connectionStatus === 'ONLINE',
    );
    await request(app)
      .post('/api/v1/availability/me/presence/online')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    await waitOnline;

    // Abrupt app termination / disconnect -> CONNECTION_LOST (NOT OFFLINE)
    const waitLost = waitForEvent<AvailabilityRealtimeEventPayload>(
      adminSock,
      'employee:presence:updated',
      p => p.employeeId === bob.id && p.connectionStatus === 'CONNECTION_LOST',
    );
    bobSock1.disconnect();
    await waitLost;

    // Reconnect reconciles CONNECTION_LOST -> ONLINE without creating a second session
    const waitReconnected = waitForEvent<AvailabilityRealtimeEventPayload>(
      adminSock,
      'employee:presence:updated',
      p => p.employeeId === bob.id && p.connectionStatus === 'ONLINE',
    );
    const bobSock2 = await connectSocket(serverUrl, bobToken);
    await waitReconnected;

    expect(
      await prisma.employeePresenceSession.count({ where: { employeeId: bob.id } }),
    ).toBe(1);

    // Heartbeat renewal updates lastHeartbeatAt
    const beforeHb = await prisma.employeePresenceSession.findFirstOrThrow({
      where: { employeeId: bob.id, status: 'ONLINE' },
    });
    await new Promise(r => setTimeout(r, 20));
    const hbRes = await request(app)
      .post('/api/v1/availability/me/presence/heartbeat')
      .set('Authorization', `Bearer ${bobToken}`);
    expect(hbRes.status).toBe(200);
    expect(hbRes.body.data.active).toBe(true);
    const afterHb = await prisma.employeePresenceSession.findUniqueOrThrow({
      where: { id: beforeHb.id },
    });
    expect(afterHb.lastHeartbeatAt.getTime()).toBeGreaterThanOrEqual(
      beforeHb.lastHeartbeatAt.getTime(),
    );

    // Simulate stale heartbeat > 90s -> worker marks CONNECTION_LOST
    await prisma.employeePresenceSession.update({
      where: { id: beforeHb.id },
      data: { lastHeartbeatAt: new Date(Date.now() - 120_000) },
    });
    const sweep1 = await expireStalePresenceSessions(90_000, 300_000);
    expect(sweep1.markedConnectionLost).toBe(1);
    expect(sweep1.expiredToOffline).toBe(0);

    // Simulate stale > 300s expiry grace -> worker transitions to OFFLINE (STALE_EXPIRED)
    await prisma.employeePresenceSession.update({
      where: { id: beforeHb.id },
      data: { lastHeartbeatAt: new Date(Date.now() - 360_000) },
    });
    const sweep2 = await expireStalePresenceSessions(90_000, 300_000);
    expect(sweep2.expiredToOffline).toBe(1);

    const expiredRow = await prisma.employeePresenceSession.findUniqueOrThrow({
      where: { id: beforeHb.id },
    });
    expect(expiredRow.status).toBe('ENDED');
    expect(expiredRow.endReason).toBe('STALE_EXPIRED');

    bobSock2.disconnect();
    adminSock.disconnect();
  });

  it('maintains single authoritative presence across multiple teams and enforces RBAC', async () => {
    const { token: adminToken } = await seedAdmin();
    const { employee: carol, token: carolToken } = await seedEmployee(
      'carol@cad.test',
      'Carol MultiTeam',
    );

    // Create two teams with Carol in both
    const t1 = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Alpha Team', memberIds: [carol.id] })
      .expect(201);
    const t2 = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Beta Team', memberIds: [carol.id] })
      .expect(201);
    const team1Id = t1.body.data.team.id as string;
    const team2Id = t2.body.data.team.id as string;

    // Unauthorized access checks: Admin cannot call employee presence routes; unauth -> 401
    await request(app)
      .post('/api/v1/availability/me/presence/online')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);
    await request(app)
      .post('/api/v1/availability/me/presence/online')
      .expect(401);

    // Carol goes Online once
    await request(app)
      .post('/api/v1/availability/me/presence/online')
      .set('Authorization', `Bearer ${carolToken}`)
      .expect(200);

    // Consistent across /admin/availability (with team filter), /admin/employees, and both /admin/teams/:id
    const availTeam1 = await request(app)
      .get(`/api/v1/admin/availability?teamId=${team1Id}&presence=ONLINE`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(availTeam1.body.data.employees).toHaveLength(1);
    expect(availTeam1.body.data.employees[0].teams).toHaveLength(2);

    const empListRes = await request(app)
      .get('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const carolEmp = empListRes.body.data.employees.find(
      (e: { id: string }) => e.id === carol.id,
    );
    expect(carolEmp.availability.connectionStatus).toBe('ONLINE');
    expect(carolEmp.availability.workStatus).toBe('AVAILABLE');

    const [team1Detail, team2Detail] = await Promise.all([
      request(app)
        .get(`/api/v1/admin/teams/${team1Id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200),
      request(app)
        .get(`/api/v1/admin/teams/${team2Id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200),
    ]);
    expect(team1Detail.body.data.members[0].availability.connectionStatus).toBe('ONLINE');
    expect(team2Detail.body.data.members[0].availability.connectionStatus).toBe('ONLINE');
  });
});
