import type { ConnectionEdge, Position, RoleNode } from '@flowforge/shared';

import { defaultSizeOf, isLane, laneForNode, type Size, type SizeOf } from './swimlanes';

/**
 * Containers are frames and swimlanes: moving one carries the items inside it. A frame holds the
 * non-lane items whose centre lies inside it and that are smaller than it; a swimlane holds the
 * items it owns by the swimlane rule (top-left corner inside, smallest lane wins), so dragging a
 * lane and fitting lanes agree on who belongs where. Locked items never move with a container.
 */

export function isContainer(node: Pick<RoleNode, 'shape'>): boolean {
  return node.shape === 'frame' || node.shape === 'lane';
}

function isInsideFrame(frame: RoleNode, frameSize: Size, node: RoleNode, size: Size): boolean {
  if (isLane(node) || size.width * size.height >= frameSize.width * frameSize.height) {
    return false;
  }
  const cx = node.position.x + size.width / 2;
  const cy = node.position.y + size.height / 2;
  return (
    cx >= frame.position.x &&
    cy >= frame.position.y &&
    cx <= frame.position.x + frameSize.width &&
    cy <= frame.position.y + frameSize.height
  );
}

/** Items directly or indirectly inside `container` (never the container itself). */
export function containerMembers(
  container: RoleNode,
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): RoleNode[] {
  if (container.shape === 'lane') {
    return nodes.filter(
      (node) => node.id !== container.id && laneForNode(node, nodes, sizeOf)?.id === container.id,
    );
  }
  if (container.shape !== 'frame') {
    return [];
  }
  const frameSize = sizeOf(container);
  return nodes.filter(
    (node) => node.id !== container.id && isInsideFrame(container, frameSize, node, sizeOf(node)),
  );
}

/**
 * Ids of the items that should move along with `movingIds` because they sit inside a moving
 * container (following nested containers). Excludes the moving items themselves and locked items.
 */
export function carriedNodeIds(
  movingIds: Iterable<string>,
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): string[] {
  const moving = new Set(movingIds);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const carried = new Set<string>();
  const queue = [...moving].filter((id) => {
    const node = byId.get(id);
    return node !== undefined && isContainer(node);
  });
  const expanded = new Set<string>();
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (expanded.has(id)) continue;
    expanded.add(id);
    const container = byId.get(id);
    if (!container) continue;
    for (const member of containerMembers(container, nodes, sizeOf)) {
      if (member.locked || moving.has(member.id) || carried.has(member.id)) continue;
      carried.add(member.id);
      if (isContainer(member)) queue.push(member.id);
    }
  }
  return [...carried];
}

export interface LayoutBlocks {
  /** The items to lay out: free items plus one entry per top-level frame. */
  units: RoleNode[];
  /** Frame id → items that move with it (keeping their offset to the frame). */
  members: Map<string, RoleNode[]>;
}

/**
 * Groups `scope` for arranging: each frame in scope becomes one block with its contents, so
 * auto-layout, packing and tidying move the frame as a unit. Frames nested inside another frame
 * in scope travel with the outer one. Contents are looked up in `allNodes`, so a selected frame
 * brings its unselected contents along.
 */
export function groupLayoutBlocks(
  scope: RoleNode[],
  allNodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): LayoutBlocks {
  const members = new Map<string, RoleNode[]>();
  const owned = new Set<string>();
  const frames = scope
    .filter((node) => node.shape === 'frame')
    // Biggest first, so an outer frame claims a nested frame before it can become a block.
    .sort((a, b) => {
      const sa = sizeOf(a);
      const sb = sizeOf(b);
      return sb.width * sb.height - sa.width * sa.height;
    });
  const byId = new Map(allNodes.map((node) => [node.id, node]));
  for (const frame of frames) {
    if (owned.has(frame.id)) continue;
    const contents = carriedNodeIds([frame.id], allNodes, sizeOf)
      .filter((id) => !owned.has(id))
      .map((id) => byId.get(id) as RoleNode);
    members.set(frame.id, contents);
    for (const node of contents) owned.add(node.id);
  }
  // A frame claimed by an outer frame is not a block of its own.
  for (const id of owned) members.delete(id);
  return { units: scope.filter((node) => !owned.has(node.id)), members };
}

/** Edges between layout units: an edge touching a frame's contents is attributed to the frame. */
export function blockEdges(edges: ConnectionEdge[], blocks: LayoutBlocks): ConnectionEdge[] {
  const ownerOf = new Map<string, string>();
  for (const [frameId, contents] of blocks.members) {
    for (const node of contents) ownerOf.set(node.id, frameId);
  }
  const seen = new Set<string>();
  const result: ConnectionEdge[] = [];
  for (const edge of edges) {
    const source = ownerOf.get(edge.source) ?? edge.source;
    const target = ownerOf.get(edge.target) ?? edge.target;
    const key = `${source}->${target}`;
    if (source === target || seen.has(key)) continue;
    seen.add(key);
    result.push({ ...edge, source, target });
  }
  return result;
}

/** Adds positions for frame contents so they follow their frame's move. */
export function expandBlockPositions(
  positions: Record<string, Position>,
  blocks: LayoutBlocks,
  allNodes: RoleNode[],
): Record<string, Position> {
  const result = { ...positions };
  const byId = new Map(allNodes.map((node) => [node.id, node]));
  for (const [frameId, contents] of blocks.members) {
    const frame = byId.get(frameId);
    const next = positions[frameId];
    if (!frame || !next) continue;
    const dx = next.x - frame.position.x;
    const dy = next.y - frame.position.y;
    if (dx === 0 && dy === 0) continue;
    for (const node of contents) {
      result[node.id] = { x: node.position.x + dx, y: node.position.y + dy };
    }
  }
  return result;
}

/** Drops moves that would take an item out of the swimlane it sits in (or into a different one). */
export function keepInLanes(
  positions: Record<string, Position>,
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): Record<string, Position> {
  if (!nodes.some(isLane)) return positions;
  const result: Record<string, Position> = {};
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const [id, position] of Object.entries(positions)) {
    const node = byId.get(id);
    if (!node || isLane(node)) {
      result[id] = position;
      continue;
    }
    const before = laneForNode(node, nodes, sizeOf)?.id ?? null;
    const after = laneForNode({ ...node, position }, nodes, sizeOf)?.id ?? null;
    if (before === after) result[id] = position;
  }
  return result;
}

export type SameSizeMode = 'width' | 'height' | 'both';

/**
 * The size every selected item gets for "Make same size": the largest rendered width / height in
 * the selection, so nothing is shrunk below its content.
 */
export function sameSizePatch(
  nodes: RoleNode[],
  mode: SameSizeMode,
  sizeOf: SizeOf = defaultSizeOf,
): { width?: number; height?: number } {
  if (nodes.length === 0) return {};
  const sizes = nodes.map(sizeOf);
  const patch: { width?: number; height?: number } = {};
  if (mode !== 'height') patch.width = Math.round(Math.max(...sizes.map((size) => size.width)));
  if (mode !== 'width') patch.height = Math.round(Math.max(...sizes.map((size) => size.height)));
  return patch;
}

/** Items "Make same size" applies to: everything except swimlanes and locked items. */
export function sizeableNodes(nodes: RoleNode[]): RoleNode[] {
  return nodes.filter((node) => !isLane(node) && !node.locked);
}
