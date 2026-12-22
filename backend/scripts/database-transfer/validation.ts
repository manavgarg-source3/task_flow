import { decodeStringCell } from './csvCodec';
import { ColumnSchema, ModelSchemaMetadata } from './schemaInspector';

const STRICT_ISO_UTC_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

export interface ValidatedCellResult {
  valid: boolean;
  value: unknown;
  isJsonNull?: boolean;
  error?: string;
}

export interface RowValidationError {
  field: string;
  code:
    | 'MISSING_REQUIRED'
    | 'INVALID_JSON'
    | 'INVALID_DATE'
    | 'INVALID_ENUM'
    | 'INVALID_NUMBER'
    | 'INVALID_BOOLEAN'
    | 'INVALID_ARRAY'
    | 'INVALID_BYTES';
  message: string;
}

export function parseAndValidateCell(
  rawCell: string | undefined,
  col: ColumnSchema,
  enumValues?: Set<string>,
): ValidatedCellResult {
  const raw = rawCell ?? '';

  // Empty CSV field always represents SQL NULL
  if (raw === '') {
    if (col.isRequired && !col.hasDefaultValue) {
      return {
        valid: false,
        value: null,
        error: `Required column "${col.modelField}" cannot be NULL`,
      };
    }
    // Primary keys or required columns must not be NULL when importing exact source rows
    if (col.isRequired) {
      return {
        valid: false,
        value: null,
        error: `Required column "${col.modelField}" cannot be NULL`,
      };
    }
    return { valid: true, value: null };
  }

  if (col.isList) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {
        valid: false,
        value: null,
        error: `Invalid array JSON on "${col.modelField}"`,
      };
    }
    if (!Array.isArray(parsed)) {
      return {
        valid: false,
        value: null,
        error: `Expected JSON array on "${col.modelField}"`,
      };
    }
    if (col.prismaType === 'Int') {
      for (const item of parsed) {
        if (typeof item !== 'number' || !Number.isInteger(item)) {
          return {
            valid: false,
            value: null,
            error: `Invalid Int[] element on "${col.modelField}"`,
          };
        }
      }
    } else if (col.prismaType === 'String') {
      for (const item of parsed) {
        if (typeof item !== 'string') {
          return {
            valid: false,
            value: null,
            error: `Invalid String[] element on "${col.modelField}"`,
          };
        }
      }
    }
    return { valid: true, value: parsed };
  }

  if (col.kind === 'enum') {
    const decoded = decodeStringCell(raw);
    if (decoded === null) {
      return {
        valid: false,
        value: null,
        error: `Invalid enum value on "${col.modelField}"`,
      };
    }
    if (enumValues && !enumValues.has(decoded)) {
      return {
        valid: false,
        value: null,
        error: `Invalid enum value "${decoded}" for ${col.prismaType}`,
      };
    }
    return { valid: true, value: decoded };
  }

  switch (col.prismaType) {
    case 'String': {
      const decoded = decodeStringCell(raw);
      return { valid: true, value: decoded };
    }

    case 'Boolean': {
      if (raw === 'true') return { valid: true, value: true };
      if (raw === 'false') return { valid: true, value: false };
      return {
        valid: false,
        value: null,
        error: `Invalid Boolean value "${raw}" on "${col.modelField}"`,
      };
    }

    case 'Int': {
      if (!/^-?\d+$/.test(raw)) {
        return {
          valid: false,
          value: null,
          error: `Invalid Int value "${raw}" on "${col.modelField}"`,
        };
      }
      const num = Number(raw);
      if (!Number.isSafeInteger(num)) {
        return {
          valid: false,
          value: null,
          error: `Int overflow on "${col.modelField}"`,
        };
      }
      return { valid: true, value: num };
    }

    case 'Float': {
      const num = Number(raw);
      if (raw.trim() === '' || !Number.isFinite(num)) {
        return {
          valid: false,
          value: null,
          error: `Invalid Float value "${raw}" on "${col.modelField}"`,
        };
      }
      return { valid: true, value: num };
    }

    case 'BigInt': {
      if (!/^-?\d+$/.test(raw)) {
        return {
          valid: false,
          value: null,
          error: `Invalid BigInt value "${raw}" on "${col.modelField}"`,
        };
      }
      return { valid: true, value: BigInt(raw) };
    }

    case 'Decimal': {
      if (!/^-?\d+(\.\d+)?$/.test(raw)) {
        return {
          valid: false,
          value: null,
          error: `Invalid Decimal value "${raw}" on "${col.modelField}"`,
        };
      }
      return { valid: true, value: raw };
    }

    case 'DateTime': {
      if (!STRICT_ISO_UTC_REGEX.test(raw)) {
        return {
          valid: false,
          value: null,
          error: `DateTime must be ISO 8601 UTC on "${col.modelField}": got "${raw}"`,
        };
      }
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) {
        return {
          valid: false,
          value: null,
          error: `Unparseable DateTime "${raw}" on "${col.modelField}"`,
        };
      }
      return { valid: true, value: d };
    }

    case 'Json': {
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null) {
          return {
            valid: true,
            value: null,
            isJsonNull: true,
          };
        }
        return { valid: true, value: parsed };
      } catch {
        return {
          valid: false,
          value: null,
          error: `Malformed JSON string on "${col.modelField}"`,
        };
      }
    }

    case 'Bytes': {
      if (!raw.startsWith('base64:')) {
        return {
          valid: false,
          value: null,
          error: `Invalid Bytes encoding on "${col.modelField}"`,
        };
      }
      const payload = raw.slice('base64:'.length);
      return { valid: true, value: Buffer.from(payload, 'base64') };
    }

    default:
      return {
        valid: false,
        value: null,
        error: `Unsupported column type "${col.prismaType}" on "${col.modelField}"`,
      };
  }
}

export function parseAndValidateRow(
  rawRow: Record<string, string>,
  meta: ModelSchemaMetadata,
  enumMap: Map<string, { dbName: string; values: Set<string> }>,
): {
  valid: boolean;
  parsed: Record<string, unknown>;
  jsonNullFields: Set<string>;
  errors: RowValidationError[];
} {
  const parsed: Record<string, unknown> = {};
  const jsonNullFields = new Set<string>();
  const errors: RowValidationError[] = [];

  for (const col of meta.columns) {
    const rawVal = rawRow[col.modelField];
    const enumInfo = col.kind === 'enum' ? enumMap.get(col.prismaType) : undefined;
    const res = parseAndValidateCell(rawVal, col, enumInfo?.values);
    if (!res.valid) {
      let code: RowValidationError['code'] = 'INVALID_NUMBER';
      if (res.error?.includes('cannot be NULL')) code = 'MISSING_REQUIRED';
      else if (col.prismaType === 'Json') code = 'INVALID_JSON';
      else if (col.prismaType === 'DateTime') code = 'INVALID_DATE';
      else if (col.kind === 'enum') code = 'INVALID_ENUM';
      else if (col.prismaType === 'Boolean') code = 'INVALID_BOOLEAN';
      else if (col.isList) code = 'INVALID_ARRAY';
      else if (col.prismaType === 'Bytes') code = 'INVALID_BYTES';

      errors.push({
        field: col.modelField,
        code,
        message: res.error ?? `Validation failed on ${col.modelField}`,
      });
      continue;
    }

    parsed[col.modelField] = res.value;
    if (res.isJsonNull) {
      jsonNullFields.add(col.modelField);
    }
  }

  return {
    valid: errors.length === 0,
    parsed,
    jsonNullFields,
    errors,
  };
}
