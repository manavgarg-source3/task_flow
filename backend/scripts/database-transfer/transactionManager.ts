import { Prisma } from '@prisma/client';
import { ColumnSchema, ModelSchemaMetadata } from './schemaInspector';

export interface DeferredFkUpdateRecord {
  model: string;
  table: string;
  pkFields: string[];
  pkValues: Record<string, unknown>;
  fkFields: string[];
  fkValues: Record<string, unknown>;
}

function quotePgIdent(identifier: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

function pgCastForColumn(
  col: ColumnSchema,
  enumMap: Map<string, { dbName: string; values: Set<string> }>,
): string {
  if (col.isList) {
    if (col.prismaType === 'Int') return '::integer[]';
    if (col.prismaType === 'String') return '::text[]';
    return '::text[]';
  }
  if (col.kind === 'enum') {
    const dbName = enumMap.get(col.prismaType)?.dbName ?? col.prismaType;
    return `::${quotePgIdent(dbName)}`;
  }
  if (col.nativeTypeName === 'Uuid') {
    return '::uuid';
  }
  switch (col.prismaType) {
    case 'String':
      return '::text';
    case 'Boolean':
      return '::boolean';
    case 'Int':
      return col.nativeTypeName === 'SmallInt' ? '::smallint' : '::integer';
    case 'Float':
      return '::double precision';
    case 'BigInt':
      return '::bigint';
    case 'Decimal':
      return '::numeric';
    case 'DateTime':
      return '::timestamptz';
    case 'Json':
      return '::jsonb';
    case 'Bytes':
      return '::bytea';
    default:
      return '';
  }
}

function toPgBoundParam(
  value: unknown,
  col: ColumnSchema,
  isJsonNull: boolean,
): unknown {
  if (col.prismaType === 'Json') {
    if (isJsonNull) return 'null';
    if (value === null || value === undefined) return null;
    return JSON.stringify(value);
  }
  if (value === null || value === undefined) {
    return null;
  }
  if (col.prismaType === 'Decimal') {
    return String(value);
  }
  return value;
}

export async function insertBatchRowsInTx(
  tx: Prisma.TransactionClient,
  meta: ModelSchemaMetadata,
  rows: Array<{ parsed: Record<string, unknown>; jsonNullFields: Set<string> }>,
  enumMap: Map<string, { dbName: string; values: Set<string> }>,
): Promise<number> {
  if (rows.length === 0) return 0;

  const colSql = meta.columns
    .map(c => quotePgIdent(c.dbColumn))
    .join(', ');

  // Keep parameter count well within PostgreSQL 65535 limit by chunking statements cleanly
  const maxRowsPerStmt = Math.max(
    1,
    Math.floor(30000 / Math.max(1, meta.columns.length)),
  );

  let insertedTotal = 0;

  for (let i = 0; i < rows.length; i += maxRowsPerStmt) {
    const slice = rows.slice(i, i + maxRowsPerStmt);
    const params: unknown[] = [];
    const valueTuples: string[] = [];

    for (const row of slice) {
      const placeholders: string[] = [];
      for (const col of meta.columns) {
        const val = row.parsed[col.modelField];
        const isJsonNull = row.jsonNullFields.has(col.modelField);
        params.push(toPgBoundParam(val, col, isJsonNull));
        const idx = params.length;
        placeholders.push(`$${idx}${pgCastForColumn(col, enumMap)}`);
      }
      valueTuples.push(`(${placeholders.join(', ')})`);
    }

    const sql = `INSERT INTO ${quotePgIdent(
      meta.tableName,
    )} (${colSql}) VALUES ${valueTuples.join(', ')}`;
    const count = await tx.$executeRawUnsafe(sql, ...params);
    insertedTotal += Number(count);
  }

  return insertedTotal;
}

export async function updateAllowlistedRowInTx(
  tx: Prisma.TransactionClient,
  meta: ModelSchemaMetadata,
  row: { parsed: Record<string, unknown>; jsonNullFields: Set<string> },
  allowedFields: string[],
  enumMap: Map<string, { dbName: string; values: Set<string> }>,
): Promise<number> {
  const colsToUpdate = allowedFields
    .map(f => meta.columns.find(c => c.modelField === f))
    .filter((c): c is ColumnSchema => Boolean(c));

  if (colsToUpdate.length === 0) return 0;

  const params: unknown[] = [];
  const setClauses: string[] = [];

  for (const col of colsToUpdate) {
    const val = row.parsed[col.modelField];
    const isJsonNull = row.jsonNullFields.has(col.modelField);
    params.push(toPgBoundParam(val, col, isJsonNull));
    const idx = params.length;
    setClauses.push(
      `${quotePgIdent(col.dbColumn)} = $${idx}${pgCastForColumn(col, enumMap)}`,
    );
  }

  const whereClauses: string[] = [];
  for (const pkField of meta.primaryKeyFields) {
    const col = meta.columns.find(c => c.modelField === pkField)!;
    params.push(toPgBoundParam(row.parsed[pkField], col, false));
    const idx = params.length;
    whereClauses.push(
      `${quotePgIdent(col.dbColumn)} = $${idx}${pgCastForColumn(col, enumMap)}`,
    );
  }

  const sql = `UPDATE ${quotePgIdent(meta.tableName)} SET ${setClauses.join(
    ', ',
  )} WHERE ${whereClauses.join(' AND ')}`;
  const count = await tx.$executeRawUnsafe(sql, ...params);
  return Number(count);
}

export async function applyDeferredFkUpdatesInTx(
  tx: Prisma.TransactionClient,
  meta: ModelSchemaMetadata,
  updates: DeferredFkUpdateRecord[],
  enumMap: Map<string, { dbName: string; values: Set<string> }>,
): Promise<number> {
  let applied = 0;

  for (const upd of updates) {
    const params: unknown[] = [];
    const setClauses: string[] = [];

    for (const fkField of upd.fkFields) {
      const col = meta.columns.find(c => c.modelField === fkField)!;
      params.push(toPgBoundParam(upd.fkValues[fkField], col, false));
      const idx = params.length;
      setClauses.push(
        `${quotePgIdent(col.dbColumn)} = $${idx}${pgCastForColumn(col, enumMap)}`,
      );
    }

    const whereClauses: string[] = [];
    for (const pkField of upd.pkFields) {
      const col = meta.columns.find(c => c.modelField === pkField)!;
      params.push(toPgBoundParam(upd.pkValues[pkField], col, false));
      const idx = params.length;
      whereClauses.push(
        `${quotePgIdent(col.dbColumn)} = $${idx}${pgCastForColumn(col, enumMap)}`,
      );
    }

    const sql = `UPDATE ${quotePgIdent(meta.tableName)} SET ${setClauses.join(
      ', ',
    )} WHERE ${whereClauses.join(' AND ')}`;
    const updatedCount = await tx.$executeRawUnsafe(sql, ...params);
    if (Number(updatedCount) !== 1) {
      throw new Error(
        `Failed Phase B deferred FK restoration for ${meta.modelName} (${upd.pkFields
          .map(f => `${f}=${String(upd.pkValues[f])}`)
          .join(',')})`,
      );
    }
    applied += 1;
  }

  return applied;
}
