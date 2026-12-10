import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Team-Based Tasks, Immutable Snapshots, Group Chat & Team Analytics (Prompt 2)', () => {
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
    return { admin, token: signAccessToken(admin.id, 'ADMIN', testEnv) };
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
        jobTitle: 'Analyst',
        role: 'EMPLOYEE',
        isActive,
        mustChangePassword: false,
      },
    });
    return { employee, token: signAccessToken(employee.id, 'EMPLOYEE', testEnv) };
  }

  function futureIso(daysFromNow: number): string {
    return new Date(Date.now() + daysFromNow * 86_400_000).toISOString();
  }

  it('captures an immutable membership snapshot for Collaborative team tasks and enforces Task Lead separation + shared lifecycle', async () => {
    const { token: adminToken } = await seedAdmin();
    const { employee: teamLead, token: teamLeadToken } = await seedEmployee(
      'lead@cad.test',
      'Team Lead Tara',
    );
    const { employee: bob, token: bobToken } = await seedEmployee(
      'bob@cad.test',
      'Bob Member',
    );
    const { employee: carol, token: carolToken } = await seedEmployee(
      'carol@cad.test',
      'Carol JoinerLater',
    );

    const teamRes = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'UKRI Division',
        description: 'UKRI collaborative unit',
        memberIds: [teamLead.id, bob.id],
        leadEmployeeId: teamLead.id,
      });
    expect(teamRes.status).toBe(201);
    const teamId = teamRes.body.data.team.id as string;

    // Assign Collaborative task where Bob (NOT Team Lead Tara) is appointed Task Lead
    const createRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetType: 'ENTIRE_TEAM',
        executionMode: 'COLLABORATIVE',
        teamId,
        taskLeadId: bob.id,
        title: 'UKRI Architecture Review',
        description: 'Prepare collaborative CAD architecture review notes.',
        priority: 'HIGH',
        startDate: futureIso(0),
        submissionDeadline: futureIso(5),
      });

    expect(createRes.status).toBe(201);
    const taskId = createRes.body.data.task.id as string;
    const groupId = createRes.body.data.assignmentGroup.id as string;
    expect(createRes.body.data.task.executionMode).toBe('COLLABORATIVE');
    expect(createRes.body.data.task.sourceTeamName).toBe('UKRI Division');
    expect(createRes.body.data.task.assignments).toHaveLength(2);
    expect(createRes.body.data.task.snapshots).toHaveLength(2);

    // Mutate team after assignment: add Carol, remove Tara from team, rename team
    await request(app)
      .post(`/api/v1/admin/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId: carol.id });
    await request(app)
      .delete(`/api/v1/admin/teams/${teamId}/members/${teamLead.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    await request(app)
      .patch(`/api/v1/admin/teams/${teamId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'UKRI Renamed Team' });

    // Historical snapshot still retains ONLY Tara + Bob under "UKRI Division", NOT Carol!
    const groupDetailRes = await request(app)
      .get(`/api/v1/admin/assignment-groups/${groupId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(groupDetailRes.status).toBe(200);
    expect(groupDetailRes.body.data.assignmentGroup.sourceTeamName).toBe(
      'UKRI Division',
    );
    expect(groupDetailRes.body.data.snapshots).toHaveLength(2);
    const snapshotIds = groupDetailRes.body.data.snapshots.map(
      (s: { employeeId: string }) => s.employeeId,
    );
    expect(snapshotIds).toContain(teamLead.id);
    expect(snapshotIds).toContain(bob.id);
    expect(snapshotIds).not.toContain(carol.id);

    // Carol (joined later) CANNOT view task or join its collaborative discussion
    const carolTaskRes = await request(app)
      .get(`/api/v1/employee/tasks/${taskId}`)
      .set('Authorization', `Bearer ${carolToken}`);
    expect(carolTaskRes.status).toBe(404);

    const carolChatRes = await request(app)
      .get(`/api/v1/tasks/${taskId}/conversation`)
      .set('Authorization', `Bearer ${carolToken}`);
    expect(carolChatRes.status).toBe(403);

    // Tara (removed from team later) still has historical task access & chat access
    const taraChatRes = await request(app)
      .get(`/api/v1/tasks/${taskId}/conversation`)
      .set('Authorization', `Bearer ${teamLeadToken}`);
    expect(taraChatRes.status).toBe(200);
    const convId = taraChatRes.body.data.conversation.id as string;

    const taraMsgRes = await request(app)
      .post(`/api/v1/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${teamLeadToken}`)
      .send({ content: 'Started drafting section 1 on the shared task.' });
    expect(taraMsgRes.status).toBe(201);

    // Tara starts the shared collaborative task -> shared status transitions to IN_PROGRESS
    const startRes = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${teamLeadToken}`);
    expect(startRes.status).toBe(200);

    // Tara (MEMBER on this task, even though formerly Team Lead) CANNOT submit shared deliverable
    const nonLeadSubmit = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${teamLeadToken}`)
      .send({
        completionDescription: 'Non-lead attempt at shared submission.',
        links: [{ url: 'https://example.com/non-lead-doc', label: 'Doc' }],
      });
    expect(nonLeadSubmit.status).toBe(403);

    // Bob (appointed Task Lead) submits shared deliverable -> Admin approves -> both see APPROVED
    const leadSubmit = await request(app)
      .post(`/api/v1/employee/tasks/${taskId}/submit`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        completionDescription: 'Complete collaborative architecture specification.',
        links: [{ url: 'https://example.com/ukri-arch', label: 'Final Spec' }],
      });
    expect(leadSubmit.status).toBe(201);

    const approveRes = await request(app)
      .post(`/api/v1/admin/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ closingNote: 'Strong collaborative work.' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('APPROVED');

    // Notifications were persisted for collaborative assignment
    const notifs = await prisma.notification.findMany({
      where: { taskId, type: 'COLLABORATIVE_TASK_ASSIGNED' },
    });
    expect(notifs).toHaveLength(2);
  });

  it('runs Individual team batch tasks independently with shared batch discussion, revocation, and cancellation', async () => {
    const { token: adminToken } = await seedAdmin();
    const { employee: alice, token: aliceToken } = await seedEmployee(
      'alice@cad.test',
      'Alice Emp',
    );
    const { employee: dave, token: daveToken } = await seedEmployee(
      'dave@cad.test',
      'Dave Emp',
    );
    const { employee: eve, token: eveToken } = await seedEmployee(
      'eve@cad.test',
      'Eve Outsider',
    );

    const teamRes = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'QA Batch Team',
        memberIds: [alice.id, dave.id],
      });
    expect(teamRes.status).toBe(201);
    const teamId = teamRes.body.data.team.id as string;

    const batchRes = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetType: 'ENTIRE_TEAM',
        executionMode: 'INDIVIDUAL',
        teamId,
        title: 'Monthly Security Checklist',
        description: 'Each member completes their independent checklist.',
        priority: 'MEDIUM',
        startDate: futureIso(0),
        submissionDeadline: futureIso(4),
      });

    expect(batchRes.status).toBe(201);
    const groupId = batchRes.body.data.assignmentGroup.id as string;
    const createdTaskIds = batchRes.body.data.createdTaskIds as string[];
    expect(createdTaskIds).toHaveLength(2);

    // Find Alice's vs Dave's task IDs
    const groupDetail = await request(app)
      .get(`/api/v1/admin/assignment-groups/${groupId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(groupDetail.status).toBe(200);
    const aliceTask = groupDetail.body.data.tasks.find(
      (t: { assignee: { id: string } }) => t.assignee.id === alice.id,
    );
    const daveTask = groupDetail.body.data.tasks.find(
      (t: { assignee: { id: string } }) => t.assignee.id === dave.id,
    );
    expect(aliceTask.id).not.toBe(daveTask.id);

    // Alice starts, submits, and gets APPROVED; Dave stays NOT_STARTED
    await request(app)
      .post(`/api/v1/employee/tasks/${aliceTask.id}/start`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    await request(app)
      .post(`/api/v1/employee/tasks/${aliceTask.id}/submit`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        completionDescription: 'Alice security verification complete.',
        links: [{ url: 'https://example.com/alice-check' }],
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/admin/tasks/${aliceTask.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ closingNote: 'Looks good' })
      .expect(200);

    const daveTaskCheck = await request(app)
      .get(`/api/v1/employee/tasks/${daveTask.id}`)
      .set('Authorization', `Bearer ${daveToken}`);
    expect(daveTaskCheck.status).toBe(200);
    expect(daveTaskCheck.body.data.task.status).toBe('NOT_STARTED');

    // Individual mode shared batch discussion accessible to Alice & Dave, blocked for Eve
    const batchChatRes = await request(app)
      .get(`/api/v1/assignment-groups/${groupId}/conversation`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(batchChatRes.status).toBe(200);
    const batchConvId = batchChatRes.body.data.conversation.id as string;

    await request(app)
      .post(`/api/v1/conversations/${batchConvId}/messages`)
      .set('Authorization', `Bearer ${daveToken}`)
      .send({ content: 'Clarifying checklist item #3 for the team.' })
      .expect(201);

    await request(app)
      .get(`/api/v1/assignment-groups/${groupId}/conversation`)
      .set('Authorization', `Bearer ${eveToken}`)
      .expect(403);

    // No Employee <-> Employee general direct chat allowed
    await request(app)
      .post('/api/v1/conversations/direct')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ recipientId: dave.id })
      .expect(403);

    // Explicit participant removal revokes Dave from batch & batch conversation
    const removeRes = await request(app)
      .delete(`/api/v1/admin/assignment-groups/${groupId}/participants/${dave.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(removeRes.status).toBe(200);

    await request(app)
      .get(`/api/v1/assignment-groups/${groupId}/conversation`)
      .set('Authorization', `Bearer ${daveToken}`)
      .expect(403);

    // Add Eve to team cleanly? Verify she STILL cannot access old batch discussion
    await request(app)
      .post(`/api/v1/admin/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeId: eve.id })
      .expect(201);
    await request(app)
      .get(`/api/v1/assignment-groups/${groupId}/conversation`)
      .set('Authorization', `Bearer ${eveToken}`)
      .expect(403);

    // Cancel remaining active tasks in batch
    const cancelBatch = await request(app)
      .post(`/api/v1/admin/assignment-groups/${groupId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Superseded by Q2 security policy' });
    expect(cancelBatch.status).toBe(200);
    expect(cancelBatch.body.data.assignmentGroup.cancelledAt).toBeTruthy();

    // Alice's already APPROVED task remains APPROVED
    const alicePostCancel = await request(app)
      .get(`/api/v1/employee/tasks/${aliceTask.id}`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(alicePostCancel.body.data.task.status).toBe('APPROVED');
  });

  it('rejects inactive or zero-member teams, blocks invalid Task Lead with atomic rollback, and prevents double-counting in Team Analytics', async () => {
    const { token: adminToken } = await seedAdmin();
    const { employee: e1 } = await seedEmployee('e1@cad.test', 'Emp One');
    const { employee: e2 } = await seedEmployee('e2@cad.test', 'Emp Two');
    const { employee: outsider } = await seedEmployee(
      'out@cad.test',
      'Outsider Emp',
    );

    // Empty team cannot be assigned
    const emptyTeam = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Empty Team', memberIds: [] });
    const emptyTeamId = emptyTeam.body.data.team.id as string;

    const failEmpty = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetType: 'ENTIRE_TEAM',
        executionMode: 'COLLABORATIVE',
        teamId: emptyTeamId,
        title: 'Should Fail',
        description: 'No active members.',
        startDate: futureIso(0),
        submissionDeadline: futureIso(2),
      });
    expect(failEmpty.status).toBe(400);

    // Active team with e1 & e2
    const activeTeamRes = await request(app)
      .post('/api/v1/admin/teams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Analytics Team', memberIds: [e1.id, e2.id] });
    const teamId = activeTeamRes.body.data.team.id as string;

    // Invalid Task Lead outside team rolls back atomically with 0 orphaned records
    const failBadLead = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetType: 'ENTIRE_TEAM',
        executionMode: 'COLLABORATIVE',
        teamId,
        taskLeadId: outsider.id,
        title: 'Rollback Task',
        description: 'Task Lead outside team must roll back.',
        startDate: futureIso(0),
        submissionDeadline: futureIso(2),
      });
    expect(failBadLead.status).toBe(400);
    expect(await prisma.task.count()).toBe(0);
    expect(await prisma.taskAssignmentGroup.count()).toBe(0);
    expect(await prisma.teamMembershipSnapshot.count()).toBe(0);

    // Assign 1 Collaborative shared task (counts as 1 team task, NOT 2) + 1 Individual batch (counts as 2 instances)
    await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetType: 'ENTIRE_TEAM',
        executionMode: 'COLLABORATIVE',
        teamId,
        taskLeadId: e1.id,
        title: 'Collab Task 1',
        description: 'Shared deliverable.',
        startDate: futureIso(0),
        submissionDeadline: futureIso(3),
      })
      .expect(201);

    await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetType: 'ENTIRE_TEAM',
        executionMode: 'INDIVIDUAL',
        teamId,
        title: 'Individual Batch 1',
        description: 'Independent tasks.',
        startDate: futureIso(0),
        submissionDeadline: futureIso(4),
      })
      .expect(201);

    // Create private PersonalTask for e1 (must NEVER enter team analytics)
    await prisma.personalTask.create({
      data: {
        ownerId: e1.id,
        title: 'Private Personal Dentist Appointment',
        status: 'COMPLETED',
        priority: 'LOW',
      },
    });

    const analyticsRes = await request(app)
      .get('/api/v1/admin/analytics/teams?preset=this_month')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analyticsRes.status).toBe(200);
    const summary = analyticsRes.body.data.summary;
    expect(summary.totalActiveTeams).toBe(2);
    expect(summary.collaborativeTaskCount).toBe(1);
    expect(summary.individualTaskInstanceCount).toBe(2);
    expect(summary.individualBatchCount).toBe(1);
    expect(summary.teamTasksAssigned).toBe(3);

    const teamRow = analyticsRes.body.data.teams.find(
      (t: { teamId: string }) => t.teamId === teamId,
    );
    expect(teamRow.collaborativeTaskCount).toBe(1);
    expect(teamRow.individualTaskInstanceCount).toBe(2);

    const e1Workload = analyticsRes.body.data.employeeWorkload.find(
      (w: { employeeId: string }) => w.employeeId === e1.id,
    );
    expect(e1Workload.collaborativeParticipations).toBe(1);
    expect(e1Workload.individualInstances).toBe(1);

    // Deactivate team -> new assignments blocked; analytics keeps team historical metrics
    await request(app)
      .patch(`/api/v1/admin/teams/${teamId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'INACTIVE' })
      .expect(200);

    const failInactive = await request(app)
      .post('/api/v1/admin/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetType: 'ENTIRE_TEAM',
        executionMode: 'INDIVIDUAL',
        teamId,
        title: 'Should Fail Inactive',
        description: 'Cannot assign to inactive team.',
        startDate: futureIso(0),
        submissionDeadline: futureIso(2),
      });
    expect(failInactive.status).toBe(409);
  });
});
