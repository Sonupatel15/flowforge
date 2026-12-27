import type { RoleNode } from '@flowforge/shared';

import { defaultSizeOf, laneForNode, type SizeOf } from './swimlanes';

/**
 * Monthly cost estimates: each node may carry `sysMeta.costMonthly` (USD). Frames and swimlanes
 * roll up the cost of the nodes inside them; the sheet total sums every non-container node, so
 * nested containers never double count.
 */

export function isContainer(node: Pick<RoleNode, 'shape'>): boolean {
  return node.shape === 'frame' || node.shape === 'lane';
}

export function nodeCost(node: RoleNode): number {
  return node.sysMeta?.costMonthly ?? 0;
}

function insideFrame(frame: RoleNode, node: RoleNode, sizeOf: SizeOf): boolean {
  const size = sizeOf(frame);
  return (
    node.position.x >= frame.position.x &&
    node.position.y >= frame.position.y &&
    node.position.x <= frame.position.x + size.width &&
    node.position.y <= frame.position.y + size.height
  );
}

/** Non-container nodes inside a frame (top-left inside, as when dragging) or a lane. */
export function containerMembers(
  container: RoleNode,
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): RoleNode[] {
  if (container.shape === 'lane') {
    return nodes.filter(
      (node) => !isContainer(node) && laneForNode(node, nodes, sizeOf)?.id === container.id,
    );
  }
  if (container.shape === 'frame') {
    return nodes.filter(
      (node) =>
        node.id !== container.id && !isContainer(node) && insideFrame(container, node, sizeOf),
    );
  }
  return [];
}

export function containerCostTotal(
  container: RoleNode,
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): number {
  return containerMembers(container, nodes, sizeOf).reduce((sum, node) => sum + nodeCost(node), 0);
}

export function sheetCostTotal(nodes: RoleNode[]): number {
  return nodes.filter((node) => !isContainer(node)).reduce((sum, node) => sum + nodeCost(node), 0);
}

export interface CostBreakdownRow {
  container: RoleNode;
  total: number;
  members: number;
}

/** Cost per frame / lane, largest first; containers without cost are omitted. */
export function costBreakdown(
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): CostBreakdownRow[] {
  return nodes
    .filter(isContainer)
    .map((container) => {
      const members = containerMembers(container, nodes, sizeOf);
      return {
        container,
        total: members.reduce((sum, node) => sum + nodeCost(node), 0),
        members: members.length,
      };
    })
    .filter((row) => row.total > 0)
    .sort((a, b) => b.total - a.total);
}

export function formatCost(amount: number): string {
  if (amount >= 1_000_000)
    return `$${(amount / 1_000_000).toFixed(amount >= 10_000_000 ? 0 : 1)}M/mo`;
  if (amount >= 10_000) return `$${Math.round(amount / 1000)}k/mo`;
  if (amount >= 1000) return `$${(amount / 1000).toFixed(1)}k/mo`;
  return `$${Math.round(amount)}/mo`;
}
