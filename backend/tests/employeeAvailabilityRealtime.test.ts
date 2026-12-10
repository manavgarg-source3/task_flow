import http from 'http';
import request from 'supertest';
import { io as createClient, Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { createSocketServer, RealtimeServerHandle } from '../src/realtime/socketServer';
import { AvailabilityRealtimeEventPayload } from '../src/realtime/availabilityEvents';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

function connectSocket(
  url: string,
  token?: string,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createClient(url, {
      auth: token ? { token } : undefined,
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    const onError = (err: Error) => {
      socket.disconnect();
      reject(err);
    };
    socket.once('connect', () => {
      socket.off('connect_error', onError);
      resolve(socket);
    });
    socket.once('connect_error', onError);
  });
}

function waitForEvent<T>(
  socket: Socket,
  eventName: string,
  predicate?: (payload: T) => boolean,
  timeoutMs = 4000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, listener);
      reject(new Error(`Timed out waiting for socket event "${eventName}"`));
    }, timeoutMs);
    const listener = (payload: T) => {
      if (predicate && !predicate(payload)) {
        return;
      }
      clearTimeout(timer);
      socket.off(eventName, listener);
      resolve(payload);
    };
    socket.on(eventName, listener);
  });
}

describe('Employee Availability Real-Time Socket.IO & Multi-Device Presence', () => {
  const env = getTestEnv();
  const app = createApp({ env });

  const ORG_A_ID = '00000000-0000-0000-0000-000000000001';
  const ORG_B_ID = '00000000-0000-0000-0000-000000000002';

  let httpServer: http.Server;
  let realtime: RealtimeServerHandle;
  let serverUrl = '';

  let adminA1Token = '';
  let adminA2Token = '';
  let adminBToken = '';
  let aliceId = '';
  let aliceToken = '';
  let bobToken = '';
  let forceChangeToken = '';

  beforeAll(async () => {
    await resetTestDatabase();

    httpServer = http.createServer(app);
    realtime = createSocketServer(httpServer, env);

    await new Promise<void>(resolve => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address() as { port: number };
        serverUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const pwd = await hashPassword('Pass1234!');
    await prisma.user.createMany({
      data: [
        {
          organizationId: ORG_A_ID,
          email: 'rt.admin1@taskflow.test',
          fullName: 'Admin One',
          passwordHash: pwd,
          role: 'ADMIN',
          isActive: true,
          mustChangePassword: false,
        },
        {
          organizationId: ORG_A_ID,
          email: 'rt.admin2@taskflow.test',
          fullName: 'Admin Two',
          passwordHash: pwd,
          role: 'ADMIN',
          isActive: true,
          mustChangePassword: false,
        },
        {
          organizationId: ORG_B_ID,
          email: 'rt.adminb@taskflow.test',
          fullName: 'Admin OrgB',
          passwordHash: pwd,
          role: 'ADMIN',
          isActive: true,
          mustChangePassword: false,
        },
        {
          organizationId: ORG_A_ID,
          email: 'rt.bob@taskflow.test',
          fullName: 'Bob Peer',
          passwordHash: pwd,
          role: 'EMPLOYEE',
          isActive: true,
          mustChangePassword: false,
        },
        {
          organizationId: ORG_A_ID,
          email: 'rt.pending@taskflow.test',
          fullName: 'Must Change',
          passwordHash: pwd,
          role: 'EMPLOYEE',
          isActive: true,
          mustChangePassword: true,
        },
      ],
    });

    const alice = await prisma.user.create({
      data: {
        organizationId: ORG_A_ID,
        email: 'rt.alice@taskflow.test',
        fullName: 'Alice Realtime',
        passwordHash: pwd,
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    aliceId = alice.id;

    const logins = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: 'rt.admin1@taskflow.test', password: 'Pass1234!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'rt.admin2@taskflow.test', password: 'Pass1234!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'rt.adminb@taskflow.test', password: 'Pass1234!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'rt.alice@taskflow.test', password: 'Pass1234!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'rt.bob@taskflow.test', password: 'Pass1234!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'rt.pending@taskflow.test', password: 'Pass1234!' }),
    ]);

    adminA1Token = logins[0].body.data.accessToken;
    adminA2Token = logins[1].body.data.accessToken;
    adminBToken = logins[2].body.data.accessToken;
    aliceToken = logins[3].body.data.accessToken;
    bobToken = logins[4].body.data.accessToken;
    forceChangeToken = logins[5].body.data.accessToken;
  });

  afterAll(async () => {
    await realtime.close();
    await new Promise<void>(resolve => httpServer.close(() => resolve()));
    await disconnectPrisma();
  });

  it('1. Rejects unauthenticated, invalid-token, and mustChangePassword Socket.IO connections', async () => {
    await expect(connectSocket(serverUrl)).rejects.toThrow();
    await expect(connectSocket(serverUrl, 'invalid.jwt.token')).rejects.toThrow();
    await expect(connectSocket(serverUrl, forceChangeToken)).rejects.toThrow();
  });

  it('2. Delivers live break start/end events to multiple same-org Admin sessions while isolating employees and other orgs', async () => {
    const [admin1Sock, admin2Sock, adminBSock, bobSock] = await Promise.all([
      connectSocket(serverUrl, adminA1Token),
      connectSocket(serverUrl, adminA2Token),
      connectSocket(serverUrl, adminBToken),
      connectSocket(serverUrl, bobToken),
    ]);

    const adminBEvents: unknown[] = [];
    const bobEvents: unknown[] = [];
    adminBSock.on('employee:break:started', p => adminBEvents.push(p));
    adminBSock.on('employee:availability:updated', p => adminBEvents.push(p));
    bobSock.on('employee:break:started', p => bobEvents.push(p));
    bobSock.on('employee:availability:updated', p => bobEvents.push(p));

    // Alice connects socket (app-open alone does NOT make her ONLINE)
    const aliceSock = await connectSocket(serverUrl, aliceToken);

    // Alice explicitly marks herself Online -> Admins in Org A see ONLINE presence update
    const presencePromise = waitForEvent<AvailabilityRealtimeEventPayload>(
      admin1Sock,
      'employee:presence:updated',
      ev => ev.employeeId === aliceId && ev.connectionStatus === 'ONLINE',
    );
    await request(app)
      .post('/api/v1/availability/me/presence/online')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    const onlineEv = await presencePromise;
    expect(onlineEv.employeeId).toBe(aliceId);
    expect(onlineEv.connectionStatus).toBe('ONLINE');

    // Start break -> both Admin A1 and Admin A2 receive employee:break:started + updated
    const pStart1 = waitForEvent<AvailabilityRealtimeEventPayload>(
      admin1Sock,
      'employee:break:started',
      ev => ev.employeeId === aliceId,
    );
    const pStart2 = waitForEvent<AvailabilityRealtimeEventPayload>(
      admin2Sock,
      'employee:break:started',
      ev => ev.employeeId === aliceId,
    );

    const startRes = await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ breakType: 'LUNCH' });
    expect(startRes.status).toBe(201);

    const [ev1, ev2] = await Promise.all([pStart1, pStart2]);
    expect(ev1.employeeId).toBe(aliceId);
    expect(ev1.workStatus).toBe('ON_BREAK');
    expect(ev1.activeBreak?.breakType).toBe('LUNCH');
    expect(ev2.eventId).toBe(ev1.eventId);

    // Back to work -> Admin receives employee:break:ended
    const pEnd1 = waitForEvent<AvailabilityRealtimeEventPayload>(
      admin1Sock,
      'employee:break:ended',
      ev => ev.employeeId === aliceId,
    );
    const backRes = await request(app)
      .post('/api/v1/availability/me/back-to-work')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(backRes.status).toBe(200);

    const endEv = await pEnd1;
    expect(endEv.employeeId).toBe(aliceId);
    expect(endEv.workStatus).toBe('AVAILABLE');
    expect(endEv.activeBreak).toBeNull();
    expect(endEv.completedBreak?.breakType).toBe('LUNCH');

    await new Promise(resolve => setTimeout(resolve, 100));
    expect(adminBEvents.length).toBe(0);
    expect(bobEvents.length).toBe(0);

    const waitAliceLost = waitForEvent<AvailabilityRealtimeEventPayload>(
      admin1Sock,
      'employee:presence:updated',
      ev => ev.employeeId === aliceId && ev.connectionStatus === 'CONNECTION_LOST',
    );
    aliceSock.disconnect();
    await waitAliceLost;

    // Explicit Go Offline ends session
    const waitAliceOff = waitForEvent<AvailabilityRealtimeEventPayload>(
      admin1Sock,
      'employee:presence:updated',
      ev => ev.employeeId === aliceId && ev.connectionStatus === 'OFFLINE',
    );
    await request(app)
      .post('/api/v1/availability/me/presence/offline')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    await waitAliceOff;

    admin1Sock.disconnect();
    admin2Sock.disconnect();
    adminBSock.disconnect();
    bobSock.disconnect();
    await new Promise(resolve => setTimeout(resolve, 100));
  });

  it('3. Supports multi-device connections and preserves ON_BREAK across disconnect and server restart reconciliation', async () => {
    const adminSock = await connectSocket(serverUrl, adminA1Token);
    const waitOnline1 = waitForEvent<AvailabilityRealtimeEventPayload>(
      adminSock,
      'employee:presence:updated',
      ev => ev.employeeId === aliceId && ev.connectionStatus === 'ONLINE',
    );
    const aliceDevice1 = await connectSocket(serverUrl, aliceToken);
    await request(app)
      .post('/api/v1/availability/me/presence/online')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    await waitOnline1;
    const aliceDevice2 = await connectSocket(serverUrl, aliceToken);
    // Allow socket handshake/connection registration to settle cleanly
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(realtime.presenceTracker.getActiveSocketCount(aliceId)).toBe(2);

    // Alice starts a break
    await request(app)
      .post('/api/v1/availability/me/breaks')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ breakType: 'TEA_BREAK' });

    const lostEvents: AvailabilityRealtimeEventPayload[] = [];
    adminSock.on('employee:presence:updated', (p: AvailabilityRealtimeEventPayload) => {
      if (p.employeeId === aliceId && p.connectionStatus === 'CONNECTION_LOST') {
        lostEvents.push(p);
      }
    });

    // Disconnecting Device 1 while Device 2 remains connected must NOT mark Alice CONNECTION_LOST
    aliceDevice1.disconnect();
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(realtime.presenceTracker.getActiveSocketCount(aliceId)).toBe(1);
    expect(lostEvents.length).toBe(0);

    // Disconnecting Device 2 marks Alice CONNECTION_LOST while preserving ON_BREAK
    const waitLost = waitForEvent<AvailabilityRealtimeEventPayload>(
      adminSock,
      'employee:presence:updated',
      ev => ev.employeeId === aliceId && ev.connectionStatus === 'CONNECTION_LOST',
    );
    aliceDevice2.disconnect();
    const lostEv = await waitLost;
    expect(lostEv.connectionStatus).toBe('CONNECTION_LOST');
    expect(lostEv.workStatus).toBe('ON_BREAK');

    // Simulate stale ONLINE row before restart reconciliation
    await prisma.employeeAvailability.update({
      where: { userId: aliceId },
      data: { connectionStatus: 'ONLINE' },
    });
    const reconciled = await realtime.reconcileStartupPresence();
    expect(reconciled).toBeGreaterThanOrEqual(1);

    const afterReconcile = await prisma.employeeAvailability.findUnique({
      where: { userId: aliceId },
    });
    expect(afterReconcile?.connectionStatus).toBe('CONNECTION_LOST');
    expect(afterReconcile?.status).toBe('ON_BREAK');

    adminSock.disconnect();
  });
});
