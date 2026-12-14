import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { createApp } from '../src/app';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { hashPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

function buildFakeM4aBuffer(payloadSize = 64): Buffer {
  // Minimal ISO Base Media File Format ('ftypM4A ') box header + payload bytes
  const header = Buffer.from([
    0x00, 0x00, 0x00, 0x18, // box size 24
    0x66, 0x74, 0x79, 0x70, // 'ftyp'
    0x4d, 0x34, 0x41, 0x20, // 'M4A '
    0x00, 0x00, 0x00, 0x00,
    0x4d, 0x34, 0x41, 0x20,
    0x6d, 0x70, 0x34, 0x32,
  ]);
  const body = Buffer.alloc(payloadSize, 0xab);
  return Buffer.concat([header, body]);
}

describe('Voice Notes Prompt 1: Private Recording Storage, Playback & Markers', () => {
  const testStorageDir = path.resolve(
    process.cwd(),
    'storage',
    `voice-notes-test-${process.pid}`,
  );
  const testEnv = {
    ...getTestEnv(),
    VOICE_STORAGE_LOCAL_DIR: testStorageDir,
    VOICE_MAX_FILE_BYTES: 1024,
    VOICE_USER_QUOTA_BYTES: 1500,
    VOICE_SIGNED_URL_TTL_SECONDS: 120,
  };
  const app = createApp({ env: testEnv });

  let adminId = '';
  let adminToken = '';
  let emp1Id = '';
  let emp1Token = '';
  let emp2Id = '';
  let emp2Token = '';

  beforeAll(async () => {
    fs.rmSync(testStorageDir, { recursive: true, force: true });
    await resetTestDatabase();

    const pwHash = await hashPassword('VoicePass123!');

    const admin = await prisma.user.create({
      data: {
        email: 'admin.voice@cad.local',
        passwordHash: pwHash,
        fullName: 'Voice Admin',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminId = admin.id;
    adminToken = signAccessToken(admin.id, admin.role, testEnv);

    const emp1 = await prisma.user.create({
      data: {
        email: 'emp1.voice@cad.local',
        passwordHash: pwHash,
        fullName: 'Voice Emp One',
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
        email: 'emp2.voice@cad.local',
        passwordHash: pwHash,
        fullName: 'Voice Emp Two',
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: admin.id,
      },
    });
    emp2Id = emp2.id;
    emp2Token = signAccessToken(emp2.id, emp2.role, testEnv);
  });

  afterAll(async () => {
    fs.rmSync(testStorageDir, { recursive: true, force: true });
    await disconnectPrisma();
  });

  it('requires authentication for voice notes endpoints', async () => {
    const res = await request(app).get('/api/v1/voice-notes');
    expect(res.status).toBe(401);
  });

  it('supports idempotent metadata creation, signed upload, completion, markers, range streaming, and strict private ownership', async () => {
    const startedAt = new Date().toISOString();
    const clientRequestId = 'req-emp1-discussion-001';

    // 1. Create metadata + upload descriptor
    const createRes = await request(app)
      .post('/api/v1/voice-notes')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'UKRI Architecture Review',
        mimeType: 'audio/mp4',
        originalFilename: 'ukri_review.m4a',
        durationMs: 90_000,
        recordingStartedAt: startedAt,
        clientRequestId,
      });

    expect(createRes.status).toBe(201);
    const noteId = createRes.body.data.voiceNote.id as string;
    const uploadToken = createRes.body.data.upload.uploadToken as string;
    expect(createRes.body.data.voiceNote.uploadStatus).toBe('PENDING_UPLOAD');
    expect(createRes.body.data.voiceNote.linkedTaskId).toBeNull();

    // 2. Retrying create with same clientRequestId prevents duplicates
    const dupRes = await request(app)
      .post('/api/v1/voice-notes')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        title: 'UKRI Architecture Review',
        mimeType: 'audio/mp4',
        durationMs: 90_000,
        recordingStartedAt: startedAt,
        clientRequestId,
      });
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.data.voiceNote.id).toBe(noteId);

    // 3. Reject invalid binary signature (non-audio executable bytes)
    const badBinaryRes = await request(app)
      .put(`/api/v1/voice-notes/${noteId}/upload`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('x-voice-upload-token', uploadToken)
      .set('Content-Type', 'audio/mp4')
      .send(Buffer.from('MZ-not-audio-content-at-all'));
    expect(badBinaryRes.status).toBe(400);

    // 4. Reject forged upload token
    const m4aBytes = buildFakeM4aBuffer(120);
    const badTokenRes = await request(app)
      .put(`/api/v1/voice-notes/${noteId}/upload`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('x-voice-upload-token', 'forged-token')
      .set('Content-Type', 'audio/mp4')
      .send(m4aBytes);
    expect(badTokenRes.status).toBe(401);

    // 5. Upload valid M4A binary
    const uploadRes = await request(app)
      .put(`/api/v1/voice-notes/${noteId}/upload`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .set('x-voice-upload-token', uploadToken)
      .set('Content-Type', 'audio/mp4')
      .send(m4aBytes);
    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.data.stored.sizeBytes).toBe(m4aBytes.length);

    // 6. Complete upload with initial unsorted markers -> server stores & sorts ascending
    const completeRes = await request(app)
      .post(`/api/v1/voice-notes/${noteId}/complete`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        durationMs: 60_000,
        recordingEndedAt: new Date(Date.now() + 60_000).toISOString(),
        markers: [
          { positionMs: 42_000, label: 'Final deliverables' },
          { positionMs: 12_500, label: 'Deadline agreement' },
        ],
      });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.voiceNote.uploadStatus).toBe('UPLOADED');
    expect(completeRes.body.data.voiceNote.markers).toHaveLength(2);
    expect(completeRes.body.data.voiceNote.markers[0].positionMs).toBe(12_500);
    expect(completeRes.body.data.voiceNote.markers[1].positionMs).toBe(42_000);

    // 7. Strict privacy enforcement: neither Admin nor Emp2 can access Emp1's private voice note!
    const adminReadRes = await request(app)
      .get(`/api/v1/voice-notes/${noteId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminReadRes.status).toBe(403);

    const emp2ReadRes = await request(app)
      .get(`/api/v1/voice-notes/${noteId}`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2ReadRes.status).toBe(403);

    const emp2ListRes = await request(app)
      .get('/api/v1/voice-notes')
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2ListRes.status).toBe(200);
    expect(emp2ListRes.body.data.voiceNotes).toHaveLength(0);

    const adminPlayRes = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminPlayRes.status).toBe(403);

    // 8. Signed playback URL & HTTP 206 Byte-Range streaming work for owner ONLY
    const playbackDescRes = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/playback-url`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(playbackDescRes.status).toBe(200);
    const signedUrl = playbackDescRes.body.data.playbackUrl as string;
    expect(signedUrl).toContain(`/voice-notes/${noteId}/stream?token=`);

    // Unauthenticated without token or wrong user Bearer is rejected
    const anonStreamRes = await request(app).get(
      `/api/v1/voice-notes/${noteId}/stream`,
    );
    expect(anonStreamRes.status).toBe(401);

    const emp2StreamRes = await request(app)
      .get(`/api/v1/voice-notes/${noteId}/stream`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(emp2StreamRes.status).toBe(403);

    const tamperedStreamRes = await request(app).get(
      `/api/v1/voice-notes/${noteId}/stream?token=bad.sig`,
    );
    expect(tamperedStreamRes.status).toBe(401);

    // Valid HTTP 206 Range request via signed URL
    const rangeRes = await request(app)
      .get(signedUrl)
      .set('Range', 'bytes=0-15');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['content-range']).toBe(
      `bytes 0-15/${m4aBytes.length}`,
    );
    expect(Buffer.from(rangeRes.body).length).toBe(16);

    // 9. Rename title & marker CRUD with duration bounds
    const renameRes = await request(app)
      .patch(`/api/v1/voice-notes/${noteId}`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ title: 'UKRI Finalized Scope' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.voiceNote.title).toBe('UKRI Finalized Scope');

    const badMarkerRes = await request(app)
      .post(`/api/v1/voice-notes/${noteId}/markers`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ positionMs: 120_000, label: 'Past duration' });
    expect(badMarkerRes.status).toBe(400);

    const addMarkerRes = await request(app)
      .post(`/api/v1/voice-notes/${noteId}/markers`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ positionMs: 5_000, label: 'Opening summary' });
    expect(addMarkerRes.status).toBe(201);
    const addedMarkerId = addMarkerRes.body.data.marker.id as string;

    const patchMarkerRes = await request(app)
      .patch(`/api/v1/voice-notes/${noteId}/markers/${addedMarkerId}`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ label: 'Opening agenda' });
    expect(patchMarkerRes.status).toBe(200);
    expect(patchMarkerRes.body.data.marker.label).toBe('Opening agenda');

    const searchListRes = await request(app)
      .get('/api/v1/voice-notes?search=agenda&uploadStatus=UPLOADED')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(searchListRes.status).toBe(200);
    expect(searchListRes.body.data.voiceNotes).toHaveLength(1);

    const delMarkerRes = await request(app)
      .delete(`/api/v1/voice-notes/${noteId}/markers/${addedMarkerId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(delMarkerRes.status).toBe(200);

    // 10. Soft-delete removes private storage file and returns 404 thereafter
    const storedRow = await prisma.voiceNote.findUnique({
      where: { id: noteId },
    });
    expect(storedRow?.storageKey).toBeTruthy();
    const physicalPath = path.join(
      testStorageDir,
      storedRow!.storageKey!,
    );
    expect(fs.existsSync(physicalPath)).toBe(true);

    const delNoteRes = await request(app)
      .delete(`/api/v1/voice-notes/${noteId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(delNoteRes.status).toBe(200);
    expect(fs.existsSync(physicalPath)).toBe(false);

    const afterDeleteRes = await request(app)
      .get(`/api/v1/voice-notes/${noteId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(afterDeleteRes.status).toBe(404);
  });

  it('enforces upload size limits, user quota, and supports upload initiation retries after failure', async () => {
    const startedAt = new Date().toISOString();

    // Create note #1 (~900 bytes, quota is 1500)
    const n1 = await request(app)
      .post('/api/v1/voice-notes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Admin Quota Note 1',
        mimeType: 'audio/mp4',
        durationMs: 15_000,
        recordingStartedAt: startedAt,
      });
    expect(n1.status).toBe(201);
    const id1 = n1.body.data.voiceNote.id as string;

    const up1 = await request(app)
      .put(`/api/v1/voice-notes/${id1}/upload`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-voice-upload-token', n1.body.data.upload.uploadToken)
      .set('Content-Type', 'audio/mp4')
      .send(buildFakeM4aBuffer(850));
    expect(up1.status).toBe(200);

    await request(app)
      .post(`/api/v1/voice-notes/${id1}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ durationMs: 15_000 });

    // Create note #2 and attempt upload exceeding remaining quota (874 + 874 > 1500)
    const n2 = await request(app)
      .post('/api/v1/voice-notes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Admin Quota Note 2',
        mimeType: 'audio/mp4',
        durationMs: 10_000,
        recordingStartedAt: startedAt,
      });
    expect(n2.status).toBe(201);
    const id2 = n2.body.data.voiceNote.id as string;

    const quotaRes = await request(app)
      .put(`/api/v1/voice-notes/${id2}/upload`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-voice-upload-token', n2.body.data.upload.uploadToken)
      .set('Content-Type', 'audio/mp4')
      .send(buildFakeM4aBuffer(850));
    expect(quotaRes.status).toBe(400);

    // Retry with smaller recording via upload/initiate without duplicating the record
    const retryInit = await request(app)
      .post(`/api/v1/voice-notes/${id2}/upload/initiate`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(retryInit.status).toBe(200);

    const smallUpload = await request(app)
      .put(`/api/v1/voice-notes/${id2}/upload`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-voice-upload-token', retryInit.body.data.upload.uploadToken)
      .set('Content-Type', 'audio/mp4')
      .send(buildFakeM4aBuffer(100));
    expect(smallUpload.status).toBe(200);

    const complete2 = await request(app)
      .post(`/api/v1/voice-notes/${id2}/complete`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ durationMs: 10_000 });
    expect(complete2.status).toBe(200);
    expect(complete2.body.data.voiceNote.uploadStatus).toBe('UPLOADED');
  });
});
