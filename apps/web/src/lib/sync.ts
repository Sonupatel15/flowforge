import type { ConnectionEdge, RoleNode, UpdateEdgeInput, UpdateNodeInput } from '@flowforge/shared';

import type { GraphSnapshot } from './graphSnapshot';

export type SyncOperation =
  | { kind: 'create-node'; node: RoleNode }
  | { kind: 'update-node'; id: string; patch: UpdateNodeInput }
  | { kind: 'delete-node'; id: string }
  | { kind: 'create-edge'; edge: ConnectionEdge }
  | { kind: 'update-edge'; id: string; patch: UpdateEdgeInput }
  | { kind: 'delete-edge'; id: string };

/** Fields the server owns; they are never sent in a PATCH. */
const SERVER_OWNED_FIELDS = new Set(['id', 'boardId', 'updatedAt']);

function changedFields<T extends object>(before: T, after: T): Partial<T> {
  const patch: Partial<T> = {};
  for (const key of Object.keys(after) as Array<keyof T>) {
    if (SERVER_OWNED_FIELDS.has(String(key))) {
      continue;
    }
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      patch[key] = after[key];
    }
  }
  return patch;
}

function indexById<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

/**
 * Computes the REST operations needed to turn `previous` into `next`.
 * Order matters: nodes are created before edges that use them, and edges are
 * deleted before the nodes they connect.
 */
export function diffGraphs(previous: GraphSnapshot, next: GraphSnapshot): SyncOperation[] {
  const previousNodes = indexById(previous.nodes);
  const nextNodes = indexById(next.nodes);
  const previousEdges = indexById(previous.edges);
  const nextEdges = indexById(next.edges);

  const createNodes: SyncOperation[] = [];
  const updateNodes: SyncOperation[] = [];
  const deleteNodes: SyncOperation[] = [];
  const createEdges: SyncOperation[] = [];
  const updateEdges: SyncOperation[] = [];
  const deleteEdges: SyncOperation[] = [];

  for (const node of next.nodes) {
    const before = previousNodes.get(node.id);
    if (!before) {
      createNodes.push({ kind: 'create-node', node });
      continue;
    }
    const patch = changedFields(before, node) as UpdateNodeInput;
    if (Object.keys(patch).length > 0) {
      updateNodes.push({ kind: 'update-node', id: node.id, patch });
    }
  }
  for (const node of previous.nodes) {
    if (!nextNodes.has(node.id)) {
      deleteNodes.push({ kind: 'delete-node', id: node.id });
    }
  }

  for (const edge of next.edges) {
    const before = previousEdges.get(edge.id);
    if (!before) {
      createEdges.push({ kind: 'create-edge', edge });
      continue;
    }
    const patch = changedFields(before, edge) as UpdateEdgeInput;
    if (Object.keys(patch).length > 0) {
      updateEdges.push({ kind: 'update-edge', id: edge.id, patch });
    }
  }
  for (const edge of previous.edges) {
    if (!nextEdges.has(edge.id)) {
      deleteEdges.push({ kind: 'delete-edge', id: edge.id });
    }
  }

  return [
    ...createNodes,
    ...updateNodes,
    ...deleteEdges,
    ...createEdges,
    ...updateEdges,
    ...deleteNodes,
  ];
}
