import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import {
  ConflictPolicy,
  PRODUCTION_IMPORT_CONFIRMATION_PHRASE,
  redactSecretsInText,
  resolveSafePathWithin,
} from './config';
import { computeFileSha256 } from './csvReader';
import { resolveDependencyOrder } from './dependencyResolver';
import { exportDatabaseToCsv } from './export';
import { runDatabaseImport } from './import';
import {
  buildDependencyOrderDocuments,
  buildTransferManifestDocuments,
  ExportManifest,
} from './reportGenerator';
import { assertNoUnsupportedTypes, inspectSchemaFromDmmf } from './schemaInspector';
import { StorageManifestReport } from './storageManifest';
import {
  assertAllModelsClassified,
  TRANSFER_MODEL_MANIFEST,
} from './transfer-manifest';

const HELP_TEXT = `
TaskFlow Database Transfer CLI

Commands:
  audit     Inspect Prisma schema, classify all models, verify dependency order
  export    Export INCLUDED tables to separate CSVs using a consistent snapshot
  inspect   Verify an export directory (manifest, checksums, storage manifest)
  import    Validate or import CSV bundle into target PostgreSQL (DRY-RUN by default)

Options:
  --help                              Show this help message
  --output <dir>                      Output directory for audit or export
  --input <dir>                       Export directory for inspect or import
  --dry-run                           Validate without writing to target database (default)
  --apply                             Execute database writes (disabled unless explicit)
  --conflict-policy <skip|fail|update> Conflict strategy (default: skip)
  --batch-size <n>                    Batch size 1..10000 (default: 500 or env)
  --allow-same-db-dry-run             Permit dry-run when export and import URLs match
  --target-production                 Required flag when TASKFLOW_DATABASE_ENV=production
  --confirm-target-db <name>          Exact target database name confirmation
  --acknowledge-backup                Confirm verified backup exists before production write
  --confirm-production-import <text>  Must equal "${PRODUCTION_IMPORT_CONFIRMATION_PHRASE}"
`;

const KNOWN_VALUE_FLAGS = new Set([
  '--output',
  '--input',
  '--conflict-policy',
  '--batch-size',
  '--confirm-target-db',
  '--confirm-production-import',
]);

const KNOWN_BOOLEAN_FLAGS = new Set([
  '--help',
  '-h',
  '--dry-run',
  '--apply',
  '--target-production',
  '--acknowledge-backup',
  '--allow-same-db-dry-run',
]);

interface ParsedCliArgs {
  command: string | null;
  flags: Map<string, string | boolean>;
}

export function parseTransferCliArgs(argv: string[]): ParsedCliArgs {
  let command: string | null = null;
  const flags = new Map<string, string | boolean>();

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') continue;

    if (!token.startsWith('-')) {
      if (!command) {
        command = token;
        continue;
      }
      throw new Error(`Unexpected positional argument: ${token}`);
    }

    if (KNOWN_BOOLEAN_FLAGS.has(token)) {
      flags.set(token, true);
      continue;
    }

    if (KNOWN_VALUE_FLAGS.has(token)) {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error(`Missing value for flag ${token}`);
      }
      flags.set(token, next);
      i += 1;
      continue;
    }

    throw new Error(`Unknown CLI flag: ${token}`);
  }

  return { command, flags };
}

async function runAuditCommand(outputDirArg?: string): Promise<void> {
  const schema = inspectSchemaFromDmmf();
  const audit = assertAllModelsClassified(
    schema.models.map(m => m.modelName),
    TRANSFER_MODEL_MANIFEST,
  );
  assertNoUnsupportedTypes(schema.models, new Set(audit.includedModels));
  const depPlan = resolveDependencyOrder(
    schema.models,
    audit.includedModels,
    TRANSFER_MODEL_MANIFEST,
  );

  if (outputDirArg) {
    const outDir = path.resolve(outputDirArg);
    fs.mkdirSync(outDir, { recursive: true });
    const manifestDocs = buildTransferManifestDocuments(audit, schema.models);
    const depDocs = buildDependencyOrderDocuments(depPlan);
    fs.writeFileSync(
      path.join(outDir, 'database-transfer-manifest.json'),
      JSON.stringify(manifestDocs.json, null, 2),
      'utf8',
    );
    fs.writeFileSync(
      path.join(outDir, 'database-transfer-manifest.md'),
      manifestDocs.markdown,
      'utf8',
    );
    fs.writeFileSync(
      path.join(outDir, 'dependency-order.json'),
      JSON.stringify(depDocs.json, null, 2),
      'utf8',
    );
    fs.writeFileSync(
      path.join(outDir, 'dependency-order.md'),
      depDocs.markdown,
      'utf8',
    );
  }

  console.log(
    JSON.stringify(
      {
        status: 'OK',
        totalModels: schema.models.length,
        includedModels: audit.includedModels.length,
        excludedModels: audit.excludedModels.length,
        manualReviewModels: audit.manualReviewModels.map(m => m.model),
        unclassifiedModels: audit.unclassifiedModels,
        circularGroups: depPlan.circularGroups,
        deferredRelations: depPlan.deferredRelations.map(
          r => `${r.model}(${r.fromFields.join(',')})->${r.targetModel}`,
        ),
        importOrderCount: depPlan.importOrder.length,
      },
      null,
      2,
    ),
  );
}

async function runInspectCommand(inputDirArg: string): Promise<void> {
  const inputDir = path.resolve(inputDirArg);
  const manifestPath = resolveSafePathWithin(inputDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`manifest.json not found in ${inputDir}`);
  }
  const manifest = JSON.parse(
    fs.readFileSync(manifestPath, 'utf8'),
  ) as ExportManifest;

  let checksumMatches = 0;
  for (const t of manifest.tables) {
    const csvPath = resolveSafePathWithin(inputDir, t.csvFile);
    if (!fs.existsSync(csvPath)) {
      throw new Error(`Missing CSV file: ${t.csvFile}`);
    }
    const sha = await computeFileSha256(csvPath);
    if (sha !== t.sha256) {
      throw new Error(`Checksum mismatch on ${t.csvFile}`);
    }
    checksumMatches += 1;
  }

  let storageSummary: Record<string, unknown> | null = null;
  const storagePath = resolveSafePathWithin(inputDir, 'storage-manifest.json');
  if (fs.existsSync(storagePath)) {
    const sm = JSON.parse(
      fs.readFileSync(storagePath, 'utf8'),
    ) as StorageManifestReport;
    storageSummary = {
      storageProvider: sm.storageProvider,
      totalReferences: sm.totalReferences,
      verifiedExistingCount: sm.verifiedExistingCount,
      missingOnDiskCount: sm.missingOnDiskCount,
      manualTransferRequired: sm.manualTransferRequired,
    };
  }

  console.log(
    JSON.stringify(
      {
        status: 'VERIFIED',
        manifestVersion: manifest.manifestVersion,
        exportedAt: manifest.exportedAt,
        sourceDatabaseFingerprint: manifest.sourceDatabaseFingerprint,
        sourceLogicalDatabase: manifest.sourceLogicalDatabase,
        tablesVerified: checksumMatches,
        totalRows: manifest.tables.reduce((acc, t) => acc + t.rowCount, 0),
        storageSummary,
      },
      null,
      2,
    ),
  );
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  dotenv.config({ quiet: true } as dotenv.DotenvConfigOptions);

  const { command, flags } = parseTransferCliArgs(argv);

  if (flags.get('--help') || flags.get('-h') || !command) {
    console.log(HELP_TEXT.trim());
    return;
  }

  const batchRaw = flags.get('--batch-size');
  const batchSize =
    typeof batchRaw === 'string' ? Number(batchRaw) : undefined;
  if (batchSize !== undefined && (!Number.isInteger(batchSize) || batchSize < 1)) {
    throw new Error('--batch-size must be a positive integer');
  }

  switch (command) {
    case 'audit': {
      const outputDir = flags.get('--output');
      await runAuditCommand(typeof outputDir === 'string' ? outputDir : undefined);
      return;
    }

    case 'export': {
      const dateStr = new Date().toISOString().slice(0, 10);
      const outputArg = flags.get('--output');
      const outputDir =
        typeof outputArg === 'string'
          ? outputArg
          : path.resolve(process.cwd(), 'database-transfers', `export-${dateStr}`);
      const res = await exportDatabaseToCsv({
        outputDir,
        batchSize,
      });
      console.log(
        JSON.stringify(
          {
            status: 'EXPORT_COMPLETE',
            outputDir: res.outputDir,
            includedTables: res.manifest.tables.length,
            totalRows: res.totalRows,
            sourceDatabaseFingerprint: res.manifest.sourceDatabaseFingerprint,
            sourceLogicalDatabase: res.manifest.sourceLogicalDatabase,
          },
          null,
          2,
        ),
      );
      return;
    }

    case 'inspect': {
      const inputArg = flags.get('--input');
      if (typeof inputArg !== 'string') {
        throw new Error('inspect requires --input <export-dir>');
      }
      await runInspectCommand(inputArg);
      return;
    }

    case 'import': {
      const inputArg = flags.get('--input');
      if (typeof inputArg !== 'string') {
        throw new Error('import requires --input <export-dir>');
      }
      const policyRaw = flags.get('--conflict-policy');
      const policy = (
        typeof policyRaw === 'string' ? policyRaw : 'skip'
      ) as ConflictPolicy;
      if (policy !== 'skip' && policy !== 'fail' && policy !== 'update') {
        throw new Error('--conflict-policy must be one of: skip, fail, update');
      }

      const res = await runDatabaseImport({
        inputDir: inputArg,
        apply: Boolean(flags.get('--apply')),
        dryRun: Boolean(flags.get('--dry-run')),
        conflictPolicy: policy,
        batchSize,
        targetProduction: Boolean(flags.get('--target-production')),
        confirmTargetDb:
          typeof flags.get('--confirm-target-db') === 'string'
            ? (flags.get('--confirm-target-db') as string)
            : undefined,
        acknowledgeBackup: Boolean(flags.get('--acknowledge-backup')),
        confirmProductionPhrase:
          typeof flags.get('--confirm-production-import') === 'string'
            ? (flags.get('--confirm-production-import') as string)
            : undefined,
        allowSameDatabaseDryRun: Boolean(flags.get('--allow-same-db-dry-run')),
      });

      console.log(
        JSON.stringify(
          {
            status: res.summary.success ? 'COMPLETE' : 'ABORTED',
            mode: res.summary.mode,
            reportDir: res.reportDir,
            totals: res.summary.totals,
            externalStorageWarnings: res.summary.externalStorageWarnings,
          },
          null,
          2,
        ),
      );
      return;
    }

    default:
      throw new Error(`Unknown command "${command}". Run with --help for usage.`);
  }
}

if (require.main === module) {
  main().catch(err => {
    const safeMsg = redactSecretsInText(
      err instanceof Error ? err.message : String(err),
    );
    console.error(`ERROR: ${safeMsg}`);
    process.exit(1);
  });
}
