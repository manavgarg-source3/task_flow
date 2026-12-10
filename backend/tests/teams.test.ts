import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Team Management Foundation & Employee Integration (Prompt 1)', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  async function seedAdmin(email = 'admin@cad.test', fullName = 'CAD Admin') {
    const passwordHash = await hashPassword('AdminPass123!');
    const admin = await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName,
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    return {
      admin,
      token: signAccessToken(admin.id, 'ADMIN', testEnv),
    };
  }

  async function seedEmployee(
    email: string,
    fullName: string,
    isActive = true,
  ) {
    const passwordHash = await hashPassword('EmpPass123!');
    const employee = await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName,
        jobTitle: 'Software Engineer',
        role: 'EMPLOYEE',
        isActive,
        mustChangePassword: false,
      },
    });
    return {
      employee,
      token: signAccessToken(employee.id, 'EMPLOYEE', testEnv),
    };
  }

  it('supports team CRUD and normalized case/whitespace duplicate name validation', async () => {
    const { token } = await seedAdmin();
    const { employee: alice } = await seedEmployee('alice@cad.test', 'Alice Rao');

    const createRes = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: '  Core   Platform  ',
        description: 'Backend & Platform systems',
        memberIds: [alice.id],
        leadEmployeeId: alice.id,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.team.name).toBe('Core Platform');
    expect(createRes.body.data.team.status).toBe('ACTIVE');
    expect(createRes.body.data.team.leadEmployeeId).toBe(alice.id);
    expect(createRes.body.data.members).toHaveLength(1);
    expect(createRes.body.data.members[0].isTeamLead).toBe(true);

    const teamId = createRes.body.data.team.id as string;

    // Duplicate team name differing only by case and whitespace
    const dupRes = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'core platform' });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_TEAM_NAME');

    // Update name and description
    const updateRes = await request(app)
      .patch(`/api/v1/admin/teams/${teamId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Platform Core v2',
        description: 'Updated team description',
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.team.name).toBe('Platform Core v2');

    // List and search
    const listRes = await request(app)
      .get('/api/v1/admin/teams?search=Platform&status=ACTIVE')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.teams).toHaveLength(1);
    expect(listRes.body.data.teams[0].activeMemberCount).toBe(1);
    expect(listRes.body.data.teams[0].leadEmployee.id).toBe(alice.id);
  });

  it('enforces inactive team rules while preserving historical memberships', async () => {
    const { token } = await seedAdmin();
    const { employee: bob } = await seedEmployee('bob@cad.test', 'Bob Singh');
    const { employee: cara } = await seedEmployee('cara@cad.test', 'Cara Nair');

    const createRes = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'QA Automation', memberIds: [bob.id] });
    const teamId = createRes.body.data.team.id as string;

    // Deactivate
    const deactRes = await request(app)
      .patch(`/api/v1/admin/teams/${teamId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'INACTIVE' });
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.data.team.status).toBe('INACTIVE');
    expect(deactRes.body.data.members).toHaveLength(1);

    // Cannot add member to inactive team
    const addFailRes = await request(app)
      .post(`/api/v1/admin/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeIds: [cara.id] });
    expect(addFailRes.status).toBe(409);
    expect(addFailRes.body.error.code).toBe('TEAM_INACTIVE');

    // Reactivate -> now adding member works
    const reactRes = await request(app)
      .patch(`/api/v1/admin/teams/${teamId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'ACTIVE' });
    expect(reactRes.status).toBe(200);
    expect(reactRes.body.data.team.status).toBe('ACTIVE');

    const addOkRes = await request(app)
      .post(`/api/v1/admin/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeIds: [cara.id] });
    expect(addOkRes.status).toBe(201);
    expect(addOkRes.body.data.members).toHaveLength(2);
  });

  it('supports multiple memberships per employee, single primary team, and membership/primary history across rejoin', async () => {
    const { token } = await seedAdmin();
    const { employee: dev, token: devToken } = await seedEmployee(
      'dev@cad.test',
      'Dev Verma',
    );

    const t1 = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Team Alpha', memberIds: [dev.id] });
    const t2 = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Team Beta', memberIds: [dev.id] });

    const team1Id = t1.body.data.team.id as string;
    const team2Id = t2.body.data.team.id as string;

    // Duplicate active add rejected
    const dupMember = await request(app)
      .post(`/api/v1/admin/teams/${team1Id}/members`)
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeIds: [dev.id] });
    expect(dupMember.status).toBe(409);

    // Set Team Alpha as primary
    const p1 = await request(app)
      .put(`/api/v1/admin/employees/${dev.id}/primary-team`)
      .set('Authorization', `Bearer ${token}`)
      .send({ teamId: team1Id });
    expect(p1.status).toBe(200);
    expect(p1.body.data.primaryTeam.id).toBe(team1Id);
    expect(p1.body.data.teams).toHaveLength(2);

    // Switch primary to Team Beta — Team Alpha remains active membership!
    const p2 = await request(app)
      .put(`/api/v1/admin/employees/${dev.id}/primary-team`)
      .set('Authorization', `Bearer ${token}`)
      .send({ teamId: team2Id });
    expect(p2.status).toBe(200);
    expect(p2.body.data.primaryTeam.id).toBe(team2Id);
    expect(p2.body.data.teams).toHaveLength(2);

    const primaryActiveCount = await prisma.teamMembership.count({
      where: { employeeId: dev.id, isActive: true, isPrimary: true },
    });
    expect(primaryActiveCount).toBe(1);

    // Employee can view their own read-only teams
    const selfRes = await request(app)
      .get('/api/v1/employee/teams')
      .set('Authorization', `Bearer ${devToken}`);
    expect(selfRes.status).toBe(200);
    expect(selfRes.body.data.teams).toHaveLength(2);

    // Remove dev from Team Beta (which is primary), then rejoin Team Beta
    const removeRes = await request(app)
      .delete(`/api/v1/admin/teams/${team2Id}/members/${dev.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removeRes.status).toBe(200);
    expect(removeRes.body.data.members).toHaveLength(0);

    const rejoinRes = await request(app)
      .post(`/api/v1/admin/teams/${team2Id}/members`)
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeIds: [dev.id] });
    expect(rejoinRes.status).toBe(201);

    // Both historical stint (removed) and new active stint exist cleanly
    const histRes = await request(app)
      .get(`/api/v1/admin/employees/${dev.id}/team-history`)
      .set('Authorization', `Bearer ${token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.stints).toHaveLength(3); // Alpha(active), Beta(removed), Beta(active)
    expect(
      histRes.body.data.events.some(
        (e: { eventType: string }) => e.eventType === 'PRIMARY_CLEARED',
      ),
    ).toBe(true);
    expect(
      histRes.body.data.events.some(
        (e: { eventType: string }) => e.eventType === 'MEMBER_REMOVED',
      ),
    ).toBe(true);
  });

  it('enforces Team Lead membership, active account, replacement, and non-Admin RBAC boundaries', async () => {
    const { token: adminToken } = await seedAdmin();
    const { employee: e1, token: e1Token } = await seedEmployee(
      'lead1@cad.test',
      'Lead One',
    );
    const { employee: e2 } = await seedEmployee('mem2@cad.test', 'Member Two');
    const { employee: outsider } = await seedEmployee(
      'out@cad.test',
      'Outside Employee',
    );
    const { employee: inactiveEmp } = await seedEmployee(
      'inactive@cad.test',
      'Inactive Emp',
      false,
    );

    const teamRes = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Security Ops', memberIds: [e1.id, e2.id] });
    const teamId = teamRes.body.data.team.id as string;

    // Cannot appoint outsider as Team Lead
    const outsiderLead = await request(app)
      .patch(`/api/v1/admin/teams/${teamId}/lead`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ leadEmployeeId: outsider.id });
    expect(outsiderLead.status).toBe(400);

    // Cannot appoint deactivated employee as Team Lead
    const inactiveLead = await request(app)
      .patch(`/api/v1/admin/teams/${teamId}/lead`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ leadEmployeeId: inactiveEmp.id });
    expect(inactiveLead.status).toBe(409);

    // Appoint e1 cleanly
    const appointRes = await request(app)
      .patch(`/api/v1/admin/teams/${teamId}/lead`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ leadEmployeeId: e1.id });
    expect(appointRes.status).toBe(200);
    expect(appointRes.body.data.team.leadEmployeeId).toBe(e1.id);

    // Team Lead does NOT gain Admin privileges
    const forbiddenCreate = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${e1Token}`)
      .send({ name: 'Unauthorized Team' });
    expect(forbiddenCreate.status).toBe(403);

    const forbiddenAdd = await request(app)
      .post(`/api/v1/admin/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${e1Token}`)
      .send({ employeeIds: [outsider.id] });
    expect(forbiddenAdd.status).toBe(403);

    // Cannot remove current Team Lead without replacement or clearing
    const removeLeadBlocked = await request(app)
      .delete(`/api/v1/admin/teams/${teamId}/members/${e1.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removeLeadBlocked.status).toBe(409);
    expect(removeLeadBlocked.body.error.code).toBe(
      'TEAM_LEAD_REQUIRES_REASSIGNMENT',
    );

    // Cannot deactivate current Team Lead without replacement or clearing
    const deactLeadBlocked = await request(app)
      .patch(`/api/v1/admin/employees/${e1.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactLeadBlocked.status).toBe(409);
    expect(deactLeadBlocked.body.error.code).toBe(
      'TEAM_LEAD_REQUIRES_REASSIGNMENT',
    );

    // Replace Lead with e2 -> now removing and deactivating e1 succeeds!
    const replaceRes = await request(app)
      .patch(`/api/v1/admin/teams/${teamId}/lead`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ leadEmployeeId: e2.id });
    expect(replaceRes.status).toBe(200);
    expect(replaceRes.body.data.team.leadEmployeeId).toBe(e2.id);

    const removeOldLead = await request(app)
      .delete(`/api/v1/admin/teams/${teamId}/members/${e1.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removeOldLead.status).toBe(200);

    // Explicitly clear Lead
    const clearLead = await request(app)
      .patch(`/api/v1/admin/teams/${teamId}/lead`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ leadEmployeeId: null });
    expect(clearLead.status).toBe(200);
    expect(clearLead.body.data.team.leadEmployeeId).toBeNull();
  });

  it('creates employees with multiple teams & primary team atomically and rolls back on invalid/inactive team', async () => {
    const { token: adminToken } = await seedAdmin();

    const activeT1 = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Design Systems' });
    const activeT2 = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Mobile Engineering' });
    const inactiveT = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Legacy Infra' });
    await request(app)
      .patch(`/api/v1/admin/teams/${inactiveT.body.data.team.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'INACTIVE' });

    const t1Id = activeT1.body.data.team.id as string;
    const t2Id = activeT2.body.data.team.id as string;
    const inactiveId = inactiveT.body.data.team.id as string;

    // 1. Valid creation without teams
    const soloRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Solo Worker',
        email: 'solo@cad.test',
        initialPassword: 'TempPassword1!',
      });
    expect(soloRes.status).toBe(201);

    // 2. Valid creation with multiple active teams + primary
    const multiRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Multi Member',
        email: 'multi@cad.test',
        phone: '9876543210',
        initialPassword: 'TempPassword1!',
        teamIds: [t1Id, t2Id],
        primaryTeamId: t2Id,
      });
    expect(multiRes.status).toBe(201);
    const multiId = multiRes.body.data.employee.id as string;

    const empTeams = await request(app)
      .get(`/api/v1/admin/employees/${multiId}/teams`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(empTeams.status).toBe(200);
    expect(empTeams.body.data.primaryTeam.id).toBe(t2Id);
    expect(empTeams.body.data.teams).toHaveLength(2);

    // Notifications recorded
    const notifs = await prisma.notification.findMany({
      where: { userId: multiId, type: 'TEAM_MEMBER_ADDED' },
    });
    expect(notifs).toHaveLength(2);

    // 3. Rollback check: referencing an INACTIVE team must NOT create the User row!
    const countBefore = await prisma.user.count();
    const failRes = await request(app)
      .post('/api/v1/admin/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Rolled Back',
        email: 'rollback@cad.test',
        initialPassword: 'TempPassword1!',
        teamIds: [t1Id, inactiveId],
      });
    expect(failRes.status).toBe(409);
    expect(failRes.body.error.code).toBe('TEAM_INACTIVE');
    const countAfter = await prisma.user.count();
    expect(countAfter).toBe(countBefore);
  });
});
