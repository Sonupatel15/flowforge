import type { AnchorSide, EdgeAnchor } from '@flowforge/shared';
import { MAX_EDGE_WAYPOINTS } from '@flowforge/shared';
import type { XYPosition } from '@xyflow/react';

import { anchorPoint, type NodeBox } from '@/components/editor/floatingEdge';
import { ROUTE_MARGIN, simplifyPolyline } from '@/components/editor/orthogonalRoutes';

/** A middle segment of a right-angled line that can be dragged sideways. */
export interface DraggableSegment {
  /** Segment index: points[index] → points[index + 1]. */
  index: number;
  /** Axis the segment moves along when dragged (perpendicular to it). */
  axis: 'x' | 'y';
  /** Where the handle sits. */
  mid: XYPosition;
  length: number;
}

/** Segments shorter than this get no drag handle. */
export const MIN_DRAGGABLE_SEGMENT = 24;

/**
 * The segments of a right-angled polyline that can be dragged: every axis-aligned segment except
 * the first and the last (those stay attached to the cards).
 */
export function draggableSegments(
  points: XYPosition[],
  minLength = MIN_DRAGGABLE_SEGMENT,
): DraggableSegment[] {
  const segments: DraggableSegment[] = [];
  for (let index = 1; index < points.length - 2; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    const horizontal = a.y === b.y && a.x !== b.x;
    const vertical = a.x === b.x && a.y !== b.y;
    if (!horizontal && !vertical) continue;
    const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (length < minLength) continue;
    segments.push({
      index,
      axis: horizontal ? 'y' : 'x',
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      length,
    });
  }
  return segments;
}

/** Distance (flow px) a segment handle keeps from the label so the two do not cover each other. */
export const HANDLE_LABEL_CLEARANCE = 28;

/**
 * Where the drag handle of `segment` sits: its middle, or three quarters along it when the label
 * (`avoid`) sits on the middle.
 */
export function segmentHandlePoint(
  points: XYPosition[],
  segment: DraggableSegment,
  avoid: XYPosition | null,
  clearance = HANDLE_LABEL_CLEARANCE,
): XYPosition {
  if (!avoid || Math.hypot(segment.mid.x - avoid.x, segment.mid.y - avoid.y) >= clearance) {
    return segment.mid;
  }
  const a = points[segment.index];
  const b = points[segment.index + 1];
  return { x: a.x + (b.x - a.x) * 0.75, y: a.y + (b.y - a.y) * 0.75 };
}

/**
 * Moves segment `index` (a middle one) so it lies at `value` on its drag axis. The segments next
 * to it stretch to follow. The first and last segments keep their direction and at least
 * `minEndLength`, so the line never doubles back into a card. Returns a new point list with the
 * same number of points (indices stay valid during a drag).
 */
export function moveSegment(
  points: XYPosition[],
  index: number,
  value: number,
  minEndLength = ROUTE_MARGIN,
): XYPosition[] {
  if (index < 1 || index > points.length - 3) {
    return points;
  }
  const a = points[index];
  const b = points[index + 1];
  const axis: 'x' | 'y' = a.y === b.y ? 'y' : 'x';
  let next = value;
  if (index === 1) {
    next = clampEnd(points[0][axis], a[axis], next, minEndLength);
  }
  if (index + 1 === points.length - 2) {
    next = clampEnd(points[points.length - 1][axis], b[axis], next, minEndLength);
  }
  return points.map((point, position) =>
    position === index || position === index + 1 ? { ...point, [axis]: next } : point,
  );
}

/** Keeps `value` on the same side of the fixed end `anchor` as `current`, at least `min` away. */
function clampEnd(anchor: number, current: number, value: number, min: number): number {
  const direction = Math.sign(current - anchor);
  if (direction === 0) {
    return value;
  }
  if (direction > 0) {
    return Math.max(value, anchor + min);
  }
  return Math.min(value, anchor - min);
}

/** Bend points that make the Smart router redraw `points` (its inner corners), or null if too many. */
export function routeWaypoints(points: XYPosition[]): XYPosition[] | null {
  // Not rounded: corners must line up exactly with the (possibly fractional) end points.
  const inner = simplifyPolyline(points).slice(1, -1);
  return inner.length <= MAX_EDGE_WAYPOINTS ? inner : null;
}

/**
 * Corner points of an SVG path made only of corner coordinates, such as React Flow's smooth-step
 * path drawn with `borderRadius: 0` (every number pair is then a point on the line).
 */
export function pathCornerPoints(path: string): XYPosition[] {
  const numbers = (path.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const points: XYPosition[] = [];
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    points.push({ x: numbers[index], y: numbers[index + 1] });
  }
  return simplifyPolyline(points);
}

function nearestSide(box: NodeBox, point: XYPosition): AnchorSide {
  const distances: Array<[AnchorSide, number]> = [
    ['top', Math.abs(point.y - box.y)],
    ['bottom', Math.abs(point.y - (box.y + box.height))],
    ['left', Math.abs(point.x - box.x)],
    ['right', Math.abs(point.x - (box.x + box.width))],
  ];
  distances.sort((first, second) => first[1] - second[1]);
  return distances[0][0];
}

/** Exact (unrounded) anchor of a border point, so the anchor maps back onto the same point. */
export function exactAnchor(box: NodeBox, point: XYPosition): EdgeAnchor {
  const side = nearestSide(box, point);
  const raw =
    side === 'top' || side === 'bottom'
      ? (point.x - box.x) / (box.width || 1)
      : (point.y - box.y) / (box.height || 1);
  return { side, offset: Math.min(1, Math.max(0, raw)) };
}

/** Moves the corner next to an end so the end's first leg stays straight after the end moved. */
function alignNeighbour(end: XYPosition, previous: XYPosition, neighbour: XYPosition): XYPosition {
  if (previous.x === neighbour.x) {
    return { ...neighbour, x: end.x };
  }
  return { ...neighbour, y: end.y };
}

export interface PinnedRoute {
  points: XYPosition[];
  sourceAnchor: EdgeAnchor;
  targetAnchor: EdgeAnchor;
}

/**
 * Pins both ends of a right-angled line where they touch the cards, so a Smart route through its
 * corners redraws the same shape. Corners next to the ends are nudged onto the pinned points.
 */
export function pinRouteEnds(
  points: XYPosition[],
  sourceBox: NodeBox,
  targetBox: NodeBox,
): PinnedRoute | null {
  const simplified = simplifyPolyline(points);
  if (simplified.length < 3) {
    return null;
  }
  const last = simplified.length - 1;
  const sourceAnchor = exactAnchor(sourceBox, simplified[0]);
  const targetAnchor = exactAnchor(targetBox, simplified[last]);
  const start = anchorPoint(sourceBox, sourceAnchor);
  const end = anchorPoint(targetBox, targetAnchor);
  const result = [...simplified];
  result[1] = alignNeighbour(start, simplified[0], simplified[1]);
  result[last - 1] = alignNeighbour(end, simplified[last], result[last - 1]);
  result[0] = start;
  result[last] = end;
  return { points: result, sourceAnchor, targetAnchor };
}
