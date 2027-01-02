import type { ConnectionEdge, Position } from '@flowforge/shared';

/**
 * Free-form ("lasso") selection: the person draws any shape around what they want, like a pen.
 * Cards are picked when their centre is inside the shape; lanes and frames, which are large
 * backdrops, only when the shape encloses them completely.
 */

export interface LassoItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Lanes and frames: selected only when fully enclosed. */
  container?: boolean;
}

/** Even-odd rule; the polygon is closed implicitly (last point joins the first). */
export function pointInPolygon(point: Position, polygon: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

/**
 * Ids of the items the lasso picks, plus the connections whose two ends are both picked.
 * Fewer than three points is not a shape, so nothing is picked.
 */
export function lassoSelection(
  items: LassoItem[],
  edges: Pick<ConnectionEdge, 'id' | 'source' | 'target'>[],
  polygon: Position[],
): { nodeIds: string[]; edgeIds: string[] } {
  if (polygon.length < 3) return { nodeIds: [], edgeIds: [] };
  const nodeIds = items
    .filter((item) => {
      if (item.container) {
        const corners = [
          { x: item.x, y: item.y },
          { x: item.x + item.width, y: item.y },
          { x: item.x, y: item.y + item.height },
          { x: item.x + item.width, y: item.y + item.height },
        ];
        return corners.every((corner) => pointInPolygon(corner, polygon));
      }
      return pointInPolygon({ x: item.x + item.width / 2, y: item.y + item.height / 2 }, polygon);
    })
    .map((item) => item.id);
  const picked = new Set(nodeIds);
  const edgeIds = edges
    .filter((edge) => picked.has(edge.source) && picked.has(edge.target))
    .map((edge) => edge.id);
  return { nodeIds, edgeIds };
}
