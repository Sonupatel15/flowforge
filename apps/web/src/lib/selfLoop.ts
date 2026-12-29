import type { AnchorSide, EdgeAnchor } from '@flowforge/shared';
import type { XYPosition } from '@xyflow/react';

import type { NodeBox } from '@/components/editor/floatingEdge';

/** Self-loop geometry: a cubic curve leaving one side of a card and returning on the next side. */
export interface SelfLoopGeometry {
  /** Side the loop leaves from; it returns on the next side clockwise. */
  side: AnchorSide;
  start: XYPosition;
  end: XYPosition;
  control1: XYPosition;
  control2: XYPosition;
  /** Furthest point of the loop from the card, where its label sits. */
  apex: XYPosition;
  path: string;
}

const MIN_LOOP_SIZE = 24;
const MAX_LOOP_SIZE = 72;
/** Shapes whose outline is not their bounding box; their loop ends sit at side midpoints. */
const OUTLINED_SHAPES = new Set(['circle', 'diamond', 'hexagon']);

const CLOCKWISE: Record<AnchorSide, AnchorSide> = {
  top: 'right',
  right: 'bottom',
  bottom: 'left',
  left: 'top',
};
const COUNTER_CLOCKWISE: Record<AnchorSide, AnchorSide> = {
  top: 'left',
  right: 'top',
  bottom: 'right',
  left: 'bottom',
};

interface CornerFrame {
  corner: XYPosition;
  /** Unit vector along the leaving side, pointing towards the corner. */
  along: XYPosition;
  /** Outward normal of the leaving side. */
  out: XYPosition;
  /** Lengths of the leaving and returning sides. */
  sideLengths: [number, number];
}

function cornerFrame(box: NodeBox, side: AnchorSide): CornerFrame {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  switch (side) {
    case 'right':
      return {
        corner: { x: right, y: bottom },
        along: { x: 0, y: 1 },
        out: { x: 1, y: 0 },
        sideLengths: [box.height, box.width],
      };
    case 'bottom':
      return {
        corner: { x: box.x, y: bottom },
        along: { x: -1, y: 0 },
        out: { x: 0, y: 1 },
        sideLengths: [box.width, box.height],
      };
    case 'left':
      return {
        corner: { x: box.x, y: box.y },
        along: { x: 0, y: -1 },
        out: { x: -1, y: 0 },
        sideLengths: [box.height, box.width],
      };
    case 'top':
    default:
      return {
        corner: { x: right, y: box.y },
        along: { x: 1, y: 0 },
        out: { x: 0, y: -1 },
        sideLengths: [box.width, box.height],
      };
  }
}

/** Side a self-loop leaves from: the pinned start side, else just before a pinned end side, else top. */
export function selfLoopSide(
  sourceAnchor?: EdgeAnchor | null,
  targetAnchor?: EdgeAnchor | null,
): AnchorSide {
  if (sourceAnchor) return sourceAnchor.side;
  if (targetAnchor) return COUNTER_CLOCKWISE[targetAnchor.side];
  return 'top';
}

/** The side a self-loop leaving `side` returns on. */
export function selfLoopReturnSide(side: AnchorSide): AnchorSide {
  return CLOCKWISE[side];
}

/** Loop size in flow px: grows with the card, within sensible bounds. */
export function selfLoopSize(box: NodeBox): number {
  const base = Math.min(box.width, box.height) * 0.45;
  return Math.min(MAX_LOOP_SIZE, Math.max(MIN_LOOP_SIZE, base));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function point(x: number, y: number): XYPosition {
  return { x: round(x), y: round(y) };
}

/**
 * Loop drawn around the corner between `side` and the next side clockwise (top → right by
 * default): it leaves `side`, bows outward and lands on the adjacent side.
 */
export function computeSelfLoop(box: NodeBox, side: AnchorSide = 'top'): SelfLoopGeometry {
  const { corner, along, out, sideLengths } = cornerFrame(box, side);
  const size = selfLoopSize(box);
  const outlined = Boolean(box.shape && OUTLINED_SHAPES.has(box.shape));
  // Rectangles: ends close to the corner. Round shapes: side midpoints, which lie on the outline.
  const startGap = outlined ? sideLengths[0] / 2 : Math.min(size * 0.6, sideLengths[0] / 2);
  const endGap = outlined ? sideLengths[1] / 2 : Math.min(size * 0.6, sideLengths[1] / 2);
  const reach = size * 1.4 + (outlined ? Math.max(startGap, endGap) * 0.5 : 0);

  // The returning side's outward normal is `along`; walking along it away from the corner is `-out`.
  const start = point(corner.x - along.x * startGap, corner.y - along.y * startGap);
  const end = point(corner.x - out.x * endGap, corner.y - out.y * endGap);
  const control1 = point(start.x + out.x * reach, start.y + out.y * reach);
  const control2 = point(end.x + along.x * reach, end.y + along.y * reach);
  // Cubic Bézier at t = 0.5.
  const apex = point(
    (start.x + 3 * control1.x + 3 * control2.x + end.x) / 8,
    (start.y + 3 * control1.y + 3 * control2.y + end.y) / 8,
  );
  const path = `M ${start.x},${start.y} C ${control1.x},${control1.y} ${control2.x},${control2.y} ${end.x},${end.y}`;
  return { side, start, end, control1, control2, apex, path };
}

/** The loop as a polyline of `segments` straight pieces (for exports without curves). */
export function selfLoopPolyline(loop: SelfLoopGeometry, segments = 12): XYPosition[] {
  const count = Math.max(2, Math.round(segments));
  const points: XYPosition[] = [];
  for (let index = 0; index <= count; index += 1) {
    const t = index / count;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    points.push(
      point(
        a * loop.start.x + b * loop.control1.x + c * loop.control2.x + d * loop.end.x,
        a * loop.start.y + b * loop.control1.y + c * loop.control2.y + d * loop.end.y,
      ),
    );
  }
  return points;
}
