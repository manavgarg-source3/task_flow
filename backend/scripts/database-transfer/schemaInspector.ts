import { Prisma } from '@prisma/client';

export interface DmmfFieldLike {
  name: string;
  dbName?: string | null;
  kind: string;
  isList: boolean;
  isRequired: boolean;
  isUnique: boolean;
  isId: boolean;
  isReadOnly?: boolean;
  hasDefaultValue: boolean;
  isUpdatedAt?: boolean;
  type: string;
  nativeType?: [string, string[]] | null;
  relationName?: string | null;
  relationFromFields?: readonly string[] | null;
  relationToFields?: readonly string[] | null;
  relationOnDelete?: string | null;
}

export interface DmmfModelLike {
  name: string;
  dbName?: string | null;
  fields: readonly DmmfFieldLike[];
  primaryKey?: { fields: readonly string[] } | null;
  uniqueFields: readonly (readonly string[])[];
}

export interface DmmfEnumLike {
  name: string;
  dbName?: string | null;
  values: readonly { name: string; dbName?: string | null }[];
}

export interface ColumnSchema {
  modelField: string;
  dbColumn: string;
  prismaType: string;
  kind: 'scalar' | 'enum' | 'unsupported';
  nativeTypeName: string | null;
  isList: boolean;
  isRequired: boolean;
  isId: boolean;
  isUnique: boolean;
  hasDefaultValue: boolean;
  isUpdatedAt: boolean;
}

export interface ForeignKeySchema {
  relationName: string;
  fromFields: string[];
  targetModel: string;
  targetTable: string;
  toFields: string[];
  isRequired: boolean;
  isSelfReference: boolean;
  onDelete: string | null;
}

export interface ModelSchemaMetadata {
  modelName: string;
  tableName: string;
  primaryKeyFields: string[];
  uniqueKeySets: string[][];
  columns: ColumnSchema[];
  foreignKeys: ForeignKeySchema[];
}

export interface SchemaInspectionResult {
  models: ModelSchemaMetadata[];
  modelMap: Map<string, ModelSchemaMetadata>;
  enumMap: Map<string, { dbName: string; values: Set<string> }>;
}

export function inspectSchemaFromDmmf(
  dmmfModels: readonly DmmfModelLike[] = Prisma.dmmf.datamodel.models as unknown as readonly DmmfModelLike[],
  dmmfEnums: readonly DmmfEnumLike[] = Prisma.dmmf.datamodel.enums as unknown as readonly DmmfEnumLike[],
): SchemaInspectionResult {
  const enumMap = new Map<string, { dbName: string; values: Set<string> }>();
  for (const en of dmmfEnums) {
    enumMap.set(en.name, {
      dbName: en.dbName || en.name,
      values: new Set(en.values.map(v => v.dbName || v.name)),
    });
  }

  const rawTableNames = new Map<string, string>();
  for (const m of dmmfModels) {
    rawTableNames.set(m.name, m.dbName || m.name);
  }

  const models: ModelSchemaMetadata[] = [];
  const modelMap = new Map<string, ModelSchemaMetadata>();

  for (const m of dmmfModels) {
    const columns: ColumnSchema[] = [];
    for (const f of m.fields) {
      if (f.kind === 'object') continue;
      if (f.kind === 'unsupported' || f.type.startsWith('Unsupported(')) {
        columns.push({
          modelField: f.name,
          dbColumn: f.dbName || f.name,
          prismaType: f.type,
          kind: 'unsupported',
          nativeTypeName: f.nativeType?.[0] ?? null,
          isList: f.isList,
          isRequired: f.isRequired,
          isId: f.isId,
          isUnique: f.isUnique,
          hasDefaultValue: f.hasDefaultValue,
          isUpdatedAt: Boolean(f.isUpdatedAt),
        });
        continue;
      }

      columns.push({
        modelField: f.name,
        dbColumn: f.dbName || f.name,
        prismaType: f.type,
        kind: f.kind === 'enum' ? 'enum' : 'scalar',
        nativeTypeName: f.nativeType?.[0] ?? null,
        isList: f.isList,
        isRequired: f.isRequired,
        isId: f.isId,
        isUnique: f.isUnique,
        hasDefaultValue: f.hasDefaultValue,
        isUpdatedAt: Boolean(f.isUpdatedAt),
      });
    }

    const primaryKeyFields =
      m.primaryKey && m.primaryKey.fields.length > 0
        ? [...m.primaryKey.fields]
        : columns.filter(c => c.isId).map(c => c.modelField);

    const uniqueKeySets: string[][] = [];
    for (const col of columns) {
      if (col.isUnique) {
        uniqueKeySets.push([col.modelField]);
      }
    }
    for (const uSet of m.uniqueFields) {
      if (uSet.length > 0) {
        uniqueKeySets.push([...uSet]);
      }
    }

    const foreignKeys: ForeignKeySchema[] = [];
    for (const f of m.fields) {
      if (
        f.kind === 'object' &&
        f.relationFromFields &&
        f.relationFromFields.length > 0
      ) {
        const fromFields = [...f.relationFromFields];
        const toFields = f.relationToFields ? [...f.relationToFields] : [];
        const targetTable = rawTableNames.get(f.type) ?? f.type;
        const allFromColsRequired = fromFields.every(fn => {
          const col = columns.find(c => c.modelField === fn);
          return Boolean(col?.isRequired);
        });

        foreignKeys.push({
          relationName: f.relationName || `${m.name}_${f.name}`,
          fromFields,
          targetModel: f.type,
          targetTable,
          toFields,
          isRequired: allFromColsRequired,
          isSelfReference: f.type === m.name,
          onDelete: f.relationOnDelete ?? null,
        });
      }
    }

    const meta: ModelSchemaMetadata = {
      modelName: m.name,
      tableName: m.dbName || m.name,
      primaryKeyFields,
      uniqueKeySets,
      columns,
      foreignKeys,
    };

    models.push(meta);
    modelMap.set(m.name, meta);
  }

  return { models, modelMap, enumMap };
}

export function assertNoUnsupportedTypes(
  models: ModelSchemaMetadata[],
  includedSet: Set<string>,
): void {
  for (const m of models) {
    if (!includedSet.has(m.modelName)) continue;
    for (const col of m.columns) {
      if (col.kind === 'unsupported') {
        throw new Error(
          `Cannot safely round-trip unsupported Prisma type on ${m.modelName}.${col.modelField} (${col.prismaType})`,
        );
      }
    }
  }
}
