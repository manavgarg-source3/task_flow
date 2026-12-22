import fs from 'fs';
import path from 'path';

export interface VoiceStorageManifestEntry {
  model: 'VoiceNote';
  recordId: string;
  ownerId: string;
  storageProvider: string;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number | null;
  checksumSha256: string | null;
  verificationStatus: 'EXISTS_ON_DISK' | 'MISSING_ON_DISK' | 'EXTERNAL_PROVIDER_UNVERIFIED';
  requiresManualTransfer: boolean;
}

export interface StorageManifestReport {
  generatedAt: string;
  storageProvider: string;
  localDirectoryLabel: string;
  totalReferences: number;
  verifiedExistingCount: number;
  missingOnDiskCount: number;
  externalUnverifiedCount: number;
  manualTransferRequired: boolean;
  notes: string;
  objects: VoiceStorageManifestEntry[];
}

export async function buildVoiceStorageManifest(
  voiceNoteRows: Array<{
    id: string;
    ownerId: string;
    storageKey: string;
    mimeType: string;
    fileSizeBytes?: number | null;
    checksumSha256?: string | null;
    uploadStatus: string;
    deletedAt?: Date | string | null;
  }>,
  rawEnv: Record<string, string | undefined> = process.env,
): Promise<StorageManifestReport> {
  const storageProvider = (rawEnv.VOICE_STORAGE_PROVIDER ?? 'local').trim();
  const configuredLocalDir = (rawEnv.VOICE_STORAGE_LOCAL_DIR ?? './storage/voice-notes').trim();
  // Never emit full absolute host user directory paths or secrets; keep safe relative/basename descriptor
  const safeDirLabel = path.isAbsolute(configuredLocalDir)
    ? `<configured_voice_storage>/${path.basename(configuredLocalDir)}`
    : configuredLocalDir;
  const resolvedLocalDir = path.resolve(process.cwd(), configuredLocalDir);

  let verifiedExistingCount = 0;
  let missingOnDiskCount = 0;
  let externalUnverifiedCount = 0;
  const objects: VoiceStorageManifestEntry[] = [];

  for (const row of voiceNoteRows) {
    let status: VoiceStorageManifestEntry['verificationStatus'] =
      'EXTERNAL_PROVIDER_UNVERIFIED';

    if (storageProvider === 'local') {
      const normalizedRel = path.normalize(row.storageKey).replace(/^(\.\.[/\\])+/, '');
      const candidate = path.resolve(resolvedLocalDir, normalizedRel);
      const safeBase = resolvedLocalDir.endsWith(path.sep)
        ? resolvedLocalDir
        : `${resolvedLocalDir}${path.sep}`;

      const exists =
        candidate.startsWith(safeBase) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile();
      if (exists) {
        status = 'EXISTS_ON_DISK';
        verifiedExistingCount += 1;
      } else {
        status = 'MISSING_ON_DISK';
        missingOnDiskCount += 1;
      }
    } else {
      externalUnverifiedCount += 1;
    }

    objects.push({
      model: 'VoiceNote',
      recordId: row.id,
      ownerId: row.ownerId,
      storageProvider,
      storageKey: row.storageKey,
      mimeType: row.mimeType,
      fileSizeBytes: row.fileSizeBytes ?? null,
      checksumSha256: row.checksumSha256 ?? null,
      verificationStatus: status,
      requiresManualTransfer: true,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    storageProvider,
    localDirectoryLabel: safeDirLabel,
    totalReferences: objects.length,
    verifiedExistingCount,
    missingOnDiskCount,
    externalUnverifiedCount,
    manualTransferRequired: objects.length > 0,
    notes:
      'CSV export captures VoiceNote PostgreSQL metadata only. Audio binaries are never copied into CSV and must be transferred separately to the target environment before playback.',
    objects,
  };
}
