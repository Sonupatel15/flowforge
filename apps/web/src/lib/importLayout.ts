import type { ConnectionEdge, CreateBoardInput, Position, RoleNode } from '@flowforge/shared';

import { estimateLabelSize } from '@/components/editor/edgeGeometry';

import { computeAutoLayout, LABEL_LINE_CLEARANCE, type LayoutDirection, type NodeSize } from './layout';
import { defaultSizeOf, fitLanes } from './swimlanes';

/**
 * Checks and fixes for sheets about to be imported (often written by an AI agent): how big the
 * canvas is, which cards overlap, auto-layout for files without good coordinates, and frames /
 * swimlanes grown to fit what sits inside them.
 */

type ImportNode = NonNullable<CreateBoardInput['nodes']>[number];

export type ImportLayoutChoice = 'keep' | LayoutDirection;

export interface ImportOptions {
  layout: ImportLayoutChoice;
  fitContainers: boolean;
}

export interface ImportGeometry {
  width: number;
  height: number;
  /** Pairs of (non-container) cards whose boxes overlap. */
  overlaps: number;
  /** Nodes without a position in the file (they would all land on 0,0). */
  missingPositions: number;
}

const FRAME_PADDING = 32;
const FRAME_HEADER = 40;

/** The import node as far as geometry helpers need it. */
function asRoleNode(node: ImportNode): RoleNode {
  return {
    ...node,
    position: node.position ?? { x: 0, y: 0 },
    shape: node.shape ?? 'card',
    width: node.width ?? null,
    height: node.height ?? null,
  } as RoleNode;
}

function isContainerShape(shape: string | undefined): boolean {
  return shape === 'frame' || shape === 'lane';
}

function overlapping(a: RoleNode, b: RoleNode): boolean {
  const sa = defaultSizeOf(a);
  const sb = defaultSizeOf(b);
  return (
    a.position.x < b.position.x + sb.width &&
    b.position.x < a.position.x + sa.width &&
    a.position.y < b.position.y + sb.height &&
    b.position.y < a.position.y + sa.height
  );
}

export function measureImportGeometry(sheet: CreateBoardInput): ImportGeometry {
  const nodes = (sheet.nodes ?? []).map(asRoleNode);
  if (nodes.length === 0) {
    return { width: 0, height: 0, overlaps: 0, missingPositions: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const size = defaultSizeOf(node);
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
    maxX = Math.max(maxX, node.position.x + size.width);
    maxY = Math.max(maxY, node.position.y + size.height);
  }
  const cards = nodes.filter((node) => !isContainerShape(node.shape));
  let overlaps = 0;
  for (let i = 0; i < cards.length; i += 1) {
    for (let j = i + 1; j < cards.length; j += 1) {
      if (overlapping(cards[i], cards[j])) overlaps += 1;
    }
  }
  return {
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
    overlaps,
    missingPositions: (sheet.nodes ?? []).filter((node) => !node.position).length,
  };
}

/**
 * The layout an import should default to: the file's hint, or top-down when coordinates are
 * missing or most cards sit on top of each other.
 */
export function suggestedImportLayout(sheet: CreateBoardInput): ImportLayoutChoice {
  if (sheet.autoLayout) return sheet.autoLayout;
  const geometry = measureImportGeometry(sheet);
  const cardCount = (sheet.nodes ?? []).filter((node) => !isContainerShape(node.shape ?? 'card')).length;
  const mostlyStacked = cardCount >= 2 && geometry.overlaps >= cardCount / 2;
  return geometry.missingPositions > 0 || mostlyStacked ? 'TB' : 'keep';
}

function laidOutPositions(
  nodes: RoleNode[],
  edges: CreateBoardInput['edges'],
  direction: LayoutDirection,
): Record<string, Position> {
  // Containers keep their place; the cards are arranged and the containers then fit around them.
  const cards = nodes.filter((node) => !isContainerShape(node.shape));
  const sizes = new Map<string, NodeSize>(cards.map((node) => [node.id, defaultSizeOf(node)]));
  const layoutEdges = (edges ?? []).map(
    (edge, index) => ({ ...edge, id: edge.id ?? `import-edge-${index}` }) as ConnectionEdge,
  );
  return computeAutoLayout(cards, layoutEdges, direction, sizes);
}

/** Grows each frame so every node whose centre is inside it fits with padding (frames never shrink). */
function fitFrames(nodes: RoleNode[]): Record<string, { position: Position; width: number; height: number }> {
  const result: Record<string, { position: Position; width: number; height: number }> = {};
  for (const frame of nodes.filter((node) => node.shape === 'frame')) {
    const frameSize = defaultSizeOf(frame);
    const members = nodes.filter((node) => {
      if (node.id === frame.id || node.shape === 'lane') return false;
      const size = defaultSizeOf(node);
      if (size.width * size.height >= frameSize.width * frameSize.height) return false;
      const cx = node.position.x + size.width / 2;
      const cy = node.position.y + size.height / 2;
      return (
        cx >= frame.position.x &&
        cy >= frame.position.y &&
        cx <= frame.position.x + frameSize.width &&
        cy <= frame.position.y + frameSize.height
      );
    });
    if (members.length === 0) continue;
    let minX = frame.position.x;
    let minY = frame.position.y;
    let maxX = frame.position.x + frameSize.width;
    let maxY = frame.position.y + frameSize.height;
    for (const member of members) {
      const size = defaultSizeOf(member);
      minX = Math.min(minX, member.position.x - FRAME_PADDING);
      minY = Math.min(minY, member.position.y - FRAME_PADDING - FRAME_HEADER);
      maxX = Math.max(maxX, member.position.x + size.width + FRAME_PADDING);
      maxY = Math.max(maxY, member.position.y + size.height + FRAME_PADDING);
    }
    const next = {
      position: { x: Math.round(minX), y: Math.round(minY) },
      width: Math.round(maxX - minX),
      height: Math.round(maxY - minY),
    };
    if (
      next.position.x !== frame.position.x ||
      next.position.y !== frame.position.y ||
      next.width !== frameSize.width ||
      next.height !== frameSize.height
    ) {
      result[frame.id] = next;
    }
  }
  return result;
}

/** Applies the chosen import layout and container fitting to one sheet (returns a new sheet). */
export function prepareImportedSheet(sheet: CreateBoardInput, options: ImportOptions): CreateBoardInput {
  const sourceNodes = sheet.nodes ?? [];
  if (sourceNodes.length === 0) {
    return sheet;
  }
  let nodes = sourceNodes.map(asRoleNode);
  if (options.layout !== 'keep') {
    const positions = laidOutPositions(nodes, sheet.edges, options.layout);
    nodes = nodes.map((node) => (positions[node.id] ? { ...node, position: positions[node.id] } : node));
  }
  if (options.fitContainers) {
    const frames = fitFrames(nodes);
    nodes = nodes.map((node) => {
      const fit = frames[node.id];
      return fit ? { ...node, position: fit.position, width: fit.width, height: fit.height } : node;
    });
    const lanes = fitLanes(nodes, defaultSizeOf);
    nodes = nodes.map((node) => {
      const size = lanes.sizes[node.id];
      const position = lanes.positions[node.id];
      return size || position
        ? { ...node, ...(size ?? {}), position: position ?? node.position }
        : node;
    });
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const { autoLayout: _autoLayout, ...rest } = sheet;
  return {
    ...rest,
    nodes: sourceNodes.map((original) => {
      const next = byId.get(original.id);
      if (!next) return original;
      const changedSize = next.width !== (original.width ?? null) || next.height !== (original.height ?? null);
      return {
        ...original,
        position: next.position,
        ...(changedSize ? { width: next.width, height: next.height } : {}),
      };
    }),
  };
}

/** Visible line between two connected cards when the connection has no label. */
const MIN_PLAIN_GAP = 64;
/** Templates are never stretched more than this, so a sparse diagram does not fly apart. */
const MAX_SPREAD = 2.5;

/**
 * How much the sheet must be stretched horizontally and vertically so that, between every pair
 * of connected cards, the gap fits the connection's label with some line (and arrowhead) still
 * visible on both sides. 1 means it is already roomy enough.
 */
export function readabilitySpread(sheet: CreateBoardInput): { x: number; y: number } {
  const nodes = new Map((sheet.nodes ?? []).map((node) => [node.id, asRoleNode(node)]));
  let x = 1;
  let y = 1;
  for (const edge of sheet.edges ?? []) {
    const a = nodes.get(edge.source);
    const b = nodes.get(edge.target);
    if (!a || !b || a === b || isContainerShape(a.shape) || isContainerShape(b.shape)) continue;
    const sa = defaultSizeOf(a);
    const sb = defaultSizeOf(b);
    const dx = Math.abs(a.position.x + sa.width / 2 - (b.position.x + sb.width / 2));
    const dy = Math.abs(a.position.y + sa.height / 2 - (b.position.y + sb.height / 2));
    const label = edge.label?.trim() ? estimateLabelSize([edge.label]) : null;
    if (dx >= dy && dx > 0) {
      const need = Math.max(MIN_PLAIN_GAP, label ? label.width + 2 * LABEL_LINE_CLEARANCE : 0);
      x = Math.max(x, (need + (sa.width + sb.width) / 2) / dx);
    } else if (dy > 0) {
      const need = Math.max(MIN_PLAIN_GAP, label ? label.height + 2 * LABEL_LINE_CLEARANCE : 0);
      y = Math.max(y, (need + (sa.height + sb.height) / 2) / dy);
    }
  }
  return { x: Math.min(MAX_SPREAD, x), y: Math.min(MAX_SPREAD, y) };
}

/**
 * Spreads a sheet (e.g. a template) so arrows, their labels and the cards they join are all
 * clearly visible: card centres move apart by `readabilitySpread`, cards keep their size, frames
 * and swimlanes stretch with what is inside them and then fit their contents.
 */
export function spreadForReadability(sheet: CreateBoardInput): CreateBoardInput {
  const spread = readabilitySpread(sheet);
  if (spread.x === 1 && spread.y === 1) return sheet;
  const nodes = (sheet.nodes ?? []).map((node) => {
    const role = asRoleNode(node);
    const size = defaultSizeOf(role);
    if (isContainerShape(role.shape)) {
      return {
        ...node,
        position: {
          x: Math.round(role.position.x * spread.x),
          y: Math.round(role.position.y * spread.y),
        },
        width: Math.round(size.width * spread.x),
        height: Math.round(size.height * spread.y),
      };
    }
    const cx = (role.position.x + size.width / 2) * spread.x;
    const cy = (role.position.y + size.height / 2) * spread.y;
    return { ...node, position: { x: Math.round(cx - size.width / 2), y: Math.round(cy - size.height / 2) } };
  });
  return prepareImportedSheet({ ...sheet, nodes }, { layout: 'keep', fitContainers: true });
}
