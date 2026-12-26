import dagre from '@dagrejs/dagre';
import type { ConnectionEdge, Position, RoleNode } from '@flowforge/shared';

export type LayoutDirection = 'TB' | 'LR';

export interface NodeSize {
  width: number;
  height: number;
}

export const DEFAULT_NODE_SIZE: NodeSize = { width: 272, height: 140 };

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

/** Aligns selected nodes along the requested edge or axis (Excalidraw-style). */
export function computeAlignedPositions(
  nodes: RoleNode[],
  mode: AlignMode,
  sizes: Map<string, NodeSize> = new Map(),
): Record<string, Position> {
  if (nodes.length < 2) {
    return {};
  }
  const boxes = nodes.map((node) => {
    const size = sizes.get(node.id) ?? DEFAULT_NODE_SIZE;
    return {
      id: node.id,
      x: node.position.x,
      y: node.position.y,
      w: size.width,
      h: size.height,
    };
  });

  const minX = Math.min(...boxes.map((box) => box.x));
  const maxX = Math.max(...boxes.map((box) => box.x + box.w));
  const midX = (minX + maxX) / 2;
  const minY = Math.min(...boxes.map((box) => box.y));
  const maxY = Math.max(...boxes.map((box) => box.y + box.h));
  const midY = (minY + maxY) / 2;

  const positions: Record<string, Position> = {};
  for (const box of boxes) {
    let x = box.x;
    let y = box.y;
    switch (mode) {
      case 'left':
        x = minX;
        break;
      case 'center':
        x = midX - box.w / 2;
        break;
      case 'right':
        x = maxX - box.w;
        break;
      case 'top':
        y = minY;
        break;
      case 'middle':
        y = midY - box.h / 2;
        break;
      case 'bottom':
        y = maxY - box.h;
        break;
    }
    positions[box.id] = { x: Math.round(x), y: Math.round(y) };
  }
  return positions;
}

/** Evenly spaces 3+ selected nodes along the horizontal or vertical axis. */
export function computeDistributedPositions(
  nodes: RoleNode[],
  axis: DistributeAxis,
  sizes: Map<string, NodeSize> = new Map(),
): Record<string, Position> {
  if (nodes.length < 3) {
    return {};
  }
  const boxes = nodes.map((node) => {
    const size = sizes.get(node.id) ?? DEFAULT_NODE_SIZE;
    return {
      id: node.id,
      x: node.position.x,
      y: node.position.y,
      w: size.width,
      h: size.height,
    };
  });

  const sorted = [...boxes].sort((a, b) => (axis === 'horizontal' ? a.x - b.x : a.y - b.y));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const totalSpan =
    axis === 'horizontal' ? last.x + last.w - first.x : last.y + last.h - first.y;
  const totalSize = sorted.reduce(
    (sum, box) => sum + (axis === 'horizontal' ? box.w : box.h),
    0,
  );
  const gap = (totalSpan - totalSize) / (sorted.length - 1);

  const positions: Record<string, Position> = {};
  let cursor = axis === 'horizontal' ? first.x : first.y;
  for (const box of sorted) {
    positions[box.id] =
      axis === 'horizontal'
        ? { x: Math.round(cursor), y: box.y }
        : { x: box.x, y: Math.round(cursor) };
    cursor += (axis === 'horizontal' ? box.w : box.h) + gap;
  }
  return positions;
}

/** Returns new top-left positions for every node using dagre's layered layout. */
export function computeAutoLayout(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  direction: LayoutDirection,
  sizes: Map<string, NodeSize> = new Map(),
): Record<string, Position> {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({
    rankdir: direction,
    nodesep: direction === 'TB' ? 70 : 50,
    ranksep: direction === 'TB' ? 110 : 150,
    marginx: 20,
    marginy: 20,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const node of nodes) {
    const size = sizes.get(node.id) ?? DEFAULT_NODE_SIZE;
    graph.setNode(node.id, { width: size.width, height: size.height });
  }
  for (const edge of edges) {
    if (graph.hasNode(edge.source) && graph.hasNode(edge.target)) {
      graph.setEdge(edge.source, edge.target);
    }
  }

  dagre.layout(graph);

  const positions: Record<string, Position> = {};
  for (const node of nodes) {
    const laidOut = graph.node(node.id);
    const size = sizes.get(node.id) ?? DEFAULT_NODE_SIZE;
    positions[node.id] = {
      x: Math.round(laidOut.x - size.width / 2),
      y: Math.round(laidOut.y - size.height / 2),
    };
  }
  return positions;
}
