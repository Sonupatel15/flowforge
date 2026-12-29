import type { RoleNode } from '@flowforge/shared';

import { containerMembers, isContainer } from './containers';
import { defaultSizeOf, type SizeOf } from './swimlanes';
import { defaultZIndexForShape } from './utils';

/**
 * Layers panel model: the open sheet's items in stacking order (front first) with containers
 * (frames, swimlanes) showing the items inside them, plus z-index reordering. The canvas stacks
 * items by zIndex and, for equal zIndex, by their order in the sheet (later items in front).
 */

/** Schema range for RoleNode.zIndex. */
export const MIN_Z_INDEX = -100;
export const MAX_Z_INDEX = 1000;

export interface LayerRow {
  node: RoleNode;
  /** 0 for top-level items, 1 for items inside a top-level container, and so on. */
  depth: number;
  parentId: string | null;
  hasChildren: boolean;
}

export type LayerDropPlacement = 'above' | 'below';

/** zIndex as the canvas renders it. */
export function effectiveZIndex(node: Pick<RoleNode, 'zIndex' | 'shape'>): number {
  return node.zIndex ?? defaultZIndexForShape(node.shape ?? 'card');
}

/** Items back to front: by zIndex, then by sheet order. */
export function stackingOrder(nodes: RoleNode[]): RoleNode[] {
  return nodes
    .map((node, index) => ({ node, index }))
    .sort((a, b) => effectiveZIndex(a.node) - effectiveZIndex(b.node) || a.index - b.index)
    .map((entry) => entry.node);
}

/** Each item's innermost container (the smallest one holding it), or nothing when top-level. */
export function layerParents(
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): Map<string, string> {
  const parents = new Map<string, string>();
  const parentArea = new Map<string, number>();
  for (const container of nodes.filter(isContainer)) {
    const size = sizeOf(container);
    const area = size.width * size.height;
    for (const member of containerMembers(container, nodes, sizeOf)) {
      const current = parentArea.get(member.id);
      if (current === undefined || area < current) {
        parents.set(member.id, container.id);
        parentArea.set(member.id, area);
      }
    }
  }
  return parents;
}

/** Rows for the Layers panel, front first; container contents follow their container, indented. */
export function buildLayerRows(nodes: RoleNode[], sizeOf: SizeOf = defaultSizeOf): LayerRow[] {
  const parents = layerParents(nodes, sizeOf);
  const frontFirst = stackingOrder(nodes).reverse();
  const children = new Map<string | null, RoleNode[]>();
  for (const node of frontFirst) {
    const parentId = parents.get(node.id) ?? null;
    const list = children.get(parentId) ?? [];
    list.push(node);
    children.set(parentId, list);
  }
  const rows: LayerRow[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number): void => {
    for (const node of children.get(parentId) ?? []) {
      // Guards against malformed membership loops.
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      const hasChildren = (children.get(node.id)?.length ?? 0) > 0;
      rows.push({ node, depth, parentId, hasChildren });
      walk(node.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

/** Ids of everything inside `containerId` in the row tree (any depth). */
export function layerDescendantIds(rows: LayerRow[], containerId: string): string[] {
  const inside = new Set([containerId]);
  const result: string[] = [];
  for (const row of rows) {
    if (row.parentId !== null && inside.has(row.parentId)) {
      inside.add(row.node.id);
      result.push(row.node.id);
    }
  }
  return result;
}

/** Ids from `fromId` to `toId` inclusive, in list order (for shift-click range selection). */
export function idRange(ids: string[], fromId: string, toId: string): string[] {
  const from = ids.indexOf(fromId);
  const to = ids.indexOf(toId);
  if (from === -1 || to === -1) return [toId];
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/** Filter for the panel: title / type text match and the "hidden only" toggle. */
export function matchesLayerFilter(node: RoleNode, query: string, hiddenOnly: boolean): boolean {
  if (hiddenOnly && !node.hidden) return false;
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return `${node.title} ${node.shape ?? ''} ${node.category}`.toLowerCase().includes(needle);
}

/**
 * New zIndex values that move `movedIds` (keeping their relative order) directly in front of
 * (`above`) or behind (`below`) `targetId` in the stacking order. Only changed values are returned.
 * Values stay inside the schema range; other items are bumped only when there is no free value
 * between the neighbours, so their own stacking never changes. Locked items are never moved or
 * bumped: returns null when a locked item would have to change.
 */
export function computeZReorder(
  nodes: RoleNode[],
  movedIds: string[],
  targetId: string,
  placement: LayerDropPlacement,
): Record<string, number> | null {
  const lockedIds = new Set(nodes.filter((node) => node.locked).map((node) => node.id));
  const moved = new Set(movedIds.filter((id) => !lockedIds.has(id)));
  if (moved.has(targetId) || !nodes.some((node) => node.id === targetId)) return {};
  const ordered = stackingOrder(nodes);
  const movedNodes = ordered.filter((node) => moved.has(node.id));
  if (movedNodes.length === 0) return {};
  const rest = ordered.filter((node) => !moved.has(node.id));
  const targetIndex = rest.findIndex((node) => node.id === targetId);
  const insertAt = placement === 'above' ? targetIndex + 1 : targetIndex;
  const next = [...rest.slice(0, insertAt), ...movedNodes, ...rest.slice(insertAt)];

  const sheetIndex = new Map(nodes.map((node, index) => [node.id, index]));
  const values = assignZValues(next, moved, sheetIndex, insertAt, movedNodes.length);

  const result: Record<string, number> = {};
  for (const [index, node] of next.entries()) {
    if (values[index] === effectiveZIndex(node)) continue;
    if (lockedIds.has(node.id)) return null;
    result[node.id] = values[index];
  }
  return result;
}

/** zIndex values for `order` (back to front) that render in exactly that order. */
function assignZValues(
  order: RoleNode[],
  moved: Set<string>,
  sheetIndex: Map<string, number>,
  movedStart: number,
  movedCount: number,
): number[] {
  const original = order.map(effectiveZIndex);
  const values = [...original];
  // Two neighbours may share a value only when the sheet order already stacks them correctly.
  const mayTie = (index: number): boolean =>
    !moved.has(order[index].id) &&
    !moved.has(order[index - 1].id) &&
    (sheetIndex.get(order[index - 1].id) ?? 0) < (sheetIndex.get(order[index].id) ?? 0);

  if (movedStart === 0 && movedCount < order.length) {
    // Sent to the very back: count down from the item now just in front of the moved block.
    const front = original[movedCount];
    for (let index = 0; index < movedCount; index += 1) {
      values[index] = front - (movedCount - index);
    }
  } else {
    for (let index = movedStart; index < movedStart + movedCount; index += 1) {
      values[index] = values[index - 1] + 1;
    }
  }
  // Walk forward from the moved block, bumping only what would otherwise sort wrongly.
  for (let index = Math.max(1, movedStart + movedCount); index < order.length; index += 1) {
    const minimum = mayTie(index) ? values[index - 1] : values[index - 1] + 1;
    if (values[index] >= minimum) break;
    values[index] = minimum;
  }

  const outOfRange = values.some((value) => value < MIN_Z_INDEX || value > MAX_Z_INDEX);
  if (!outOfRange) return values;
  // No room left: renumber everything one apart inside the range.
  const start = Math.max(MIN_Z_INDEX, Math.min(original[0], MAX_Z_INDEX - (order.length - 1)));
  return order.map((_, index) => Math.min(MAX_Z_INDEX, start + index));
}
