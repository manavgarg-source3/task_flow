import http from 'http';
import request from 'supertest';
import { io as createClient, Socket } from 'socket.io-client';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { MeetingRealtimeEventPayload } from '../src/realtime/meetingEvents';
import { createSocketServer, RealtimeServerHandle } from '../src/realtime/socketServer';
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

describe('Meetings Management, Scheduling & Calendar Foundation (Prompt 1)', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  let httpServer: http.Server;
  let realtime: RealtimeServerHandle;
  let baseUrl = '';

  let adminId = '';
  let adminToken = '';
  let emp1Id = '';
  let emp1Token = '';
  let emp2Id = '';
  let emp2Token = '';
  let emp3Id = '';
  let otherOrgEmpId = '';
  let otherOrgEmpToken = '';
  let activeTeamId = '';
  let inactiveTeamId = '';

  beforeAll(async () => {
    httpServer = http.createServer(app);
    realtime = createSocketServer(httpServer, testEnv);
    await new Promise<void>(resolve => httpServer.listen(0, '127.0.0.1', resolve));
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind test server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await realtime.close();
    await new Promise<void>(resolve => httpServer.close(() => resolve()));
    await disconnectPrisma();
  });

  beforeEach(async () => {
    await resetTestDatabase();
    const pwdHash = await hashPassword('Pass1234!');

    const admin = await prisma.user.create({
      data: {
        email: 'admin.meetings@cad.test',
        passwordHash: pwdHash,
        fullName: 'CAD Admin',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;
    adminToken = signAccessToken(admin.id, admin.role, testEnv);

    const emp1 = await prisma.user.create({
      data: {
        email: 'emp1.meetings@cad.test',
        passwordHash: pwdHash,
        fullName: 'Alice Verma',
        jobTitle: 'Backend Engineer',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: admin.id,
      },
    });
    emp1Id = emp1.id;
    emp1Token = signAccessToken(emp1.id, emp1.role, testEnv);

    const emp2 = await prisma.user.create({
      data: {
        email: 'emp2.meetings@cad.test',
        passwordHash: pwdHash,
        fullName: 'Bob Sharma',
        jobTitle: 'Mobile Developer',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: admin.id,
      },
    });
    emp2Id = emp2.id;
    emp2Token = signAccessToken(emp2.id, emp2.role, testEnv);

    const emp3 = await prisma.user.create({
      data: {
        email: 'emp3.meetings@cad.test',
        passwordHash: pwdHash,
        fullName: 'Cara Nair',
        jobTitle: 'QA Lead',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: admin.id,
      },
    });
    emp3Id = emp3.id;

    const otherOrgEmp = await prisma.user.create({
      data: {
        organizationId: '00000000-0000-0000-0000-000000000099',
        email: 'outsider@other.test',
        passwordHash: pwdHash,
        fullName: 'Outsider User',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
      },
    });
    otherOrgEmpId = otherOrgEmp.id;
    otherOrgEmpToken = signAccessToken(otherOrgEmp.id, otherOrgEmp.role, testEnv);

    const activeTeam = await prisma.team.create({
      data: {
        name: 'CAD Core Team',
        normalizedName: 'cad core team',
        status: 'ACTIVE',
        createdById: adminId,
        memberships: {
          create: [
            { employeeId: emp1Id, addedById: adminId, isActive: true },
            { employeeId: emp2Id, addedById: adminId, isActive: true },
          ],
        },
      },
    });
    activeTeamId = activeTeam.id;

    const inactiveTeam = await prisma.team.create({
      data: {
        name: 'Archived Team',
        normalizedName: 'archived team',
        status: 'INACTIVE',
        deactivatedAt: new Date(),
        deactivatedById: adminId,
        createdById: adminId,
      },
    });
    inactiveTeamId = inactiveTeam.id;
  });

  it('schedules meetings, resolves team members statically at save time, and enforces validation & RBAC', async () => {
    const startAt = '2030-05-15T10:00:00.000Z';
    const endAt = '2030-05-15T11:00:00.000Z';

    // Employee cannot create meeting
    const forbiddenRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Unauthorized',
        startAt,
        endAt,
        participantIds: [emp1Id],
      });
    expect(forbiddenRes.status).toBe(403);

    // Invalid time range rejected
    const badTimeRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Bad Window',
        startAt: endAt,
        endAt: startAt,
        participantIds: [emp1Id],
      });
    expect(badTimeRes.status).toBe(400);

    // Unsafe URL rejected
    const badUrlRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Unsafe Link',
        startAt,
        endAt,
        externalUrl: 'javascript:alert(1)',
        participantIds: [emp1Id],
      });
    expect(badUrlRes.status).toBe(400);

    // Inactive team rejected
    const inactiveTeamRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Inactive Team Meeting',
        startAt,
        endAt,
        teamIds: [inactiveTeamId],
      });
    expect(inactiveTeamRes.status).toBe(400);

    // Cross-org participant rejected
    const crossOrgRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Cross Org',
        startAt,
        endAt,
        participantIds: [otherOrgEmpId],
      });
    expect(crossOrgRes.status).toBe(400);

    // Create meeting using teamIds (resolves emp1 & emp2)
    const createRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Sprint Planning',
        description: 'Finalize deliverables',
        startAt,
        endAt,
        location: 'CAD Room 101',
        externalUrl: 'https://meet.example.com/cad-sprint',
        teamIds: [activeTeamId],
      });

    expect(createRes.status).toBe(201);
    const createdMeeting = createRes.body.data.meeting;
    expect(createdMeeting.participantCount).toBe(2);
    expect(createdMeeting.participants.map((p: any) => p.employeeId).sort()).toEqual(
      [emp1Id, emp2Id].sort(),
    );

    // Adding emp3 to the team later MUST NOT auto-add emp3 to the existing meeting
    await prisma.teamMembership.create({
      data: {
        teamId: activeTeamId,
        employeeId: emp3Id,
        addedById: adminId,
        isActive: true,
      },
    });

    const detailAfterTeamChange = await request(app)
      .get(`/api/v1/meetings/${createdMeeting.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detailAfterTeamChange.status).toBe(200);
    expect(detailAfterTeamChange.body.data.meeting.participantCount).toBe(2);
  });

  it('detects participant overlap conflicts, excludes edited meeting ID, and ignores cancelled meetings', async () => {
    const createRes = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Morning Sync',
        startAt: '2030-06-10T09:00:00.000Z',
        endAt: '2030-06-10T10:00:00.000Z',
        participantIds: [emp1Id],
      });
    expect(createRes.status).toBe(201);
    const firstId = createRes.body.data.meeting.id;

    // Overlapping slot for emp1 & non-conflicting emp2
    const conflictRes = await request(app)
      .post('/api/v1/admin/meetings/conflicts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        startAt: '2030-06-10T09:30:00.000Z',
        endAt: '2030-06-10T10:30:00.000Z',
        participantIds: [emp1Id, emp2Id],
      });
    expect(conflictRes.status).toBe(200);
    expect(conflictRes.body.data.hasConflicts).toBe(true);
    expect(conflictRes.body.data.conflictingEmployees).toHaveLength(1);
    expect(conflictRes.body.data.conflictingEmployees[0].employeeId).toBe(emp1Id);
    expect(conflictRes.body.data.conflictingEmployees[0].conflicts[0].meetingId).toBe(firstId);

    // Excluding self (edit flow) reports no conflict
    const selfExcludeRes = await request(app)
      .post('/api/v1/admin/meetings/conflicts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        startAt: '2030-06-10T09:30:00.000Z',
        endAt: '2030-06-10T10:30:00.000Z',
        participantIds: [emp1Id],
        excludeMeetingId: firstId,
      });
    expect(selfExcludeRes.status).toBe(200);
    expect(selfExcludeRes.body.data.hasConflicts).toBe(false);

    // Cancelling first meeting removes conflict
    const cancelRes = await request(app)
      .post(`/api/v1/admin/meetings/${firstId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Moved' });
    expect(cancelRes.status).toBe(200);

    const afterCancelConflict = await request(app)
      .post('/api/v1/admin/meetings/conflicts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        startAt: '2030-06-10T09:30:00.000Z',
        endAt: '2030-06-10T10:30:00.000Z',
        participantIds: [emp1Id],
      });
    expect(afterCancelConflict.status).toBe(200);
    expect(afterCancelConflict.body.data.hasConflicts).toBe(false);
  });

  it('enforces invited-only visibility for employees and supports calendar month/week views and lifecycle transitions', async () => {
    const m1Res = await request(app)
      .post('/api/v1/admin/meetings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Private Review With Alice',
        startAt: '2030-07-10T14:00:00.000Z',
        endAt: '2030-07-10T15:00:00.000Z',
        participantIds: [emp1Id],
      });
    expect(m1Res.status).toBe(201);
    const m1Id = m1Res.body.data.meeting.id;

    // Invited employee sees it
    const emp1List = await request(app)
      .get('/api/v1/employee/meetings?view=upcoming')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(emp1List.status).toBe(200);
    expect(emp1List.body.data.meetings).toHaveLength(1);

    // Uninvited employee does NOT see it in list or calendar and gets 403 on details
    const emp2List = await request(app)
      .get('/api/v1/employee/meetings?view=upcoming')
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2List.status).toBe(200);
    expect(emp2List.body.data.meetings).toHaveLength(0);

    const emp2Cal = await request(app)
      .get('/api/v1/meetings/calendar?mode=month&year=2030&month=7&selectedDate=2030-07-10')
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2Cal.status).toBe(200);
    expect(emp2Cal.body.data.selectedDateMeetings).toHaveLength(0);

    const emp2Detail = await request(app)
      .get(`/api/v1/meetings/${m1Id}`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2Detail.status).toBe(403);

    const outsiderDetail = await request(app)
      .get(`/api/v1/meetings/${m1Id}`)
      .set('Authorization', `Bearer ${otherOrgEmpToken}`);
    expect(outsiderDetail.status).toBe(404);

    // Calendar month & week view for invited employee
    const emp1Cal = await request(app)
      .get('/api/v1/meetings/calendar?mode=month&year=2030&month=7&selectedDate=2030-07-10')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(emp1Cal.status).toBe(200);
    expect(emp1Cal.body.data.dayMarkers['2030-07-10'].total).toBe(1);
    expect(emp1Cal.body.data.selectedDateMeetings).toHaveLength(1);

    // Edit & reschedule + participant update
    const patchRes = await request(app)
      .patch(`/api/v1/admin/meetings/${m1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Updated Review With Alice & Bob',
        participantIds: [emp1Id, emp2Id],
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.meeting.participantCount).toBe(2);

    // Complete meeting -> then reject edit/cancel after completion
    const completeRes = await request(app)
      .post(`/api/v1/admin/meetings/${m1Id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.meeting.status).toBe('COMPLETED');

    const editCompletedRes = await request(app)
      .patch(`/api/v1/admin/meetings/${m1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Should Fail' });
    expect(editCompletedRes.status).toBe(400);

    const cancelCompletedRes = await request(app)
      .post(`/api/v1/admin/meetings/${m1Id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Late' });
    expect(cancelCompletedRes.status).toBe(400);
  });

  it('delivers meeting Socket.IO events strictly to org admins and invited participants', async () => {
    const adminSock = await connectSocket(baseUrl, adminToken);
    const emp1Sock = await connectSocket(baseUrl, emp1Token);
    const emp2Sock = await connectSocket(baseUrl, emp2Token);

    try {
      let emp2Received = false;
      emp2Sock.on('meeting:created', () => {
        emp2Received = true;
      });

      const adminPromise = waitForEvent<MeetingRealtimeEventPayload>(
        adminSock,
        'meeting:created',
        p => p.title === 'Socket Verified Sync',
      );
      const emp1Promise = waitForEvent<MeetingRealtimeEventPayload>(
        emp1Sock,
        'meeting:created',
        p => p.title === 'Socket Verified Sync',
      );

      const res = await request(app)
        .post('/api/v1/admin/meetings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: 'Socket Verified Sync',
          startAt: '2030-08-01T10:00:00.000Z',
          endAt: '2030-08-01T11:00:00.000Z',
          participantIds: [emp1Id],
        });
      expect(res.status).toBe(201);

      const [adminEvt, emp1Evt] = await Promise.all([adminPromise, emp1Promise]);
      expect(adminEvt.meetingId).toBe(res.body.data.meeting.id);
      expect(emp1Evt.meetingId).toBe(res.body.data.meeting.id);

      await new Promise(r => setTimeout(r, 250));
      expect(emp2Received).toBe(false);
    } finally {
      adminSock.disconnect();
      emp1Sock.disconnect();
      emp2Sock.disconnect();
    }
  });
});
