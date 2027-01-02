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

export const PACK_GAP = 48;

export const LAYOUT_SPACINGS = ['tight', 'normal', 'airy'] as const;
export type LayoutSpacing = (typeof LAYOUT_SPACINGS)[number];
/** Multiplies the gaps used by auto-layout and packing. */
export const SPACING_FACTOR: Record<LayoutSpacing, number> = { tight: 0.5, normal: 1, airy: 1.6 };

/** Snap step of the canvas grid. */
export const TIDY_GRID = 16;
/** Items whose centres are this close count as one row / column when tidying. */
export const TIDY_THRESHOLD = 24;

function snapTo(value: number, grid: number): number {
  return Math.round(value / grid) * grid;
}

/** Groups values that sit close together; each group gets one grid-snapped target (its median). */
function clusterTargets(
  entries: Array<{ id: string; value: number }>,
  threshold: number,
  grid: number,
): Map<string, number> {
  const sorted = [...entries].sort((a, b) => a.value - b.value);
  const targets = new Map<string, number>();
  let group: typeof sorted = [];
  const flush = (): void => {
    if (group.length === 0) return;
    const median = group[Math.floor((group.length - 1) / 2)].value;
    const target = snapTo(median, grid);
    for (const entry of group) targets.set(entry.id, target);
    group = [];
  };
  for (const entry of sorted) {
    const previous = group[group.length - 1];
    // Chain neighbours, but cap a group's span so a long staircase is not flattened into one line.
    if (previous && (entry.value - previous.value > threshold || entry.value - group[0].value > threshold * 2)) {
      flush();
    }
    group.push(entry);
  }
  flush();
  return targets;
}

export interface TidyOptions {
  /**
   * Rows / columns of 3+ items whose gaps are already nearly even get exactly even gaps (the
   * first item stays put, so a tidied selection does not drift).
   */
  equalizeSpacing?: boolean;
  /** Items in one row / column that overlap are pushed apart to leave at least this gap. */
  minGap?: number;
}

interface TidyBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Gaps count as "nearly even" when they differ by at most this much (or half the average gap). */
const EVEN_GAP_TOLERANCE = 48;

/** Evens out the gaps of one line of boxes sorted along `axis` (mutates the boxes). */
function equalizeLine(line: TidyBox[], axis: 'x' | 'y', grid: number): void {
  if (line.length < 3) return;
  const size = axis === 'x' ? 'width' : 'height';
  const gaps = line.slice(1).map((box, index) => box[axis] - (line[index][axis] + line[index][size]));
  if (gaps.some((gap) => gap < 0)) return;
  const average = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  const spread = Math.max(...gaps) - Math.min(...gaps);
  if (spread === 0 || spread > Math.max(EVEN_GAP_TOLERANCE, average / 2)) return;
  const gap = Math.max(grid, snapTo(average, grid));
  let cursor = line[0][axis] + line[0][size] + gap;
  for (const box of line.slice(1)) {
    box[axis] = Math.round(cursor);
    cursor += box[size] + gap;
  }
}

/** Pushes overlapping boxes of one line apart along `axis` (mutates the boxes). */
function separateLine(line: TidyBox[], axis: 'x' | 'y', minGap: number): void {
  const size = axis === 'x' ? 'width' : 'height';
  for (let index = 1; index < line.length; index += 1) {
    const previous = line[index - 1];
    const box = line[index];
    if (box[axis] < previous[axis] + previous[size]) {
      box[axis] = Math.round(previous[axis] + previous[size] + minGap);
    }
  }
}

/** Boxes grouped by a shared target (row centre or column centre), each group sorted along `axis`. */
function linesOf(boxes: TidyBox[], targets: Map<string, number>, axis: 'x' | 'y'): TidyBox[][] {
  const groups = new Map<number, TidyBox[]>();
  for (const box of boxes) {
    const target = targets.get(box.id);
    if (target === undefined) continue;
    groups.set(target, [...(groups.get(target) ?? []), box]);
  }
  return [...groups.values()]
    .filter((line) => line.length >= 2)
    .map((line) => [...line].sort((a, b) => a[axis] - b[axis]));
}

/**
 * Tidy up: items whose centres almost line up are put on one shared row / column, and every
 * centre lands on the canvas grid. Items move at most a few dozen pixels; only moved ones return.
 * With `options`, nearly-even rows / columns also get exactly even gaps and overlapping items in a
 * row / column are pushed apart.
 */
export function computeTidyPositions(
  nodes: RoleNode[],
  sizes: Map<string, NodeSize> = new Map(),
  grid = TIDY_GRID,
  threshold = TIDY_THRESHOLD,
  options: TidyOptions = {},
): Record<string, Position> {
  const boxes = nodes.map((node) => ({
    node,
    ...(sizes.get(node.id) ?? DEFAULT_NODE_SIZE),
  }));
  const columns = clusterTargets(
    boxes.map((box) => ({ id: box.node.id, value: box.node.position.x + box.width / 2 })),
    threshold,
    grid,
  );
  const rows = clusterTargets(
    boxes.map((box) => ({ id: box.node.id, value: box.node.position.y + box.height / 2 })),
    threshold,
    grid,
  );
  const tidied: TidyBox[] = boxes.map((box) => {
    const centerX = columns.get(box.node.id) ?? box.node.position.x + box.width / 2;
    const centerY = rows.get(box.node.id) ?? box.node.position.y + box.height / 2;
    return {
      id: box.node.id,
      x: Math.round(centerX - box.width / 2),
      y: Math.round(centerY - box.height / 2),
      width: box.width,
      height: box.height,
    };
  });
  if (options.equalizeSpacing) {
    for (const line of linesOf(tidied, rows, 'x')) equalizeLine(line, 'x', grid);
    for (const line of linesOf(tidied, columns, 'y')) equalizeLine(line, 'y', grid);
  }
  if (options.minGap !== undefined) {
    for (const line of linesOf(tidied, rows, 'x')) separateLine(line, 'x', options.minGap);
    for (const line of linesOf(tidied, columns, 'y')) separateLine(line, 'y', options.minGap);
  }
  const tidiedById = new Map(tidied.map((box) => [box.id, box]));
  const positions: Record<string, Position> = {};
  for (const box of boxes) {
    const next = tidiedById.get(box.node.id) as TidyBox;
    if (next.x !== box.node.position.x || next.y !== box.node.position.y) {
      positions[box.node.id] = { x: next.x, y: next.y };
    }
  }
  return positions;
}

/**
 * Packs nodes into a tidy grid whose overall width ÷ height is as close as possible to
 * `aspectRatio` (1 = square, the viewport ratio = fills the screen). Nodes keep the reading order
 * given (callers pass flow order so connected nodes stay neighbours); each sits centred in its
 * cell, and the grid's top-left corner is `origin`.
 */
export function computePackedPositions(
  nodes: RoleNode[],
  aspectRatio: number,
  origin: Position,
  sizes: Map<string, NodeSize> = new Map(),
  gap = PACK_GAP,
  rowGap = gap,
): Record<string, Position> {
  if (nodes.length === 0) {
    return {};
  }
  const target = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const boxes = nodes.map((node) => ({ id: node.id, ...(sizes.get(node.id) ?? DEFAULT_NODE_SIZE) }));

  let best: { columns: number; colWidths: number[]; rowHeights: number[]; score: number; area: number } | null =
    null;
  for (let columns = 1; columns <= boxes.length; columns += 1) {
    const rows = Math.ceil(boxes.length / columns);
    const colWidths = new Array<number>(columns).fill(0);
    const rowHeights = new Array<number>(rows).fill(0);
    boxes.forEach((box, index) => {
      const col = index % columns;
      const row = Math.floor(index / columns);
      colWidths[col] = Math.max(colWidths[col], box.width);
      rowHeights[row] = Math.max(rowHeights[row], box.height);
    });
    const width = colWidths.reduce((sum, w) => sum + w, 0) + gap * (columns - 1);
    const height = rowHeights.reduce((sum, h) => sum + h, 0) + rowGap * (rows - 1);
    const score = Math.abs(Math.log(width / height / target));
    const area = width * height;
    // Prefer the closest shape; among near-equal shapes, the tighter (smaller) grid.
    if (!best || score < best.score - 1e-6 || (Math.abs(score - best.score) <= 1e-6 && area < best.area)) {
      best = { columns, colWidths, rowHeights, score, area };
    }
  }
  if (!best) {
    return {};
  }
  const grid = best;

  const colOffsets: number[] = [];
  grid.colWidths.reduce((x, w, index) => {
    colOffsets[index] = x;
    return x + w + gap;
  }, origin.x);
  const rowOffsets: number[] = [];
  grid.rowHeights.reduce((y, h, index) => {
    rowOffsets[index] = y;
    return y + h + rowGap;
  }, origin.y);

  const positions: Record<string, Position> = {};
  boxes.forEach((box, index) => {
    const col = index % grid.columns;
    const row = Math.floor(index / grid.columns);
    positions[box.id] = {
      x: Math.round(colOffsets[col] + (grid.colWidths[col] - box.width) / 2),
      y: Math.round(rowOffsets[row] + (grid.rowHeights[row] - box.height) / 2),
    };
  });
  return positions;
}

/** Top-left corner of the area the given nodes currently cover. */
export function boundingOrigin(nodes: RoleNode[]): Position {
  return {
    x: Math.min(...nodes.map((node) => node.position.x)),
    y: Math.min(...nodes.map((node) => node.position.y)),
  };
}

/**
 * Length of line (with its arrowhead) that stays visible on each side of a connection label, so
 * the direction of every arrow can still be read once the label sits on it.
 */
export const LABEL_LINE_CLEARANCE = 36;

/** Gaps for packing that leave room for the widest / tallest connection label plus clearance. */
export function packGapsForLabels(
  baseGap: number,
  labelSizes: NodeSize[],
): { columnGap: number; rowGap: number } {
  const widest = Math.max(0, ...labelSizes.map((size) => size.width));
  const tallest = Math.max(0, ...labelSizes.map((size) => size.height));
  return {
    columnGap: widest > 0 ? Math.max(baseGap, widest + 2 * LABEL_LINE_CLEARANCE) : baseGap,
    rowGap: tallest > 0 ? Math.max(baseGap, tallest + 2 * LABEL_LINE_CLEARANCE) : baseGap,
  };
}

/**
 * Returns new top-left positions for every node using dagre's layered layout. With
 * `edgeLabelSize`, dagre reserves room for each connection's label between the ranks, so labels
 * never cover the whole line between two cards.
 */
export function computeAutoLayout(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  direction: LayoutDirection,
  sizes: Map<string, NodeSize> = new Map(),
  spacing = 1,
  edgeLabelSize?: (edge: ConnectionEdge) => NodeSize | null,
): Record<string, Position> {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({
    rankdir: direction,
    nodesep: (direction === 'TB' ? 70 : 60) * spacing,
    ranksep: (direction === 'TB' ? 110 : 150) * spacing,
    // Keeps parallel arrows (and their labels) in the same gap apart instead of on top of each other.
    edgesep: 28 * spacing,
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
      const label = edgeLabelSize?.(edge);
      // dagre splits ranksep around a label, keeping half of it as visible line on each side.
      graph.setEdge(
        edge.source,
        edge.target,
        label
          ? {
              width: label.width + (direction === 'LR' ? LABEL_LINE_CLEARANCE : 0),
              height: label.height + (direction === 'TB' ? LABEL_LINE_CLEARANCE : 0),
              labelpos: 'c',
            }
          : {},
      );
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
