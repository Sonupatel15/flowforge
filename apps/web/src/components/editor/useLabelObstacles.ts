import { type ReactFlowState, useStore } from '@xyflow/react';
import { useMemo } from 'react';

import type { NodeBox } from './floatingEdge';
import type { RoleNodeData } from './flowTypes';

/** Labels may sit inside lanes and frames, so those never push a label away. */
const CONTAINER_SHAPES = new Set(['lane', 'frame']);
/** Cards further than this outside the two ends' area cannot be under the label. */
const LABEL_AREA_PADDING = 160;
const MAX_LABEL_OBSTACLES = 40;

function labelObstacleKey(state: ReactFlowState, source: string, target: string): string {
  const sourceNode = state.nodeLookup.get(source);
  const targetNode = state.nodeLookup.get(target);
  if (!sourceNode?.measured.width || !targetNode?.measured.width) {
    return '';
  }
  const ends = [sourceNode, targetNode].map((node) => ({
    x: node.internals.positionAbsolute.x,
    y: node.internals.positionAbsolute.y,
    width: node.measured.width ?? 0,
    height: node.measured.height ?? 0,
  }));
  const minX = Math.min(ends[0].x, ends[1].x) - LABEL_AREA_PADDING;
  const minY = Math.min(ends[0].y, ends[1].y) - LABEL_AREA_PADDING;
  const maxX = Math.max(ends[0].x + ends[0].width, ends[1].x + ends[1].width) + LABEL_AREA_PADDING;
  const maxY =
    Math.max(ends[0].y + ends[0].height, ends[1].y + ends[1].height) + LABEL_AREA_PADDING;
  const parts: string[] = [];
  for (const node of state.nodeLookup.values()) {
    if (parts.length >= MAX_LABEL_OBSTACLES) break;
    if (node.hidden || !node.measured.width || !node.measured.height) continue;
    const shape = (node.data as RoleNodeData | undefined)?.role?.shape;
    if (shape && CONTAINER_SHAPES.has(shape)) continue;
    const { x, y } = node.internals.positionAbsolute;
    const { width, height } = node.measured;
    if (x > maxX || x + width < minX || y > maxY || y + height < minY) continue;
    parts.push(`${Math.round(x)},${Math.round(y)},${Math.round(width)},${Math.round(height)}`);
  }
  return parts.join(';');
}

/**
 * Boxes of every card (including the connection's own two ends) that could sit under this
 * connection's label. Returns an empty list (and does no work) when `enabled` is false.
 */
export function useLabelObstacles(source: string, target: string, enabled: boolean): NodeBox[] {
  const key = useStore((state) => (enabled ? labelObstacleKey(state, source, target) : ''));
  return useMemo(
    () =>
      key
        ? key.split(';').map((part) => {
            const [x, y, width, height] = part.split(',').map(Number);
            return { x, y, width, height };
          })
        : [],
    [key],
  );
}
