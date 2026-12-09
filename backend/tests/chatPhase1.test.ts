import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Chat Phase 1: Messaging Foundation, Security, Lifecycle & Pagination', () => {
  const testEnv = getTestEnv();
  const app = createApp({ env: testEnv });

  const ORG_A = '00000000-0000-0000-0000-000000000001';
  const ORG_B = '00000000-0000-0000-0000-000000000002';

  beforeEach(async () => {
    delete process.env.ENABLE_TEST_RATE_LIMIT;
    await resetTestDatabase();
  });

  afterAll(async () => {
    delete process.env.ENABLE_TEST_RATE_LIMIT;
    await disconnectPrisma();
  });

  async function seedActors() {
    const hash = await hashPassword('Password123!');
    const adminA = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'admin-a@chat.test',
        passwordHash: hash,
        fullName: 'Alice Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const adminA2 = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'admin-a2@chat.test',
        passwordHash: hash,
        fullName: 'Arthur Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const empA1 = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'emp-a1@chat.test',
        passwordHash: hash,
        fullName: 'Rahul Dev',
        jobTitle: 'Backend Engineer',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const empA2 = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'emp-a2@chat.test',
        passwordHash: hash,
        fullName: 'Priya QA',
        jobTitle: 'QA Lead',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const empA3 = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'emp-a3@chat.test',
        passwordHash: hash,
        fullName: 'Vikram Outsider',
        jobTitle: 'Designer',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    const inactiveEmp = await prisma.user.create({
      data: {
        organizationId: ORG_A,
        email: 'inactive-a@chat.test',
        passwordHash: hash,
        fullName: 'Inactive Member',
        role: 'EMPLOYEE',
        isActive: false,
        mustChangePassword: false,
      },
    });
    const adminB = await prisma.user.create({
      data: {
        organizationId: ORG_B,
        email: 'admin-b@other.test',
        passwordHash: hash,
        fullName: 'OrgB Admin',
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const empB = await prisma.user.create({
      data: {
        organizationId: ORG_B,
        email: 'emp-b@other.test',
        passwordHash: hash,
        fullName: 'OrgB Employee',
        role: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });

    return {
      adminA,
      adminA2,
      empA1,
      empA2,
      empA3,
      inactiveEmp,
      adminB,
      empB,
      tokens: {
        adminA: signAccessToken(adminA.id, 'ADMIN', testEnv),
        adminA2: signAccessToken(adminA2.id, 'ADMIN', testEnv),
        empA1: signAccessToken(empA1.id, 'EMPLOYEE', testEnv),
        empA2: signAccessToken(empA2.id, 'EMPLOYEE', testEnv),
        empA3: signAccessToken(empA3.id, 'EMPLOYEE', testEnv),
        adminB: signAccessToken(adminB.id, 'ADMIN', testEnv),
        empB: signAccessToken(empB.id, 'EMPLOYEE', testEnv),
      },
    };
  }

  describe('Direct Conversations (1-to-1 ADMIN <-> EMPLOYEE)', () => {
    it('creates canonical direct conversation, reuses on reversed/concurrent calls, and blocks forbidden pairs', async () => {
      const { adminA, adminA2, empA1, empA2, inactiveEmp, empB, tokens } =
        await seedActors();

      // Admin -> Employee creates 201
      const createRes = await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ employeeId: empA1.id });
      expect(createRes.status).toBe(201);
      expect(createRes.body.success).toBe(true);
      const convId = createRes.body.data.conversation.id;
      expect(createRes.body.data.conversation.type).toBe('DIRECT');
      expect(createRes.body.data.conversation.taskId).toBeNull();
      expect(createRes.body.data.conversation.otherParticipant.id).toBe(
        empA1.id,
      );

      // Reversed Employee -> Admin returns existing canonical conversation (200)
      const reuseRes = await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.empA1}`)
        .send({ adminId: adminA.id });
      expect(reuseRes.status).toBe(200);
      expect(reuseRes.body.data.conversation.id).toBe(convId);
      expect(reuseRes.body.data.conversation.otherParticipant.id).toBe(
        adminA.id,
      );

      // Concurrent creations for new pair converge on exactly 1 DB conversation
      const concurrent = await Promise.all([
        request(app)
          .post('/api/v1/conversations/direct')
          .set('Authorization', `Bearer ${tokens.adminA}`)
          .send({ employeeId: empA2.id }),
        request(app)
          .post('/api/v1/conversations/direct')
          .set('Authorization', `Bearer ${tokens.empA2}`)
          .send({ recipientId: adminA.id }),
      ]);
      expect([200, 201]).toContain(concurrent[0].status);
      expect([200, 201]).toContain(concurrent[1].status);
      expect(concurrent[0].body.data.conversation.id).toBe(
        concurrent[1].body.data.conversation.id,
      );

      const dbDirectCount = await prisma.conversation.count({
        where: { type: 'DIRECT' },
      });
      expect(dbDirectCount).toBe(2);

      // Employee <-> Employee rejected (403)
      const empToEmp = await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.empA1}`)
        .send({ employeeId: empA2.id });
      expect(empToEmp.status).toBe(403);

      // Admin <-> Admin rejected (403)
      const adminToAdmin = await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ recipientId: adminA2.id });
      expect(adminToAdmin.status).toBe(403);

      // Cross-org Admin <-> Employee denied (404)
      const crossOrg = await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ employeeId: empB.id });
      expect(crossOrg.status).toBe(404);

      // Inactive target rejected (400)
      const inactiveTarget = await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ employeeId: inactiveEmp.id });
      expect(inactiveTarget.status).toBe(400);
    });
  });

  describe('Task Discussions, PersonalTask Isolation & Reassignment Lifecycle', () => {
    it('auto-creates canonical TASK conversation on task creation, enforces strict access, and revokes old assignees on reassignment while preserving history', async () => {
      const { empA1, empA2, empA3, tokens } = await seedActors();

      // Create organization task assigned to empA1
      const taskRes = await request(app)
        .post('/api/v1/admin/tasks')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({
          title: 'Launch Production API',
          description: 'Deploy and verify chat schema',
          priority: 'HIGH',
          assigneeId: empA1.id,
          startDate: '2026-12-08T09:00:00.000Z',
          submissionDeadline: '2026-12-12T18:00:00.000Z',
        });
      expect(taskRes.status).toBe(201);
      const taskId = taskRes.body.data.task.id;

      // Concurrent task discussion fetches resolve identically with 1 DB row
      const [convAdmin, convEmp] = await Promise.all([
        request(app)
          .get(`/api/v1/tasks/${taskId}/conversation`)
          .set('Authorization', `Bearer ${tokens.adminA}`),
        request(app)
          .get(`/api/v1/tasks/${taskId}/conversation`)
          .set('Authorization', `Bearer ${tokens.empA1}`),
      ]);
      expect(convAdmin.status).toBe(200);
      expect(convEmp.status).toBe(200);
      const taskConvId = convAdmin.body.data.conversation.id;
      expect(convEmp.body.data.conversation.id).toBe(taskConvId);
      expect(convAdmin.body.data.conversation.type).toBe('TASK');
      expect(convAdmin.body.data.conversation.taskId).toBe(taskId);

      // Unassigned same-org employee is forbidden (403)
      const outsiderTaskRes = await request(app)
        .get(`/api/v1/tasks/${taskId}/conversation`)
        .set('Authorization', `Bearer ${tokens.empA3}`);
      expect(outsiderTaskRes.status).toBe(403);

      // Cross-org admin is isolated without leaking existence (404)
      const crossOrgTaskRes = await request(app)
        .get(`/api/v1/tasks/${taskId}/conversation`)
        .set('Authorization', `Bearer ${tokens.adminB}`);
      expect(crossOrgTaskRes.status).toBe(404);

      // PersonalTask cannot open a Task discussion (404)
      const personalTask = await prisma.personalTask.create({
        data: {
          ownerId: empA1.id,
          title: 'My Private Personal Errand',
          priority: 'NORMAL',
          status: 'NOT_STARTED',
        },
      });
      const personalConvRes = await request(app)
        .get(`/api/v1/tasks/${personalTask.id}/conversation`)
        .set('Authorization', `Bearer ${tokens.empA1}`);
      expect(personalConvRes.status).toBe(404);
      const personalConvCount = await prisma.conversation.count({
        where: { taskId: personalTask.id },
      });
      expect(personalConvCount).toBe(0);

      // Original assignee empA1 posts historical message before reassignment
      const msg1 = await request(app)
        .post(`/api/v1/conversations/${taskConvId}/messages`)
        .set('Authorization', `Bearer ${tokens.empA1}`)
        .send({ content: 'Initial API migration check completed.' });
      expect(msg1.status).toBe(201);

      // Admin reassigns task from empA1 -> empA2
      const reassignRes = await request(app)
        .patch(`/api/v1/admin/tasks/${taskId}/reassign`)
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ assigneeId: empA2.id });
      expect(reassignRes.status).toBe(200);

      // Canonical conversation ID stays identical (not recreated)
      const convAfterReassign = await request(app)
        .get(`/api/v1/tasks/${taskId}/conversation`)
        .set('Authorization', `Bearer ${tokens.empA2}`);
      expect(convAfterReassign.status).toBe(200);
      expect(convAfterReassign.body.data.conversation.id).toBe(taskConvId);

      // New assignee sees historical user messages + system lifecycle events in the same thread
      const emp2Msgs = await request(app)
        .get(`/api/v1/conversations/${taskConvId}/messages`)
        .set('Authorization', `Bearer ${tokens.empA2}`);
      expect(emp2Msgs.status).toBe(200);
      const userMsgsAfterReassign = emp2Msgs.body.data.messages.filter(
        (m: { senderType: string }) => m.senderType === 'USER',
      );
      expect(userMsgsAfterReassign).toHaveLength(1);
      expect(userMsgsAfterReassign[0].content).toBe(
        'Initial API migration check completed.',
      );

      // Previous assignee empA1 loses access (deactivated participant)
      const oldRead = await request(app)
        .get(`/api/v1/conversations/${taskConvId}/messages`)
        .set('Authorization', `Bearer ${tokens.empA1}`);
      expect(oldRead.status).toBe(403);

      const oldSend = await request(app)
        .post(`/api/v1/conversations/${taskConvId}/messages`)
        .set('Authorization', `Bearer ${tokens.empA1}`)
        .send({ content: 'Should fail after reassignment' });
      expect(oldSend.status).toBe(403);

      // Multi-employee assignment adds empA3 and removes empA2 cleanly
      const manageRes = await request(app)
        .post(`/api/v1/admin/tasks/${taskId}/assignments`)
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({
          addEmployeeIds: [empA3.id],
          removeEmployeeIds: [empA2.id],
          teamLeadId: empA3.id,
        });
      expect(manageRes.status).toBe(200);

      const emp3Access = await request(app)
        .get(`/api/v1/conversations/${taskConvId}/messages`)
        .set('Authorization', `Bearer ${tokens.empA3}`);
      expect(emp3Access.status).toBe(200);

      const emp2Revoked = await request(app)
        .post(`/api/v1/conversations/${taskConvId}/messages`)
        .set('Authorization', `Bearer ${tokens.empA2}`)
        .send({ content: 'Removed from task' });
      expect(emp2Revoked.status).toBe(403);

      // Cancelled task still preserves conversation and historical messages
      const cancelRes = await request(app)
        .post(`/api/v1/admin/tasks/${taskId}/cancel`)
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ reason: 'Scope shifted' });
      expect(cancelRes.status).toBe(200);

      const afterCancelMsgs = await request(app)
        .get(`/api/v1/conversations/${taskConvId}/messages`)
        .set('Authorization', `Bearer ${tokens.adminA}`);
      expect(afterCancelMsgs.status).toBe(200);
      const preservedUserMsgs = afterCancelMsgs.body.data.messages.filter(
        (m: { senderType: string }) => m.senderType === 'USER',
      );
      expect(preservedUserMsgs).toHaveLength(1);
      expect(preservedUserMsgs[0].content).toBe(
        'Initial API migration check completed.',
      );
    });
  });

  describe('Messaging Validation, Cursor Pagination, Unread Tracking, Rate Limiting & Constraints', () => {
    it('enforces input sanitization, strict body rejection, idempotency, chronological cursor pagination, unread counts & IDOR checks', async () => {
      const { adminA, empA1, tokens } = await seedActors();

      const convRes = await request(app)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ employeeId: empA1.id });
      const convId = convRes.body.data.conversation.id;

      // Blank, whitespace, control-char-only, oversized (>4000) rejected
      for (const badContent of ['', '   \n\t  ', '\u0000\u0007', 'a'.repeat(4001)]) {
        const res = await request(app)
          .post(`/api/v1/conversations/${convId}/messages`)
          .set('Authorization', `Bearer ${tokens.adminA}`)
          .send({ content: badContent });
        expect(res.status).toBe(400);
      }

      // Spoofed server-owned fields rejected by .strict()
      const spoofRes = await request(app)
        .post(`/api/v1/conversations/${convId}/messages`)
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({
          content: 'Legit text',
          senderId: empA1.id,
          senderType: 'SYSTEM',
        });
      expect(spoofRes.status).toBe(400);

      // Idempotency via clientMessageId + control-char sanitization
      const idemKey = 'client-msg-uuid-100';
      const firstSend = await request(app)
        .post(`/api/v1/conversations/${convId}/messages`)
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({
          content: '  Hello\u0000 Rahul!  ',
          clientMessageId: idemKey,
        });
      expect(firstSend.status).toBe(201);
      expect(firstSend.body.data.message.content).toBe('Hello Rahul!');

      const dupSend = await request(app)
        .post(`/api/v1/conversations/${convId}/messages`)
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({
          content: 'Hello Rahul!',
          clientMessageId: idemKey,
        });
      expect(dupSend.status).toBe(200);
      expect(dupSend.body.data.message.id).toBe(firstSend.body.data.message.id);

      // Non-participant IDOR blocked across all conversation endpoints
      const outsiderList = await request(app)
        .get(`/api/v1/conversations/${convId}`)
        .set('Authorization', `Bearer ${tokens.empA2}`);
      expect(outsiderList.status).toBe(403);

      const outsiderSend = await request(app)
        .post(`/api/v1/conversations/${convId}/messages`)
        .set('Authorization', `Bearer ${tokens.empA2}`)
        .send({ content: 'Intrusion attempt' });
      expect(outsiderSend.status).toBe(403);

      const outsiderRead = await request(app)
        .post(`/api/v1/conversations/${convId}/read`)
        .set('Authorization', `Bearer ${tokens.empA2}`);
      expect(outsiderRead.status).toBe(403);

      // Send 4 more messages with slight progression so pagination returns deterministic chronological order
      const baseTime = new Date('2026-12-08T10:00:00.000Z').getTime();
      for (let i = 1; i <= 4; i += 1) {
        await prisma.message.create({
          data: {
            conversationId: convId,
            senderId: adminA.id,
            senderType: 'USER',
            messageType: 'TEXT',
            content: `Ordered msg ${i}`,
            createdAt: new Date(baseTime + i * 1000),
          },
        });
      }

      // Unread count check for empA1 (5 unread from adminA) vs adminA (0 unread)
      const empInbox = await request(app)
        .get('/api/v1/conversations?type=DIRECT')
        .set('Authorization', `Bearer ${tokens.empA1}`);
      expect(empInbox.status).toBe(200);
      expect(empInbox.body.data.conversations).toHaveLength(1);
      expect(empInbox.body.data.conversations[0].unreadCount).toBe(5);

      const adminInbox = await request(app)
        .get('/api/v1/conversations?type=DIRECT')
        .set('Authorization', `Bearer ${tokens.adminA}`);
      expect(adminInbox.status).toBe(200);
      expect(adminInbox.body.data.conversations[0].unreadCount).toBe(0);

      // Cursor pagination page 1 (newest 2 messages sorted chronologically oldest -> newest)
      const page1 = await request(app)
        .get(`/api/v1/conversations/${convId}/messages?limit=2`)
        .set('Authorization', `Bearer ${tokens.empA1}`);
      expect(page1.status).toBe(200);
      expect(page1.body.meta.hasMore).toBe(true);
      expect(page1.body.meta.nextCursor).toBeTruthy();
      expect(page1.body.data.messages.map((m: { content: string }) => m.content)).toEqual([
        'Ordered msg 4',
        'Hello Rahul!',
      ]);

      // Older page using cursor
      const page2 = await request(app)
        .get(
          `/api/v1/conversations/${convId}/messages?limit=3&cursor=${encodeURIComponent(page1.body.meta.nextCursor)}`,
        )
        .set('Authorization', `Bearer ${tokens.empA1}`);
      expect(page2.status).toBe(200);
      expect(page2.body.meta.hasMore).toBe(false);
      expect(page2.body.data.messages.map((m: { content: string }) => m.content)).toEqual([
        'Ordered msg 1',
        'Ordered msg 2',
        'Ordered msg 3',
      ]);

      // Invalid cursor rejected cleanly
      const badCursor = await request(app)
        .get(`/api/v1/conversations/${convId}/messages?cursor=bad-cursor`)
        .set('Authorization', `Bearer ${tokens.empA1}`);
      expect(badCursor.status).toBe(400);

      // Mark read resets empA1 unreadCount to 0 without modifying conversation
      const markReadRes = await request(app)
        .post(`/api/v1/conversations/${convId}/read`)
        .set('Authorization', `Bearer ${tokens.empA1}`);
      expect(markReadRes.status).toBe(200);

      const empInboxAfterRead = await request(app)
        .get('/api/v1/conversations')
        .set('Authorization', `Bearer ${tokens.empA1}`);
      expect(empInboxAfterRead.body.data.conversations[0].unreadCount).toBe(0);

      // DB check constraint protects Message.senderType consistency
      await expect(
        prisma.$executeRaw`
          INSERT INTO "Message" ("id", "conversationId", "senderId", "senderType", "messageType", "content", "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), ${convId}::uuid, NULL, 'USER'::"MessageSenderType", 'TEXT'::"MessageType", 'Invalid sender', NOW(), NOW())
        `,
      ).rejects.toThrow();
    });

    it('enforces chatMessageRateLimiter when enabled in test environment', async () => {
      process.env.ENABLE_TEST_RATE_LIMIT = 'true';
      const rateLimitedApp = createApp({ env: testEnv });
      const { empA1, tokens } = await seedActors();

      const convRes = await request(rateLimitedApp)
        .post('/api/v1/conversations/direct')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ employeeId: empA1.id });
      const convId = convRes.body.data.conversation.id;

      let hit429 = false;
      for (let i = 1; i <= 62; i += 1) {
        const res = await request(rateLimitedApp)
          .post(`/api/v1/conversations/${convId}/messages`)
          .set('Authorization', `Bearer ${tokens.adminA}`)
          .send({ content: `Rate test message ${i}` });
        if (res.status === 429) {
          hit429 = true;
          expect(res.body.error.code).toBe('RATE_LIMITED');
          break;
        }
      }
      expect(hit429).toBe(true);
    }, 15000);
  });
});
