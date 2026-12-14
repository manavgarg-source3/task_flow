import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { AppEnv } from '../../config/env';
import { AppError } from '../../utils/errors';

export const ALLOWED_AUDIO_MIME_EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/3gpp': '3gp',
  'audio/amr': 'amr',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
};

export function normalizeAudioMimeType(rawMime: string | undefined): string {
  const base = (rawMime ?? '').split(';')[0].trim().toLowerCase();
  if (!base || base === 'application/octet-stream') {
    return 'audio/mp4';
  }
  return base;
}

export function getExtensionForAudioMime(rawMime: string): string {
  const mime = rawMime.split(';')[0].trim().toLowerCase();
  const ext = ALLOWED_AUDIO_MIME_EXTENSIONS[mime];
  if (!ext) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Unsupported audio MIME type: ${rawMime}`,
    );
  }
  return ext;
}

export function validateAudioBufferSignature(buffer: Buffer, mimeType: string): void {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Audio file is empty or too small');
  }

  // Reject HTML / script / executable payloads spoofed with an audio MIME type
  const headText = buffer.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script') ||
    (buffer[0] === 0x4d && buffer[1] === 0x5a) || // MZ (PE/EXE)
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) // ELF
  ) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid audio binary signature');
  }

  const ext = getExtensionForAudioMime(mimeType);
  if (ext === 'wav') {
    const riff = buffer.subarray(0, 4).toString('ascii');
    const wave = buffer.subarray(8, 12).toString('ascii');
    if (riff !== 'RIFF' || wave !== 'WAVE') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid WAV audio header');
    }
  } else if (ext === 'm4a' || ext === '3gp') {
    const boxType = buffer.subarray(4, 8).toString('ascii');
    // Allow ISO BMFF ftyp box OR raw ADTS AAC sync frames (FF Fx)
    const isIsoBox = boxType === 'ftyp' || boxType === 'moov' || boxType === 'mdat';
    const isAdtsAac = buffer[0] === 0xff && (buffer[1] & 0xf0) === 0xf0;
    if (!isIsoBox && !isAdtsAac) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid M4A/MP4 audio header');
    }
  }
}

export interface VoiceTokenPayload {
  purpose: 'upload' | 'stream';
  voiceNoteId: string;
  ownerId: string;
  exp: number;
}

function deriveVoiceSigningKey(env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'VOICE_TOKEN_SECRET'>): Buffer {
  const secret = env.VOICE_TOKEN_SECRET?.trim() || `${env.JWT_ACCESS_SECRET}:voice-notes`;
  return crypto.createHash('sha256').update(secret).digest();
}

export function signVoiceToken(
  payload: Omit<VoiceTokenPayload, 'exp'>,
  ttlSeconds: number,
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'VOICE_TOKEN_SECRET'>,
): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const fullPayload: VoiceTokenPayload = { ...payload, exp };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', deriveVoiceSigningKey(env))
    .update(encoded)
    .digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyVoiceToken(
  token: string,
  expectedPurpose: 'upload' | 'stream',
  expectedVoiceNoteId: string,
  env: Pick<AppEnv, 'JWT_ACCESS_SECRET' | 'VOICE_TOKEN_SECRET'>,
): VoiceTokenPayload {
  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid voice access token');
  }
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', deriveVoiceSigningKey(env))
    .update(encoded)
    .digest('base64url');

  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid voice access token signature');
  }

  let parsed: VoiceTokenPayload;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as VoiceTokenPayload;
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Malformed voice access token');
  }

  if (
    parsed.purpose !== expectedPurpose ||
    parsed.voiceNoteId !== expectedVoiceNoteId ||
    typeof parsed.ownerId !== 'string' ||
    typeof parsed.exp !== 'number'
  ) {
    throw new AppError(401, 'UNAUTHORIZED', 'Voice token scope mismatch');
  }

  if (parsed.exp < Math.floor(Date.now() / 1000)) {
    throw new AppError(401, 'TOKEN_EXPIRED', 'Voice access token has expired');
  }

  return parsed;
}

export interface StoredVoiceObjectMeta {
  sizeBytes: number;
  checksumSha256: string;
}

export interface VoiceAudioStorageAdapter {
  putObject(storageKey: string, data: Buffer): Promise<StoredVoiceObjectMeta>;
  statObject(storageKey: string): Promise<{ sizeBytes: number } | null>;
  openReadStream(
    storageKey: string,
    range?: { start: number; end: number },
  ): fs.ReadStream;
  deleteObject(storageKey: string): Promise<void>;
}

export class LocalPrivateVoiceStorageAdapter implements VoiceAudioStorageAdapter {
  private readonly rootDir: string;

  constructor(localDir: string) {
    this.rootDir = path.resolve(localDir);
  }

  private resolveSafePath(storageKey: string): string {
    const cleanKey = storageKey.replace(/^\/+/, '');
    const fullPath = path.resolve(this.rootDir, cleanKey);
    if (!fullPath.startsWith(`${this.rootDir}${path.sep}`)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid storage key path');
    }
    return fullPath;
  }

  async putObject(storageKey: string, data: Buffer): Promise<StoredVoiceObjectMeta> {
    const targetPath = this.resolveSafePath(storageKey);
    const parentDir = path.dirname(targetPath);
    await fs.promises.mkdir(parentDir, { recursive: true });

    const tmpPath = `${targetPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.promises.writeFile(tmpPath, data);
    await fs.promises.rename(tmpPath, targetPath);

    const checksumSha256 = crypto.createHash('sha256').update(data).digest('hex');
    return {
      sizeBytes: data.length,
      checksumSha256,
    };
  }

  async statObject(storageKey: string): Promise<{ sizeBytes: number } | null> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      const stats = await fs.promises.stat(targetPath);
      if (!stats.isFile()) return null;
      return { sizeBytes: stats.size };
    } catch {
      return null;
    }
  }

  openReadStream(
    storageKey: string,
    range?: { start: number; end: number },
  ): fs.ReadStream {
    const targetPath = this.resolveSafePath(storageKey);
    return fs.createReadStream(
      targetPath,
      range ? { start: range.start, end: range.end } : undefined,
    );
  }

  async deleteObject(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.promises.unlink(targetPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export function createVoiceAudioStorage(
  env: Pick<AppEnv, 'VOICE_STORAGE_PROVIDER' | 'VOICE_STORAGE_LOCAL_DIR'>,
): VoiceAudioStorageAdapter {
  // Currently uses private server-side storage outside public web roots.
  // S3 adapter can be plugged in behind VoiceAudioStorageAdapter without service/schema changes.
  return new LocalPrivateVoiceStorageAdapter(env.VOICE_STORAGE_LOCAL_DIR);
}
