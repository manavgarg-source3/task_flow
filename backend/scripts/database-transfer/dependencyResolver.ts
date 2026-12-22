import { ForeignKeySchema, ModelSchemaMetadata } from './schemaInspector';
import {
  ModelClassificationRule,
  TRANSFER_MODEL_MANIFEST,
} from './transfer-manifest';

export interface DeferredCycleRelation {
  model: string;
  table: string;
  fromFields: string[];
  targetModel: string;
  toFields: string[];
  isSelfReference: boolean;
}

export interface ModelDependencyNode {
  model: string;
  table: string;
  parents: string[];
  children: string[];
  nullableRelations: string[];
  compositeRelations: string[];
  selfReferences: string[];
}

export interface DependencyPlan {
  importOrder: string[];
  nodes: ModelDependencyNode[];
  circularGroups: string[][];
  deferredRelations: DeferredCycleRelation[];
  unresolvableCycles: string[][];
}

function getEffectiveForeignKeys(
  meta: ModelSchemaMetadata,
  includedSet: Set<string>,
  manifest: Record<string, ModelClassificationRule>,
): ForeignKeySchema[] {
  const nullified = new Set(manifest[meta.modelName]?.nullifyForeignKeys ?? []);
  return meta.foreignKeys.filter(fk => {
    if (fk.fromFields.some(f => nullified.has(f))) {
      return false;
    }
    return includedSet.has(fk.targetModel);
  });
}

function findStronglyConnectedComponents(
  nodes: string[],
  adj: Map<string, Set<string>>,
): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];

  function strongConnect(v: string) {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    const neighbors = [...(adj.get(v) ?? [])].sort();
    for (const w of neighbors) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
        if (w === v) break;
      }
      if (scc.length > 1) {
        sccs.push(scc.sort());
      }
    }
  }

  for (const v of [...nodes].sort()) {
    if (!indices.has(v)) {
      strongConnect(v);
    }
  }

  return sccs;
}

export function resolveDependencyOrder(
  models: ModelSchemaMetadata[],
  includedModelNames: string[],
  manifest: Record<string, ModelClassificationRule> = TRANSFER_MODEL_MANIFEST,
): DependencyPlan {
  const includedSet = new Set(includedModelNames);
  const modelMap = new Map(models.map(m => [m.modelName, m]));

  // parent -> Set<child> graph (parent must be imported BEFORE child)
  const parentToChildren = new Map<string, Set<string>>();
  // child -> Set<parent>
  const childToParents = new Map<string, Set<string>>();
  const activeFks = new Map<string, ForeignKeySchema[]>();

  for (const name of includedModelNames) {
    parentToChildren.set(name, new Set());
    childToParents.set(name, new Set());
  }

  for (const name of includedModelNames) {
    const meta = modelMap.get(name);
    if (!meta) continue;
    const fks = getEffectiveForeignKeys(meta, includedSet, manifest);
    activeFks.set(name, fks);
    for (const fk of fks) {
      if (fk.targetModel === name) continue; // Self-reference broken cleanly in Phase B
      childToParents.get(name)!.add(fk.targetModel);
      parentToChildren.get(fk.targetModel)!.add(name);
    }
  }

  const deferredRelations: DeferredCycleRelation[] = [];

  // Record self-referencing FKs as deferred so parent rows inserted earlier or later can still link safely
  for (const name of includedModelNames) {
    const meta = modelMap.get(name)!;
    const fks = activeFks.get(name) ?? [];
    for (const fk of fks) {
      if (fk.isSelfReference) {
        if (fk.isRequired) {
          throw new Error(
            `Required self-referencing relation cannot be safely deferred on ${name} (${fk.fromFields.join(', ')})`,
          );
        }
        deferredRelations.push({
          model: name,
          table: meta.tableName,
          fromFields: fk.fromFields,
          targetModel: fk.targetModel,
          toFields: fk.toFields,
          isSelfReference: true,
        });
      }
    }
  }

  // Detect any multi-table cycles across non-self FKs
  const sccs = findStronglyConnectedComponents(includedModelNames, childToParents);
  const unresolvableCycles: string[][] = [];

  for (const scc of sccs) {
    const sccSet = new Set(scc);
    let cycleBroken = false;
    // Try breaking cycle by deferring nullable FKs inside the SCC
    for (const node of scc) {
      const meta = modelMap.get(node)!;
      const fks = (activeFks.get(node) ?? []).filter(
        fk => !fk.isSelfReference && sccSet.has(fk.targetModel) && !fk.isRequired,
      );
      for (const fk of fks) {
        childToParents.get(node)!.delete(fk.targetModel);
        parentToChildren.get(fk.targetModel)!.delete(node);
        deferredRelations.push({
          model: node,
          table: meta.tableName,
          fromFields: fk.fromFields,
          targetModel: fk.targetModel,
          toFields: fk.toFields,
          isSelfReference: false,
        });
        cycleBroken = true;
      }
    }
    if (!cycleBroken) {
      unresolvableCycles.push(scc);
    } else {
      // Re-verify remaining edges inside this SCC don't still contain a required cycle
      const remainingSccs = findStronglyConnectedComponents(scc, childToParents);
      for (const rem of remainingSccs) {
        unresolvableCycles.push(rem);
      }
    }
  }

  if (unresolvableCycles.length > 0) {
    throw new Error(
      `Unsupported non-nullable circular dependency detected: ${unresolvableCycles
        .map(g => g.join(' <-> '))
        .join('; ')}`,
    );
  }

  // Deterministic Kahn's topological sort
  const inDegree = new Map<string, number>();
  for (const name of includedModelNames) {
    inDegree.set(name, childToParents.get(name)!.size);
  }

  const readyQueue = includedModelNames
    .filter(n => (inDegree.get(n) ?? 0) === 0)
    .sort();
  const importOrder: string[] = [];

  while (readyQueue.length > 0) {
    const current = readyQueue.shift()!;
    importOrder.push(current);
    for (const child of [...(parentToChildren.get(current) ?? [])].sort()) {
      const nextDeg = (inDegree.get(child) ?? 0) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg === 0) {
        readyQueue.push(child);
        readyQueue.sort();
      }
    }
  }

  if (importOrder.length !== includedModelNames.length) {
    const missing = includedModelNames.filter(n => !importOrder.includes(n));
    throw new Error(
      `Failed to compute full topological import order; cyclic nodes remain: ${missing.join(', ')}`,
    );
  }

  const nodes: ModelDependencyNode[] = importOrder.map(name => {
    const meta = modelMap.get(name)!;
    const fks = meta.foreignKeys;
    return {
      model: name,
      table: meta.tableName,
      parents: [...(childToParents.get(name) ?? [])].sort(),
      children: [...(parentToChildren.get(name) ?? [])].sort(),
      nullableRelations: fks
        .filter(fk => !fk.isRequired)
        .map(fk => `${fk.fromFields.join(',')}->${fk.targetModel}`),
      compositeRelations: fks
        .filter(fk => fk.fromFields.length > 1)
        .map(fk => `${fk.fromFields.join(',')}->${fk.targetModel}`),
      selfReferences: fks
        .filter(fk => fk.isSelfReference)
        .map(fk => `${fk.fromFields.join(',')}->${fk.targetModel}`),
    };
  });

  // Check circular groups accurately (include both self-ref groups & multi-table cycles)
  const circularGroups: string[][] = [
    ...sccs,
    ...deferredRelations
      .filter(r => r.isSelfReference)
      .map(r => [r.model]),
  ];

  return {
    importOrder,
    nodes,
    circularGroups,
    deferredRelations,
    unresolvableCycles,
  };
}
