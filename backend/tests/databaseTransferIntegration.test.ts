import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Prisma, PrismaClient } from '@prisma/client';
import { PRODUCTION_IMPORT_CONFIRMATION_PHRASE } from '../scripts/database-transfer/config';
import { exportDatabaseToCsv } from '../scripts/database-transfer/export';
import { runDatabaseImport } from '../scripts/database-transfer/import';
import { StorageManifestReport } from '../scripts/database-transfer/storageManifest';
import { hashPassword } from '../src/utils/password';
import { disconnectPrisma, prisma } from '../src/database/prisma';
import { resetTestDatabase, TEST_DATABASE_URL } from './helpers/testDb';

describe('Database Transfer Utility — PostgreSQL Export, Dry-Run & Write-Path Import Integration', () => {
  const workDir = path.resolve(
    process.cwd(),
    'database-transfers',
    `jest-transfer-${process.pid}`,
  );
  const voiceStorageDir = path.resolve(
    process.cwd(),
    'storage',
    `jest-transfer-voice-${process.pid}`,
  );

  // Target client configured cleanly against taskflow_test ONLY
  const testTargetPrisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
    log: ['error'],
  });

  // Distinct syntactic DB URL used as synthetic source/target env boundary in tests
  const SYNTHETIC_SOURCE_URL =
    'postgresql://taskflow:taskflow_dev_pwd@localhost:5433/taskflow_source_snapshot?schema=public';

  beforeEach(async () => {
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(voiceStorageDir, { recursive: true, force: true });
    fs.mkdirSync(workDir, { recursive: true });
    fs.mkdirSync(voiceStorageDir, { recursive: true });
    await resetTestDatabase();
  });

  afterAll(async () => {
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(voiceStorageDir, { recursive: true, force: true });
    await testTargetPrisma.$disconnect();
    await disconnectPrisma();
  });

  async function seedRichSampleDataset() {
    const pwHash = await hashPassword('TransferTest123!');

    // Intentionally assign child UUID < parent UUID alphabetically to verify two-phase self-ref restoration!
    const rootAdminId = 'ffffffff-0000-4000-8000-000000000001';
    const childEmpId = '11111111-0000-4000-8000-000000000002';

    await prisma.user.create({
      data: {
        id: rootAdminId,
        email: 'director@cad.local',
        passwordHash: pwHash,
        fullName: 'CAD Director',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });

    await prisma.user.create({
      data: {
        id: childEmpId,
        email: 'employee@cad.local',
        passwordHash: pwHash,
        fullName: 'Aarav, "CAD"\nLead',
        jobTitle: '', // Empty string must NOT turn into SQL NULL!
        phone: null, // SQL NULL must stay SQL NULL!
        role: 'EMPLOYEE',
        isActive: true,
        mustChangePassword: false,
        createdById: rootAdminId,
      },
    });

    const team = await prisma.team.create({
      data: {
        name: 'UKRI Division',
        normalizedName: 'ukri division',
        description: 'NULL', // Literal string 'NULL' must remain literal 'NULL'!
        createdById: rootAdminId,
        leadEmployeeId: childEmpId,
      },
    });

    const task = await prisma.task.create({
      data: {
        title: 'API Integration — नमस्ते',
        description: 'Multi-line\ndescription with "quotes", commas',
        startDate: new Date('2026-12-10T09:00:00.000Z'),
        submissionDeadline: new Date('2026-12-20T18:00:00.000Z'),
        assigneeId: childEmpId,
        createdById: rootAdminId,
        sourceTeamId: team.id,
        sourceTeamName: team.name,
      },
    });

    await prisma.taskActivity.create({
      data: {
        taskId: task.id,
        actorId: rootAdminId,
        type: 'TASK_CREATED',
        summary: 'Task created',
        metadata: Prisma.JsonNull, // JSON null distinct from SQL NULL!
      },
    });

    // Personal Task + Recurrence with Int[] and nested Json
    const pCat = await prisma.personalTaskCategory.create({
      data: {
        ownerId: childEmpId,
        name: 'Research',
        nameNormalized: 'research',
      },
    });
    const pTask = await prisma.personalTask.create({
      data: {
        ownerId: childEmpId,
        categoryId: pCat.id,
        title: 'Weekly Review',
        status: 'NOT_STARTED',
      },
    });
    await prisma.personalTaskRecurrence.create({
      data: {
        personalTaskId: pTask.id,
        ownerId: childEmpId,
        frequency: 'WEEKLY',
        interval: 1,
        weekdays: [1, 3, 5],
        timeOfDayMinutes: 540,
        durationMinutes: 30,
        timezone: 'Asia/Kolkata',
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        defaultReminderOffsets: { offsets: ['TEN_MINUTES_BEFORE', 'AT_TIME'] },
      },
    });

    // Self-referencing chat messages
    const conv = await prisma.conversation.create({
      data: {
        type: 'DIRECT',
        directPairKey: `${childEmpId}:${rootAdminId}`,
        createdById: rootAdminId,
      },
    });
    const parentMsgId = 'eeeeeeee-0000-4000-8000-000000000001';
    const replyMsgId = '00000000-0000-4000-8000-000000000002';

    await prisma.message.create({
      data: {
        id: parentMsgId,
        conversationId: conv.id,
        senderId: rootAdminId,
        content: 'Root message with unicode 🎯',
        metadata: { source: 'web', tags: ['urgent', 'cad'] },
      },
    });
    await prisma.message.create({
      data: {
        id: replyMsgId,
        conversationId: conv.id,
        senderId: childEmpId,
        content: 'Reply message',
        replyToMessageId: parentMsgId,
      },
    });

    // Durable Availability Event linked to excluded EmployeePresenceSession (tests cross-boundary nullification!)
    const sess = await prisma.employeePresenceSession.create({
      data: {
        employeeId: childEmpId,
        status: 'ONLINE',
      },
    });
    await prisma.employeeAvailabilityEvent.create({
      data: {
        userId: childEmpId,
        eventType: 'WENT_ONLINE',
        previousStatus: 'UNCONFIRMED',
        newStatus: 'AVAILABLE',
        presenceSessionId: sess.id,
      },
    });

    // VoiceNote metadata + local file on disk
    const storageKey = `${childEmpId}/vn-sample.m4a`;
    const voiceFile = path.join(voiceStorageDir, storageKey);
    fs.mkdirSync(path.dirname(voiceFile), { recursive: true });
    fs.writeFileSync(voiceFile, Buffer.from('FAKE_M4A_CONTENT'));

    const vn = await prisma.voiceNote.create({
      data: {
        ownerId: childEmpId,
        title: 'Sprint Discussion',
        storageKey,
        mimeType: 'audio/mp4',
        fileSizeBytes: 16,
        durationMs: 12000,
        recordingStartedAt: new Date('2026-12-14T10:00:00.000Z'),
        uploadStatus: 'UPLOADED',
      },
    });
    await prisma.voiceNoteTaskLink.create({
      data: {
        voiceNoteId: vn.id,
        taskId: task.id,
        linkedById: childEmpId,
        sharingStatus: 'PRIVATE',
        contextNote: 'Private team sync',
      },
    });

    // Excluded security / outbox records that MUST NOT appear in export!
    await prisma.refreshToken.create({
      data: {
        userId: childEmpId,
        tokenHash: 'secret_refresh_hash_123',
        expiresAt: new Date('2026-12-31T00:00:00.000Z'),
      },
    });
    await prisma.deviceToken.create({
      data: {
        userId: childEmpId,
        fcmToken: 'secret_fcm_token_abc',
        platform: 'android',
      },
    });

    return { rootAdminId, childEmpId, teamId: team.id, taskId: task.id, replyMsgId, parentMsgId };
  }

  it('exports all 34 included tables (including empty ones), preserves values/nulls, excludes secrets, and writes storage/checksum manifests', async () => {
    await seedRichSampleDataset();
    const exportDir = path.join(workDir, 'export-bundle');

    const expRes = await exportDatabaseToCsv({
      outputDir: exportDir,
      prismaClient: prisma,
      databaseUrl: TEST_DATABASE_URL,
      batchSize: 2,
      rawEnv: {
        TASKFLOW_EXPORT_DATABASE_URL: TEST_DATABASE_URL,
        VOICE_STORAGE_PROVIDER: 'local',
        VOICE_STORAGE_LOCAL_DIR: voiceStorageDir,
      },
    });

    expect(expRes.manifest.tables).toHaveLength(37);
    // Empty tables still create CSV files with header row
    const meetingCsv = fs.readFileSync(path.join(exportDir, 'meeting.csv'), 'utf8');
    expect(meetingCsv.split(/\r?\n/)[0]).toContain('title');

    // Excluded security/runtime tables are NOT exported
    expect(fs.existsSync(path.join(exportDir, 'refresh_token.csv'))).toBe(false);
    expect(fs.existsSync(path.join(exportDir, 'device_token.csv'))).toBe(false);
    expect(fs.existsSync(path.join(exportDir, 'notification_outbox.csv'))).toBe(false);

    // Checksums & Storage manifest generated cleanly
    expect(fs.existsSync(path.join(exportDir, 'checksums.sha256'))).toBe(true);
    const storageManifest = JSON.parse(
      fs.readFileSync(path.join(exportDir, 'storage-manifest.json'), 'utf8'),
    ) as StorageManifestReport;
    expect(storageManifest.totalReferences).toBe(1);
    expect(storageManifest.verifiedExistingCount).toBe(1);
    expect(storageManifest.manualTransferRequired).toBe(true);
  });

  it('dry-run validates without mutating DB, detects checksum/manifest tampering, conflicts, missing FKs, and invalid JSON/dates', async () => {
    const seed = await seedRichSampleDataset();
    const exportDir = path.join(workDir, 'export-bundle');

    await exportDatabaseToCsv({
      outputDir: exportDir,
      prismaClient: prisma,
      databaseUrl: SYNTHETIC_SOURCE_URL,
      rawEnv: {
        TASKFLOW_EXPORT_DATABASE_URL: SYNTHETIC_SOURCE_URL,
        VOICE_STORAGE_PROVIDER: 'local',
        VOICE_STORAGE_LOCAL_DIR: voiceStorageDir,
      },
    });

    // 1. Tampered checksum fails before import
    const teamCsvPath = path.join(exportDir, 'team.csv');
    const origTeamCsv = fs.readFileSync(teamCsvPath, 'utf8');
    fs.writeFileSync(teamCsvPath, origTeamCsv + '\n', 'utf8');
    await expect(
      runDatabaseImport({
        inputDir: exportDir,
        prismaClient: testTargetPrisma,
        databaseUrl: TEST_DATABASE_URL,
        reportBaseDir: path.join(workDir, 'reports'),
        rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
      }),
    ).rejects.toThrow(/Checksum mismatch/);
    fs.writeFileSync(teamCsvPath, origTeamCsv, 'utf8');

    // 2. Incompatible manifest version rejected
    const manifestPath = path.join(exportDir, 'manifest.json');
    const manifestJson = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({ ...manifestJson, manifestVersion: '99.0.0' }),
    );
    await expect(
      runDatabaseImport({
        inputDir: exportDir,
        prismaClient: testTargetPrisma,
        databaseUrl: TEST_DATABASE_URL,
        reportBaseDir: path.join(workDir, 'reports'),
        rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
      }),
    ).rejects.toThrow(/Incompatible export manifestVersion/);
    fs.writeFileSync(manifestPath, JSON.stringify(manifestJson, null, 2));

    // 3. Dry-run against fresh empty target DB detects exact wouldInsert counts and leaves DB empty!
    await resetTestDatabase();
    const dryEmpty = await runDatabaseImport({
      inputDir: exportDir,
      dryRun: true,
      prismaClient: testTargetPrisma,
      databaseUrl: TEST_DATABASE_URL,
      reportBaseDir: path.join(workDir, 'reports'),
      rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
    });
    expect(dryEmpty.summary.mode).toBe('DRY_RUN');
    expect(dryEmpty.summary.totals.wouldInsert).toBeGreaterThan(10);
    expect(dryEmpty.summary.totals.inserted).toBe(0);
    expect(await testTargetPrisma.user.count()).toBe(0);

    // 4. Dry-run detects existing PK conflict AND secondary unique conflict (same email, different ID) without touching DB!
    const otherPw = await hashPassword('Other123!');
    await testTargetPrisma.user.create({
      data: {
        id: '99999999-0000-4000-8000-000000000999',
        email: 'director@cad.local', // Collides on User.email!
        passwordHash: otherPw,
        fullName: 'Different PK Admin',
        role: 'ADMIN',
      },
    });
    const dryConflict = await runDatabaseImport({
      inputDir: exportDir,
      prismaClient: testTargetPrisma,
      databaseUrl: TEST_DATABASE_URL,
      reportBaseDir: path.join(workDir, 'reports'),
      rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
    });
    expect(dryConflict.summary.totals.uniqueConflicts).toBe(1);
    expect(dryConflict.summary.totals.missingForeignKeys).toBeGreaterThan(0);
    expect(await testTargetPrisma.task.count()).toBe(0);
    void seed;
  });

  it('performs full transactional multi-batch import, restores two-phase circular FKs, preserves special types, handles skip/fail/update, and blocks unconfirmed production writes', async () => {
    const seed = await seedRichSampleDataset();
    const exportDir = path.join(workDir, 'export-bundle');

    await exportDatabaseToCsv({
      outputDir: exportDir,
      prismaClient: prisma,
      databaseUrl: SYNTHETIC_SOURCE_URL,
      rawEnv: {
        TASKFLOW_EXPORT_DATABASE_URL: SYNTHETIC_SOURCE_URL,
        VOICE_STORAGE_PROVIDER: 'local',
        VOICE_STORAGE_LOCAL_DIR: voiceStorageDir,
      },
    });

    // Clear target DB before importing
    await resetTestDatabase();

    // Production guard checks: missing confirmations or env mismatch MUST abort cleanly with 0 writes
    await expect(
      runDatabaseImport({
        inputDir: exportDir,
        apply: true,
        targetProduction: false,
        prismaClient: testTargetPrisma,
        databaseUrl: TEST_DATABASE_URL,
        reportBaseDir: path.join(workDir, 'reports'),
        rawEnv: { TASKFLOW_DATABASE_ENV: 'production' },
      }),
    ).rejects.toThrow(/Environment mismatch/);

    await expect(
      runDatabaseImport({
        inputDir: exportDir,
        apply: true,
        targetProduction: true,
        confirmTargetDb: 'taskflow_test',
        acknowledgeBackup: true,
        confirmProductionPhrase: 'WRONG PHRASE',
        prismaClient: testTargetPrisma,
        databaseUrl: TEST_DATABASE_URL,
        reportBaseDir: path.join(workDir, 'reports'),
        rawEnv: { TASKFLOW_DATABASE_ENV: 'production' },
      }),
    ).rejects.toThrow(/Production import aborted/);
    expect(await testTargetPrisma.user.count()).toBe(0);

    // Same-database apply refused
    await expect(
      runDatabaseImport({
        inputDir: exportDir,
        apply: true,
        prismaClient: testTargetPrisma,
        databaseUrl: TEST_DATABASE_URL,
        reportBaseDir: path.join(workDir, 'reports'),
        rawEnv: {
          TASKFLOW_EXPORT_DATABASE_URL: TEST_DATABASE_URL,
          TASKFLOW_DATABASE_ENV: 'test',
        },
      }),
    ).rejects.toThrow(/same database/);

    // Execute valid non-production batch import with batchSize: 1 to test chunked multi-batch & two-phase cycle restoration
    const applyRes = await runDatabaseImport({
      inputDir: exportDir,
      apply: true,
      batchSize: 1,
      conflictPolicy: 'skip',
      prismaClient: testTargetPrisma,
      databaseUrl: TEST_DATABASE_URL,
      reportBaseDir: path.join(workDir, 'reports'),
      rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
    });

    expect(applyRes.summary.mode).toBe('APPLY');
    expect(applyRes.summary.success).toBe(true);
    expect(applyRes.summary.totals.deferredUpdatesApplied).toBe(2); // User.createdById & Message.replyToMessageId!

    // Verify lossless round-trip of UUIDs, empty string vs NULL vs 'NULL', JSON null, arrays, and cyclic refs!
    const importedEmp = await testTargetPrisma.user.findUnique({
      where: { id: seed.childEmpId },
    });
    expect(importedEmp?.fullName).toBe('Aarav, "CAD"\nLead');
    expect(importedEmp?.jobTitle).toBe(''); // Empty string preserved!
    expect(importedEmp?.phone).toBeNull(); // SQL NULL preserved!
    expect(importedEmp?.createdById).toBe(seed.rootAdminId); // Two-phase self-ref restored!

    const importedTeam = await testTargetPrisma.team.findUnique({
      where: { id: seed.teamId },
    });
    expect(importedTeam?.description).toBe('NULL'); // Literal 'NULL' preserved!

    const importedTask = await testTargetPrisma.task.findUnique({
      where: { id: seed.taskId },
    });
    expect(importedTask?.title).toBe('API Integration — नमस्ते');
    expect(importedTask?.startDate.toISOString()).toBe('2026-12-10T09:00:00.000Z');

    const importedReply = await testTargetPrisma.message.findUnique({
      where: { id: seed.replyMsgId },
    });
    expect(importedReply?.replyToMessageId).toBe(seed.parentMsgId);

    const importedParentMsg = await testTargetPrisma.message.findUnique({
      where: { id: seed.parentMsgId },
    });
    expect(importedParentMsg?.metadata).toEqual({
      source: 'web',
      tags: ['urgent', 'cad'],
    });

    const importedRec = await testTargetPrisma.personalTaskRecurrence.findFirst({
      where: { ownerId: seed.childEmpId },
    });
    expect(importedRec?.weekdays).toEqual([1, 3, 5]);
    expect(importedRec?.defaultReminderOffsets).toEqual({
      offsets: ['TEN_MINUTES_BEFORE', 'AT_TIME'],
    });

    const importedAvailEvent =
      await testTargetPrisma.employeeAvailabilityEvent.findFirst({
        where: { userId: seed.childEmpId },
      });
    expect(importedAvailEvent?.presenceSessionId).toBeNull();

    // Repeated import with default `skip` policy is idempotent
    const repeatSkipRes = await runDatabaseImport({
      inputDir: exportDir,
      apply: true,
      conflictPolicy: 'skip',
      prismaClient: testTargetPrisma,
      databaseUrl: TEST_DATABASE_URL,
      reportBaseDir: path.join(workDir, 'reports'),
      rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
    });
    expect(repeatSkipRes.summary.totals.inserted).toBe(0);
    expect(repeatSkipRes.summary.totals.existingIdentical).toBe(
      applyRes.summary.totals.inserted,
    );

    // `fail` policy aborts cleanly on conflict
    await expect(
      runDatabaseImport({
        inputDir: exportDir,
        apply: true,
        conflictPolicy: 'fail',
        prismaClient: testTargetPrisma,
        databaseUrl: TEST_DATABASE_URL,
        reportBaseDir: path.join(workDir, 'reports'),
        rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
      }),
    ).rejects.toThrow(/Import aborted/);

    // `update` policy updates allowlisted fields (fullName) while refusing to touch passwordHash!
    const origHash = importedEmp!.passwordHash;
    await testTargetPrisma.user.update({
      where: { id: seed.childEmpId },
      data: { fullName: 'Modified Target Name', passwordHash: 'KEEP_TARGET_HASH' },
    });
    const updateRes = await runDatabaseImport({
      inputDir: exportDir,
      apply: true,
      conflictPolicy: 'update',
      prismaClient: testTargetPrisma,
      databaseUrl: TEST_DATABASE_URL,
      reportBaseDir: path.join(workDir, 'reports'),
      rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
    });
    expect(updateRes.summary.totals.updated).toBeGreaterThan(0);
    const afterUpdateEmp = await testTargetPrisma.user.findUnique({
      where: { id: seed.childEmpId },
    });
    expect(afterUpdateEmp?.fullName).toBe('Aarav, "CAD"\nLead');
    expect(afterUpdateEmp?.passwordHash).toBe('KEEP_TARGET_HASH');
    void origHash;

    // Verify generated import report contains zero PostgreSQL URLs or password hashes
    const summaryJson = fs.readFileSync(
      path.join(applyRes.reportDir, 'summary.json'),
      'utf8',
    );
    expect(summaryJson).not.toContain('postgresql://');
    expect(summaryJson).not.toContain('taskflow_dev_pwd');
  });

  it('detects malformed JSON and invalid dates cleanly in CSV rows', async () => {
    const seed = await seedRichSampleDataset();
    const exportDir = path.join(workDir, 'export-invalid');

    await exportDatabaseToCsv({
      outputDir: exportDir,
      prismaClient: prisma,
      databaseUrl: SYNTHETIC_SOURCE_URL,
      rawEnv: {
        TASKFLOW_EXPORT_DATABASE_URL: SYNTHETIC_SOURCE_URL,
        VOICE_STORAGE_PROVIDER: 'local',
        VOICE_STORAGE_LOCAL_DIR: voiceStorageDir,
      },
    });

    // Inject bad JSON into message.csv and invalid DateTime into team.csv, then update checksums
    // so row validation is exercised directly rather than checksum rejection.
    const msgPath = path.join(exportDir, 'message.csv');
    const origMsgContent = fs.readFileSync(msgPath, 'utf8');
    const badMsgContent = origMsgContent.replace('""tags"":[""urgent"",""cad""]', '{bad-json');
    expect(badMsgContent).not.toBe(origMsgContent);
    fs.writeFileSync(msgPath, badMsgContent, 'utf8');
    const newMsgSha = crypto
      .createHash('sha256')
      .update(Buffer.from(badMsgContent, 'utf8'))
      .digest('hex');

    const teamPath = path.join(exportDir, 'team.csv');
    const origTeamContent = fs.readFileSync(teamPath, 'utf8');
    const badTeamContent = origTeamContent.replace(
      /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/,
      '16-12-2026-not-iso',
    );
    expect(badTeamContent).not.toBe(origTeamContent);
    fs.writeFileSync(teamPath, badTeamContent, 'utf8');
    const newTeamSha = crypto
      .createHash('sha256')
      .update(Buffer.from(badTeamContent, 'utf8'))
      .digest('hex');

    const manifestPath = path.join(exportDir, 'manifest.json');
    const manifestJson = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifestJson.tables = manifestJson.tables.map((t: { csvFile: string; sha256: string }) => {
      if (t.csvFile === 'message.csv') return { ...t, sha256: newMsgSha };
      if (t.csvFile === 'team.csv') return { ...t, sha256: newTeamSha };
      return t;
    });
    fs.writeFileSync(manifestPath, JSON.stringify(manifestJson, null, 2));
    const chkPath = path.join(exportDir, 'checksums.sha256');
    fs.writeFileSync(
      chkPath,
      fs
        .readFileSync(chkPath, 'utf8')
        .replace(/^[0-9a-f]{64}(\s+message\.csv)$/m, `${newMsgSha}$1`)
        .replace(/^[0-9a-f]{64}(\s+team\.csv)$/m, `${newTeamSha}$1`),
    );

    await resetTestDatabase();
    const dryInvalid = await runDatabaseImport({
      inputDir: exportDir,
      dryRun: true,
      prismaClient: testTargetPrisma,
      databaseUrl: TEST_DATABASE_URL,
      reportBaseDir: path.join(workDir, 'reports'),
      rawEnv: { TASKFLOW_DATABASE_ENV: 'test' },
    });
    expect(dryInvalid.summary.totals.invalidRows).toBe(2);
    const invalidCsv = fs.readFileSync(
      path.join(dryInvalid.reportDir, 'invalid-rows.csv'),
      'utf8',
    );
    expect(invalidCsv).toContain('INVALID_JSON');
    expect(invalidCsv).toContain('INVALID_DATE');
    void seed;
  });
});
