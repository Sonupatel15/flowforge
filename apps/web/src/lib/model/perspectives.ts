import type { ConnectionEdge, Perspective, RoleNode } from '@flowforge/shared';

import { containerMembers, isContainer } from '../containers';
import { defaultSizeOf, type SizeOf } from '../swimlanes';

/**
 * Saved perspectives: a sheet view where items with the chosen tags or categories stand out.
 * `highlight` dims everything else; `filter` hides it. Frames and swimlanes that hold a matching
 * item stay visible (dimmed) in filter mode, so the matches keep their context.
 */

export type VisibilityState = 'match' | 'dim' | 'hidden';

export interface PerspectiveVisibility {
  nodeState: Map<string, VisibilityState>;
  edgeState: Map<string, VisibilityState>;
  matchCount: number;
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase();
}

/** True when the perspective picks nothing, i.e. it would show the sheet unchanged. */
export function isEmptyPerspective(perspective: Pick<Perspective, 'tags' | 'categories'>): boolean {
  return perspective.tags.length === 0 && (perspective.categories ?? []).length === 0;
}

export function nodeMatchesPerspective(
  node: RoleNode,
  perspective: Pick<Perspective, 'tags' | 'categories'>,
): boolean {
  if (isEmptyPerspective(perspective)) return true;
  const wanted = new Set(perspective.tags.map(normalizeTag));
  if (node.tags.some((tag) => wanted.has(normalizeTag(tag)))) return true;
  return (perspective.categories ?? []).includes(node.category);
}

export function perspectiveVisibility(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  perspective: Perspective,
  sizeOf: SizeOf = defaultSizeOf,
): PerspectiveVisibility {
  const otherState: VisibilityState = perspective.mode === 'filter' ? 'hidden' : 'dim';
  const nodeState = new Map<string, VisibilityState>();
  let matchCount = 0;
  for (const node of nodes) {
    const matches = nodeMatchesPerspective(node, perspective);
    if (matches) matchCount += 1;
    nodeState.set(node.id, matches ? 'match' : otherState);
  }
  if (otherState === 'hidden') {
    for (const container of nodes) {
      if (!isContainer(container) || nodeState.get(container.id) !== 'hidden') continue;
      const holdsMatch = containerMembers(container, nodes, sizeOf).some(
        (member) => nodeState.get(member.id) === 'match',
      );
      if (holdsMatch) nodeState.set(container.id, 'dim');
    }
  }
  const edgeState = new Map<string, VisibilityState>();
  for (const edge of edges) {
    const source = nodeState.get(edge.source) ?? otherState;
    const target = nodeState.get(edge.target) ?? otherState;
    let state: VisibilityState = 'dim';
    if (source === 'hidden' || target === 'hidden') state = 'hidden';
    else if (source === 'match' && target === 'match') state = 'match';
    edgeState.set(edge.id, state);
  }
  return { nodeState, edgeState, matchCount };
}

/** Drops the items a perspective hides (for the canvas: hidden items are not rendered). */
export function applyPerspectiveFilter(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  visibility: PerspectiveVisibility | null,
): { nodes: RoleNode[]; edges: ConnectionEdge[] } {
  if (!visibility) return { nodes, edges };
  return {
    nodes: nodes.filter((node) => visibility.nodeState.get(node.id) !== 'hidden'),
    edges: edges.filter((edge) => visibility.edgeState.get(edge.id) !== 'hidden'),
  };
}

/** Every tag used on the sheet, sorted, for the perspective editor's suggestions. */
export function sheetTags(nodes: RoleNode[]): string[] {
  const tags = new Map<string, string>();
  for (const node of nodes) {
    for (const tag of node.tags) {
      const key = normalizeTag(tag);
      if (key && !tags.has(key)) tags.set(key, tag.trim());
    }
  }
  return [...tags.values()].sort((a, b) => a.localeCompare(b));
}
