import type { ConnectionEdge, RoleNode } from '@flowforge/shared';

import { defaultSizeOf, type SizeOf } from './swimlanes';

export type NavDirection = 'up' | 'down' | 'left' | 'right';

function center(node: RoleNode, sizeOf: SizeOf): { x: number; y: number } {
  const size = sizeOf(node);
  return { x: node.position.x + size.width / 2, y: node.position.y + size.height / 2 };
}

/** Nodes keyboard navigation moves between: everything except frame / lane backgrounds and hidden nodes. */
export function navigableNodes(nodes: RoleNode[]): RoleNode[] {
  return nodes.filter((node) => node.shape !== 'lane' && node.shape !== 'frame' && !node.hidden);
}

/** Top-to-bottom, then left-to-right. */
function compareReadingOrder(a: RoleNode, b: RoleNode): number {
  return a.position.y - b.position.y || a.position.x - b.position.x;
}

/**
 * The node to move to from `fromId` in a direction: the closest one in that half-plane, with
 * sideways distance weighted double so movement stays in line. Without a starting node, the
 * top-left node is chosen. Returns null when there is nothing in that direction.
 */
export function nearestNodeInDirection(
  nodes: RoleNode[],
  fromId: string | null,
  direction: NavDirection,
  sizeOf: SizeOf = defaultSizeOf,
): RoleNode | null {
  const candidates = navigableNodes(nodes);
  const from = fromId ? candidates.find((node) => node.id === fromId) : undefined;
  if (!from) {
    return (
      [...candidates].sort(
        (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
      )[0] ?? null
    );
  }
  const origin = center(from, sizeOf);
  let best: RoleNode | null = null;
  let bestScore = Infinity;
  for (const node of candidates) {
    if (node.id === from.id) continue;
    const point = center(node, sizeOf);
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const primary = { up: -dy, down: dy, left: -dx, right: dx }[direction];
    const secondary = direction === 'up' || direction === 'down' ? Math.abs(dx) : Math.abs(dy);
    if (primary <= 1) continue;
    const score = primary + secondary * 2;
    if (score < bestScore) {
      best = node;
      bestScore = score;
    }
  }
  return best;
}

/**
 * The order Tab walks through nodes: along the connections, starting from source nodes (no
 * incoming connections), so every node comes after the nodes that lead to it. Ties, unconnected
 * nodes and cycles fall back to reading order. Containers and hidden nodes are skipped.
 */
export function flowOrder(nodes: RoleNode[], edges: ConnectionEdge[]): RoleNode[] {
  const candidates = [...navigableNodes(nodes)].sort(compareReadingOrder);
  const ids = new Set(candidates.map((node) => node.id));
  const incoming = new Map<string, number>(candidates.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.source === edge.target || !ids.has(edge.source) || !ids.has(edge.target)) continue;
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
  }

  const ordered: RoleNode[] = [];
  const visited = new Set<string>();
  while (ordered.length < candidates.length) {
    // Candidates are in reading order, so the first ready node is the top-left one. When only
    // cycles remain, the top-left unvisited node breaks the cycle.
    const next =
      candidates.find((node) => !visited.has(node.id) && incoming.get(node.id) === 0) ??
      candidates.find((node) => !visited.has(node.id));
    if (!next) break;
    visited.add(next.id);
    ordered.push(next);
    for (const targetId of outgoing.get(next.id) ?? []) {
      incoming.set(targetId, (incoming.get(targetId) ?? 0) - 1);
    }
  }
  return ordered;
}

/**
 * The node after (or with `backwards`, before) `fromId` in flow order, wrapping around at the
 * ends. Without a current node, Tab starts at the first node and Shift+Tab at the last.
 */
export function stepFlowOrder(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  fromId: string | null,
  backwards: boolean,
): RoleNode | null {
  const ordered = flowOrder(nodes, edges);
  if (ordered.length === 0) return null;
  const index = fromId ? ordered.findIndex((node) => node.id === fromId) : -1;
  if (index === -1) {
    return backwards ? ordered[ordered.length - 1] : ordered[0];
  }
  const step = backwards ? -1 : 1;
  return ordered[(index + step + ordered.length) % ordered.length];
}
