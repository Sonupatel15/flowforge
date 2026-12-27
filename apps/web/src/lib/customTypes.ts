import type {
  ConnectionEdge,
  CustomEdgeType,
  CustomNodeType,
  RoleNode,
  UpdateEdgeInput,
  UpdateNodeInput,
} from '@flowforge/shared';
import { CATEGORY_META, EDGE_TYPE_META } from '@flowforge/shared';

/**
 * Sheet-defined node and connection types. A custom type sits on top of a built-in base
 * category / connection type: assigning it also sets that base value plus the type's colour
 * (and icon), so every existing view, filter, export and linter keeps working unchanged.
 */

/** Value prefix used in <select>s that mix built-in values and custom type ids. */
export const CUSTOM_TYPE_OPTION_PREFIX = 'ct:';

export function nodeTypeLabel(
  node: Pick<RoleNode, 'category' | 'customType'>,
  types: CustomNodeType[],
): string {
  const custom = node.customType ? types.find((type) => type.id === node.customType) : undefined;
  return custom?.label ?? CATEGORY_META[node.category]?.label ?? node.category;
}

export function edgeTypeLabel(
  edge: Pick<ConnectionEdge, 'type' | 'customType'>,
  types: CustomEdgeType[],
): string {
  const custom = edge.customType ? types.find((type) => type.id === edge.customType) : undefined;
  return custom?.label ?? EDGE_TYPE_META[edge.type]?.label ?? edge.type;
}

export function nodePatchForType(type: CustomNodeType): UpdateNodeInput {
  return {
    customType: type.id,
    category: type.baseCategory,
    color: type.color,
    ...(type.icon ? { icon: type.icon } : {}),
  };
}

export function edgePatchForType(type: CustomEdgeType): UpdateEdgeInput {
  return { customType: type.id, type: type.baseType, color: type.color };
}

/** A readable id unique among `existingIds`, e.g. "data-warehouse" or "data-warehouse-2". */
export function createTypeId(label: string, existingIds: Iterable<string>): string {
  const taken = new Set(existingIds);
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'type';
  let candidate = base;
  for (let n = 2; taken.has(candidate); n++) {
    candidate = `${base}-${n}`;
  }
  return candidate;
}

export interface TypeSyncPatches {
  nodes: Array<{ id: string; patch: UpdateNodeInput }>;
  edges: Array<{ id: string; patch: UpdateEdgeInput }>;
}

/**
 * Patches that bring nodes/edges in line with edited type definitions: re-apply base value,
 * colour and icon for types that still exist, and detach elements whose type was deleted.
 */
export function syncElementsToTypes(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  nodeTypes: CustomNodeType[],
  edgeTypes: CustomEdgeType[],
): TypeSyncPatches {
  const nodeTypeById = new Map(nodeTypes.map((type) => [type.id, type]));
  const edgeTypeById = new Map(edgeTypes.map((type) => [type.id, type]));
  const result: TypeSyncPatches = { nodes: [], edges: [] };

  for (const node of nodes) {
    if (!node.customType) continue;
    const type = nodeTypeById.get(node.customType);
    if (!type) {
      result.nodes.push({ id: node.id, patch: { customType: null } });
      continue;
    }
    const patch = nodePatchForType(type);
    const changed =
      node.category !== patch.category ||
      node.color !== patch.color ||
      (patch.icon !== undefined && node.icon !== patch.icon);
    if (changed) result.nodes.push({ id: node.id, patch });
  }

  for (const edge of edges) {
    if (!edge.customType) continue;
    const type = edgeTypeById.get(edge.customType);
    if (!type) {
      result.edges.push({ id: edge.id, patch: { customType: null } });
      continue;
    }
    const patch = edgePatchForType(type);
    if (edge.type !== patch.type || edge.color !== patch.color) {
      result.edges.push({ id: edge.id, patch });
    }
  }
  return result;
}

/** Adds `incoming` types to `current`, keeping current definitions when ids collide. */
export function mergeTypes<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const ids = new Set(current.map((type) => type.id));
  return [...current, ...incoming.filter((type) => !ids.has(type.id))];
}
