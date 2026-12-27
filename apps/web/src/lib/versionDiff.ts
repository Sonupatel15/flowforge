import type { ConnectionEdge, RoleNode } from '@flowforge/shared';

/**
 * Compares two snapshots of a sheet (a saved version and another version or the live sheet).
 * Items are matched by id; a node counts as moved when it shifted more than MOVE_THRESHOLD_PX.
 */

export type DiffKind = 'added' | 'removed' | 'moved' | 'changed';

export const MOVE_THRESHOLD_PX = 2;

/** Bookkeeping fields that change on every save and say nothing about the content. */
const IGNORED_NODE_FIELDS = new Set(['position', 'updatedAt', 'boardId']);
const IGNORED_EDGE_FIELDS = new Set(['updatedAt', 'boardId']);

export interface NodeDiff {
  id: string;
  /** `changed` wins over `moved` when both apply; `moved` is then still true. */
  kind: DiffKind;
  before: RoleNode | null;
  after: RoleNode | null;
  moved: boolean;
  changedFields: string[];
}

export interface EdgeDiff {
  id: string;
  kind: Exclude<DiffKind, 'moved'>;
  before: ConnectionEdge | null;
  after: ConnectionEdge | null;
  changedFields: string[];
}

export interface GraphDiff {
  nodes: NodeDiff[];
  edges: EdgeDiff[];
  counts: Record<DiffKind, number>;
}

export interface GraphSnapshot {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  // Absent, null and undefined all mean "not set" for the optional schema fields.
  if (a == null && b == null) {
    return true;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  ignored: Set<string>,
): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (!ignored.has(key) && !sameValue(before[key], after[key])) {
      changed.push(key);
    }
  }
  return changed.sort();
}

export function hasMoved(before: RoleNode, after: RoleNode): boolean {
  const dx = after.position.x - before.position.x;
  const dy = after.position.y - before.position.y;
  return Math.hypot(dx, dy) > MOVE_THRESHOLD_PX;
}

function diffNodes(before: RoleNode[], after: RoleNode[]): NodeDiff[] {
  const beforeById = new Map(before.map((node) => [node.id, node]));
  const afterIds = new Set(after.map((node) => node.id));
  const result: NodeDiff[] = [];

  for (const node of after) {
    const old = beforeById.get(node.id);
    if (!old) {
      result.push({
        id: node.id,
        kind: 'added',
        before: null,
        after: node,
        moved: false,
        changedFields: [],
      });
      continue;
    }
    const fields = changedFields(old, node, IGNORED_NODE_FIELDS);
    const moved = hasMoved(old, node);
    if (fields.length > 0) {
      result.push({
        id: node.id,
        kind: 'changed',
        before: old,
        after: node,
        moved,
        changedFields: fields,
      });
    } else if (moved) {
      result.push({
        id: node.id,
        kind: 'moved',
        before: old,
        after: node,
        moved,
        changedFields: [],
      });
    }
  }
  for (const node of before) {
    if (!afterIds.has(node.id)) {
      result.push({
        id: node.id,
        kind: 'removed',
        before: node,
        after: null,
        moved: false,
        changedFields: [],
      });
    }
  }
  return result;
}

function diffEdges(before: ConnectionEdge[], after: ConnectionEdge[]): EdgeDiff[] {
  const beforeById = new Map(before.map((edge) => [edge.id, edge]));
  const afterIds = new Set(after.map((edge) => edge.id));
  const result: EdgeDiff[] = [];

  for (const edge of after) {
    const old = beforeById.get(edge.id);
    if (!old) {
      result.push({ id: edge.id, kind: 'added', before: null, after: edge, changedFields: [] });
      continue;
    }
    const fields = changedFields(old, edge, IGNORED_EDGE_FIELDS);
    if (fields.length > 0) {
      result.push({
        id: edge.id,
        kind: 'changed',
        before: old,
        after: edge,
        changedFields: fields,
      });
    }
  }
  for (const edge of before) {
    if (!afterIds.has(edge.id)) {
      result.push({ id: edge.id, kind: 'removed', before: edge, after: null, changedFields: [] });
    }
  }
  return result;
}

export function diffGraphs(before: GraphSnapshot, after: GraphSnapshot): GraphDiff {
  const nodes = diffNodes(before.nodes, after.nodes);
  const edges = diffEdges(before.edges, after.edges);
  const counts: Record<DiffKind, number> = { added: 0, removed: 0, moved: 0, changed: 0 };
  for (const item of [...nodes, ...edges]) {
    counts[item.kind] += 1;
  }
  return { nodes, edges, counts };
}

export function isEmptyDiff(diff: GraphDiff): boolean {
  return diff.nodes.length === 0 && diff.edges.length === 0;
}

export const DIFF_KIND_LABELS: Record<DiffKind, string> = {
  added: 'Added',
  removed: 'Removed',
  moved: 'Moved',
  changed: 'Changed',
};

/** Overlay colours: green / red / amber / blue. */
export const DIFF_KIND_COLORS: Record<DiffKind, string> = {
  added: '#16a34a',
  removed: '#dc2626',
  moved: '#d97706',
  changed: '#2563eb',
};
