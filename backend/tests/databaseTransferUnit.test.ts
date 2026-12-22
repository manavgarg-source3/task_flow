import {
  assertSafeCsvFilename,
  loadTransferEnv,
  PRODUCTION_IMPORT_CONFIRMATION_PHRASE,
  redactSecretsInText,
  resolveSafePathWithin,
} from '../scripts/database-transfer/config';
import { serializeCellValue } from '../scripts/database-transfer/csvCodec';
import { resolveDependencyOrder } from '../scripts/database-transfer/dependencyResolver';
import { parseTransferCliArgs } from '../scripts/database-transfer/index';
import {
  assertNoUnsupportedTypes,
  ColumnSchema,
  inspectSchemaFromDmmf,
} from '../scripts/database-transfer/schemaInspector';
import {
  assertAllModelsClassified,
  TRANSFER_MODEL_MANIFEST,
} from '../scripts/database-transfer/transfer-manifest';
import { parseAndValidateCell } from '../scripts/database-transfer/validation';

function makeCol(
  modelField: string,
  prismaType: string,
  overrides: Partial<ColumnSchema> = {},
): ColumnSchema {
  return {
    modelField,
    dbColumn: modelField,
    prismaType,
    kind: 'scalar',
    nativeTypeName: null,
    isList: false,
    isRequired: false,
    isId: false,
    isUnique: false,
    hasDefaultValue: false,
    isUpdatedAt: false,
    ...overrides,
  };
}

describe('Database Transfer Utility — Codec, Validation, Classification & Dependency Unit Tests', () => {
  it('distinguishes SQL NULL, empty string, literal NULL, escaped prefixes, quotes, newlines, and Unicode', () => {
    const strCol = makeCol('notes', 'String');
    const samples: Array<string | null> = [
      null,
      '',
      'NULL',
      '__TASKFLOW_EMPTY__',
      '__TASKFLOW_ESC__:custom',
      'Line1\nLine2, "Quoted" & unicode नमस्ते 🚀',
    ];

    const serialized = samples.map(v => serializeCellValue(v, strCol));
    // Distinct serialized representations between SQL NULL and empty string
    expect(serialized[0]).toBe('');
    expect(serialized[1]).toBe('__TASKFLOW_EMPTY__');
    expect(serialized[2]).toBe('NULL');

    const decoded = serialized.map(raw => parseAndValidateCell(raw, strCol));
    expect(decoded.every(d => d.valid)).toBe(true);
    expect(decoded.map(d => d.value)).toEqual(samples);
  });

  it('round-trips DateTime UTC, Json objects/arrays/null, Decimal precision, BigInt, Bytes, and Int[] cleanly', () => {
    const dtCol = makeCol('createdAt', 'DateTime', { isRequired: true });
    const dtVal = new Date('2026-12-16T07:30:00.123Z');
    const dtRaw = serializeCellValue(dtVal, dtCol);
    expect(dtRaw).toBe('2026-12-16T07:30:00.123Z');
    const dtParsed = parseAndValidateCell(dtRaw, dtCol);
    expect(dtParsed.valid).toBe(true);
    expect((dtParsed.value as Date).toISOString()).toBe('2026-12-16T07:30:00.123Z');
    expect(parseAndValidateCell('16-12-2026 10:00', dtCol).valid).toBe(false);

    const jsonCol = makeCol('metadata', 'Json');
    const obj = { nested: { arr: [1, null, 'नमस्ते'], flag: true } };
    const objRaw = serializeCellValue(obj, jsonCol);
    const objParsed = parseAndValidateCell(objRaw, jsonCol);
    expect(objParsed.valid).toBe(true);
    expect(objParsed.value).toEqual(obj);
    expect(objParsed.isJsonNull).toBeFalsy();

    // JSON literal null vs SQL NULL
    const jsonNullParsed = parseAndValidateCell('null', jsonCol);
    expect(jsonNullParsed.valid).toBe(true);
    expect(jsonNullParsed.isJsonNull).toBe(true);
    const sqlNullParsed = parseAndValidateCell('', jsonCol);
    expect(sqlNullParsed.valid).toBe(true);
    expect(sqlNullParsed.isJsonNull).toBeFalsy();
    expect(parseAndValidateCell('{bad-json', jsonCol).valid).toBe(false);

    const decCol = makeCol('amount', 'Decimal', { isRequired: true });
    const highPrecisionDec = '123456789012345678901234567890.000000123456789';
    expect(serializeCellValue({ toString: () => highPrecisionDec }, decCol)).toBe(
      highPrecisionDec,
    );
    expect(parseAndValidateCell(highPrecisionDec, decCol).value).toBe(
      highPrecisionDec,
    );

    const bigCol = makeCol('seq', 'BigInt', { isRequired: true });
    const big = BigInt('900719925474099312345');
    const bigRaw = serializeCellValue(big, bigCol);
    expect(bigRaw).toBe('900719925474099312345');
    expect(parseAndValidateCell(bigRaw, bigCol).value).toBe(big);

    const bytesCol = makeCol('payload', 'Bytes');
    const buf = Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x00]);
    const bytesRaw = serializeCellValue(buf, bytesCol);
    const bytesParsed = parseAndValidateCell(bytesRaw, bytesCol);
    expect(Buffer.isBuffer(bytesParsed.value)).toBe(true);
    expect(Buffer.compare(bytesParsed.value as Buffer, buf)).toBe(0);

    const listCol = makeCol('weekdays', 'Int', { isList: true, isRequired: true });
    const listRaw = serializeCellValue([1, 3, 5], listCol);
    expect(listRaw).toBe('[1,3,5]');
    expect(parseAndValidateCell(listRaw, listCol).value).toEqual([1, 3, 5]);
    expect(parseAndValidateCell('["not-int"]', listCol).valid).toBe(false);
  });

  it('classifies every model in Prisma DMMF, rejects unclassified or unsupported models, and resolves dependencies + cycles', () => {
    const schema = inspectSchemaFromDmmf();
    const audit = assertAllModelsClassified(
      schema.models.map(m => m.modelName),
      TRANSFER_MODEL_MANIFEST,
    );

    expect(audit.unclassifiedModels).toEqual([]);
    expect(audit.includedModels.length).toBeGreaterThanOrEqual(34);
    expect(audit.excludedModels.map(e => e.model)).toEqual(
      expect.arrayContaining([
        'RefreshToken',
        'DeviceToken',
        'PasswordResetToken',
        'EmployeeInvitationToken',
        'EmployeePresenceSession',
        'EmployeeAvailability',
        'ChatPresence',
        'NotificationOutbox',
        'MeetingReminder',
      ]),
    );
    expect(audit.manualReviewModels.map(m => m.model)).toEqual(['BuzzerCall']);

    expect(() =>
      assertAllModelsClassified(
        [...schema.models.map(m => m.modelName), 'UnclassifiedNewModel'],
        TRANSFER_MODEL_MANIFEST,
      ),
    ).toThrow(/Unclassified Prisma models/);

    expect(() =>
      assertNoUnsupportedTypes(
        [
          {
            modelName: 'GeoModel',
            tableName: 'GeoModel',
            primaryKeyFields: ['id'],
            uniqueKeySets: [],
            columns: [makeCol('geo', 'Unsupported("geography")', { kind: 'unsupported' })],
            foreignKeys: [],
          },
        ],
        new Set(['GeoModel']),
      ),
    ).toThrow(/unsupported Prisma type/i);

    const plan = resolveDependencyOrder(
      schema.models,
      audit.includedModels,
      TRANSFER_MODEL_MANIFEST,
    );
    // Parent tables precede child tables
    expect(plan.importOrder.indexOf('User')).toBeLessThan(
      plan.importOrder.indexOf('Task'),
    );
    expect(plan.importOrder.indexOf('Task')).toBeLessThan(
      plan.importOrder.indexOf('TaskAssignment'),
    );
    expect(plan.importOrder.indexOf('VoiceNote')).toBeLessThan(
      plan.importOrder.indexOf('VoiceNoteTaskLink'),
    );
    expect(plan.deferredRelations.map(r => r.model)).toEqual(
      expect.arrayContaining(['User', 'Message']),
    );

    // Non-nullable cycle fails explicitly
    const nonNullableCycleModels = [
      {
        modelName: 'CycleA',
        tableName: 'CycleA',
        primaryKeyFields: ['id'],
        uniqueKeySets: [],
        columns: [
          makeCol('id', 'String', { isId: true, isRequired: true }),
          makeCol('bId', 'String', { isRequired: true }),
        ],
        foreignKeys: [
          {
            relationName: 'A_to_B',
            fromFields: ['bId'],
            targetModel: 'CycleB',
            targetTable: 'CycleB',
            toFields: ['id'],
            isRequired: true,
            isSelfReference: false,
            onDelete: null,
          },
        ],
      },
      {
        modelName: 'CycleB',
        tableName: 'CycleB',
        primaryKeyFields: ['id'],
        uniqueKeySets: [],
        columns: [
          makeCol('id', 'String', { isId: true, isRequired: true }),
          makeCol('aId', 'String', { isRequired: true }),
        ],
        foreignKeys: [
          {
            relationName: 'B_to_A',
            fromFields: ['aId'],
            targetModel: 'CycleA',
            targetTable: 'CycleA',
            toFields: ['id'],
            isRequired: true,
            isSelfReference: false,
            onDelete: null,
          },
        ],
      },
    ];
    expect(() =>
      resolveDependencyOrder(nonNullableCycleModels, ['CycleA', 'CycleB'], {
        CycleA: { classification: 'INCLUDED', reason: 'test' },
        CycleB: { classification: 'INCLUDED', reason: 'test' },
      }),
    ).toThrow(/Unsupported non-nullable circular dependency/);
  });

  it('enforces CLI argument validation, path-traversal protection, env defaults, and secret redaction', () => {
    expect(() => parseTransferCliArgs(['import', '--unknown-flag'])).toThrow(
      /Unknown CLI flag/,
    );
    expect(() =>
      assertSafeCsvFilename('../escape.csv'),
    ).toThrow(/Unsafe CSV filename/);
    expect(() =>
      resolveSafePathWithin('/tmp/export-1', '../../etc/passwd'),
    ).toThrow(/Path traversal rejected/);

    const env = loadTransferEnv({
      TASKFLOW_DATABASE_ENV: 'production',
      TASKFLOW_TRANSFER_BATCH_SIZE: '250',
    });
    expect(env.databaseEnv).toBe('production');
    expect(env.batchSize).toBe(250);
    expect(PRODUCTION_IMPORT_CONFIRMATION_PHRASE).toBe(
      'I HAVE REVIEWED THE PRODUCTION IMPORT',
    );

    const leaked =
      'Failed connecting to postgresql://admin:supersecret@prod-db.internal:5432/taskflow?sslmode=require';
    expect(redactSecretsInText(leaked)).toBe(
      'Failed connecting to [REDACTED_POSTGRES_URL]',
    );
  });
});
