import type { AnchorSide, EdgeAnchor } from '@flowforge/shared';
import type { XYPosition } from '@xyflow/react';

import { type Bridge, straightRunWithHops } from './edgeGeometry';
import { anchorPoint, type NodeBox } from './floatingEdge';

/** Gap kept between a routed line and the cards it goes around. */
export const ROUTE_MARGIN = 20;

const BEND_PENALTY = 40;
/** Cards further than this outside the two endpoints' area are ignored when routing. */
const CORRIDOR_PADDING = 400;
const MAX_OBSTACLES = 60;

type Direction = 0 | 1 | 2 | 3; // right, down, left, up
const STEP: Record<Direction, XYPosition> = {
  0: { x: 1, y: 0 },
  1: { x: 0, y: 1 },
  2: { x: -1, y: 0 },
  3: { x: 0, y: -1 },
};
const SIDE_DIRECTION: Record<AnchorSide, Direction> = { right: 0, bottom: 1, left: 2, top: 3 };

function centerOf(box: NodeBox): XYPosition {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function sideMidpoint(box: NodeBox, side: AnchorSide): XYPosition {
  return anchorPoint(box, { side, offset: 0.5 });
}

function inflate(box: NodeBox, by: number): NodeBox {
  return { x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 };
}

function strictlyInside(box: NodeBox, point: XYPosition): boolean {
  return (
    point.x > box.x &&
    point.x < box.x + box.width &&
    point.y > box.y &&
    point.y < box.y + box.height
  );
}

/** True when an axis-aligned segment passes through the inside of a box (touching its border is fine). */
function segmentCrossesBox(a: XYPosition, b: XYPosition, box: NodeBox): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return minX < box.x + box.width && maxX > box.x && minY < box.y + box.height && maxY > box.y;
}

/**
 * True when a straight line at any angle passes through the inside of one of the boxes
 * (Liang–Barsky clipping against each box). Used to decide whether a line needs re-routing.
 */
export function lineCrossesBoxes(a: XYPosition, b: XYPosition, boxes: NodeBox[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return boxes.some((box) => {
    let t0 = 0;
    let t1 = 1;
    const edges: Array<[number, number]> = [
      [-dx, a.x - box.x],
      [dx, box.x + box.width - a.x],
      [-dy, a.y - box.y],
      [dy, box.y + box.height - a.y],
    ];
    for (const [p, q] of edges) {
      if (p === 0) {
        if (q <= 0) return false;
        continue;
      }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 >= t1) return false;
    }
    return true;
  });
}

/** True when any leg of a right-angled polyline runs through one of the boxes. */
export function polylineCrossesBoxes(points: XYPosition[], boxes: NodeBox[]): boolean {
  for (let index = 1; index < points.length; index += 1) {
    for (const box of boxes) {
      if (segmentCrossesBox(points[index - 1], points[index], box)) {
        return true;
      }
    }
  }
  return false;
}

function between(a: number, value: number, b: number): boolean {
  return Math.min(a, b) <= value && value <= Math.max(a, b);
}

/**
 * Drops repeated points and points in the middle of a straight run. A point where the line
 * doubles back on itself (e.g. a waypoint at the end of a spur) is kept.
 */
export function simplifyPolyline(points: XYPosition[]): XYPosition[] {
  const result: XYPosition[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last && last.x === point.x && last.y === point.y) {
      continue;
    }
    const beforeLast = result[result.length - 2];
    if (
      last &&
      beforeLast &&
      ((beforeLast.x === last.x && last.x === point.x && between(beforeLast.y, last.y, point.y)) ||
        (beforeLast.y === last.y && last.y === point.y && between(beforeLast.x, last.x, point.x)))
    ) {
      result[result.length - 1] = point;
      continue;
    }
    result.push(point);
  }
  return result;
}

/**
 * SVG path through `points` with softly rounded corners. The label sits on the middle of
 * segment `labelSegment`, or of the longest segment when not given. `bridges` add a small hop on
 * their segment where this line crosses another one.
 */
export function buildRoundedPolylinePath(
  points: XYPosition[],
  radius = 10,
  labelSegment?: number,
  bridges: Bridge[] = [],
): [string, number, number] {
  if (points.length < 2) {
    const only = points[0] ?? { x: 0, y: 0 };
    return [`M ${only.x},${only.y}`, only.x, only.y];
  }
  const lengths = points
    .slice(1)
    .map((point, index) => Math.hypot(point.x - points[index].x, point.y - points[index].y));
  const hopsOn = (segment: number): XYPosition[] =>
    bridges.filter((bridge) => bridge.segment === segment);
  let path = `M ${points[0].x},${points[0].y}`;
  let pen = points[0];
  for (let index = 1; index < points.length - 1; index += 1) {
    const corner = points[index];
    const r = Math.min(radius, lengths[index - 1] / 2, lengths[index] / 2);
    const toward = (from: XYPosition, length: number): XYPosition =>
      length === 0
        ? corner
        : {
            x: corner.x + ((from.x - corner.x) / length) * r,
            y: corner.y + ((from.y - corner.y) / length) * r,
          };
    const before = toward(points[index - 1], lengths[index - 1]);
    const after = toward(points[index + 1], lengths[index]);
    path += straightRunWithHops(pen, before, hopsOn(index - 1));
    path += ` Q ${corner.x},${corner.y} ${after.x},${after.y}`;
    pen = after;
  }
  const last = points[points.length - 1];
  path += straightRunWithHops(pen, last, hopsOn(points.length - 2));

  let segment = labelSegment ?? -1;
  if (segment < 0 || segment >= lengths.length) {
    segment = lengths.reduce((best, length, index) => (length > lengths[best] ? index : best), 0);
  }
  const a = points[segment];
  const b = points[segment + 1];
  return [path, (a.x + b.x) / 2, (a.y + b.y) / 2];
}

/* ---------- Z-shape: two bends around a movable middle segment ---------- */

export interface ZShapeRoute {
  points: XYPosition[];
  /** `hvh` = horizontal, vertical middle, horizontal; `vhv` = the reverse. */
  orientation: 'hvh' | 'vhv';
}

/** Sides a Z-route leaves / enters by, for each orientation and travel direction. */
const Z_SIDES: Record<'hvh' | 'vhv', Record<'forward' | 'backward', [AnchorSide, AnchorSide]>> = {
  hvh: { forward: ['right', 'left'], backward: ['left', 'right'] },
  vhv: { forward: ['bottom', 'top'], backward: ['top', 'bottom'] },
};

function zPoints(
  orientation: 'hvh' | 'vhv',
  sourcePoint: XYPosition,
  targetPoint: XYPosition,
  middle: number,
): XYPosition[] {
  if (orientation === 'hvh') {
    return [
      sourcePoint,
      { x: middle, y: sourcePoint.y },
      { x: middle, y: targetPoint.y },
      targetPoint,
    ];
  }
  return [
    sourcePoint,
    { x: sourcePoint.x, y: middle },
    { x: targetPoint.x, y: middle },
    targetPoint,
  ];
}

/**
 * Z-shaped route: leave the source, run a middle segment across, and enter the target parallel to
 * how it left. `middle` (a dragged handle) moves the middle segment; without it, the middle sits
 * half-way, shifted to the nearest spot that clears `obstacles` when the half-way line hits one.
 * Returns null when the boxes overlap on both axes.
 */
export function computeZShapeRoute(
  sourceBox: NodeBox,
  targetBox: NodeBox,
  sourceAnchor?: EdgeAnchor | null,
  targetAnchor?: EdgeAnchor | null,
  middle?: XYPosition | null,
  obstacles: NodeBox[] = [],
): ZShapeRoute | null {
  const sourceCenter = centerOf(sourceBox);
  const targetCenter = centerOf(targetBox);
  const separatedX =
    sourceBox.x + sourceBox.width <= targetBox.x || targetBox.x + targetBox.width <= sourceBox.x;
  const separatedY =
    sourceBox.y + sourceBox.height <= targetBox.y || targetBox.y + targetBox.height <= sourceBox.y;

  let orientation: 'hvh' | 'vhv';
  if (sourceAnchor) {
    orientation = sourceAnchor.side === 'left' || sourceAnchor.side === 'right' ? 'hvh' : 'vhv';
  } else if (targetAnchor) {
    orientation = targetAnchor.side === 'left' || targetAnchor.side === 'right' ? 'hvh' : 'vhv';
  } else if (
    separatedX &&
    (!separatedY ||
      Math.abs(targetCenter.x - sourceCenter.x) >= Math.abs(targetCenter.y - sourceCenter.y))
  ) {
    orientation = 'hvh';
  } else if (separatedY) {
    orientation = 'vhv';
  } else {
    return null;
  }

  const forward =
    orientation === 'hvh' ? targetCenter.x >= sourceCenter.x : targetCenter.y >= sourceCenter.y;
  const [sourceSide, targetSide] = Z_SIDES[orientation][forward ? 'forward' : 'backward'];
  const sourcePoint = sourceAnchor
    ? anchorPoint(sourceBox, sourceAnchor)
    : sideMidpoint(sourceBox, sourceSide);
  const targetPoint = targetAnchor
    ? anchorPoint(targetBox, targetAnchor)
    : sideMidpoint(targetBox, targetSide);

  const axis = orientation === 'hvh' ? 'x' : 'y';
  if (middle) {
    return { orientation, points: zPoints(orientation, sourcePoint, targetPoint, middle[axis]) };
  }

  const from = sourcePoint[axis];
  const to = targetPoint[axis];
  const halfway = (from + to) / 2;
  const candidates = [halfway];
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  for (const box of obstacles) {
    const start = orientation === 'hvh' ? box.x : box.y;
    const size = orientation === 'hvh' ? box.width : box.height;
    for (const value of [start - ROUTE_MARGIN, start + size + ROUTE_MARGIN]) {
      if (value > low && value < high) {
        candidates.push(value);
      }
    }
  }
  candidates.sort((a, b) => Math.abs(a - halfway) - Math.abs(b - halfway));
  for (const value of candidates) {
    const points = zPoints(orientation, sourcePoint, targetPoint, value);
    if (!polylineCrossesBoxes(points, obstacles)) {
      return { orientation, points };
    }
  }
  return { orientation, points: zPoints(orientation, sourcePoint, targetPoint, halfway) };
}

/* ---------- Smart: shortest right-angled route around other cards ---------- */

class MinHeap<T> {
  private items: Array<{ priority: number; value: T }> = [];

  get size(): number {
    return this.items.length;
  }

  push(value: T, priority: number): void {
    const items = this.items;
    items.push({ priority, value });
    let index = items.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (items[parent].priority <= items[index].priority) break;
      [items[parent], items[index]] = [items[index], items[parent]];
      index = parent;
    }
  }

  pop(): T | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0 && last) {
      items[0] = last;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < items.length && items[left].priority < items[smallest].priority) smallest = left;
        if (right < items.length && items[right].priority < items[smallest].priority)
          smallest = right;
        if (smallest === index) break;
        [items[smallest], items[index]] = [items[index], items[smallest]];
        index = smallest;
      }
    }
    return top?.value;
  }
}

function endSide(box: NodeBox, other: NodeBox, anchor?: EdgeAnchor | null): AnchorSide {
  if (anchor) {
    return anchor.side;
  }
  const from = centerOf(box);
  const to = centerOf(other);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'bottom' : 'top';
}

/** Keeps only cards near the two endpoints (closest first) so routing stays fast on big sheets. */
export function obstaclesNear(
  sourceBox: NodeBox,
  targetBox: NodeBox,
  boxes: NodeBox[],
  padding = CORRIDOR_PADDING,
): NodeBox[] {
  const minX = Math.min(sourceBox.x, targetBox.x) - padding;
  const minY = Math.min(sourceBox.y, targetBox.y) - padding;
  const maxX = Math.max(sourceBox.x + sourceBox.width, targetBox.x + targetBox.width) + padding;
  const maxY = Math.max(sourceBox.y + sourceBox.height, targetBox.y + targetBox.height) + padding;
  const mid = {
    x: (centerOf(sourceBox).x + centerOf(targetBox).x) / 2,
    y: (centerOf(sourceBox).y + centerOf(targetBox).y) / 2,
  };
  return boxes
    .filter(
      (box) =>
        box.x < maxX && box.x + box.width > minX && box.y < maxY && box.y + box.height > minY,
    )
    .sort(
      (a, b) =>
        Math.hypot(centerOf(a).x - mid.x, centerOf(a).y - mid.y) -
        Math.hypot(centerOf(b).x - mid.x, centerOf(b).y - mid.y),
    )
    .slice(0, MAX_OBSTACLES);
}

function elbow(from: XYPosition, to: XYPosition): XYPosition[] {
  return [from, { x: to.x, y: from.y }, to];
}

/**
 * A* over a sparse grid (box edges plus the leg's own coordinates) from `from` to `to`, avoiding
 * `blocked`. `fromDir` fixes the first heading (null = any); `toDir` is the preferred arrival
 * heading (null = any). Returns the grid points, or null when there is no way through.
 */
function routeLeg(
  from: XYPosition,
  fromDir: Direction | null,
  to: XYPosition,
  toDir: Direction | null,
  blocked: NodeBox[],
): XYPosition[] | null {
  const xSet = new Set<number>([from.x, to.x, (from.x + to.x) / 2]);
  const ySet = new Set<number>([from.y, to.y, (from.y + to.y) / 2]);
  for (const box of blocked) {
    xSet.add(box.x);
    xSet.add(box.x + box.width);
    ySet.add(box.y);
    ySet.add(box.y + box.height);
  }
  const xs = [...xSet].sort((a, b) => a - b);
  const ys = [...ySet].sort((a, b) => a - b);
  const width = xs.length;
  const pointAt = (index: number): XYPosition => ({
    x: xs[index % width],
    y: ys[Math.floor(index / width)],
  });
  const isFree = (point: XYPosition): boolean => !blocked.some((box) => strictlyInside(box, point));
  const startIndex = ys.indexOf(from.y) * width + xs.indexOf(from.x);
  const goalIndex = ys.indexOf(to.y) * width + xs.indexOf(to.x);
  if (!isFree(from) || !isFree(to)) {
    return null;
  }

  // A* over (grid point, heading) so turning costs extra and routes stay calm.
  const key = (index: number, dir: Direction): number => index * 4 + dir;
  const best = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const heap = new MinHeap<{ index: number; dir: Direction; cost: number }>();
  const heuristic = (point: XYPosition): number =>
    Math.abs(point.x - to.x) + Math.abs(point.y - to.y);
  const startDirs: Direction[] = fromDir === null ? [0, 1, 2, 3] : [fromDir];
  for (const dir of startDirs) {
    best.set(key(startIndex, dir), 0);
    heap.push({ index: startIndex, dir, cost: 0 }, heuristic(from));
  }

  let found: number | null = null;
  while (heap.size > 0) {
    const current = heap.pop();
    if (!current) break;
    const currentKey = key(current.index, current.dir);
    if (current.cost > (best.get(currentKey) ?? Infinity)) continue;
    if (current.index === goalIndex) {
      found = currentKey;
      break;
    }
    const point = pointAt(current.index);
    const column = current.index % width;
    const row = Math.floor(current.index / width);
    for (const dir of [0, 1, 2, 3] as Direction[]) {
      if (dir === (current.dir + 2) % 4) continue; // no U-turns on the spot
      const nextColumn = column + STEP[dir].x;
      const nextRow = row + STEP[dir].y;
      if (nextColumn < 0 || nextColumn >= width || nextRow < 0 || nextRow >= ys.length) continue;
      const nextIndex = nextRow * width + nextColumn;
      const next = pointAt(nextIndex);
      const midpoint = { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 };
      if (!isFree(next) || !isFree(midpoint)) continue;
      let cost = current.cost + Math.abs(next.x - point.x) + Math.abs(next.y - point.y);
      if (dir !== current.dir) cost += BEND_PENALTY;
      if (nextIndex === goalIndex && toDir !== null && dir !== toDir) cost += BEND_PENALTY;
      const nextKey = key(nextIndex, dir);
      if (cost < (best.get(nextKey) ?? Infinity)) {
        best.set(nextKey, cost);
        cameFrom.set(nextKey, currentKey);
        heap.push({ index: nextIndex, dir, cost }, cost + heuristic(next));
      }
    }
  }
  if (found === null) {
    return null;
  }
  const path: XYPosition[] = [];
  for (let step: number | undefined = found; step !== undefined; step = cameFrom.get(step)) {
    path.unshift(pointAt(Math.floor(step / 4)));
  }
  return path;
}

/**
 * Right-angled route from source to target that goes around `obstacles` (other cards), keeping
 * `ROUTE_MARGIN` clear and preferring few bends. Pinned anchors fix where it leaves / lands.
 * With `waypoints`, the route passes through each of them in order; a stretch that cannot get
 * around the cards (e.g. a waypoint dropped on a card) falls back to a simple elbow.
 * Returns the polyline (including both endpoints), or null when the cards box it in.
 */
export function computeSmartRoute(
  sourceBox: NodeBox,
  targetBox: NodeBox,
  sourceAnchor?: EdgeAnchor | null,
  targetAnchor?: EdgeAnchor | null,
  obstacles: NodeBox[] = [],
  waypoints: XYPosition[] = [],
): XYPosition[] | null {
  const sourceSide = endSide(sourceBox, targetBox, sourceAnchor);
  const targetSide = endSide(targetBox, sourceBox, targetAnchor);
  const sourcePoint = sourceAnchor
    ? anchorPoint(sourceBox, sourceAnchor)
    : sideMidpoint(sourceBox, sourceSide);
  const targetPoint = targetAnchor
    ? anchorPoint(targetBox, targetAnchor)
    : sideMidpoint(targetBox, targetSide);
  const sourceDir = SIDE_DIRECTION[sourceSide];
  const targetDir = SIDE_DIRECTION[targetSide];
  const start = {
    x: sourcePoint.x + STEP[sourceDir].x * ROUTE_MARGIN,
    y: sourcePoint.y + STEP[sourceDir].y * ROUTE_MARGIN,
  };
  const goal = {
    x: targetPoint.x + STEP[targetDir].x * ROUTE_MARGIN,
    y: targetPoint.y + STEP[targetDir].y * ROUTE_MARGIN,
  };
  const blocked = [sourceBox, targetBox, ...obstacles].map((box) => inflate(box, ROUTE_MARGIN));
  const arrivalDir = ((targetDir + 2) % 4) as Direction;

  if (waypoints.length === 0) {
    const path = routeLeg(start, sourceDir, goal, arrivalDir, blocked);
    return path ? simplifyPolyline([sourcePoint, ...path, targetPoint]) : null;
  }

  const stops = [start, ...waypoints, goal];
  const route: XYPosition[] = [sourcePoint];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const from = stops[index];
    const to = stops[index + 1];
    const fromDir = index === 0 ? sourceDir : null;
    const toDir = index === stops.length - 2 ? arrivalDir : null;
    const leg = routeLeg(from, fromDir, to, toDir, blocked) ?? elbow(from, to);
    route.push(...(index === 0 ? leg : leg.slice(1)));
  }
  route.push(targetPoint);
  return simplifyPolyline(route);
}
