import fs from 'fs';
import path from 'path';
import { stringify } from 'csv-stringify/sync';
import {
  ConflictPolicy,
  MANIFEST_SCHEMA_VERSION,
  TargetDatabaseEnv,
} from './config';
import { DeferredCycleRelation, DependencyPlan } from './dependencyResolver';
import { ModelSchemaMetadata } from './schemaInspector';
import { StorageManifestReport } from './storageManifest';
import { ClassificationAuditResult } from './transfer-manifest';

export interface ExportTableManifestEntry {
  model: string;
  table: string;
  csvFile: string;
  columns: string[];
  primaryKey: string[];
  uniqueKeySets: string[][];
  rowCount: number;
  columnCount: number;
  byteSize: number;
  sha256: string;
  exportedAt: string;
  sanitizedNullFields: string[];
}

export interface ExportManifest {
  manifestVersion: string;
  exportedAt: string;
  sourceDatabaseFingerprint: string;
  sourceLogicalDatabase: string;
  snapshotIsolation: 'REPEATABLE_READ_READ_ONLY';
  dateFormat: 'ISO_8601_UTC';
  nullConvention: {
    sqlNull: 'EMPTY_CSV_FIELD';
    emptyStringSentinel: string;
    escapePrefix: string;
    jsonNull: 'LITERAL_JSON_null';
  };
  includedModelCount: number;
  excludedModelCount: number;
  manualReviewModelCount: number;
  importOrder: string[];
  circularGroups: string[][];
  deferredRelations: DeferredCycleRelation[];
  tables: ExportTableManifestEntry[];
}

export interface TableImportStats {
  model: string;
  table: string;
  csvFile: string;
  totalRows: number;
  wouldInsert: number;
  inserted: number;
  updated: number;
  existingIdentical: number;
  primaryKeyConflicts: number;
  uniqueConflicts: number;
  missingForeignKeys: number;
  invalidRows: number;
  duplicateCsvRows: number;
  skipped: number;
  deferredUpdatesPlanned: number;
  deferredUpdatesApplied: number;
}

export interface ImportConflictRow {
  model: string;
  rowNumber: number;
  conflictKind: 'PRIMARY_KEY' | 'UNIQUE_CONSTRAINT' | 'DUPLICATE_CSV_ROW';
  primaryKeySummary: string;
  detail: string;
}

export interface MissingForeignKeyRow {
  model: string;
  rowNumber: number;
  foreignKey: string;
  targetModel: string;
  missingValue: string;
}

export interface InvalidDataRow {
  model: string;
  rowNumber: number;
  field: string;
  code: string;
  message: string;
}

export interface SkippedDataRow {
  model: string;
  rowNumber: number;
  reason: string;
  primaryKeySummary: string;
}

export interface ImportSummaryReport {
  runId: string;
  startedAt: string;
  completedAt: string;
  mode: 'DRY_RUN' | 'APPLY';
  targetEnv: TargetDatabaseEnv;
  targetDatabaseFingerprint: string;
  targetLogicalDatabase: string;
  conflictPolicy: ConflictPolicy;
  batchSize: number;
  success: boolean;
  abortReason: string | null;
  totalTablesProcessed: number;
  totals: {
    totalRows: number;
    wouldInsert: number;
    inserted: number;
    updated: number;
    existingIdentical: number;
    primaryKeyConflicts: number;
    uniqueConflicts: number;
    missingForeignKeys: number;
    invalidRows: number;
    duplicateCsvRows: number;
    skipped: number;
    deferredUpdatesPlanned: number;
    deferredUpdatesApplied: number;
  };
  manualReviewRequiredModels: Array<{ model: string; reason: string }>;
  externalStorageWarnings: string[];
  tableResults: TableImportStats[];
}

export function buildTransferManifestDocuments(
  audit: ClassificationAuditResult,
  schemaModels: ModelSchemaMetadata[],
) {
  const modelMap = new Map(schemaModels.map(m => [m.modelName, m]));

  const jsonDoc = {
    manifestVersion: MANIFEST_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    totalModelsInSchema: schemaModels.length,
    included: audit.includedModels.map(name => ({
      model: name,
      table: modelMap.get(name)?.tableName ?? name,
      classification: 'INCLUDED',
    })),
    excluded: audit.excludedModels.map(item => ({
      model: item.model,
      table: modelMap.get(item.model)?.tableName ?? item.model,
      classification: item.rule.classification,
      reason: item.rule.reason,
    })),
    manualReviewRequired: audit.manualReviewModels.map(item => ({
      model: item.model,
      table: modelMap.get(item.model)?.tableName ?? item.model,
      classification: item.rule.classification,
      reason: item.rule.reason,
    })),
    unclassified: audit.unclassifiedModels,
  };

  const mdLines: string[] = [
    '# TaskFlow Database Transfer Manifest',
    '',
    `- **Schema Version**: \`${MANIFEST_SCHEMA_VERSION}\``,
    `- **Total Prisma Models**: ${schemaModels.length}`,
    `- **Included**: ${audit.includedModels.length}`,
    `- **Excluded**: ${audit.excludedModels.length}`,
    `- **Manual Review Required**: ${audit.manualReviewModels.length}`,
    `- **Unclassified**: ${audit.unclassifiedModels.length}`,
    '',
    '## Included Models',
    '',
    '| Model | Physical Table |',
    '|---|---|',
    ...jsonDoc.included.map(i => `| \`${i.model}\` | \`${i.table}\` |`),
    '',
    '## Excluded Models',
    '',
    '| Model | Table | Category | Reason |',
    '|---|---|---|---|',
    ...jsonDoc.excluded.map(
      e => `| \`${e.model}\` | \`${e.table}\` | \`${e.classification}\` | ${e.reason} |`,
    ),
    '',
    '## Manual Review Required',
    '',
    '| Model | Table | Classification | Reason |',
    '|---|---|---|---|',
    ...jsonDoc.manualReviewRequired.map(
      m => `| \`${m.model}\` | \`${m.table}\` | \`${m.classification}\` | ${m.reason} |`,
    ),
    '',
  ];

  return {
    json: jsonDoc,
    markdown: mdLines.join('\n'),
  };
}

export function buildDependencyOrderDocuments(plan: DependencyPlan) {
  const mdLines: string[] = [
    '# Foreign Key Dependency & Import Order',
    '',
    '## Topological Import Order',
    '',
    ...plan.importOrder.map((m, idx) => `${idx + 1}. \`${m}\``),
    '',
    '## Circular & Self-Referencing Relationships',
    '',
    plan.deferredRelations.length === 0
      ? '- None'
      : plan.deferredRelations
          .map(
            r =>
              `- \`${r.model}\` (${r.fromFields.join(', ')}) -> \`${r.targetModel}\` (${r.toFields.join(', ')}) [Two-phase deferred nullable FK]`,
          )
          .join('\n'),
    '',
    '## Parent / Child Graph',
    '',
    '| Model | Table | Parents | Children | Self-Refs | Nullable Relations | Composite Relations |',
    '|---|---|---|---|---|---|---|',
    ...plan.nodes.map(
      n =>
        `| \`${n.model}\` | \`${n.table}\` | ${n.parents.join(', ') || '—'} | ${n.children.join(', ') || '—'} | ${n.selfReferences.join(', ') || '—'} | ${n.nullableRelations.length} | ${n.compositeRelations.length} |`,
    ),
    '',
  ];

  return {
    json: plan,
    markdown: mdLines.join('\n'),
  };
}

export function writeExportBundleReports(
  outputDir: string,
  manifest: ExportManifest,
  audit: ClassificationAuditResult,
  schemaModels: ModelSchemaMetadata[],
  dependencyPlan: DependencyPlan,
  storageManifest: StorageManifestReport,
): void {
  fs.writeFileSync(
    path.join(outputDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );

  const schemaSummary = schemaModels.map(m => ({
    model: m.modelName,
    table: m.tableName,
    primaryKey: m.primaryKeyFields,
    uniqueKeySets: m.uniqueKeySets,
    columns: m.columns.map(c => ({
      field: c.modelField,
      column: c.dbColumn,
      type: c.prismaType,
      isList: c.isList,
      isRequired: c.isRequired,
      nativeType: c.nativeTypeName,
    })),
    foreignKeys: m.foreignKeys,
  }));
  fs.writeFileSync(
    path.join(outputDir, 'schema-summary.json'),
    JSON.stringify(schemaSummary, null, 2),
    'utf8',
  );

  const transferDocs = buildTransferManifestDocuments(audit, schemaModels);
  fs.writeFileSync(
    path.join(outputDir, 'database-transfer-manifest.json'),
    JSON.stringify(transferDocs.json, null, 2),
    'utf8',
  );
  fs.writeFileSync(
    path.join(outputDir, 'database-transfer-manifest.md'),
    transferDocs.markdown,
    'utf8',
  );

  const depDocs = buildDependencyOrderDocuments(dependencyPlan);
  fs.writeFileSync(
    path.join(outputDir, 'dependency-order.json'),
    JSON.stringify(depDocs.json, null, 2),
    'utf8',
  );
  fs.writeFileSync(
    path.join(outputDir, 'dependency-order.md'),
    depDocs.markdown,
    'utf8',
  );

  fs.writeFileSync(
    path.join(outputDir, 'storage-manifest.json'),
    JSON.stringify(storageManifest, null, 2),
    'utf8',
  );

  const checksumLines = manifest.tables.map(t => `${t.sha256}  ${t.csvFile}`);
  fs.writeFileSync(
    path.join(outputDir, 'checksums.sha256'),
    checksumLines.join('\n') + '\n',
    'utf8',
  );

  const totalRows = manifest.tables.reduce((acc, t) => acc + t.rowCount, 0);
  const totalBytes = manifest.tables.reduce((acc, t) => acc + t.byteSize, 0);

  const exportReport = {
    exportedAt: manifest.exportedAt,
    sourceDatabaseFingerprint: manifest.sourceDatabaseFingerprint,
    sourceLogicalDatabase: manifest.sourceLogicalDatabase,
    snapshotIsolation: manifest.snapshotIsolation,
    includedTables: manifest.tables.length,
    totalRowsExported: totalRows,
    totalCsvBytes: totalBytes,
    excludedModelCount: manifest.excludedModelCount,
    manualReviewModelCount: manifest.manualReviewModelCount,
    externalStorageObjects: storageManifest.totalReferences,
    tables: manifest.tables.map(t => ({
      model: t.model,
      table: t.table,
      csvFile: t.csvFile,
      rowCount: t.rowCount,
      columnCount: t.columnCount,
      byteSize: t.byteSize,
      sha256: t.sha256,
    })),
  };

  fs.writeFileSync(
    path.join(outputDir, 'export-report.json'),
    JSON.stringify(exportReport, null, 2),
    'utf8',
  );

  const reportMd = [
    '# TaskFlow Database Export Report',
    '',
    `- **Exported At**: \`${manifest.exportedAt}\``,
    `- **Source Fingerprint**: \`${manifest.sourceDatabaseFingerprint}\` (DB: \`${manifest.sourceLogicalDatabase}\`)`,
    `- **Snapshot Mode**: \`${manifest.snapshotIsolation}\``,
    `- **Included Tables Exported**: ${manifest.tables.length}`,
    `- **Total Rows Exported**: ${totalRows}`,
    `- **Total CSV Bytes**: ${totalBytes}`,
    `- **VoiceNote Storage Objects Referenced**: ${storageManifest.totalReferences} (${storageManifest.verifiedExistingCount} on disk, ${storageManifest.missingOnDiskCount} missing)`,
    '',
    '| Model | CSV File | Rows | Columns | Bytes | SHA-256 (prefix) |',
    '|---|---|---:|---:|---:|---|',
    ...manifest.tables.map(
      t =>
        `| \`${t.model}\` | \`${t.csvFile}\` | ${t.rowCount} | ${t.columnCount} | ${t.byteSize} | \`${t.sha256.slice(0, 12)}\` |`,
    ),
    '',
  ].join('\n');

  fs.writeFileSync(path.join(outputDir, 'export-report.md'), reportMd, 'utf8');
}

export function writeImportReportBundle(
  reportDir: string,
  summary: ImportSummaryReport,
  conflicts: ImportConflictRow[],
  missingFks: MissingForeignKeyRow[],
  invalidRows: InvalidDataRow[],
  skippedRows: SkippedDataRow[],
): void {
  fs.mkdirSync(reportDir, { recursive: true });

  fs.writeFileSync(
    path.join(reportDir, 'summary.json'),
    JSON.stringify(summary, null, 2),
    'utf8',
  );

  fs.writeFileSync(
    path.join(reportDir, 'table-results.json'),
    JSON.stringify(summary.tableResults, null, 2),
    'utf8',
  );

  fs.writeFileSync(
    path.join(reportDir, 'conflicts.csv'),
    stringify(conflicts, {
      header: true,
      columns: ['model', 'rowNumber', 'conflictKind', 'primaryKeySummary', 'detail'],
    }),
    'utf8',
  );

  fs.writeFileSync(
    path.join(reportDir, 'missing-foreign-keys.csv'),
    stringify(missingFks, {
      header: true,
      columns: ['model', 'rowNumber', 'foreignKey', 'targetModel', 'missingValue'],
    }),
    'utf8',
  );

  fs.writeFileSync(
    path.join(reportDir, 'invalid-rows.csv'),
    stringify(invalidRows, {
      header: true,
      columns: ['model', 'rowNumber', 'field', 'code', 'message'],
    }),
    'utf8',
  );

  fs.writeFileSync(
    path.join(reportDir, 'skipped-rows.csv'),
    stringify(skippedRows, {
      header: true,
      columns: ['model', 'rowNumber', 'reason', 'primaryKeySummary'],
    }),
    'utf8',
  );

  const md = [
    `# TaskFlow Database Import Report (${summary.mode})`,
    '',
    `- **Run ID**: \`${summary.runId}\``,
    `- **Mode**: \`${summary.mode}\``,
    `- **Target Env**: \`${summary.targetEnv}\` (\`${summary.targetDatabaseFingerprint}\` / \`${summary.targetLogicalDatabase}\`)`,
    `- **Conflict Policy**: \`${summary.conflictPolicy}\``,
    `- **Batch Size**: ${summary.batchSize}`,
    `- **Status**: ${summary.success ? 'SUCCESS' : `ABORTED (${summary.abortReason})`}`,
    '',
    '## Totals',
    '',
    `- Total Rows Read: ${summary.totals.totalRows}`,
    `- Would Insert (Dry-Run): ${summary.totals.wouldInsert}`,
    `- Inserted: ${summary.totals.inserted}`,
    `- Updated: ${summary.totals.updated}`,
    `- Already Present / Identical: ${summary.totals.existingIdentical}`,
    `- Primary Key Conflicts: ${summary.totals.primaryKeyConflicts}`,
    `- Unique Constraint Conflicts: ${summary.totals.uniqueConflicts}`,
    `- Missing Foreign Keys: ${summary.totals.missingForeignKeys}`,
    `- Invalid Rows: ${summary.totals.invalidRows}`,
    `- Skipped Rows: ${summary.totals.skipped}`,
    '',
    ...(summary.externalStorageWarnings.length > 0
      ? [
          '## External Storage Warnings',
          ...summary.externalStorageWarnings.map(w => `- ${w}`),
          '',
        ]
      : []),
    '## Per-Table Results',
    '',
    '| Model | Rows | WouldInsert | Inserted | Updated | PK Conflicts | Unique Conflicts | Missing FKs | Invalid | Skipped |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...summary.tableResults.map(
      t =>
        `| \`${t.model}\` | ${t.totalRows} | ${t.wouldInsert} | ${t.inserted} | ${t.updated} | ${t.primaryKeyConflicts} | ${t.uniqueConflicts} | ${t.missingForeignKeys} | ${t.invalidRows} | ${t.skipped} |`,
    ),
    '',
  ].join('\n');

  fs.writeFileSync(path.join(reportDir, 'summary.md'), md, 'utf8');
}
