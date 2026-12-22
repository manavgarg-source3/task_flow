import { PrismaClient } from '@prisma/client';
import { ConflictPolicy } from './config';
import { ModelSchemaMetadata } from './schemaInspector';
import { TRANSFER_MODEL_MANIFEST } from './transfer-manifest';

export function buildCompositeKey(
  record: Record<string, unknown>,
  fields: string[],
): string | null {
  const parts: string[] = [];
  for (const field of fields) {
    const val = record[field];
    if (val === null || val === undefined) {
      return null; // SQL NULLs in unique constraints are distinct in PostgreSQL
    }
    if (val instanceof Date) {
      parts.push(val.toISOString());
    } else if (typeof val === 'bigint') {
      parts.push(val.toString());
    } else {
      parts.push(String(val));
    }
  }
  return parts.join('\u0000');
}

export function formatPkSummary(
  record: Record<string, unknown>,
  pkFields: string[],
): string {
  return pkFields
    .map(pk => `${pk}=${String(record[pk] ?? 'NULL')}`)
    .join(',');
}

export interface TargetIndexSnapshot {
  existingPks: Set<string>;
  // Maps uniqueSetKey ("f1,f2") -> Map<tupleKey, ownerPkKey>
  existingUniques: Map<string, Map<string, string>>;
}

function quotePgIdent(identifier: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

export async function loadTargetKeySnapshot(
  prisma: PrismaClient,
  meta: ModelSchemaMetadata,
): Promise<TargetIndexSnapshot> {
  const colsToSelect = new Set<string>(meta.primaryKeyFields);
  for (const uSet of meta.uniqueKeySets) {
    for (const f of uSet) colsToSelect.add(f);
  }

  const colList = [...colsToSelect].map(modelField => {
    const col = meta.columns.find(c => c.modelField === modelField);
    if (!col) {
      throw new Error(`Column ${modelField} missing from ${meta.modelName}`);
    }
    return `${quotePgIdent(col.dbColumn)} AS ${quotePgIdent(col.modelField)}`;
  });

  const sql = `SELECT ${colList.join(', ')} FROM ${quotePgIdent(meta.tableName)}`;
  const rows = (await prisma.$queryRawUnsafe(sql)) as Array<Record<string, unknown>>;

  const existingPks = new Set<string>();
  const existingUniques = new Map<string, Map<string, string>>();
  for (const uSet of meta.uniqueKeySets) {
    existingUniques.set(uSet.join(','), new Map());
  }

  for (const row of rows) {
    const pkKey = buildCompositeKey(row, meta.primaryKeyFields);
    if (pkKey !== null) {
      existingPks.add(pkKey);
    }
    for (const uSet of meta.uniqueKeySets) {
      const uName = uSet.join(',');
      const uKey = buildCompositeKey(row, uSet);
      if (uKey !== null && pkKey !== null) {
        existingUniques.get(uName)!.set(uKey, pkKey);
      }
    }
  }

  return { existingPks, existingUniques };
}

export type RowConflictDecision =
  | { action: 'INSERT'; pkKey: string }
  | { action: 'UPDATE'; pkKey: string; allowedFields: string[] }
  | {
      action: 'SKIP_PK_EXISTS';
      pkKey: string;
      identicalUniqueState: boolean;
      detail: string;
    }
  | {
      action: 'SKIP_UNIQUE_CONFLICT';
      pkKey: string;
      constraintFields: string;
      detail: string;
    }
  | {
      action: 'SKIP_DUPLICATE_CSV';
      pkKey: string;
      detail: string;
    };

export function evaluateRowConflict(
  parsed: Record<string, unknown>,
  meta: ModelSchemaMetadata,
  targetSnapshot: TargetIndexSnapshot,
  csvSeenPks: Set<string>,
  csvSeenUniques: Map<string, Set<string>>,
  policy: ConflictPolicy,
): RowConflictDecision {
  const pkKey = buildCompositeKey(parsed, meta.primaryKeyFields);
  if (pkKey === null) {
    throw new Error(`Missing primary key value on ${meta.modelName}`);
  }

  if (csvSeenPks.has(pkKey)) {
    return {
      action: 'SKIP_DUPLICATE_CSV',
      pkKey,
      detail: `Duplicate primary key in CSV (${formatPkSummary(parsed, meta.primaryKeyFields)})`,
    };
  }
  csvSeenPks.add(pkKey);

  // Check in-CSV unique duplicates
  for (const uSet of meta.uniqueKeySets) {
    const uName = uSet.join(',');
    const uKey = buildCompositeKey(parsed, uSet);
    if (uKey !== null) {
      const seenSet = csvSeenUniques.get(uName) ?? new Set<string>();
      if (seenSet.has(uKey)) {
        return {
          action: 'SKIP_DUPLICATE_CSV',
          pkKey,
          detail: `Duplicate unique tuple (${uName}) inside CSV`,
        };
      }
      seenSet.add(uKey);
      csvSeenUniques.set(uName, seenSet);
    }
  }

  const pkExistsInTarget = targetSnapshot.existingPks.has(pkKey);

  // Check secondary unique constraint collisions against target rows owned by a different PK
  for (const uSet of meta.uniqueKeySets) {
    const uName = uSet.join(',');
    const uKey = buildCompositeKey(parsed, uSet);
    if (uKey !== null) {
      const ownerPk = targetSnapshot.existingUniques.get(uName)?.get(uKey);
      if (ownerPk !== undefined && ownerPk !== pkKey) {
        return {
          action: 'SKIP_UNIQUE_CONFLICT',
          pkKey,
          constraintFields: uName,
          detail: `Unique constraint (${uName}) conflicts with another target row (${ownerPk})`,
        };
      }
    }
  }

  if (pkExistsInTarget) {
    if (policy === 'update') {
      const allowlist =
        TRANSFER_MODEL_MANIFEST[meta.modelName]?.mutableUpdateAllowlist ?? [];
      if (allowlist.length > 0) {
        return {
          action: 'UPDATE',
          pkKey,
          allowedFields: allowlist,
        };
      }
    }
    return {
      action: 'SKIP_PK_EXISTS',
      pkKey,
      identicalUniqueState: true,
      detail: `Primary key already exists in target (${formatPkSummary(
        parsed,
        meta.primaryKeyFields,
      )})`,
    };
  }

  return { action: 'INSERT', pkKey };
}
