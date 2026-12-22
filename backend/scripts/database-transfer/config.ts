import crypto from 'crypto';
import path from 'path';

export const MANIFEST_SCHEMA_VERSION = '1.0.0';
export const DEFAULT_BATCH_SIZE = 500;
export const PRODUCTION_IMPORT_CONFIRMATION_PHRASE =
  'I HAVE REVIEWED THE PRODUCTION IMPORT';

export type ConflictPolicy = 'skip' | 'fail' | 'update';

export type TargetDatabaseEnv = 'development' | 'staging' | 'test' | 'production';

export interface TransferEnvConfig {
  exportDatabaseUrl?: string;
  importDatabaseUrl?: string;
  databaseEnv: TargetDatabaseEnv;
  batchSize: number;
}

export function loadTransferEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): TransferEnvConfig {
  const rawBatch = rawEnv.TASKFLOW_TRANSFER_BATCH_SIZE?.trim();
  const batchSize = rawBatch ? Number(rawBatch) : DEFAULT_BATCH_SIZE;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 10_000) {
    throw new Error(
      'Invalid TASKFLOW_TRANSFER_BATCH_SIZE: expected an integer between 1 and 10000',
    );
  }

  const rawEnvMode = (rawEnv.TASKFLOW_DATABASE_ENV ?? 'development')
    .trim()
    .toLowerCase();
  if (
    rawEnvMode !== 'development' &&
    rawEnvMode !== 'staging' &&
    rawEnvMode !== 'test' &&
    rawEnvMode !== 'production'
  ) {
    throw new Error(
      'Invalid TASKFLOW_DATABASE_ENV: expected development, staging, test, or production',
    );
  }

  const exportUrl =
    rawEnv.TASKFLOW_EXPORT_DATABASE_URL?.trim() ||
    rawEnv.DATABASE_URL?.trim() ||
    undefined;
  const importUrl = rawEnv.TASKFLOW_IMPORT_DATABASE_URL?.trim() || undefined;

  return {
    exportDatabaseUrl: exportUrl,
    importDatabaseUrl: importUrl,
    databaseEnv: rawEnvMode,
    batchSize,
  };
}

export function validatePostgresUrlOrThrow(
  url: string | undefined,
  envVarName: string,
): string {
  if (!url || url.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${envVarName}`);
  }
  if (!url.startsWith('postgresql://') && !url.startsWith('postgres://')) {
    throw new Error(`${envVarName} must use a postgresql:// or postgres:// scheme`);
  }
  return url;
}

/**
 * Computes a one-way truncated fingerprint of a database URL without ever exposing
 * credentials, hostnames, usernames, passwords, or query strings.
 */
export function computeSafeConnectionFingerprint(databaseUrl: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(databaseUrl.trim())
    .digest('hex');
  return `db_fp_${hash.slice(0, 12)}`;
}

/**
 * Extracts only the logical database name from a connection URL (no host/port/user/password).
 */
export function extractLogicalDatabaseName(databaseUrl: string): string {
  try {
    const parsed = new URL(databaseUrl);
    const db = parsed.pathname.replace(/^\/+/, '').trim();
    return db || 'unknown_db';
  } catch {
    return 'unknown_db';
  }
}

export function redactSecretsInText(message: string): string {
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_POSTGRES_URL]')
    .replace(/(password|pwd|secret|token|apikey|api_key)\s*[=:]\s*[^\s,;]+/gi, '$1=[REDACTED]');
}

export function resolveSafePathWithin(
  baseDir: string,
  relativeOrTargetPath: string,
): string {
  if (!relativeOrTargetPath || relativeOrTargetPath.includes('\0')) {
    throw new Error('Invalid file system path');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativeOrTargetPath);
  const baseWithSep = resolvedBase.endsWith(path.sep)
    ? resolvedBase
    : `${resolvedBase}${path.sep}`;
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(baseWithSep)) {
    throw new Error(`Path traversal rejected: ${relativeOrTargetPath}`);
  }
  return resolvedTarget;
}

export function assertSafeCsvFilename(filename: string): string {
  if (
    !filename ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('..') ||
    !filename.endsWith('.csv')
  ) {
    throw new Error(`Unsafe CSV filename: ${filename}`);
  }
  return filename;
}
