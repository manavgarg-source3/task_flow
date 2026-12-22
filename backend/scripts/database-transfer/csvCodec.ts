import { ColumnSchema } from './schemaInspector';

export const EMPTY_STRING_SENTINEL = '__TASKFLOW_EMPTY__';
export const ESCAPED_STRING_PREFIX = '__TASKFLOW_ESC__:';

export interface DecodedJsonValue {
  kind: 'sql_null' | 'json_null' | 'json_value';
  jsonText: string | null;
  parsed: unknown;
}

export function encodeStringCell(val: string | null | undefined): string {
  if (val === null || val === undefined) {
    return '';
  }
  if (val === '') {
    return EMPTY_STRING_SENTINEL;
  }
  if (
    val.startsWith(EMPTY_STRING_SENTINEL) ||
    val.startsWith(ESCAPED_STRING_PREFIX)
  ) {
    return `${ESCAPED_STRING_PREFIX}${val}`;
  }
  return val;
}

export function decodeStringCell(raw: string): string | null {
  if (raw === '') {
    return null;
  }
  if (raw === EMPTY_STRING_SENTINEL) {
    return '';
  }
  if (raw.startsWith(ESCAPED_STRING_PREFIX)) {
    return raw.slice(ESCAPED_STRING_PREFIX.length);
  }
  return raw;
}

export function serializeCellValue(val: unknown, col: ColumnSchema): string {
  if (val === null || val === undefined) {
    return '';
  }

  // Handle Prisma.JsonNull marker object if passed directly
  if (
    col.prismaType === 'Json' &&
    typeof val === 'object' &&
    val !== null &&
    Symbol.toStringTag in Object(val) &&
    String(val) === '[object JsonNull]'
  ) {
    return 'null';
  }

  if (col.isList) {
    if (!Array.isArray(val)) {
      throw new Error(
        `Expected array value for list column ${col.modelField} (${col.prismaType}[])`,
      );
    }
    return JSON.stringify(val);
  }

  if (col.kind === 'enum') {
    return encodeStringCell(String(val));
  }

  switch (col.prismaType) {
    case 'String':
      return encodeStringCell(String(val));

    case 'Boolean':
      if (typeof val === 'boolean') return val ? 'true' : 'false';
      if (val === 'true' || val === 'false') return val;
      throw new Error(`Invalid Boolean value on ${col.modelField}`);

    case 'Int': {
      const n = typeof val === 'number' ? val : Number(val);
      if (!Number.isInteger(n)) {
        throw new Error(`Invalid Int value "${String(val)}" on ${col.modelField}`);
      }
      return String(n);
    }

    case 'Float': {
      const n = typeof val === 'number' ? val : Number(val);
      if (!Number.isFinite(n)) {
        throw new Error(`Invalid Float value "${String(val)}" on ${col.modelField}`);
      }
      return String(n);
    }

    case 'BigInt': {
      if (typeof val === 'bigint') return val.toString();
      const s = String(val).trim();
      if (!/^-?\d+$/.test(s)) {
        throw new Error(`Invalid BigInt value "${s}" on ${col.modelField}`);
      }
      return s;
    }

    case 'Decimal': {
      const s =
        typeof val === 'object' && val !== null && 'toString' in val
          ? (val as { toString(): string }).toString()
          : String(val);
      if (!/^-?\d+(\.\d+)?$/.test(s)) {
        throw new Error(`Invalid Decimal value "${s}" on ${col.modelField}`);
      }
      return s;
    }

    case 'DateTime': {
      const d = val instanceof Date ? val : new Date(String(val));
      if (Number.isNaN(d.getTime())) {
        throw new Error(
          `Invalid DateTime value "${String(val)}" on ${col.modelField}`,
        );
      }
      return d.toISOString();
    }

    case 'Json': {
      const jsonStr = JSON.stringify(val);
      if (jsonStr === undefined) {
        throw new Error(`Non-serializable Json value on ${col.modelField}`);
      }
      return jsonStr;
    }

    case 'Bytes': {
      const buf = Buffer.isBuffer(val)
        ? val
        : val instanceof Uint8Array
          ? Buffer.from(val)
          : null;
      if (!buf) {
        throw new Error(`Expected Buffer/Uint8Array for Bytes column ${col.modelField}`);
      }
      return `base64:${buf.toString('base64')}`;
    }

    default:
      throw new Error(
        `Unsupported scalar type "${col.prismaType}" on ${col.modelField}`,
      );
  }
}

export function serializeRowRecord(
  row: Record<string, unknown>,
  columns: ColumnSchema[],
  nullifyFields: Set<string> = new Set(),
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const col of columns) {
    if (nullifyFields.has(col.modelField) || nullifyFields.has(col.dbColumn)) {
      out[col.modelField] = '';
      continue;
    }
    const rawVal =
      col.modelField in row ? row[col.modelField] : row[col.dbColumn];
    out[col.modelField] = serializeCellValue(rawVal, col);
  }
  return out;
}
