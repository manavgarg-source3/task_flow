import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import {
  assertSafeCsvFilename,
  computeSafeConnectionFingerprint,
  extractLogicalDatabaseName,
  loadTransferEnv,
  MANIFEST_SCHEMA_VERSION,
  redactSecretsInText,
  resolveSafePathWithin,
  validatePostgresUrlOrThrow,
} from './config';
import { EMPTY_STRING_SENTINEL, ESCAPED_STRING_PREFIX, serializeRowRecord } from './csvCodec';
import { writeRecordsToCsvFile } from './csvWriter';
import { resolveDependencyOrder } from './dependencyResolver';
import {
  ExportManifest,
  ExportTableManifestEntry,
  writeExportBundleReports,
} from './reportGenerator';
import {
  assertNoUnsupportedTypes,
  inspectSchemaFromDmmf,
  ModelSchemaMetadata,
} from './schemaInspector';
import { buildVoiceStorageManifest } from './storageManifest';
import {
  assertAllModelsClassified,
  ModelClassificationRule,
  resolveCsvFilename,
  TRANSFER_MODEL_MANIFEST,
} from './transfer-manifest';

export interface RunExportOptions {
  outputDir: string;
  prismaClient?: PrismaClient;
  databaseUrl?: string;
  batchSize?: number;
  manifest?: Record<string, ModelClassificationRule>;
  rawEnv?: Record<string, string | undefined>;
}

export interface RunExportResult {
  outputDir: string;
  manifest: ExportManifest;
  totalRows: number;
}

function quotePgIdent(identifier: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

export async function exportDatabaseToCsv(
  options: RunExportOptions,
): Promise<RunExportResult> {
  const envCfg = loadTransferEnv(options.rawEnv);
  const batchSize = options.batchSize ?? envCfg.batchSize;
  const manifestRules = options.manifest ?? TRANSFER_MODEL_MANIFEST;

  const sourceUrl = options.databaseUrl
    ? validatePostgresUrlOrThrow(options.databaseUrl, 'TASKFLOW_EXPORT_DATABASE_URL')
    : validatePostgresUrlOrThrow(
        envCfg.exportDatabaseUrl,
        'TASKFLOW_EXPORT_DATABASE_URL (or DATABASE_URL)',
      );

  const schema = inspectSchemaFromDmmf();
  const audit = assertAllModelsClassified(
    schema.models.map(m => m.modelName),
    manifestRules,
  );
  const includedSet = new Set(audit.includedModels);
  assertNoUnsupportedTypes(schema.models, includedSet);

  const dependencyPlan = resolveDependencyOrder(
    schema.models,
    audit.includedModels,
    manifestRules,
  );

  const outputDir = path.resolve(options.outputDir);
  fs.mkdirSync(outputDir, { recursive: true });

  const ownsClient = !options.prismaClient;
  const prisma =
    options.prismaClient ??
    new PrismaClient({
      datasources: { db: { url: sourceUrl } },
      log: ['error'],
    });

  const exportedAt = new Date().toISOString();
  const tableEntries: ExportTableManifestEntry[] = [];
  const capturedVoiceNoteRows: Array<{
    id: string;
    ownerId: string;
    storageKey: string;
    mimeType: string;
    fileSizeBytes?: number | null;
    checksumSha256?: string | null;
    uploadStatus: string;
    deletedAt?: Date | string | null;
  }> = [];

  try {
    // Export every included table inside a single REPEATABLE READ READ ONLY snapshot
    await prisma.$transaction(
      async tx => {
        await tx.$executeRawUnsafe(
          'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY',
        );

        for (const modelName of dependencyPlan.importOrder) {
          const meta: ModelSchemaMetadata = schema.modelMap.get(modelName)!;
          const rule = manifestRules[modelName];
          const csvFile = assertSafeCsvFilename(
            resolveCsvFilename(modelName, meta.tableName, manifestRules),
          );
          const csvPath = resolveSafePathWithin(outputDir, csvFile);

          const nullifyFields = new Set(rule?.nullifyForeignKeys ?? []);
          const colNames = meta.columns.map(c => c.modelField);
          const quotedCols = meta.columns
            .map(c => `${quotePgIdent(c.dbColumn)} AS ${quotePgIdent(c.modelField)}`)
            .join(', ');
          const orderCols =
            meta.primaryKeyFields.length > 0
              ? meta.primaryKeyFields
                  .map(pk => {
                    const col = meta.columns.find(c => c.modelField === pk)!;
                    return `${quotePgIdent(col.dbColumn)} ASC`;
                  })
                  .join(', ')
              : '1';

          async function* streamDbBatches(): AsyncGenerator<Array<Record<string, string>>> {
            let offset = 0;
            while (true) {
              const sql = `SELECT ${quotedCols} FROM ${quotePgIdent(
                meta.tableName,
              )} ORDER BY ${orderCols} LIMIT ${batchSize} OFFSET ${offset}`;
              const rows = (await tx.$queryRawUnsafe(sql)) as Array<
                Record<string, unknown>
              >;

              if (rows.length === 0) break;

              if (modelName === 'VoiceNote') {
                for (const r of rows) {
                  capturedVoiceNoteRows.push({
                    id: String(r.id),
                    ownerId: String(r.ownerId),
                    storageKey: String(r.storageKey),
                    mimeType: String(r.mimeType),
                    fileSizeBytes:
                      typeof r.fileSizeBytes === 'number' ? r.fileSizeBytes : null,
                    checksumSha256:
                      typeof r.checksumSha256 === 'string'
                        ? r.checksumSha256
                        : null,
                    uploadStatus: String(r.uploadStatus),
                    deletedAt: (r.deletedAt as Date | string | null | undefined) ?? null,
                  });
                }
              }

              yield rows.map(r => serializeRowRecord(r, meta.columns, nullifyFields));

              if (rows.length < batchSize) break;
              offset += batchSize;
            }
          }

          const writeSummary = await writeRecordsToCsvFile(
            csvPath,
            colNames,
            streamDbBatches(),
          );

          tableEntries.push({
            model: meta.modelName,
            table: meta.tableName,
            csvFile,
            columns: colNames,
            primaryKey: meta.primaryKeyFields,
            uniqueKeySets: meta.uniqueKeySets,
            rowCount: writeSummary.rowCount,
            columnCount: writeSummary.columnCount,
            byteSize: writeSummary.byteSize,
            sha256: writeSummary.sha256,
            exportedAt,
            sanitizedNullFields: [...nullifyFields],
          });
        }
      },
      { maxWait: 10_000, timeout: 300_000 },
    );

    const storageManifest = await buildVoiceStorageManifest(
      capturedVoiceNoteRows,
      options.rawEnv ?? process.env,
    );

    const manifest: ExportManifest = {
      manifestVersion: MANIFEST_SCHEMA_VERSION,
      exportedAt,
      sourceDatabaseFingerprint: computeSafeConnectionFingerprint(sourceUrl),
      sourceLogicalDatabase: extractLogicalDatabaseName(sourceUrl),
      snapshotIsolation: 'REPEATABLE_READ_READ_ONLY',
      dateFormat: 'ISO_8601_UTC',
      nullConvention: {
        sqlNull: 'EMPTY_CSV_FIELD',
        emptyStringSentinel: EMPTY_STRING_SENTINEL,
        escapePrefix: ESCAPED_STRING_PREFIX,
        jsonNull: 'LITERAL_JSON_null',
      },
      includedModelCount: audit.includedModels.length,
      excludedModelCount: audit.excludedModels.length,
      manualReviewModelCount: audit.manualReviewModels.length,
      importOrder: dependencyPlan.importOrder,
      circularGroups: dependencyPlan.circularGroups,
      deferredRelations: dependencyPlan.deferredRelations,
      tables: tableEntries,
    };

    writeExportBundleReports(
      outputDir,
      manifest,
      audit,
      schema.models,
      dependencyPlan,
      storageManifest,
    );

    return {
      outputDir,
      manifest,
      totalRows: tableEntries.reduce((acc, t) => acc + t.rowCount, 0),
    };
  } catch (err) {
    throw new Error(
      redactSecretsInText(err instanceof Error ? err.message : String(err)),
    );
  } finally {
    if (ownsClient) {
      await prisma.$disconnect();
    }
  }
}
