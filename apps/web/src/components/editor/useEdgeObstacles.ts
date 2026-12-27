import { type ReactFlowState, useStore } from '@xyflow/react';
import { useMemo } from 'react';

import type { NodeBox } from './floatingEdge';
import type { RoleNodeData } from './flowTypes';
import { obstaclesNear } from './orthogonalRoutes';

/** Lanes and frames are containers: lines may cross them, so they never count as obstacles. */
const CONTAINER_SHAPES = new Set(['lane', 'frame']);

function boxKey(box: NodeBox): string {
  return `${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.width)},${Math.round(box.height)}`;
}

function obstacleKey(state: ReactFlowState, source: string, target: string): string {
  const sourceNode = state.nodeLookup.get(source);
  const targetNode = state.nodeLookup.get(target);
  if (!sourceNode?.measured.width || !targetNode?.measured.width) {
    return '';
  }
  const toBox = (node: typeof sourceNode): NodeBox => ({
    x: node.internals.positionAbsolute.x,
    y: node.internals.positionAbsolute.y,
    width: node.measured.width ?? 0,
    height: node.measured.height ?? 0,
  });
  const candidates: NodeBox[] = [];
  for (const node of state.nodeLookup.values()) {
    if (node.id === source || node.id === target || node.hidden) continue;
    const shape = (node.data as RoleNodeData | undefined)?.role?.shape;
    if (shape && CONTAINER_SHAPES.has(shape)) continue;
    if (!node.measured.width || !node.measured.height) continue;
    candidates.push(toBox(node));
  }
  // Only nearby cards matter, so moving a far-away card does not re-route this line.
  return obstaclesNear(toBox(sourceNode), toBox(targetNode), candidates).map(boxKey).join(';');
}

/**
 * Boxes of the cards near a connection that a routed line should go around. Returns an empty list
 * (and does no work) when `enabled` is false.
 */
export function useEdgeObstacles(source: string, target: string, enabled: boolean): NodeBox[] {
  const key = useStore((state) => (enabled ? obstacleKey(state, source, target) : ''));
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
