import type { XYPosition } from '@xyflow/react';

import type { NodeBox } from './floatingEdge';

/* ---------- Bridges (line hops) where connections cross ---------- */

/** Radius of the small half-circle drawn where one line hops over another. */
export const BRIDGE_RADIUS = 5;

/** A hop drawn on segment `segment` (points[segment] → points[segment + 1]) at (x, y). */
export interface Bridge {
  segment: number;
  x: number;
  y: number;
}

export interface EdgePolyline {
  id: string;
  points: XYPosition[];
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boundsOf(points: XYPosition[]): Bounds {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const point of points) {
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.maxY = Math.max(bounds.maxY, point.y);
  }
  return bounds;
}

function boundsOverlap(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

/**
 * Where segment a1→a2 crosses segment b1→b2, or null. Crossings within `endGap` of any segment
 * end are ignored, so lines that merely meet at a shared card side or a corner do not hop.
 */
export function segmentCrossing(
  a1: XYPosition,
  a2: XYPosition,
  b1: XYPosition,
  b2: XYPosition,
  endGap = 0,
): XYPosition | null {
  const ax = a2.x - a1.x;
  const ay = a2.y - a1.y;
  const bx = b2.x - b1.x;
  const by = b2.y - b1.y;
  const denominator = ax * by - ay * bx;
  if (Math.abs(denominator) < 1e-9) {
    return null; // parallel or collinear
  }
  const t = ((b1.x - a1.x) * by - (b1.y - a1.y) * bx) / denominator;
  const u = ((b1.x - a1.x) * ay - (b1.y - a1.y) * ax) / denominator;
  const aLength = Math.hypot(ax, ay);
  const bLength = Math.hypot(bx, by);
  const tGap = aLength > 0 ? endGap / aLength : 1;
  const uGap = bLength > 0 ? endGap / bLength : 1;
  if (t <= tGap || t >= 1 - tGap || u <= uGap || u >= 1 - uGap) {
    return null;
  }
  return { x: a1.x + ax * t, y: a1.y + ay * t };
}

function isHorizontalish(a: XYPosition, b: XYPosition): boolean {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
}

/**
 * The hops line `mine` draws over the lines it crosses. Exactly one of two crossing lines hops:
 * the horizontal-ish segment when the other is vertical-ish, otherwise the line with the larger id.
 * Hops closer together than one hop width are merged into the first.
 */
export function computeBridges(
  mine: EdgePolyline,
  others: EdgePolyline[],
  radius = BRIDGE_RADIUS,
): Bridge[] {
  if (mine.points.length < 2) {
    return [];
  }
  const mineBounds = boundsOf(mine.points);
  const endGap = radius * 2;
  const bridges: Bridge[] = [];
  for (const other of others) {
    if (other.id === mine.id || other.points.length < 2) continue;
    if (!boundsOverlap(mineBounds, boundsOf(other.points))) continue;
    for (let segment = 0; segment < mine.points.length - 1; segment += 1) {
      const a1 = mine.points[segment];
      const a2 = mine.points[segment + 1];
      const mineHorizontal = isHorizontalish(a1, a2);
      for (let index = 0; index < other.points.length - 1; index += 1) {
        const b1 = other.points[index];
        const b2 = other.points[index + 1];
        const crossing = segmentCrossing(a1, a2, b1, b2, endGap);
        if (!crossing) continue;
        const otherHorizontal = isHorizontalish(b1, b2);
        const iHop = mineHorizontal === otherHorizontal ? mine.id > other.id : mineHorizontal;
        if (iHop) {
          bridges.push({ segment, x: crossing.x, y: crossing.y });
        }
      }
    }
  }
  return mergeCloseBridges(mine.points, bridges, radius);
}

function mergeCloseBridges(points: XYPosition[], bridges: Bridge[], radius: number): Bridge[] {
  const ordered = [...bridges].sort((a, b) => {
    if (a.segment !== b.segment) return a.segment - b.segment;
    const start = points[a.segment];
    return Math.hypot(a.x - start.x, a.y - start.y) - Math.hypot(b.x - start.x, b.y - start.y);
  });
  const result: Bridge[] = [];
  for (const bridge of ordered) {
    const last = result[result.length - 1];
    if (
      last &&
      last.segment === bridge.segment &&
      Math.hypot(bridge.x - last.x, bridge.y - last.y) < radius * 2.5
    ) {
      continue;
    }
    result.push(bridge);
  }
  return result;
}

/**
 * SVG commands drawing a straight run from `from` to `to` with a half-circle hop at each of
 * `hops` (points on that run). Hops too close to either end are skipped. Starts with ` L`/` A`,
 * so it appends to a path whose pen is at `from`.
 */
export function straightRunWithHops(
  from: XYPosition,
  to: XYPosition,
  hops: XYPosition[],
  radius = BRIDGE_RADIUS,
): string {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (hops.length === 0 || length === 0) {
    return ` L ${to.x},${to.y}`;
  }
  const ux = (to.x - from.x) / length;
  const uy = (to.y - from.y) / length;
  // Hops bulge up on horizontal runs and right on vertical ones, whichever way the line runs.
  let sweep = 0;
  if (ux > 1e-9 || (Math.abs(ux) <= 1e-9 && uy > 0)) {
    sweep = 1;
  }
  const ordered = hops
    .map((hop) => ({
      at: (hop.x - from.x) * ux + (hop.y - from.y) * uy,
      off: Math.abs((hop.x - from.x) * uy - (hop.y - from.y) * ux),
    }))
    // Only hops that really sit on this run (a stale hop from a moved line is dropped).
    .filter(({ at, off }) => off < 1 && at > radius + 1 && at < length - radius - 1)
    .sort((a, b) => a.at - b.at);
  let path = '';
  let lastEnd = -Infinity;
  for (const { at } of ordered) {
    if (at - radius < lastEnd) continue;
    const startX = from.x + ux * (at - radius);
    const startY = from.y + uy * (at - radius);
    const endX = from.x + ux * (at + radius);
    const endY = from.y + uy * (at + radius);
    path += ` L ${startX},${startY} A ${radius} ${radius} 0 0 ${sweep} ${endX},${endY}`;
    lastEnd = at + radius;
  }
  return `${path} L ${to.x},${to.y}`;
}

/* ---------- Labels that stay readable ---------- */

export interface LabelSize {
  width: number;
  height: number;
}

/** Text lines a connection's label badge shows (flow / value only when that option is on). */
export function edgeLabelLines(
  connection: { label: string; whatFlows: string; outcome: string },
  showEdgeFlow: boolean,
): string[] {
  return [
    connection.label,
    showEdgeFlow ? connection.whatFlows : '',
    showEdgeFlow ? connection.outcome : '',
  ].filter((line) => line.trim().length > 0);
}

/** Rough on-screen size of a connection's label badge from its text lines. */
export function estimateLabelSize(lines: string[]): LabelSize {
  const longest = lines.reduce((max, line) => Math.max(max, line.trim().length), 0);
  return {
    width: Math.min(240, Math.max(40, longest * 6.5 + 22)),
    height: 10 + Math.max(1, lines.length) * 15,
  };
}

const LABEL_GAP = 6;

function labelHitsBox(center: XYPosition, size: LabelSize, box: NodeBox): boolean {
  const halfW = size.width / 2 + LABEL_GAP;
  const halfH = size.height / 2 + LABEL_GAP;
  return (
    center.x + halfW > box.x &&
    center.x - halfW < box.x + box.width &&
    center.y + halfH > box.y &&
    center.y - halfH < box.y + box.height
  );
}

/** Line (and arrowhead) kept visible on each side of a label before it moves beside the line. */
export const MIN_VISIBLE_LINE = 24;

/**
 * When a connection is too short to show its label *and* the line with its arrowheads, the label
 * moves just beside the line (perpendicular to it), so the direction can always be read.
 * Returns the label centre unchanged when there is room, or when it already sits off the line.
 */
export function keepArrowVisibleBesideLabel(
  label: XYPosition,
  size: LabelSize,
  from: XYPosition,
  to: XYPosition,
  clearance = MIN_VISIBLE_LINE,
): XYPosition {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return label;
  }
  const ux = dx / length;
  const uy = dy / length;
  const extentAlong = Math.abs(ux) * size.width + Math.abs(uy) * size.height;
  if (length >= extentAlong + 2 * clearance) {
    return label;
  }
  const nx = -uy;
  const ny = ux;
  const offset = (label.x - from.x) * nx + (label.y - from.y) * ny;
  const halfAcross = Math.abs(nx) * (size.width / 2) + Math.abs(ny) * (size.height / 2) + LABEL_GAP;
  if (Math.abs(offset) >= halfAcross) {
    return label;
  }
  const shift = (offset < 0 ? -halfAcross : halfAcross) - offset;
  return { x: label.x + nx * shift, y: label.y + ny * shift };
}

/** The point `fraction` of the way along a polyline, by length. */
export function pointAlongPolyline(points: XYPosition[], fraction: number): XYPosition {
  const lengths = points
    .slice(1)
    .map((point, index) => Math.hypot(point.x - points[index].x, point.y - points[index].y));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let remaining = Math.max(0, Math.min(1, fraction)) * total;
  for (let index = 0; index < lengths.length; index += 1) {
    if (remaining <= lengths[index] && lengths[index] > 0) {
      const ratio = remaining / lengths[index];
      return {
        x: points[index].x + (points[index + 1].x - points[index].x) * ratio,
        y: points[index].y + (points[index + 1].y - points[index].y) * ratio,
      };
    }
    remaining -= lengths[index];
  }
  return points[points.length - 1] ?? { x: 0, y: 0 };
}

const ALONG_FRACTIONS = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8];

interface LabelPlacementInput {
  /** Where the label would sit by default. */
  anchor: XYPosition;
  size: LabelSize;
  /** Cards the label must not cover. */
  boxes: NodeBox[];
  /** The line's points when it is a polyline, so the label can slide along it. */
  polyline?: XYPosition[] | null;
  /** Direction of the line at the label (used to step sideways); defaults to horizontal. */
  direction?: XYPosition;
}

/**
 * Keeps a label off cards: the default spot when it is clear, else the nearest clear spot sliding
 * along the line, else stepping sideways from it. Returns the default when nothing is clear.
 */
export function placeLabelClear({
  anchor,
  size,
  boxes,
  polyline,
  direction = { x: 1, y: 0 },
}: LabelPlacementInput): XYPosition {
  const isClear = (point: XYPosition): boolean =>
    !boxes.some((box) => labelHitsBox(point, size, box));
  if (boxes.length === 0 || isClear(anchor)) {
    return anchor;
  }
  if (polyline && polyline.length >= 2) {
    const along = ALONG_FRACTIONS.map((fraction) => pointAlongPolyline(polyline, fraction)).sort(
      (a, b) =>
        Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y),
    );
    const clearAlong = along.find(isClear);
    if (clearAlong) {
      return clearAlong;
    }
  }
  const length = Math.hypot(direction.x, direction.y) || 1;
  const normal = { x: -direction.y / length, y: direction.x / length };
  const step =
    Math.abs(normal.x) * (size.width / 2) + Math.abs(normal.y) * (size.height / 2) + LABEL_GAP * 2;
  for (let k = 1; k <= 4; k += 1) {
    for (const sign of [1, -1]) {
      const candidate = {
        x: anchor.x + normal.x * step * k * sign,
        y: anchor.y + normal.y * step * k * sign,
      };
      if (isClear(candidate)) {
        return candidate;
      }
    }
  }
  return anchor;
}

/* ---------- Waypoints ---------- */

/** Distance along a polyline to the point on it nearest to `point`. */
export function distanceAlongPolyline(points: XYPosition[], point: XYPosition): number {
  let best = Infinity;
  let bestAt = 0;
  let travelled = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const length = Math.sqrt(lengthSquared);
    let t = 0;
    if (lengthSquared > 0) {
      t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
    }
    const distance = Math.hypot(a.x + dx * t - point.x, a.y + dy * t - point.y);
    if (distance < best) {
      best = distance;
      bestAt = travelled + length * t;
    }
    travelled += length;
  }
  return bestAt;
}

/** Index at which a new waypoint at `point` (on `route`) goes, keeping waypoints in route order. */
export function waypointInsertIndex(
  route: XYPosition[],
  waypoints: XYPosition[],
  point: XYPosition,
): number {
  const at = distanceAlongPolyline(route, point);
  return waypoints.filter((waypoint) => distanceAlongPolyline(route, waypoint) < at).length;
}

/* ---------- Reconnecting a dragged end ---------- */

export interface CardBox {
  id: string;
  box: NodeBox;
}

/** The card under `point`; the smallest one wins so a card inside a bigger one can be picked. */
export function pickCardAt(cards: CardBox[], point: XYPosition): CardBox | null {
  let best: CardBox | null = null;
  for (const card of cards) {
    const { box } = card;
    const inside =
      point.x >= box.x &&
      point.x <= box.x + box.width &&
      point.y >= box.y &&
      point.y <= box.y + box.height;
    if (inside && (!best || box.width * box.height < best.box.width * best.box.height)) {
      best = card;
    }
  }
  return best;
}
