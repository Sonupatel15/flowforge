import type { RoleNode } from '@flowforge/shared';

import { defaultSizeOf, type SizeOf } from './swimlanes';

export type NavDirection = 'up' | 'down' | 'left' | 'right';

function center(node: RoleNode, sizeOf: SizeOf): { x: number; y: number } {
  const size = sizeOf(node);
  return { x: node.position.x + size.width / 2, y: node.position.y + size.height / 2 };
}

/** Nodes keyboard navigation moves between: everything except frame and lane backgrounds. */
export function navigableNodes(nodes: RoleNode[]): RoleNode[] {
  return nodes.filter((node) => node.shape !== 'lane' && node.shape !== 'frame');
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
