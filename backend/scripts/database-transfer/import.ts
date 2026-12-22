import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import {
  assertSafeCsvFilename,
  computeSafeConnectionFingerprint,
  ConflictPolicy,
  extractLogicalDatabaseName,
  loadTransferEnv,
  MANIFEST_SCHEMA_VERSION,
  PRODUCTION_IMPORT_CONFIRMATION_PHRASE,
  redactSecretsInText,
  resolveSafePathWithin,
  validatePostgresUrlOrThrow,
} from './config';
import {
  buildCompositeKey,
  evaluateRowConflict,
  formatPkSummary,
  loadTargetKeySnapshot,
  TargetIndexSnapshot,
} from './conflictResolver';
import { computeFileSha256, streamCsvRowBatches } from './csvReader';
import { DeferredCycleRelation, resolveDependencyOrder } from './dependencyResolver';
import {
  ExportManifest,
  ImportConflictRow,
  ImportSummaryReport,
  InvalidDataRow,
  MissingForeignKeyRow,
  SkippedDataRow,
  TableImportStats,
  writeImportReportBundle,
} from './reportGenerator';
import { inspectSchemaFromDmmf, ModelSchemaMetadata } from './schemaInspector';
import { StorageManifestReport } from './storageManifest';
import {
  applyDeferredFkUpdatesInTx,
  DeferredFkUpdateRecord,
  insertBatchRowsInTx,
  updateAllowlistedRowInTx,
} from './transactionManager';
import {
  assertAllModelsClassified,
  TRANSFER_MODEL_MANIFEST,
} from './transfer-manifest';
import { parseAndValidateRow } from './validation';

export interface RunImportOptions {
  inputDir: string;
  apply?: boolean;
  dryRun?: boolean;
  conflictPolicy?: ConflictPolicy;
  batchSize?: number;
  targetProduction?: boolean;
  confirmTargetDb?: string;
  acknowledgeBackup?: boolean;
  confirmProductionPhrase?: string;
  allowSameDatabaseDryRun?: boolean;
  reportBaseDir?: string;
  prismaClient?: PrismaClient;
  databaseUrl?: string;
  rawEnv?: Record<string, string | undefined>;
}

function parseChecksumFile(checksumPath: string): Map<string, string> {
  const raw = fs.readFileSync(checksumPath, 'utf8');
  const map = new Map<string, string>();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^([0-9a-f]{64})\s+(.+)$/i);
    if (!match) {
      throw new Error(`Malformed line in checksums.sha256: ${trimmed}`);
    }
    map.set(match[2].trim(), match[1].toLowerCase());
  }
  return map;
}

export async function runDatabaseImport(
  options: RunImportOptions,
): Promise<{ reportDir: string; summary: ImportSummaryReport }> {
  const startedAt = new Date().toISOString();
  const rawEnv = options.rawEnv ?? process.env;
  const envCfg = loadTransferEnv(rawEnv);
  const batchSize = options.batchSize ?? envCfg.batchSize;
  const conflictPolicy: ConflictPolicy = options.conflictPolicy ?? 'skip';

  // Dry-run is ALWAYS the default unless --apply is passed explicitly without --dry-run
  const isApply = Boolean(options.apply) && !options.dryRun;
  const mode: 'DRY_RUN' | 'APPLY' = isApply ? 'APPLY' : 'DRY_RUN';

  const targetUrl = options.databaseUrl
    ? validatePostgresUrlOrThrow(options.databaseUrl, 'TASKFLOW_IMPORT_DATABASE_URL')
    : validatePostgresUrlOrThrow(
        envCfg.importDatabaseUrl,
        'TASKFLOW_IMPORT_DATABASE_URL',
      );

  const targetFingerprint = computeSafeConnectionFingerprint(targetUrl);
  const targetDbName = extractLogicalDatabaseName(targetUrl);

  // Validate source & target distinctness when both URLs are configured
  if (envCfg.exportDatabaseUrl) {
    const exportFp = computeSafeConnectionFingerprint(envCfg.exportDatabaseUrl);
    if (exportFp === targetFingerprint) {
      if (isApply || !options.allowSameDatabaseDryRun) {
        throw new Error(
          'Refusing import: TASKFLOW_EXPORT_DATABASE_URL and TASKFLOW_IMPORT_DATABASE_URL point to the same database.',
        );
      }
    }
  }

  // Enforce strict production write protection BEFORE touching database or files
  const envSaysProduction = envCfg.databaseEnv === 'production';
  const flagSaysProduction = Boolean(options.targetProduction);

  if (isApply) {
    if (envSaysProduction !== flagSaysProduction) {
      throw new Error(
        `Environment mismatch: TASKFLOW_DATABASE_ENV="${envCfg.databaseEnv}" conflicts with --target-production=${flagSaysProduction}. Aborting import.`,
      );
    }

    if (envSaysProduction && flagSaysProduction) {
      if (
        !options.confirmTargetDb ||
        options.confirmTargetDb.trim() !== targetDbName
      ) {
        throw new Error(
          'Production import aborted: --confirm-target-db must exactly match the verified logical target database name.',
        );
      }
      if (!options.acknowledgeBackup) {
        throw new Error(
          'Production import aborted: explicit backup acknowledgement (--acknowledge-backup) is required.',
        );
      }
      if (
        options.confirmProductionPhrase !== PRODUCTION_IMPORT_CONFIRMATION_PHRASE
      ) {
        throw new Error(
          `Production import aborted: --confirm-production-import must equal "${PRODUCTION_IMPORT_CONFIRMATION_PHRASE}".`,
        );
      }
    }
  }

  const inputDir = path.resolve(options.inputDir);
  if (!fs.existsSync(inputDir) || !fs.statSync(inputDir).isDirectory()) {
    throw new Error(`Export input directory does not exist: ${inputDir}`);
  }

  // Load and validate manifest.json + checksums.sha256
  const manifestPath = resolveSafePathWithin(inputDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('Invalid export directory: manifest.json is missing');
  }
  const manifest = JSON.parse(
    fs.readFileSync(manifestPath, 'utf8'),
  ) as ExportManifest;

  if (manifest.manifestVersion !== MANIFEST_SCHEMA_VERSION) {
    throw new Error(
      `Incompatible export manifestVersion "${manifest.manifestVersion}"; expected "${MANIFEST_SCHEMA_VERSION}".`,
    );
  }

  if (manifest.sourceDatabaseFingerprint === targetFingerprint) {
    if (isApply || !options.allowSameDatabaseDryRun) {
      throw new Error(
        'Refusing import: target database matches source database fingerprint recorded in manifest.',
      );
    }
  }

  const checksumPath = resolveSafePathWithin(inputDir, 'checksums.sha256');
  if (!fs.existsSync(checksumPath)) {
    throw new Error('Invalid export directory: checksums.sha256 is missing');
  }
  const expectedChecksumFileMap = parseChecksumFile(checksumPath);

  // Reject unexpected CSV files in inputDir unless declared in manifest
  const declaredCsvFiles = new Set(
    manifest.tables.map(t => assertSafeCsvFilename(t.csvFile)),
  );
  const actualCsvFiles = fs
    .readdirSync(inputDir)
    .filter(f => f.toLowerCase().endsWith('.csv'));
  for (const actualCsv of actualCsvFiles) {
    if (!declaredCsvFiles.has(actualCsv)) {
      throw new Error(
        `Unexpected CSV file "${actualCsv}" not declared in manifest.json`,
      );
    }
  }

  // Validate SHA-256 checksums for every declared CSV file before touching database
  for (const t of manifest.tables) {
    const csvPath = resolveSafePathWithin(inputDir, t.csvFile);
    if (!fs.existsSync(csvPath)) {
      throw new Error(`Missing declared CSV file: ${t.csvFile}`);
    }
    const actualSha = await computeFileSha256(csvPath);
    if (actualSha !== t.sha256) {
      throw new Error(
        `Checksum mismatch for ${t.csvFile}: expected ${t.sha256}, computed ${actualSha}`,
      );
    }
    const fileMapSha = expectedChecksumFileMap.get(t.csvFile);
    if (!fileMapSha || fileMapSha !== actualSha) {
      throw new Error(
        `checksums.sha256 verification failed for ${t.csvFile}`,
      );
    }
  }

  // Verify schema compatibility & dependency plan
  const schema = inspectSchemaFromDmmf();
  const audit = assertAllModelsClassified(
    schema.models.map(m => m.modelName),
    TRANSFER_MODEL_MANIFEST,
  );
  const dependencyPlan = resolveDependencyOrder(
    schema.models,
    audit.includedModels,
    TRANSFER_MODEL_MANIFEST,
  );

  // Check optional storage manifest warnings
  const externalStorageWarnings: string[] = [];
  const storageManifestPath = resolveSafePathWithin(
    inputDir,
    'storage-manifest.json',
  );
  if (fs.existsSync(storageManifestPath)) {
    const sm = JSON.parse(
      fs.readFileSync(storageManifestPath, 'utf8'),
    ) as StorageManifestReport;
    if (sm.totalReferences > 0) {
      externalStorageWarnings.push(
        `${sm.totalReferences} VoiceNote audio object references exist (${sm.verifiedExistingCount} found on source disk, ${sm.missingOnDiskCount} missing, ${sm.externalUnverifiedCount} external). Metadata import does NOT transfer audio binaries.`,
      );
    }
  }

  const manifestTableByModel = new Map(manifest.tables.map(t => [t.model, t]));
  const deferredByModel = new Map<string, DeferredCycleRelation[]>();
  for (const rel of dependencyPlan.deferredRelations) {
    const list = deferredByModel.get(rel.model) ?? [];
    list.push(rel);
    deferredByModel.set(rel.model, list);
  }

  const ownsClient = !options.prismaClient;
  const prisma =
    options.prismaClient ??
    new PrismaClient({
      datasources: { db: { url: targetUrl } },
      log: ['error'],
    });

  const runId = `import-${new Date()
    .toISOString()
    .replace(/[:.]/g, '-')
    .replace('T', '-')
    .slice(0, 19)}`;
  const reportBaseDir = path.resolve(
    options.reportBaseDir ??
      path.resolve(process.cwd(), 'database-transfers', 'import-reports'),
  );
  const reportDir = resolveSafePathWithin(reportBaseDir, runId);

  const conflicts: ImportConflictRow[] = [];
  const missingFks: MissingForeignKeyRow[] = [];
  const invalidRows: InvalidDataRow[] = [];
  const skippedRows: SkippedDataRow[] = [];
  const tableResults: TableImportStats[] = [];

  let abortReason: string | null = null;
  let aborted = false;

  try {
    // Load current target PK & unique indexes via read-only SELECTs for all models
    const targetSnapshots = new Map<string, TargetIndexSnapshot>();
    const availablePks = new Map<string, Set<string>>();

    for (const modelName of dependencyPlan.importOrder) {
      const meta = schema.modelMap.get(modelName)!;
      const snap = await loadTargetKeySnapshot(prisma, meta);
      targetSnapshots.set(modelName, snap);
      availablePks.set(modelName, new Set(snap.existingPks));
    }

    for (const modelName of dependencyPlan.importOrder) {
      const tableEntry = manifestTableByModel.get(modelName);
      if (!tableEntry) {
        continue;
      }

      const meta: ModelSchemaMetadata = schema.modelMap.get(modelName)!;
      const csvPath = resolveSafePathWithin(inputDir, tableEntry.csvFile);
      const targetSnapshot = targetSnapshots.get(modelName)!;
      const modelAvailablePks = availablePks.get(modelName)!;
      const deferredRels = deferredByModel.get(modelName) ?? [];
      const deferredFieldSet = new Set(
        deferredRels.flatMap(r => r.fromFields),
      );
      const nonDeferredFks = meta.foreignKeys.filter(fk => {
        if (!audit.includedModels.includes(fk.targetModel)) return false;
        const nullified = new Set(
          TRANSFER_MODEL_MANIFEST[modelName]?.nullifyForeignKeys ?? [],
        );
        if (fk.fromFields.some(f => nullified.has(f))) return false;
        return !fk.fromFields.every(f => deferredFieldSet.has(f));
      });

      const stats: TableImportStats = {
        model: modelName,
        table: meta.tableName,
        csvFile: tableEntry.csvFile,
        totalRows: 0,
        wouldInsert: 0,
        inserted: 0,
        updated: 0,
        existingIdentical: 0,
        primaryKeyConflicts: 0,
        uniqueConflicts: 0,
        missingForeignKeys: 0,
        invalidRows: 0,
        duplicateCsvRows: 0,
        skipped: 0,
        deferredUpdatesPlanned: 0,
        deferredUpdatesApplied: 0,
      };

      const csvSeenPks = new Set<string>();
      const csvSeenUniques = new Map<string, Set<string>>();
      const stagedDeferredUpdates: Array<{
        rowNumber: number;
        pkSummary: string;
        rel: DeferredCycleRelation;
        record: DeferredFkUpdateRecord;
      }> = [];

      const prepareRowPlan = async (
        batch: Array<{ rowNumber: number; record: Record<string, string> }>,
      ) => {
        const toInsert: Array<{
          parsed: Record<string, unknown>;
          jsonNullFields: Set<string>;
          pkKey: string;
        }> = [];
        const toUpdate: Array<{
          parsed: Record<string, unknown>;
          jsonNullFields: Set<string>;
          allowedFields: string[];
          pkKey: string;
        }> = [];

        for (const item of batch) {
          stats.totalRows += 1;
          const validated = parseAndValidateRow(
            item.record,
            meta,
            schema.enumMap,
          );

          if (!validated.valid) {
            stats.invalidRows += 1;
            stats.skipped += 1;
            for (const e of validated.errors) {
              invalidRows.push({
                model: modelName,
                rowNumber: item.rowNumber,
                field: e.field,
                code: e.code,
                message: e.message,
              });
            }
            skippedRows.push({
              model: modelName,
              rowNumber: item.rowNumber,
              reason: 'INVALID_ROW',
              primaryKeySummary: formatPkSummary(
                item.record,
                meta.primaryKeyFields,
              ),
            });
            if (conflictPolicy === 'fail') {
              throw new Error(
                `Validation failure in ${modelName} row ${item.rowNumber}: ${validated.errors[0]?.message}`,
              );
            }
            continue;
          }

          const parsed = validated.parsed;
          const pkSummary = formatPkSummary(parsed, meta.primaryKeyFields);

          // Check non-deferred foreign keys against parent available PKs
          let missingFkFound = false;
          for (const fk of nonDeferredFks) {
            const fkKey = buildCompositeKey(parsed, fk.fromFields);
            if (fkKey === null) continue; // Optional NULL FK
            const parentSet = availablePks.get(fk.targetModel);
            if (!parentSet || !parentSet.has(fkKey)) {
              missingFkFound = true;
              stats.missingForeignKeys += 1;
              missingFks.push({
                model: modelName,
                rowNumber: item.rowNumber,
                foreignKey: fk.fromFields.join(','),
                targetModel: fk.targetModel,
                missingValue: fkKey,
              });
            }
          }

          if (missingFkFound) {
            stats.skipped += 1;
            skippedRows.push({
              model: modelName,
              rowNumber: item.rowNumber,
              reason: 'MISSING_FOREIGN_KEY',
              primaryKeySummary: pkSummary,
            });
            if (conflictPolicy === 'fail') {
              throw new Error(
                `Missing foreign key in ${modelName} row ${item.rowNumber} (${pkSummary})`,
              );
            }
            continue;
          }

          const decision = evaluateRowConflict(
            parsed,
            meta,
            targetSnapshot,
            csvSeenPks,
            csvSeenUniques,
            conflictPolicy,
          );

          if (decision.action === 'SKIP_DUPLICATE_CSV') {
            stats.duplicateCsvRows += 1;
            stats.skipped += 1;
            conflicts.push({
              model: modelName,
              rowNumber: item.rowNumber,
              conflictKind: 'DUPLICATE_CSV_ROW',
              primaryKeySummary: pkSummary,
              detail: decision.detail,
            });
            skippedRows.push({
              model: modelName,
              rowNumber: item.rowNumber,
              reason: 'DUPLICATE_CSV_ROW',
              primaryKeySummary: pkSummary,
            });
            if (conflictPolicy === 'fail') {
              throw new Error(decision.detail);
            }
            continue;
          }

          if (decision.action === 'SKIP_UNIQUE_CONFLICT') {
            stats.uniqueConflicts += 1;
            stats.skipped += 1;
            conflicts.push({
              model: modelName,
              rowNumber: item.rowNumber,
              conflictKind: 'UNIQUE_CONSTRAINT',
              primaryKeySummary: pkSummary,
              detail: decision.detail,
            });
            skippedRows.push({
              model: modelName,
              rowNumber: item.rowNumber,
              reason: 'UNIQUE_CONSTRAINT_CONFLICT',
              primaryKeySummary: pkSummary,
            });
            if (conflictPolicy === 'fail') {
              throw new Error(decision.detail);
            }
            continue;
          }

          if (decision.action === 'SKIP_PK_EXISTS') {
            stats.primaryKeyConflicts += 1;
            stats.existingIdentical += 1;
            stats.skipped += 1;
            conflicts.push({
              model: modelName,
              rowNumber: item.rowNumber,
              conflictKind: 'PRIMARY_KEY',
              primaryKeySummary: pkSummary,
              detail: decision.detail,
            });
            skippedRows.push({
              model: modelName,
              rowNumber: item.rowNumber,
              reason: 'PRIMARY_KEY_EXISTS',
              primaryKeySummary: pkSummary,
            });
            if (conflictPolicy === 'fail') {
              throw new Error(decision.detail);
            }
            continue;
          }

          // Collect Phase B deferred FK updates and insert Phase A with NULLs for cyclic FKs
          const phaseAParsed = { ...parsed };
          for (const rel of deferredRels) {
            const fkVal = buildCompositeKey(parsed, rel.fromFields);
            if (fkVal !== null) {
              const pkValues: Record<string, unknown> = {};
              for (const pkF of meta.primaryKeyFields) {
                pkValues[pkF] = parsed[pkF];
              }
              const fkValues: Record<string, unknown> = {};
              for (const fkF of rel.fromFields) {
                fkValues[fkF] = parsed[fkF];
                phaseAParsed[fkF] = null; // Temporary NULL in Phase A
              }
              stagedDeferredUpdates.push({
                rowNumber: item.rowNumber,
                pkSummary,
                rel,
                record: {
                  model: modelName,
                  table: meta.tableName,
                  pkFields: meta.primaryKeyFields,
                  pkValues,
                  fkFields: rel.fromFields,
                  fkValues,
                },
              });
              stats.deferredUpdatesPlanned += 1;
            }
          }

          // Track PK as available for downstream child FKs & same-table deferred FKs
          modelAvailablePks.add(decision.pkKey);

          if (decision.action === 'INSERT') {
            stats.wouldInsert += 1;
            toInsert.push({
              parsed: phaseAParsed,
              jsonNullFields: validated.jsonNullFields,
              pkKey: decision.pkKey,
            });
          } else if (decision.action === 'UPDATE') {
            toUpdate.push({
              parsed: phaseAParsed,
              jsonNullFields: validated.jsonNullFields,
              allowedFields: decision.allowedFields,
              pkKey: decision.pkKey,
            });
          }
        }

        return { toInsert, toUpdate };
      };

      const hasDeferred = deferredRels.length > 0;

      if (!isApply) {
        // DRY RUN: stream & validate without starting any write transaction
        for await (const batch of streamCsvRowBatches(
          csvPath,
          tableEntry.columns,
          batchSize,
        )) {
          await prepareRowPlan(batch);
        }
      } else if (hasDeferred) {
        // Wrap Phase A + Phase B of self-ref/cyclic table inside one atomic transaction
        await prisma.$transaction(
          async tx => {
            for await (const batch of streamCsvRowBatches(
              csvPath,
              tableEntry.columns,
              batchSize,
            )) {
              const { toInsert, toUpdate } = await prepareRowPlan(batch);
              if (toInsert.length > 0) {
                stats.inserted += await insertBatchRowsInTx(
                  tx,
                  meta,
                  toInsert,
                  schema.enumMap,
                );
              }
              for (const upd of toUpdate) {
                stats.updated += await updateAllowlistedRowInTx(
                  tx,
                  meta,
                  upd,
                  upd.allowedFields,
                  schema.enumMap,
                );
              }
            }

            // Phase B: verify deferred FKs exist now and restore them
            const validUpdates: DeferredFkUpdateRecord[] = [];
            for (const staged of stagedDeferredUpdates) {
              const fkKey = buildCompositeKey(
                staged.record.fkValues,
                staged.rel.fromFields,
              );
              const targetSet = availablePks.get(staged.rel.targetModel);
              if (fkKey !== null && (!targetSet || !targetSet.has(fkKey))) {
                stats.missingForeignKeys += 1;
                missingFks.push({
                  model: modelName,
                  rowNumber: staged.rowNumber,
                  foreignKey: staged.rel.fromFields.join(','),
                  targetModel: staged.rel.targetModel,
                  missingValue: fkKey,
                });
                throw new Error(
                  `Phase B deferred FK target missing for ${modelName}.${staged.rel.fromFields.join(
                    ',',
                  )} (${fkKey})`,
                );
              }
              validUpdates.push(staged.record);
            }

            if (validUpdates.length > 0) {
              stats.deferredUpdatesApplied += await applyDeferredFkUpdatesInTx(
                tx,
                meta,
                validUpdates,
                schema.enumMap,
              );
            }
          },
          { maxWait: 10_000, timeout: 300_000 },
        );
      } else {
        // Standard batch-level transaction for non-cyclic tables
        for await (const batch of streamCsvRowBatches(
          csvPath,
          tableEntry.columns,
          batchSize,
        )) {
          const { toInsert, toUpdate } = await prepareRowPlan(batch);
          if (toInsert.length > 0 || toUpdate.length > 0) {
            await prisma.$transaction(async tx => {
              if (toInsert.length > 0) {
                stats.inserted += await insertBatchRowsInTx(
                  tx,
                  meta,
                  toInsert,
                  schema.enumMap,
                );
              }
              for (const upd of toUpdate) {
                stats.updated += await updateAllowlistedRowInTx(
                  tx,
                  meta,
                  upd,
                  upd.allowedFields,
                  schema.enumMap,
                );
              }
            });
          }
        }
      }

      // Check deferred FKs in DRY_RUN after all rows of that table have been scanned
      if (!isApply && stagedDeferredUpdates.length > 0) {
        for (const staged of stagedDeferredUpdates) {
          const fkKey = buildCompositeKey(
            staged.record.fkValues,
            staged.rel.fromFields,
          );
          const targetSet = availablePks.get(staged.rel.targetModel);
          if (fkKey !== null && (!targetSet || !targetSet.has(fkKey))) {
            stats.missingForeignKeys += 1;
            missingFks.push({
              model: modelName,
              rowNumber: staged.rowNumber,
              foreignKey: staged.rel.fromFields.join(','),
              targetModel: staged.rel.targetModel,
              missingValue: fkKey,
            });
          }
        }
      }

      tableResults.push(stats);
    }
  } catch (err) {
    aborted = true;
    abortReason = redactSecretsInText(
      err instanceof Error ? err.message : String(err),
    );
  } finally {
    if (ownsClient) {
      await prisma.$disconnect();
    }
  }

  const completedAt = new Date().toISOString();
  const totals = tableResults.reduce(
    (acc, t) => ({
      totalRows: acc.totalRows + t.totalRows,
      wouldInsert: acc.wouldInsert + t.wouldInsert,
      inserted: acc.inserted + t.inserted,
      updated: acc.updated + t.updated,
      existingIdentical: acc.existingIdentical + t.existingIdentical,
      primaryKeyConflicts: acc.primaryKeyConflicts + t.primaryKeyConflicts,
      uniqueConflicts: acc.uniqueConflicts + t.uniqueConflicts,
      missingForeignKeys: acc.missingForeignKeys + t.missingForeignKeys,
      invalidRows: acc.invalidRows + t.invalidRows,
      duplicateCsvRows: acc.duplicateCsvRows + t.duplicateCsvRows,
      skipped: acc.skipped + t.skipped,
      deferredUpdatesPlanned:
        acc.deferredUpdatesPlanned + t.deferredUpdatesPlanned,
      deferredUpdatesApplied:
        acc.deferredUpdatesApplied + t.deferredUpdatesApplied,
    }),
    {
      totalRows: 0,
      wouldInsert: 0,
      inserted: 0,
      updated: 0,
      existingIdentical: 0,
      primaryKeyConflicts: 0,
      uniqueConflicts: 0,
      missingForeignKeys: 0,
      invalidRows: 0,
      duplicateCsvRows: 0,
      skipped: 0,
      deferredUpdatesPlanned: 0,
      deferredUpdatesApplied: 0,
    },
  );

  const summary: ImportSummaryReport = {
    runId,
    startedAt,
    completedAt,
    mode,
    targetEnv: envCfg.databaseEnv,
    targetDatabaseFingerprint: targetFingerprint,
    targetLogicalDatabase: targetDbName,
    conflictPolicy,
    batchSize,
    success: !aborted,
    abortReason,
    totalTablesProcessed: tableResults.length,
    totals,
    manualReviewRequiredModels: audit.manualReviewModels.map(m => ({
      model: m.model,
      reason: m.rule.reason,
    })),
    externalStorageWarnings,
    tableResults,
  };

  writeImportReportBundle(
    reportDir,
    summary,
    conflicts,
    missingFks,
    invalidRows,
    skippedRows,
  );

  if (aborted) {
    throw new Error(`Import aborted: ${abortReason} (report: ${reportDir})`);
  }

  return { reportDir, summary };
}
