import type {
  ConnectionEdge,
  RoleNode,
  SaveChangesInput,
  UpdateEdgeInput,
  UpdateNodeInput,
} from '@flowforge/shared';

import type { GraphSnapshot } from './graphSnapshot';

/** Previous values of the text fields a patch changes, so the server can merge concurrent edits. */
export type TextBase = Record<string, string>;

export type SyncOperation =
  | { kind: 'create-node'; node: RoleNode }
  | { kind: 'update-node'; id: string; patch: UpdateNodeInput; base?: TextBase }
  | { kind: 'delete-node'; id: string }
  | { kind: 'create-edge'; edge: ConnectionEdge }
  | { kind: 'update-edge'; id: string; patch: UpdateEdgeInput; base?: TextBase }
  | { kind: 'delete-edge'; id: string };

/** Fields the server owns; they are never sent in a PATCH. */
const SERVER_OWNED_FIELDS = new Set(['id', 'boardId', 'updatedAt']);

function textBase<T extends object>(before: T, patch: Partial<T>): TextBase | undefined {
  const base: TextBase = {};
  for (const key of Object.keys(patch) as Array<keyof T>) {
    const previous = before[key];
    if (typeof previous === 'string' && typeof patch[key] === 'string') {
      base[String(key)] = previous;
    }
  }
  return Object.keys(base).length > 0 ? base : undefined;
}

/** The operations of one save as the body of POST /api/boards/:id/changes (one request). */
export function toSaveChanges(operations: SyncOperation[]): SaveChangesInput {
  const nodes: Required<SaveChangesInput['nodes']> = { create: [], update: [], delete: [] };
  const edges: Required<SaveChangesInput['edges']> = { create: [], update: [], delete: [] };
  for (const operation of operations) {
    switch (operation.kind) {
      case 'create-node': {
        const { boardId: _boardId, updatedAt: _updatedAt, ...node } = operation.node;
        nodes.create.push(node);
        break;
      }
      case 'update-node':
        nodes.update.push({ id: operation.id, patch: operation.patch, base: operation.base });
        break;
      case 'delete-node':
        nodes.delete.push(operation.id);
        break;
      case 'create-edge': {
        const { boardId: _boardId, updatedAt: _updatedAt, ...edge } = operation.edge;
        edges.create.push(edge);
        break;
      }
      case 'update-edge':
        edges.update.push({ id: operation.id, patch: operation.patch, base: operation.base });
        break;
      case 'delete-edge':
        edges.delete.push(operation.id);
        break;
    }
  }
  return { nodes, edges };
}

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
      updateNodes.push({
        kind: 'update-node',
        id: node.id,
        patch,
        base: textBase(before, patch as Partial<RoleNode>),
      });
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
      updateEdges.push({
        kind: 'update-edge',
        id: edge.id,
        patch,
        base: textBase(before, patch as Partial<ConnectionEdge>),
      });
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
