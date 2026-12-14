import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

function buildFakeM4aBuffer(payloadSize = 64): Buffer {
  const header = Buffer.from([
    0x00, 0x00, 0x00, 0x18,
    0x66, 0x74, 0x79, 0x70,
    0x4d, 0x34, 0x41, 0x20,
    0x00, 0x00, 0x00, 0x00,
    0x4d, 0x34, 0x41, 0x20,
    0x6d, 0x70, 0x34, 0x32,
  ]);
  return Buffer.concat([header, Buffer.alloc(payloadSize, 0xcd)]);
}

async function createUploadedVoiceNote(
  app: ReturnType<typeof createApp>,
  token: string,
  title: string,
) {
  const createRes = await request(app)
    .post('/api/v1/voice-notes')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title,
      mimeType: 'audio/mp4',
      durationMs: 45_000,
      recordingStartedAt: new Date().toISOString(),
    });
  expect(createRes.status).toBe(201);
  const noteId = createRes.body.data.voiceNote.id as string;
  const uploadToken = createRes.body.data.upload.uploadToken as string;

  const upRes = await request(app)
    .put(`/api/v1/voice-notes/${noteId}/upload`)
    .set('Authorization', `Bearer ${token}`)
    .set('x-voice-upload-token', uploadToken)
    .set('Content-Type', 'audio/mp4')
    .send(buildFakeM4aBuffer(96));
  expect(upRes.status).toBe(200);

  const compRes = await request(app)
    .post(`/api/v1/voice-notes/${noteId}/complete`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      durationMs: 45_000,
      markers: [{ positionMs: 10_000, label: 'Key decision' }],
    });
  expect(compRes.status).toBe(200);
  return noteId;
}

describe('Voice Notes Prompt 2: Task Linking, Controlled Sharing, Notifications & Security', () => {
  const testStorageDir = path.resolve(
    process.cwd(),
    'storage',
    `voice-notes-p2-test-${process.pid}`,
  );
  const testEnv = {
    ...getTestEnv(),
    VOICE_STORAGE_LOCAL_DIR: testStorageDir,
    VOICE_MAX_FILE_BYTES: 1024 * 1024,
    VOICE_USER_QUOTA_BYTES: 5 * 1024 * 1024,
    VOICE_SIGNED_URL_TTL_SECONDS: 300,
  };
  const app = createApp({ env: testEnv });

  let adminId = '';
  let adminToken = '';
  let emp1Id = '';
  let emp1Token = '';
  let emp2Id = '';
  let emp2Token = '';
  let emp3TeamOnlyId = '';
  let emp3TeamOnlyToken = '';
  let teamId = '';
  let collabTaskId = '';
  let indivTask1Id = '';
  let indivTask2Id = '';

  beforeAll(async () => {
    fs.rmSync(testStorageDir, { recursive: true, force: true });
    await resetTestDatabase();

    const pwHash = await hashPassword('VoiceP2Pass123!');

    const admin = await prisma.user.create({
      data: {
        email: 'admin.vp2@cad.local',
        passwordHash: pwHash,
        fullName: 'CAD Director',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;
    adminToken = signAccessToken(admin.id, admin.role, testEnv);

    const emp1 = await prisma.user.create({
      data: {
        email: 'emp1.vp2@cad.local',
        passwordHash: pwHash,
        fullName: 'Aarav Lead',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: adminId,
      },
    });
    emp1Id = emp1.id;
    emp1Token = signAccessToken(emp1.id, emp1.role, testEnv);

    const emp2 = await prisma.user.create({
      data: {
        email: 'emp2.vp2@cad.local',
        passwordHash: pwHash,
        fullName: 'Priya Member',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: adminId,
      },
    });
    emp2Id = emp2.id;
    emp2Token = signAccessToken(emp2.id, emp2.role, testEnv);

    const emp3 = await prisma.user.create({
      data: {
        email: 'emp3.vp2@cad.local',
        passwordHash: pwHash,
        fullName: 'Rohan Teammate',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: adminId,
      },
    });
    emp3TeamOnlyId = emp3.id;
    emp3TokenInit();

    function emp3TokenInit() {
      emp3TeamOnlyToken = signAccessToken(emp3.id, emp3.role, testEnv);
    }

    // Create a CAD Team containing all 3 employees (to verify team membership alone NEVER grants access)
    const team = await prisma.team.create({
      data: {
        name: 'CAD Core Team',
        normalizedName: 'cad core team',
        createdById: adminId,
        memberships: {
          create: [
            { employeeId: emp1Id, addedById: adminId, isActive: true, isPrimary: true },
            { employeeId: emp2Id, addedById: adminId, isActive: true, isPrimary: true },
            { employeeId: emp3TeamOnlyId, addedById: adminId, isActive: true, isPrimary: true },
          ],
        },
      },
    });
    teamId = team.id;

    // Create a collaborative task for emp1 + emp2 ONLY (emp3 is NOT assigned!)
    const start = new Date();
    const deadline = new Date(Date.now() + 86_400_000);
    const collabTask = await prisma.task.create({
      data: {
        title: 'Website Redesign',
        description: 'Collaborative redesign deliverable',
        startDate: start,
        submissionDeadline: deadline,
        assigneeId: emp1Id,
        createdById: adminId,
        executionMode: 'COLLABORATIVE',
        sourceTeamId: teamId,
        sourceTeamName: 'CAD Core Team',
        assignments: {
          create: [
            { employeeId: emp1Id, assignmentRole: 'LEAD', isActive: true },
            { employeeId: emp2Id, assignmentRole: 'MEMBER', isActive: true },
          ],
        },
      },
    });
    collabTaskId = collabTask.id;

    // Create an Individual assignment batch with two isolated task instances (emp1 vs emp2)
    const group = await prisma.taskAssignmentGroup.create({
      data: {
        title: 'Weekly Status Batch',
        description: 'Weekly status updates',
        startDate: start,
        submissionDeadline: deadline,
        targetType: 'MULTIPLE_EMPLOYEES',
        executionMode: 'INDIVIDUAL',
        createdById: adminId,
      },
    });
    const t1 = await prisma.task.create({
      data: {
        title: 'Weekly Status — Aarav',
        description: 'Individual task 1',
        startDate: start,
        submissionDeadline: deadline,
        assigneeId: emp1Id,
        createdById: adminId,
        assignmentGroupId: group.id,
        executionMode: 'INDIVIDUAL',
        assignments: { create: [{ employeeId: emp1Id, assignmentRole: 'LEAD', isActive: true }] },
      },
    });
    indivTask1Id = t1.id;

    const t2 = await prisma.task.create({
      data: {
        title: 'Weekly Status — Priya',
        description: 'Individual task 2',
        startDate: start,
        submissionDeadline: deadline,
        assigneeId: emp2Id,
        createdById: adminId,
        assignmentGroupId: group.id,
        executionMode: 'INDIVIDUAL',
        assignments: { create: [{ employeeId: emp2Id, assignmentRole: 'LEAD', isActive: true }] },
      },
    });
    indivTask2Id = t2.id;
  });

  afterAll(async () => {
    fs.rmSync(testStorageDir, { recursive: true, force: true });
    await disconnectPrisma();
  });

  it('enforces private linking defaults, ownership guards, duplicate link prevention, Admin privacy, explicit sharing, notifications, participant revocation, and unlinking', async () => {
    const noteId = await createUploadedVoiceNote(
      app,
      emp1Token,
      'Client Requirement Sync',
    );

    // 1. User cannot link another person's Voice Note
    const stealLinkRes = await request(app)
      .post(`/api/v1/voice-notes/${noteId}/tasks`)
      .set('Authorization', `Bearer ${emp2Token}`)
      .send({ taskId: collabTaskId });
    expect(stealLinkRes.status).toBe(403);

    // 2. Owner cannot link to an unauthorized task (indivTask2 belongs to emp2 only)
    const unauthTaskRes = await request(app)
      .post(`/api/v1/voice-notes/${noteId}/tasks`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ taskId: indivTask2Id });
    expect(unauthTaskRes.status).toBe(403);

    // 3. Linkable tasks returns authorized tasks (collabTask & indivTask1, NOT indivTask2)
    const linkableRes = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/linkable-tasks`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(linkableRes.status).toBe(200);
    const linkableIds = (linkableRes.body.data.tasks as Array<{ id: string }>).map(
      t => t.id,
    );
    expect(linkableIds).toContain(collabTaskId);
    expect(linkableIds).toContain(indivTask1Id);
    expect(linkableIds).not.toContain(indivTask2Id);

    // 4. Owner links Voice Note to collaborative task -> defaults strictly to PRIVATE
    const linkRes = await request(app)
      .post(`/api/v1/voice-notes/${noteId}/tasks`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        taskId: collabTaskId,
        contextNote: 'Client requirement discussion',
      });
    expect(linkRes.status).toBe(201);
    expect(linkRes.body.data.link.sharingStatus).toBe('PRIVATE');
    expect(linkRes.body.data.link.contextNote).toBe('Client requirement discussion');

    // 5. Duplicate active link is rejected (409)
    const dupRes = await request(app)
      .post(`/api/v1/voice-notes/${noteId}/tasks`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ taskId: collabTaskId });
    expect(dupRes.status).toBe(409);

    // 6. Multiple task linking works (also link to indivTask1)
    const linkIndivRes = await request(app)
      .post(`/api/v1/voice-notes/${noteId}/tasks`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ taskId: indivTask1Id, contextNote: 'Personal checklist sync' });
    expect(linkIndivRes.status).toBe(201);

    // 7. While PRIVATE: emp2 (task participant) AND Admin CANNOT access or see it on Task Details
    const emp2TaskNotesPriv = await request(app)
      .get(`/api/v1/tasks/${collabTaskId}/voice-notes`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2TaskNotesPriv.status).toBe(200);
    expect(emp2TaskNotesPriv.body.data.voiceNotes).toHaveLength(0);

    const adminTaskNotesPriv = await request(app)
      .get(`/api/v1/tasks/${collabTaskId}/voice-notes`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminTaskNotesPriv.status).toBe(200);
    expect(adminTaskNotesPriv.body.data.voiceNotes).toHaveLength(0);

    const adminPlayPriv = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminPlayPriv.status).toBe(403);

    // Owner CAN see their own private linked note on Task Details
    const emp1TaskNotesPriv = await request(app)
      .get(`/api/v1/tasks/${collabTaskId}/voice-notes`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(emp1TaskNotesPriv.status).toBe(200);
    expect(emp1TaskNotesPriv.body.data.voiceNotes).toHaveLength(1);
    expect(emp1TaskNotesPriv.body.data.voiceNotes[0].sharingStatus).toBe('PRIVATE');

    // No notification sent when linked privately
    const notifCountBefore = await prisma.notification.count({
      where: { type: 'VOICE_NOTE_SHARED' },
    });
    expect(notifCountBefore).toBe(0);

    // 8. Edit context note
    const ctxRes = await request(app)
      .patch(`/api/v1/voice-notes/${noteId}/tasks/${collabTaskId}`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ contextNote: 'Updated deadline clarification' });
    expect(ctxRes.status).toBe(200);
    expect(ctxRes.body.data.link.contextNote).toBe('Updated deadline clarification');

    // 9. Owner explicitly shares with collaborative task participants
    const shareRes = await request(app)
      .patch(`/api/v1/voice-notes/${noteId}/tasks/${collabTaskId}/sharing`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ sharingStatus: 'SHARED' });
    expect(shareRes.status).toBe(200);
    expect(shareRes.body.data.link.sharingStatus).toBe('SHARED');

    // Notifications created for emp2 and admin (NOT emp1 owner, NOT emp3 team-only) with zero audio/URLs
    const sharedNotifs = await prisma.notification.findMany({
      where: { type: 'VOICE_NOTE_SHARED', taskId: collabTaskId },
    });
    const notifiedUserIds = sharedNotifs.map(n => n.userId);
    expect(notifiedUserIds).toContain(emp2Id);
    expect(notifiedUserIds).toContain(adminId);
    expect(notifiedUserIds).not.toContain(emp1Id);
    expect(notifiedUserIds).not.toContain(emp3TeamOnlyId);
    expect(sharedNotifs[0].body).toContain('Website Redesign');
    expect(sharedNotifs[0].body).not.toContain('/stream');

    // 10. Authorized participant (emp2) and Admin can view & play shared recording via 206 Range
    const emp2TaskNotesShared = await request(app)
      .get(`/api/v1/tasks/${collabTaskId}/voice-notes`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2TaskNotesShared.status).toBe(200);
    expect(emp2TaskNotesShared.body.data.voiceNotes).toHaveLength(1);

    const emp2DetailRes = await request(app)
      .get(`/api/v1/voice-notes/${noteId}`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2DetailRes.status).toBe(200);
    // Non-owner does NOT see owner's unrelated private indivTask1 link!
    const emp2VisibleLinkIds = (
      emp2DetailRes.body.data.voiceNote.linkedTasks as Array<{ taskId: string }>
    ).map(l => l.taskId);
    expect(emp2VisibleLinkIds).toEqual([collabTaskId]);

    const emp2PlayDesc = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2PlayDesc.status).toBe(200);
    const emp2StreamUrl = emp2PlayDesc.body.data.playbackUrl as string;

    const emp2Range = await request(app)
      .get(emp2StreamUrl)
      .set('Range', 'bytes=0-15');
    expect(emp2Range.status).toBe(206);

    // 11. Team membership alone does NOT grant access (emp3 is in CAD Core Team, not assigned to collabTask)
    const emp3TaskNotes = await request(app)
      .get(`/api/v1/tasks/${collabTaskId}/voice-notes`)
      .set('Authorization', `Bearer ${emp3TeamOnlyToken}`);
    expect(emp3TaskNotes.status).toBe(403);

    const emp3Play = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${emp3TeamOnlyToken}`);
    expect(emp3Play.status).toBe(403);

    // 12. Removing participant (emp2) from task immediately revokes future playback, even with existing signed token!
    await prisma.taskAssignment.updateMany({
      where: { taskId: collabTaskId, employeeId: emp2Id },
      data: { isActive: false },
    });

    const emp2AfterRemovalStream = await request(app).get(emp2StreamUrl);
    expect(emp2AfterRemovalStream.status).toBe(403);

    const emp2AfterRemovalTicket = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2AfterRemovalTicket.status).toBe(403);

    // Restore emp2 assignment to test explicit sharing revocation & unlinking next
    await prisma.taskAssignment.updateMany({
      where: { taskId: collabTaskId, employeeId: emp2Id },
      data: { isActive: true },
    });

    // 13. Revoking sharing (SHARED -> PRIVATE) immediately blocks future playback & ticket issuance
    const adminStreamTicket = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminStreamTicket.status).toBe(200);
    const adminStreamUrl = adminStreamTicket.body.data.playbackUrl as string;

    const revokeRes = await request(app)
      .patch(`/api/v1/voice-notes/${noteId}/tasks/${collabTaskId}/sharing`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ sharingStatus: 'PRIVATE' });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.link.sharingStatus).toBe('PRIVATE');

    const adminRevokedStream = await request(app).get(adminStreamUrl);
    expect(adminRevokedStream.status).toBe(403);

    const emp2RevokedTicket = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2RevokedTicket.status).toBe(403);

    // 14. Individual batch isolation: linking & sharing on indivTask1 never exposes to indivTask2
    await request(app)
      .patch(`/api/v1/voice-notes/${noteId}/tasks/${indivTask1Id}/sharing`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ sharingStatus: 'SHARED' });

    const indiv2Notes = await request(app)
      .get(`/api/v1/tasks/${indivTask2Id}/voice-notes`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(indiv2Notes.status).toBe(200);
    expect(indiv2Notes.body.data.voiceNotes).toHaveLength(0);

    // 15. Unlinking blocks task access, preserves recording, and preserves audit history
    const unlinkRes = await request(app)
      .delete(`/api/v1/voice-notes/${noteId}/tasks/${collabTaskId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(unlinkRes.status).toBe(200);

    const afterUnlinkList = await request(app)
      .get(`/api/v1/tasks/${collabTaskId}/voice-notes`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterUnlinkList.status).toBe(200);
    expect(afterUnlinkList.body.data.voiceNotes).toHaveLength(0);

    // Owner still retains full access and can still play audio after unlinking!
    const ownerPlayAfterUnlink = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(ownerPlayAfterUnlink.status).toBe(200);

    // Verify audit events recorded without leaking audio/tokens/storageKey
    const linksAndAudit = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/tasks`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(linksAndAudit.status).toBe(200);
    const actions = (
      linksAndAudit.body.data.auditEvents as Array<{ action: string }>
    ).map(a => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'LINKED',
        'CONTEXT_UPDATED',
        'SHARED',
        'REVOKED',
        'UNLINKED',
      ]),
    );
    const auditJson = JSON.stringify(linksAndAudit.body.data.auditEvents);
    expect(auditJson).not.toContain('storageKey');
    expect(auditJson).not.toContain('stream?token');

    // Verify library linkFilter queries
    const linkedOnly = await request(app)
      .get('/api/v1/voice-notes?linkFilter=LINKED')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(linkedOnly.status).toBe(200);
    expect(linkedOnly.body.data.voiceNotes).toHaveLength(1);
  });

  it('prevents sharing incomplete uploads and preserves owner access even if owner is removed from task', async () => {
    const pendingRes = await request(app)
      .post('/api/v1/voice-notes')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'Incomplete Upload Note',
        mimeType: 'audio/mp4',
        durationMs: 20_000,
        recordingStartedAt: new Date().toISOString(),
      });
    expect(pendingRes.status).toBe(201);
    const pendingId = pendingRes.body.data.voiceNote.id as string;

    await request(app)
      .post(`/api/v1/voice-notes/${pendingId}/tasks`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ taskId: collabTaskId });

    // Cannot share an incomplete upload
    const shareFail = await request(app)
      .patch(`/api/v1/voice-notes/${pendingId}/tasks/${collabTaskId}/sharing`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ sharingStatus: 'SHARED' });
    expect(shareFail.status).toBe(400);

    // Upload & share completed note, then remove owner from task -> owner STILL keeps access to their own recording!
    const ownedNoteId = await createUploadedVoiceNote(
      app,
      emp2Token,
      'Emp2 Owned Recording',
    );
    await request(app)
      .post(`/api/v1/voice-notes/${ownedNoteId}/tasks`)
      .set('Authorization', `Bearer ${emp2Token}`)
      .send({ taskId: collabTaskId });

    await prisma.taskAssignment.updateMany({
      where: { taskId: collabTaskId, employeeId: emp2Id },
      data: { isActive: false },
    });

    const ownerStillAccess = await request(app)
      .get(`/api/v1/voice-notes/${ownedNoteId}/playback-url`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(ownerStillAccess.status).toBe(200);
  });
});
