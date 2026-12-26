import { type InternalNode, Position, type XYPosition } from '@xyflow/react';

interface NodeBox {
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

/** Edge endpoints on the node borders, so edges always take the shortest visual route. */
export function getFloatingEdgeParams(
  source: InternalNode,
  target: InternalNode,
): FloatingEdgeParams {
  const sourceBox = boxOf(source);
  const targetBox = boxOf(target);
  const sourcePoint = getIntersection(sourceBox, targetBox);
  const targetPoint = getIntersection(targetBox, sourceBox);

  return {
    sourceX: sourcePoint.x,
    sourceY: sourcePoint.y,
    targetX: targetPoint.x,
    targetY: targetPoint.y,
    sourcePosition: getSide(sourceBox, sourcePoint),
    targetPosition: getSide(targetBox, targetPoint),
  };
}
