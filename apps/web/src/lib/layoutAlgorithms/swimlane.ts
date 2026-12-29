import type { ConnectionEdge, Position, RoleNode } from '@flowforge/shared';

import { containerMembers } from '../containers';
import { computeAutoLayout, type LayoutDirection, type NodeSize } from '../layout';
import {
  defaultSizeOf,
  isLane,
  LANE_HEADER_WIDTH,
  LANE_PADDING,
  laneMembership,
  type SizeOf,
} from '../swimlanes';

export interface SwimlaneLayoutResult {
  /** New top-left positions for lane members. */
  positions: Record<string, Position>;
  /** New sizes for lanes that must grow to fit their laid-out members. */
  laneSizes: Record<string, { width: number; height: number }>;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Members laid out as one unit: frames carry the items inside them, so only members that are not
 * inside another member frame are units. Returns unit id → ids moved along with it.
 */
function layoutUnits(members: RoleNode[], sizeOf: SizeOf): Map<string, string[]> {
  const carried = new Map<string, string[]>();
  const inside = new Set<string>();
  for (const member of members) {
    if (member.shape !== 'frame') continue;
    const contents = containerMembers(member, members, sizeOf).map((node) => node.id);
    carried.set(member.id, contents);
    for (const id of contents) inside.add(id);
  }
  const units = new Map<string, string[]>();
  for (const member of members) {
    if (!inside.has(member.id)) units.set(member.id, carried.get(member.id) ?? []);
  }
  return units;
}

/**
 * Lays out each swimlane's members with dagre in `direction`, using only the connections between
 * members of that lane, and places them inside the lane clear of its header and padding. Lanes
 * keep their order and position; a lane that must grow reports its new size (callers apply it and
 * re-fit lane stacks). Nodes outside every lane are not moved, and cross-lane connections do not
 * affect placement.
 */
export function computeSwimlaneLayout(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  sizes: Map<string, NodeSize> | undefined,
  direction: LayoutDirection,
): SwimlaneLayoutResult {
  const sizeOf: SizeOf = (node) => sizes?.get(node.id) ?? defaultSizeOf(node);
  const membership = laneMembership(nodes, sizeOf);
  const positions: Record<string, Position> = {};
  const laneSizes: SwimlaneLayoutResult['laneSizes'] = {};

  for (const lane of nodes.filter(isLane)) {
    const members = membership.get(lane.id) ?? [];
    if (members.length === 0) continue;

    const units = layoutUnits(members, sizeOf);
    const unitOf = new Map<string, string>();
    for (const [unitId, carried] of units) {
      unitOf.set(unitId, unitId);
      for (const id of carried) unitOf.set(id, unitId);
    }
    const unitNodes = members.filter((member) => units.has(member.id));
    const unitSizes = new Map(unitNodes.map((node) => [node.id, sizeOf(node)]));
    // Connections to items inside a frame count as connections to the frame.
    const laneEdges: ConnectionEdge[] = [];
    for (const edge of edges) {
      const source = unitOf.get(edge.source);
      const target = unitOf.get(edge.target);
      if (source && target && source !== target) laneEdges.push({ ...edge, source, target });
    }

    const laidOut = computeAutoLayout(unitNodes, laneEdges, direction, unitSizes);
    const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const node of unitNodes) {
      const position = laidOut[node.id];
      const size = unitSizes.get(node.id) ?? sizeOf(node);
      bounds.minX = Math.min(bounds.minX, position.x);
      bounds.minY = Math.min(bounds.minY, position.y);
      bounds.maxX = Math.max(bounds.maxX, position.x + size.width);
      bounds.maxY = Math.max(bounds.maxY, position.y + size.height);
    }
    const contentWidth = bounds.maxX - bounds.minX;
    const contentHeight = bounds.maxY - bounds.minY;

    const current = sizeOf(lane);
    const width = Math.max(current.width, Math.round(LANE_HEADER_WIDTH + LANE_PADDING * 2 + contentWidth));
    const height = Math.max(current.height, Math.round(LANE_PADDING * 2 + contentHeight));
    if (width !== current.width || height !== current.height) {
      laneSizes[lane.id] = { width, height };
    }

    // Content starts right of the header and is centred vertically in the band.
    const originX = lane.position.x + LANE_HEADER_WIDTH + LANE_PADDING;
    const originY = lane.position.y + Math.max(LANE_PADDING, (height - contentHeight) / 2);
    const byId = new Map(members.map((member) => [member.id, member]));
    for (const node of unitNodes) {
      const position = laidOut[node.id];
      const x = Math.round(originX + position.x - bounds.minX);
      const y = Math.round(originY + position.y - bounds.minY);
      positions[node.id] = { x, y };
      const dx = x - node.position.x;
      const dy = y - node.position.y;
      for (const id of units.get(node.id) ?? []) {
        const inner = byId.get(id);
        if (inner) positions[id] = { x: inner.position.x + dx, y: inner.position.y + dy };
      }
    }
  }
  return { positions, laneSizes };
}
