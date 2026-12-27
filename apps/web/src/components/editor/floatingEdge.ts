import type { AnchorSide, EdgeAnchor } from '@flowforge/shared';
import { type InternalNode, Position, type XYPosition } from '@xyflow/react';

export interface NodeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function boxOf(node: InternalNode): NodeBox {
  return {
    x: node.internals.positionAbsolute.x,
    y: node.internals.positionAbsolute.y,
    width: node.measured.width ?? 0,
    height: node.measured.height ?? 0,
  };
}

/** Point where the line from the centre of `from` towards the centre of `to` leaves `from`'s box. */
function getIntersection(from: NodeBox, to: NodeBox): XYPosition {
  const halfWidth = from.width / 2;
  const halfHeight = from.height / 2;
  const centerX = from.x + halfWidth;
  const centerY = from.y + halfHeight;
  const targetX = to.x + to.width / 2;
  const targetY = to.y + to.height / 2;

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
