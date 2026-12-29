import type { AnchorSide, EdgeAnchor } from '@flowforge/shared';
import { type InternalNode, Position, type XYPosition } from '@xyflow/react';

export interface NodeBox {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Node shape; circles, diamonds and hexagons get endpoints on their real outline. */
  shape?: string;
}

/** Shapes whose outline is not their bounding rectangle. */
const OUTLINED_SHAPES = new Set(['circle', 'diamond', 'hexagon']);

function boxOf(node: InternalNode): NodeBox {
  const shape = (node.data as { role?: { shape?: string } } | undefined)?.role?.shape;
  return {
    x: node.internals.positionAbsolute.x,
    y: node.internals.positionAbsolute.y,
    width: node.measured.width ?? 0,
    height: node.measured.height ?? 0,
    ...(shape && OUTLINED_SHAPES.has(shape) ? { shape } : {}),
  };
}

/** Same inset as the hexagon drawn in RoleNodeCard. */
function hexagonInset(width: number): number {
  return Math.min(26, width * 0.14);
}

/**
 * Distance factor t so that centre + t·(dx, dy) lies on the shape outline (for a ray from the
 * centre in direction dx, dy), or null for rectangles.
 */
function outlineScale(box: NodeBox, dx: number, dy: number): number | null {
  const a = box.width / 2;
  const b = box.height / 2;
  if (a <= 0 || b <= 0 || (dx === 0 && dy === 0)) return null;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  switch (box.shape) {
    case 'circle':
      return 1 / Math.sqrt((dx / a) ** 2 + (dy / b) ** 2);
    case 'diamond':
      return 1 / (ax / a + ay / b);
    case 'hexagon': {
      // Flat top / bottom edges at |y| = b; slanted sides from (a - inset, b) to (a, 0).
      const inset = Math.min(hexagonInset(box.width), a);
      const topScale = ay > 0 ? b / ay : Infinity;
      // Slanted side: x = a - inset * |y| / b  →  t·ax = a - inset·t·ay / b.
      const sideScale = 1 / (ax / a + (inset * ay) / (a * b));
      return Math.min(topScale, sideScale);
    }
    default:
      return null;
  }
}

/** Point where the line from the centre of `from` towards the centre of `to` leaves `from`'s outline. */
function getIntersection(from: NodeBox, to: NodeBox): XYPosition {
  const halfWidth = from.width / 2;
  const halfHeight = from.height / 2;
  const centerX = from.x + halfWidth;
  const centerY = from.y + halfHeight;
  const targetX = to.x + to.width / 2;
  const targetY = to.y + to.height / 2;

  const shapeScale = outlineScale(from, targetX - centerX, targetY - centerY);
  if (shapeScale !== null) {
    return {
      x: centerX + shapeScale * (targetX - centerX),
      y: centerY + shapeScale * (targetY - centerY),
    };
  }

  const xx1 = (targetX - centerX) / (2 * halfWidth) - (targetY - centerY) / (2 * halfHeight);
  const yy1 = (targetX - centerX) / (2 * halfWidth) + (targetY - centerY) / (2 * halfHeight);
  const scale = 1 / (Math.abs(xx1) + Math.abs(yy1) || 1);
  const xx3 = scale * xx1;
  const yy3 = scale * yy1;

  return {
    x: halfWidth * (xx3 + yy3) + centerX,
    y: halfHeight * (-xx3 + yy3) + centerY,
  };
}

function getSide(box: NodeBox, point: XYPosition): Position {
  if (box.shape && OUTLINED_SHAPES.has(box.shape)) {
    // The point is inside the bounding box, so pick the side from its direction instead.
    const dx = (point.x - (box.x + box.width / 2)) / (box.width || 1);
    const dy = (point.y - (box.y + box.height / 2)) / (box.height || 1);
    if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? Position.Left : Position.Right;
    return dy < 0 ? Position.Top : Position.Bottom;
  }
  const tolerance = 1;
  if (point.x <= box.x + tolerance) {
    return Position.Left;
  }
  if (point.x >= box.x + box.width - tolerance) {
    return Position.Right;
  }
  if (point.y <= box.y + tolerance) {
    return Position.Top;
  }
  return Position.Bottom;
}

export interface FloatingEdgeParams {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  sourcePosition: Position;
  targetPosition: Position;
}

const SIDE_POSITION: Record<AnchorSide, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

function clampOffset(offset: number): number {
  if (!Number.isFinite(offset)) return 0.5;
  return Math.min(1, Math.max(0, offset));
}

/** The border point a pinned anchor names: `offset` runs left→right on top/bottom, top→bottom on left/right. */
export function anchorPoint(box: NodeBox, anchor: EdgeAnchor): XYPosition {
  const offset = clampOffset(anchor.offset);
  switch (anchor.side) {
    case 'top':
      return { x: box.x + box.width * offset, y: box.y };
    case 'bottom':
      return { x: box.x + box.width * offset, y: box.y + box.height };
    case 'left':
      return { x: box.x, y: box.y + box.height * offset };
    case 'right':
    default:
      return { x: box.x + box.width, y: box.y + box.height * offset };
  }
}

/** The anchor (side + offset) of the border point nearest to `point`, e.g. where an endpoint was dropped. */
export function nearestAnchor(box: NodeBox, point: XYPosition): EdgeAnchor {
  const width = box.width || 1;
  const height = box.height || 1;
  const distances: Array<[AnchorSide, number]> = [
    ['top', Math.abs(point.y - box.y)],
    ['bottom', Math.abs(point.y - (box.y + box.height))],
    ['left', Math.abs(point.x - box.x)],
    ['right', Math.abs(point.x - (box.x + box.width))],
  ];
  distances.sort((a, b) => a[1] - b[1]);
  const side = distances[0][0];
  const raw =
    side === 'top' || side === 'bottom' ? (point.x - box.x) / width : (point.y - box.y) / height;
  return { side, offset: Math.round(clampOffset(raw) * 100) / 100 };
}

/**
 * Edge endpoints for two node boxes. A pinned anchor fixes that end on the chosen side; an end
 * without one floats to where the line towards the other end leaves the box (shortest route).
 */
export function computeEdgeEndpoints(
  sourceBox: NodeBox,
  targetBox: NodeBox,
  sourceAnchor?: EdgeAnchor | null,
  targetAnchor?: EdgeAnchor | null,
): FloatingEdgeParams {
  const pinnedSource = sourceAnchor ? anchorPoint(sourceBox, sourceAnchor) : null;
  const pinnedTarget = targetAnchor ? anchorPoint(targetBox, targetAnchor) : null;
  const towardsTarget = pinnedTarget ? { ...pinnedTarget, width: 0, height: 0 } : targetBox;
  const towardsSource = pinnedSource ? { ...pinnedSource, width: 0, height: 0 } : sourceBox;
  const sourcePoint = pinnedSource ?? getIntersection(sourceBox, towardsTarget);
  const targetPoint = pinnedTarget ?? getIntersection(targetBox, towardsSource);

  return {
    sourceX: sourcePoint.x,
    sourceY: sourcePoint.y,
    targetX: targetPoint.x,
    targetY: targetPoint.y,
    sourcePosition: sourceAnchor
      ? SIDE_POSITION[sourceAnchor.side]
      : getSide(sourceBox, sourcePoint),
    targetPosition: targetAnchor
      ? SIDE_POSITION[targetAnchor.side]
      : getSide(targetBox, targetPoint),
  };
}

export interface LShapeRoute {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  cornerX: number;
  cornerY: number;
}

/** `hv` = leave the source horizontally, then turn vertical into the target; `vh` is the reverse. */
type LOrientation = 'hv' | 'vh';

function centerOf(box: NodeBox): XYPosition {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function lRouteFor(
  orientation: LOrientation,
  sourceBox: NodeBox,
  targetBox: NodeBox,
  pinnedSource: XYPosition | null,
  pinnedTarget: XYPosition | null,
): LShapeRoute {
  const sourceCenter = centerOf(sourceBox);
  const targetCenter = centerOf(targetBox);
  if (orientation === 'hv') {
    // Corner shares the source's row and the target's column.
    const cornerY = pinnedSource?.y ?? sourceCenter.y;
    const cornerX = pinnedTarget?.x ?? targetCenter.x;
    const sourceX =
      pinnedSource?.x ?? (cornerX >= sourceCenter.x ? sourceBox.x + sourceBox.width : sourceBox.x);
    const targetY =
      pinnedTarget?.y ?? (cornerY <= targetCenter.y ? targetBox.y : targetBox.y + targetBox.height);
    return { sourceX, sourceY: cornerY, targetX: cornerX, targetY, cornerX, cornerY };
  }
  const cornerX = pinnedSource?.x ?? sourceCenter.x;
  const cornerY = pinnedTarget?.y ?? targetCenter.y;
  const sourceY =
    pinnedSource?.y ?? (cornerY >= sourceCenter.y ? sourceBox.y + sourceBox.height : sourceBox.y);
  const targetX =
    pinnedTarget?.x ?? (cornerX <= targetCenter.x ? targetBox.x : targetBox.x + targetBox.width);
  return { sourceX: cornerX, sourceY, targetX, targetY: cornerY, cornerX, cornerY };
}

function insideBox(box: NodeBox, point: XYPosition): boolean {
  return (
    point.x > box.x &&
    point.x < box.x + box.width &&
    point.y > box.y &&
    point.y < box.y + box.height
  );
}

/** An L-route is clean when its corner sits outside both boxes and each leg leaves its box outward. */
function isCleanLRoute(route: LShapeRoute, sourceBox: NodeBox, targetBox: NodeBox): boolean {
  const corner = { x: route.cornerX, y: route.cornerY };
  return !insideBox(sourceBox, corner) && !insideBox(targetBox, corner);
}

function orientationForSide(side: AnchorSide, end: 'source' | 'target'): LOrientation {
  const horizontalSide = side === 'left' || side === 'right';
  // A source on a left/right side starts horizontally; a target on a left/right side ends horizontally.
  if (end === 'source') {
    return horizontalSide ? 'hv' : 'vh';
  }
  return horizontalSide ? 'vh' : 'hv';
}

/**
 * L-shaped (one bend) route between two boxes, in whichever direction the nodes sit.
 * Pinned anchors decide the bend direction; otherwise `preferNear` (a dragged handle) picks the
 * corner closest to it, else a clean route that `isBlocked` does not reject (e.g. one crossing
 * another card), preferring the longer distance. Returns null when the boxes overlap so much that
 * no single-bend route fits; callers fall back to an elbow path.
 */
export function computeLShapeRoute(
  sourceBox: NodeBox,
  targetBox: NodeBox,
  sourceAnchor?: EdgeAnchor | null,
  targetAnchor?: EdgeAnchor | null,
  preferNear?: XYPosition | null,
  isBlocked?: (route: LShapeRoute) => boolean,
): LShapeRoute | null {
  const pinnedSource = sourceAnchor ? anchorPoint(sourceBox, sourceAnchor) : null;
  const pinnedTarget = targetAnchor ? anchorPoint(targetBox, targetAnchor) : null;
  const routes: Record<LOrientation, LShapeRoute> = {
    hv: lRouteFor('hv', sourceBox, targetBox, pinnedSource, pinnedTarget),
    vh: lRouteFor('vh', sourceBox, targetBox, pinnedSource, pinnedTarget),
  };

  if (sourceAnchor) {
    return routes[orientationForSide(sourceAnchor.side, 'source')];
  }
  if (targetAnchor) {
    return routes[orientationForSide(targetAnchor.side, 'target')];
  }

  const clean = (['hv', 'vh'] as const).filter((key) =>
    isCleanLRoute(routes[key], sourceBox, targetBox),
  );
  if (clean.length === 0) {
    return null;
  }
  if (preferNear) {
    const distance = (key: LOrientation): number =>
      Math.hypot(routes[key].cornerX - preferNear.x, routes[key].cornerY - preferNear.y);
    return routes[clean.reduce((best, key) => (distance(key) < distance(best) ? key : best))];
  }
  if (clean.length === 1) {
    return routes[clean[0]];
  }
  const sourceCenter = centerOf(sourceBox);
  const targetCenter = centerOf(targetBox);
  const wider =
    Math.abs(targetCenter.x - sourceCenter.x) >= Math.abs(targetCenter.y - sourceCenter.y);
  const preferred: LOrientation = wider ? 'hv' : 'vh';
  const other: LOrientation = wider ? 'vh' : 'hv';
  if (isBlocked?.(routes[preferred]) && !isBlocked(routes[other])) {
    return routes[other];
  }
  return routes[preferred];
}

export function nodeBox(node: InternalNode): NodeBox {
  return boxOf(node);
}

/** Edge endpoints on the node borders: pinned anchors where set, otherwise the shortest visual route. */
export function getFloatingEdgeParams(
  source: InternalNode,
  target: InternalNode,
  sourceAnchor?: EdgeAnchor | null,
  targetAnchor?: EdgeAnchor | null,
): FloatingEdgeParams {
  return computeEdgeEndpoints(boxOf(source), boxOf(target), sourceAnchor, targetAnchor);
}
