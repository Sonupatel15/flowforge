import type { Position, RoleNode } from '@flowforge/shared';
import { NODE_SHAPE_META } from '@flowforge/shared';

/**
 * Swimlanes are nodes with shape "lane": horizontal bands, one per actor (team, role, system).
 * A node belongs to the lane that contains its top-left corner (same rule as frames). Lanes that
 * share an x position and touch vertically form a stack: they share one width, and when a lane
 * grows taller every lane below it — with its members — shifts down.
 */

export const LANE_PADDING = 32;
/** Space kept clear on the left of a lane for its vertical header. */
export const LANE_HEADER_WIDTH = 48;
const MIN_LANE_HEIGHT = 120;
const STACK_TOLERANCE = 12;

export interface Size {
  width: number;
  height: number;
}

export type SizeOf = (node: RoleNode) => Size;

export function isLane(node: Pick<RoleNode, 'shape'>): boolean {
  return node.shape === 'lane';
}

/** Stored size, falling back to the shape's default size. */
export function defaultSizeOf(node: RoleNode): Size {
  const meta = NODE_SHAPE_META[node.shape ?? 'card'] ?? NODE_SHAPE_META.card;
  return { width: node.width ?? meta.defaultWidth, height: node.height ?? meta.defaultHeight };
}

function contains(lane: RoleNode, size: Size, point: Position): boolean {
  return (
    point.x >= lane.position.x &&
    point.y >= lane.position.y &&
    point.x <= lane.position.x + size.width &&
    point.y <= lane.position.y + size.height
  );
}

/** The lane a node sits in (the smallest one when lanes overlap), or null. */
export function laneForNode(
  node: RoleNode,
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): RoleNode | null {
  if (isLane(node)) return null;
  let best: RoleNode | null = null;
  let bestArea = Infinity;
  for (const lane of nodes) {
    if (!isLane(lane)) continue;
    const size = sizeOf(lane);
    if (contains(lane, size, node.position)) {
      const area = size.width * size.height;
      if (area < bestArea) {
        best = lane;
        bestArea = area;
      }
    }
  }
  return best;
}

/** Lane id → member nodes (non-lane nodes whose top-left is inside the lane). */
export function laneMembership(
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
): Map<string, RoleNode[]> {
  const result = new Map<string, RoleNode[]>();
  for (const node of nodes) {
    if (isLane(node)) result.set(node.id, []);
  }
  for (const node of nodes) {
    const lane = laneForNode(node, nodes, sizeOf);
    if (lane) result.get(lane.id)?.push(node);
  }
  return result;
}

/** Lanes grouped into vertical stacks, each sorted top to bottom. */
export function laneStacks(nodes: RoleNode[], sizeOf: SizeOf = defaultSizeOf): RoleNode[][] {
  const lanes = nodes.filter(isLane).sort((a, b) => a.position.y - b.position.y);
  const stacks: RoleNode[][] = [];
  for (const lane of lanes) {
    const stack = stacks.find((candidate) => {
      const last = candidate[candidate.length - 1];
      return (
        Math.abs(last.position.x - lane.position.x) <= STACK_TOLERANCE &&
        Math.abs(last.position.y + sizeOf(last).height - lane.position.y) <= STACK_TOLERANCE
      );
    });
    if (stack) stack.push(lane);
    else stacks.push([lane]);
  }
  return stacks;
}

export interface LaneFitResult {
  /** New sizes for lanes that changed. */
  sizes: Record<string, Size>;
  /** New positions for lanes and nodes shifted down by a growing lane above them. */
  positions: Record<string, Position>;
}

/**
 * Grows lanes so their members fit (with padding) and keeps stacks aligned: equal widths,
 * lanes touching, members moving with their lane. With `shrink`, lanes also shrink to fit.
 */
export function fitLanes(
  nodes: RoleNode[],
  sizeOf: SizeOf = defaultSizeOf,
  options: { shrink?: boolean } = {},
): LaneFitResult {
  const membership = laneMembership(nodes, sizeOf);
  const sizes: Record<string, Size> = {};
  const positions: Record<string, Position> = {};

  for (const stack of laneStacks(nodes, sizeOf)) {
    const x = stack[0].position.x;
    let width = 0;
    const heights: number[] = [];
    for (const lane of stack) {
      const current = sizeOf(lane);
      let neededWidth = LANE_HEADER_WIDTH + LANE_PADDING * 2;
      let neededHeight = MIN_LANE_HEIGHT;
      for (const member of membership.get(lane.id) ?? []) {
        const size = sizeOf(member);
        neededWidth = Math.max(
          neededWidth,
          member.position.x + size.width - lane.position.x + LANE_PADDING,
        );
        neededHeight = Math.max(
          neededHeight,
          member.position.y + size.height - lane.position.y + LANE_PADDING,
        );
      }
      width = Math.max(width, options.shrink ? neededWidth : Math.max(current.width, neededWidth));
      heights.push(options.shrink ? neededHeight : Math.max(current.height, neededHeight));
    }

    let y = stack[0].position.y;
    stack.forEach((lane, index) => {
      const current = sizeOf(lane);
      const height = Math.round(heights[index]);
      const roundedWidth = Math.round(width);
      if (current.width !== roundedWidth || current.height !== height) {
        sizes[lane.id] = { width: roundedWidth, height };
      }
      const dy = Math.round(y - lane.position.y);
      if (dy !== 0 || lane.position.x !== x) {
        positions[lane.id] = { x, y: Math.round(y) };
        for (const member of membership.get(lane.id) ?? []) {
          positions[member.id] = { x: member.position.x, y: member.position.y + dy };
        }
      }
      y += height;
    });
  }
  return { sizes, positions };
}

export interface LaneBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * When one lane of a stack is resized to `box`, the other lanes in that stack take the same left
 * edge and width, so the whole stack stretches (or shrinks) together. `nodes` is the state before
 * the resize. Returns the new position and width of every other lane in the stack.
 */
export function stackResizeFor(
  nodes: RoleNode[],
  laneId: string,
  box: LaneBox,
  sizeOf: SizeOf = defaultSizeOf,
): Record<string, { position: Position; width: number }> {
  const stack = laneStacks(nodes, sizeOf).find((candidate) =>
    candidate.some((lane) => lane.id === laneId),
  );
  const result: Record<string, { position: Position; width: number }> = {};
  if (!stack) return result;
  const x = Math.round(box.x);
  const width = Math.round(box.width);
  for (const lane of stack) {
    if (lane.id === laneId || lane.locked) continue;
    if (lane.position.x !== x || sizeOf(lane).width !== width) {
      result[lane.id] = { position: { x, y: lane.position.y }, width };
    }
  }
  return result;
}

/** Position and width for a new lane: appended below the last stack, or `fallback` if none. */
export function nextLanePlacement(
  nodes: RoleNode[],
  fallback: Position,
  sizeOf: SizeOf = defaultSizeOf,
): { position: Position; width: number } {
  const stacks = laneStacks(nodes, sizeOf);
  const last = stacks[stacks.length - 1];
  if (!last) {
    return { position: fallback, width: NODE_SHAPE_META.lane.defaultWidth };
  }
  const bottom = last[last.length - 1];
  const size = sizeOf(bottom);
  return {
    position: { x: bottom.position.x, y: bottom.position.y + size.height },
    width: size.width,
  };
}
