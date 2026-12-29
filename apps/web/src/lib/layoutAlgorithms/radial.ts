import type { ConnectionEdge, Position, RoleNode } from '@flowforge/shared';

import { isContainer } from '../containers';
import { DEFAULT_NODE_SIZE, type NodeSize } from '../layout';

/**
 * Radial (mind-map / hub) layout: the root sits in the middle and every other node goes on a ring
 * around it, one ring per hop from the root. Each child takes an angular slice of its parent's
 * slice, sized by how many leaves hang below it, so branches stay together.
 */

export interface RadialLayoutOptions {
  /** Node to put in the middle; defaults to the most connected node. */
  rootId?: string;
  /** Minimum clear space between two neighbouring rings. */
  ringGap?: number;
}

export const RADIAL_RING_GAP = 80;
/** Minimum clear space between two neighbouring nodes on the same ring. */
const RADIAL_NODE_GAP = 32;
/** Horizontal space between disconnected groups. */
const COMPONENT_GAP = 120;

interface Point {
  x: number;
  y: number;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Text labels are annotations; sticky notes only take part when they are connected. */
function isRadialCandidate(node: RoleNode, connected: Set<string>): boolean {
  if (isContainer(node) || node.shape === 'text') return false;
  return node.shape !== 'sticky' || connected.has(node.id);
}

/** Undirected neighbour lists, each sorted by the nodes' order so the result is deterministic. */
function buildAdjacency(ids: string[], edges: ConnectionEdge[]): Map<string, string[]> {
  const index = new Map(ids.map((id, position) => [id, position]));
  const neighbours = new Map<string, Set<string>>(ids.map((id) => [id, new Set<string>()]));
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    if (!index.has(edge.source) || !index.has(edge.target)) continue;
    neighbours.get(edge.source)?.add(edge.target);
    neighbours.get(edge.target)?.add(edge.source);
  }
  const adjacency = new Map<string, string[]>();
  for (const [id, set] of neighbours) {
    adjacency.set(id, [...set].sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0)));
  }
  return adjacency;
}

/** The most connected id (first one wins ties). */
function mostConnected(ids: string[], adjacency: Map<string, string[]>): string {
  let best = ids[0];
  for (const id of ids) {
    if ((adjacency.get(id)?.length ?? 0) > (adjacency.get(best)?.length ?? 0)) best = id;
  }
  return best;
}

/** Ids reachable from `start`, in breadth-first order. */
function componentOf(start: string, adjacency: Map<string, string[]>): string[] {
  const seen = new Set([start]);
  const order = [start];
  for (let cursor = 0; cursor < order.length; cursor += 1) {
    for (const next of adjacency.get(order[cursor]) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      order.push(next);
    }
  }
  return order;
}

function halfDiagonal(size: NodeSize): number {
  return Math.hypot(size.width, size.height) / 2;
}

/** Centres of one connected group around (0, 0), with `root` at the origin. */
function layoutComponent(
  root: string,
  adjacency: Map<string, string[]>,
  sizeOf: (id: string) => NodeSize,
  ringGap: number,
): Map<string, Point> {
  // Breadth-first spanning tree.
  const depth = new Map<string, number>([[root, 0]]);
  const children = new Map<string, string[]>();
  const order = [root];
  for (let cursor = 0; cursor < order.length; cursor += 1) {
    const id = order[cursor];
    const kids: string[] = [];
    for (const next of adjacency.get(id) ?? []) {
      if (depth.has(next)) continue;
      depth.set(next, (depth.get(id) ?? 0) + 1);
      kids.push(next);
      order.push(next);
    }
    children.set(id, kids);
  }

  // Leaves below each node decide how wide its slice is.
  const weight = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const kids = children.get(id) ?? [];
    weight.set(id, kids.length === 0 ? 1 : kids.reduce((sum, kid) => sum + (weight.get(kid) ?? 1), 0));
  }

  // Slices start on the left, so a lone child lands to the right of the root.
  const angle = new Map<string, number>();
  const slices = new Map<string, [number, number]>([[root, [-Math.PI, Math.PI]]]);
  for (const id of order) {
    const [start, end] = slices.get(id) ?? [0, 0];
    const kids = children.get(id) ?? [];
    const total = weight.get(id) ?? 1;
    let cursor = start;
    for (const kid of kids) {
      const span = ((end - start) * (weight.get(kid) ?? 1)) / total;
      slices.set(kid, [cursor, cursor + span]);
      angle.set(kid, cursor + span / 2);
      cursor += span;
    }
  }

  const rings: string[][] = [];
  for (const id of order) {
    const ring = depth.get(id) ?? 0;
    (rings[ring] ??= []).push(id);
  }

  const centres = new Map<string, Point>([[root, { x: 0, y: 0 }]]);
  let previousRadius = 0;
  let previousExtent = halfDiagonal(sizeOf(root));
  for (let ring = 1; ring < rings.length; ring += 1) {
    const ids = [...rings[ring]].sort((a, b) => (angle.get(a) ?? 0) - (angle.get(b) ?? 0));
    const extent = Math.max(...ids.map((id) => halfDiagonal(sizeOf(id))));
    // Clear of the previous ring (bounding circles cannot touch)...
    let radius = previousRadius + previousExtent + extent + ringGap;
    if (ids.length > 1) {
      // ...and wide enough that the closest two nodes on this ring keep their distance.
      const angles = ids.map((id) => angle.get(id) ?? 0);
      let smallestGap = 2 * Math.PI - (angles[angles.length - 1] - angles[0]);
      for (let index = 1; index < angles.length; index += 1) {
        smallestGap = Math.min(smallestGap, angles[index] - angles[index - 1]);
      }
      const separation = 2 * extent + RADIAL_NODE_GAP;
      const chordFactor = 2 * Math.sin(Math.min(smallestGap, Math.PI) / 2);
      if (chordFactor > 0) radius = Math.max(radius, separation / chordFactor);
    }
    for (const id of ids) {
      const theta = angle.get(id) ?? 0;
      centres.set(id, { x: radius * Math.cos(theta), y: radius * Math.sin(theta) });
    }
    previousRadius = radius;
    previousExtent = extent;
  }
  return centres;
}

function boundsOf(centres: Map<string, Point>, sizeOf: (id: string) => NodeSize): Bounds {
  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [id, centre] of centres) {
    const size = sizeOf(id);
    bounds.minX = Math.min(bounds.minX, centre.x - size.width / 2);
    bounds.minY = Math.min(bounds.minY, centre.y - size.height / 2);
    bounds.maxX = Math.max(bounds.maxX, centre.x + size.width / 2);
    bounds.maxY = Math.max(bounds.maxY, centre.y + size.height / 2);
  }
  return bounds;
}

/**
 * Returns top-left positions for a radial layout centred on the root's current centre, so the
 * diagram does not jump across the canvas. Disconnected groups get their own small radial layout,
 * placed in a row to the right of the main group. Containers (lanes, frames), text labels and
 * unconnected sticky notes are left alone and not returned.
 */
export function computeRadialLayout(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  sizes: Map<string, NodeSize> = new Map(),
  options: RadialLayoutOptions = {},
): Record<string, Position> {
  const connected = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
  const candidates = nodes.filter((node) => isRadialCandidate(node, connected));
  if (candidates.length === 0) return {};

  const ids = candidates.map((node) => node.id);
  const byId = new Map(candidates.map((node) => [node.id, node]));
  const sizeOf = (id: string): NodeSize => sizes.get(id) ?? DEFAULT_NODE_SIZE;
  const ringGap = options.ringGap ?? RADIAL_RING_GAP;
  const adjacency = buildAdjacency(ids, edges);

  const mainRoot =
    options.rootId !== undefined && byId.has(options.rootId) ? options.rootId : mostConnected(ids, adjacency);
  const rootNode = byId.get(mainRoot) as RoleNode;
  const rootSize = sizeOf(mainRoot);
  const anchor: Point = {
    x: rootNode.position.x + rootSize.width / 2,
    y: rootNode.position.y + rootSize.height / 2,
  };

  const positions: Record<string, Position> = {};
  const place = (centres: Map<string, Point>, offset: Point): void => {
    for (const [id, centre] of centres) {
      const size = sizeOf(id);
      positions[id] = {
        x: Math.round(centre.x + offset.x - size.width / 2),
        y: Math.round(centre.y + offset.y - size.height / 2),
      };
    }
  };

  const mainCentres = layoutComponent(mainRoot, adjacency, sizeOf, ringGap);
  place(mainCentres, anchor);
  const mainBounds = boundsOf(mainCentres, sizeOf);
  const placed = new Set(mainCentres.keys());

  // Remaining groups sit in a row to the right, top-aligned with the main group.
  let cursorX = anchor.x + mainBounds.maxX + COMPONENT_GAP;
  const top = anchor.y + mainBounds.minY;
  for (const id of ids) {
    if (placed.has(id)) continue;
    const members = componentOf(id, adjacency);
    const root = mostConnected(members, adjacency);
    const centres = layoutComponent(root, adjacency, sizeOf, ringGap);
    const bounds = boundsOf(centres, sizeOf);
    place(centres, { x: cursorX - bounds.minX, y: top - bounds.minY });
    cursorX += bounds.maxX - bounds.minX + COMPONENT_GAP;
    for (const member of members) placed.add(member);
  }
  return positions;
}
