/** Arranging the canvas: auto layout, pack, tidy, align, distribute and same size. */
import type { ConnectionEdge, Position, RoleNode, UpdateNodeInput } from '@flowforge/shared';
import { toast } from 'sonner';

import { edgeLabelLines, estimateLabelSize } from '@/components/editor/edgeGeometry';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import {
  blockEdges,
  containerMembers,
  expandBlockPositions,
  groupLayoutBlocks,
  keepInLanes,
  type SameSizeMode,
  sameSizePatch,
  sizeableNodes,
} from '../containers';
import {
  type AlignMode,
  boundingOrigin,
  computeAlignedPositions,
  computeAutoLayout,
  computeDistributedPositions,
  computePackedPositions,
  computeTidyPositions,
  type DistributeAxis,
  type LayoutDirection,
  type NodeSize,
  PACK_GAP,
  packGapsForLabels,
  SPACING_FACTOR,
} from '../layout';
import { computeRadialLayout } from '../layoutAlgorithms/radial';
import { computeSwimlaneLayout } from '../layoutAlgorithms/swimlane';
import { fitLanes, isLane, laneForNode, type SizeOf } from '../swimlanes';
import { getViewCommands } from '../viewCommands';
import { fitSwimlanes, renderedSizeOf } from './editing';
import { LAYOUT_ANIMATION_MS } from './shared';

export type ArrangeScope = 'auto' | 'selection' | 'sheet';

/** Items an arrange command moves. Locked items always stay where they are. */
function arrangeScope(scope: ArrangeScope = 'auto'): {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
  scoped: boolean;
  lockedSkipped: number;
} {
  const { nodes, edges, selection } = useGraphStore.getState();
  const useSelection = scope === 'selection' || (scope === 'auto' && selection.nodeIds.length >= 2);
  const selected = new Set(selection.nodeIds);
  const inScope = useSelection ? nodes.filter((node) => selected.has(node.id)) : nodes;
  const movable = inScope.filter((node) => !node.locked);
  const movableIds = new Set(movable.map((node) => node.id));
  return {
    nodes: movable,
    edges: edges.filter((edge) => movableIds.has(edge.source) && movableIds.has(edge.target)),
    scoped: useSelection,
    lockedSkipped: inScope.length - movable.length,
  };
}

/** Human-readable label for menus: "Tidy selection (4 items)" vs "Tidy entire sheet". */
export function arrangeScopeLabel(scope: ArrangeScope): string {
  const count = useGraphStore.getState().selection.nodeIds.length;
  const useSelection = scope === 'selection' || (scope === 'auto' && count >= 2);
  return useSelection ? `selection (${count} item${count === 1 ? '' : 's'})` : 'entire sheet';
}

function lockedNote(count: number): string {
  return count > 0 ? ` · ${count} locked item${count === 1 ? '' : 's'} kept in place` : '';
}

/** Rendered sizes for layout units (frames use their own box, not their contents). */
function blockSizes(blocks: { units: RoleNode[] }): Map<string, NodeSize> {
  const sizeOf = renderedSizeOf();
  return new Map(blocks.units.map((node) => [node.id, sizeOf(node)]));
}

function applyArrangement(positions: Record<string, Position>, scoped: boolean): void {
  document.body.classList.add('flowforge-layout-animating');
  // Bends drawn for the old layout would now cross other cards, so they are reset.
  useGraphStore.getState().moveNodes(positions, { clearBends: true });
  window.setTimeout(() => {
    document.body.classList.remove('flowforge-layout-animating');
    if (!scoped) {
      getViewCommands().fitView();
    }
  }, LAYOUT_ANIMATION_MS);
}

/** On-screen size of a connection's label badge, or null when it shows no label. */
function edgeLabelSize(edge: ConnectionEdge): NodeSize | null {
  const lines = edgeLabelLines(edge, useUiStore.getState().showEdgeFlow);
  return lines.length > 0 ? estimateLabelSize(lines) : null;
}

export function runAutoLayout(direction: LayoutDirection, scope: ArrangeScope = 'auto'): void {
  const { nodes, edges, scoped, lockedSkipped } = arrangeScope(scope);
  if (nodes.length === 0) {
    if (lockedSkipped > 0)
      toast.info('Everything in scope is locked — unlock items to arrange them.');
    return;
  }
  const spacing = SPACING_FACTOR[useUiStore.getState().layoutSpacing];
  // A frame and its contents are laid out as one block.
  const allNodes = useGraphStore.getState().nodes;
  const blocks = groupLayoutBlocks(nodes, allNodes, renderedSizeOf());
  const sizes = blockSizes(blocks);
  let positions = computeAutoLayout(
    blocks.units,
    blockEdges(edges, blocks),
    direction,
    sizes,
    spacing,
    edgeLabelSize,
  );
  if (scoped) {
    // Lay the selection out where it already is instead of at the sheet origin.
    const from = boundingOrigin(blocks.units);
    const laidOut = Object.values(positions);
    const offsetX = from.x - Math.min(...laidOut.map((position) => position.x));
    const offsetY = from.y - Math.min(...laidOut.map((position) => position.y));
    positions = Object.fromEntries(
      Object.entries(positions).map(([id, position]) => [
        id,
        { x: position.x + offsetX, y: position.y + offsetY },
      ]),
    );
  }
  applyArrangement(expandBlockPositions(positions, blocks, allNodes), scoped);
  if (lockedSkipped > 0) {
    toast.info(`Auto-layout applied${lockedNote(lockedSkipped)}`);
  }
}

/**
 * Radial (hub / mind-map) layout: the hub sits in the middle with each hop on a ring around it.
 * With exactly one item selected that item is the hub; otherwise the most connected one is.
 * Frames, swimlanes, text labels and unconnected sticky notes stay where they are.
 */
export function runRadialLayout(scope: ArrangeScope = 'auto'): void {
  const { nodes, edges, scoped, lockedSkipped } = arrangeScope(scope);
  const selected = useGraphStore.getState().selection.nodeIds;
  const sizeOf = renderedSizeOf();
  const sizes = new Map(nodes.map((node) => [node.id, sizeOf(node)]));
  const positions = computeRadialLayout(nodes, edges, sizes, {
    rootId: selected.length === 1 ? selected[0] : undefined,
  });
  if (Object.keys(positions).length === 0) {
    toast.info(
      lockedSkipped > 0
        ? 'Everything in scope is locked — unlock items to arrange them.'
        : 'Nothing to arrange — add some connected items first.',
    );
    return;
  }
  applyArrangement(positions, scoped);
  if (lockedSkipped > 0) {
    toast.info(`Radial layout applied${lockedNote(lockedSkipped)}`);
  }
}

/** Makes each swimlane layout run its own undo step, even when two run back to back. */
let swimlaneLayoutRun = 0;

/**
 * Lays out each swimlane's items in `direction` inside their lane, grows lanes that are too small,
 * then re-fits the lane stack, as one undo step. Locked items stay put, and a locked lane keeps its
 * size and contents.
 */
export function runSwimlaneLayout(direction: LayoutDirection): void {
  const allNodes = useGraphStore.getState().nodes;
  if (!allNodes.some(isLane)) {
    toast.info('Add swimlanes first — this layout arranges the items inside each lane.');
    return;
  }
  const sizeOf = renderedSizeOf();
  const lockedSkipped = allNodes.filter(
    (node) => node.locked && (isLane(node) || laneForNode(node, allNodes, sizeOf) !== null),
  ).length;
  const movable = allNodes.filter((node) => !node.locked);
  const movableIds = new Set(movable.map((node) => node.id));
  const { positions, laneSizes } = computeSwimlaneLayout(
    movable,
    useGraphStore
      .getState()
      .edges.filter((edge) => movableIds.has(edge.source) && movableIds.has(edge.target)),
    getViewCommands().getNodeSizes(),
    direction,
  );
  if (Object.keys(positions).length === 0) {
    toast.info(
      lockedSkipped > 0
        ? 'Everything in the swimlanes is locked — unlock items to arrange them.'
        : 'No items inside swimlanes to arrange.',
    );
    return;
  }
  // Re-fit the lane stack against the laid-out result, then apply everything as one undo step.
  const laidOutSizeOf: SizeOf = (node) => laneSizes[node.id] ?? sizeOf(node);
  const laidOut = allNodes.map((node) =>
    positions[node.id] ? { ...node, position: positions[node.id] } : node,
  );
  const fit = fitLanes(laidOut, laidOutSizeOf);
  const patches = new Map<string, UpdateNodeInput>();
  const addPatch = (id: string, patch: UpdateNodeInput): void => {
    if (movableIds.has(id)) patches.set(id, { ...patches.get(id), ...patch });
  };
  for (const [id, size] of Object.entries({ ...laneSizes, ...fit.sizes })) addPatch(id, size);
  for (const [id, position] of Object.entries({ ...positions, ...fit.positions })) {
    addPatch(id, { position });
  }
  swimlaneLayoutRun += 1;
  const historyKey = `swimlane-layout-${swimlaneLayoutRun}`;
  document.body.classList.add('flowforge-layout-animating');
  for (const [id, patch] of patches) {
    useGraphStore.getState().updateNode(id, patch, historyKey);
  }
  window.setTimeout(() => {
    document.body.classList.remove('flowforge-layout-animating');
    getViewCommands().fitView();
  }, LAYOUT_ANIMATION_MS);
  toast(`Arranged items inside swimlanes${lockedNote(lockedSkipped)}`, {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

export type PackShape = 'square' | 'screen';

/** Width ÷ height of the visible canvas, used to pack nodes so they fill the screen. */
function canvasAspectRatio(): number {
  const canvas = document.querySelector('.react-flow');
  const rect = canvas?.getBoundingClientRect();
  const width = rect?.width || window.innerWidth;
  const height = rect?.height || window.innerHeight;
  return height > 0 ? width / height : 1;
}

/**
 * Packs roles into a compact square or screen-shaped grid with even spacing. Swimlanes are left
 * alone (they are bands, not cells), and roles keep their flow order so neighbours stay close.
 */
export function runPackLayout(shape: PackShape, scope: ArrangeScope = 'auto'): void {
  const { nodes, edges, scoped, lockedSkipped } = arrangeScope(scope);
  const allNodes = useGraphStore.getState().nodes;
  const blocks = groupLayoutBlocks(
    nodes.filter((node) => node.shape !== 'lane'),
    allNodes,
    renderedSizeOf(),
  );
  const packable = blocks.units;
  if (packable.length < 2) {
    toast.info('Nothing to pack — add or select at least two roles.');
    return;
  }
  const sizes = blockSizes(blocks);
  const flowOrder = computeAutoLayout(packable, blockEdges(edges, blocks), 'TB', sizes);
  const ordered = [...packable].sort((a, b) => {
    const pa = flowOrder[a.id];
    const pb = flowOrder[b.id];
    return pa.y - pb.y || pa.x - pb.x;
  });
  const aspectRatio = shape === 'square' ? 1 : canvasAspectRatio();
  const packEdges = blockEdges(edges, blocks);
  const { columnGap, rowGap } = packGapsForLabels(
    PACK_GAP * SPACING_FACTOR[useUiStore.getState().layoutSpacing],
    packEdges.map(edgeLabelSize).filter((size): size is NodeSize => size !== null),
  );
  const positions = computePackedPositions(
    ordered,
    aspectRatio,
    boundingOrigin(packable),
    sizes,
    columnGap,
    rowGap,
  );
  applyArrangement(expandBlockPositions(positions, blocks, allNodes), scoped);
  if (lockedSkipped > 0) {
    toast.info(`Packed${lockedNote(lockedSkipped)}`);
  }
}

/**
 * Tidy up: lines nearly-aligned roles up into shared rows / columns on the 16px grid, moving each
 * only a little. Swimlanes and locked items stay put; with 2+ roles selected, only those move.
 */
export function runTidyUp(scope: ArrangeScope = 'auto'): void {
  const { nodes, scoped, lockedSkipped } = arrangeScope(scope);
  const allNodes = useGraphStore.getState().nodes;
  const sizeOf = renderedSizeOf();
  const blocks = groupLayoutBlocks(
    nodes.filter((node) => node.shape !== 'lane'),
    allNodes,
    sizeOf,
  );
  // Frames tidy as one block with their contents; nothing is nudged out of its swimlane.
  const tidied = keepInLanes(
    computeTidyPositions(blocks.units, blockSizes(blocks), undefined, undefined, tidyOptions()),
    allNodes,
    sizeOf,
  );
  const positions = expandBlockPositions(tidied, blocks, allNodes);
  const moved = Object.keys(positions).length;
  if (moved === 0) {
    toast.info('Already tidy — everything sits on the grid.');
    return;
  }
  document.body.classList.add('flowforge-layout-animating');
  useGraphStore.getState().moveNodes(positions);
  window.setTimeout(() => {
    document.body.classList.remove('flowforge-layout-animating');
  }, LAYOUT_ANIMATION_MS);
  toast(
    `Tidied ${moved} item${moved === 1 ? '' : 's'}${scoped ? ' in the selection' : ' on the sheet'}${lockedNote(lockedSkipped)}`,
    { action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() } },
  );
}

/** Even spacing and a minimum gap, both scaled by the Layout spacing setting. */
function tidyOptions(): { equalizeSpacing: boolean; minGap: number } {
  return {
    equalizeSpacing: true,
    minGap: Math.round(32 * SPACING_FACTOR[useUiStore.getState().layoutSpacing]),
  };
}

const CONTAINER_PADDING = 32;
const FRAME_HEADER_HEIGHT = 40;

/**
 * Tidies the items inside a frame or swimlane, then fits the container around them with even
 * padding (frames only; swimlanes keep their stack-wide width).
 */
export function runTidyInsideContainer(containerId: string): void {
  const graph = useGraphStore.getState();
  const container = graph.nodes.find((node) => node.id === containerId);
  if (!container || (container.shape !== 'frame' && container.shape !== 'lane')) {
    return;
  }
  const sizeOf = renderedSizeOf();
  const members = containerMembers(container, graph.nodes, sizeOf).filter((node) => !node.locked);
  if (members.length === 0) {
    toast.info(`Nothing inside “${container.title}” to tidy.`);
    return;
  }
  const blocks = groupLayoutBlocks(members, graph.nodes, sizeOf);
  const tidied = computeTidyPositions(
    blocks.units,
    blockSizes(blocks),
    undefined,
    undefined,
    tidyOptions(),
  );
  const positions = expandBlockPositions(tidied, blocks, graph.nodes);
  if (Object.keys(positions).length > 0) {
    graph.moveNodes(positions);
  }
  if (container.shape === 'frame') {
    const after = useGraphStore.getState().nodes;
    const placed = after.filter((node) => members.some((member) => member.id === node.id));
    const minX = Math.min(...placed.map((node) => node.position.x));
    const minY = Math.min(...placed.map((node) => node.position.y));
    const maxX = Math.max(...placed.map((node) => node.position.x + sizeOf(node).width));
    const maxY = Math.max(...placed.map((node) => node.position.y + sizeOf(node).height));
    useGraphStore.getState().updateNode(
      container.id,
      {
        position: {
          x: Math.round(minX - CONTAINER_PADDING),
          y: Math.round(minY - CONTAINER_PADDING - FRAME_HEADER_HEIGHT),
        },
        width: Math.round(maxX - minX + CONTAINER_PADDING * 2),
        height: Math.round(maxY - minY + CONTAINER_PADDING * 2 + FRAME_HEADER_HEIGHT),
      },
      'tidy-container',
    );
  } else {
    fitSwimlanes({ shrink: true });
  }
  toast(
    `Tidied ${members.length} item${members.length === 1 ? '' : 's'} inside “${container.title}”`,
    {
      action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
    },
  );
}

export function alignSelection(mode: AlignMode): void {
  const { nodes, selection, moveNodes } = useGraphStore.getState();
  const selected = nodes.filter((node) => selection.nodeIds.includes(node.id) && !node.locked);
  if (selected.length < 2) {
    if (selection.nodeIds.length >= 2) toast.info('Select at least two unlocked items to align.');
    return;
  }
  const positions = computeAlignedPositions(selected, mode, getViewCommands().getNodeSizes());
  moveNodes(positions);
}

export function distributeSelection(axis: DistributeAxis): void {
  const { nodes, selection, moveNodes } = useGraphStore.getState();
  const selected = nodes.filter((node) => selection.nodeIds.includes(node.id) && !node.locked);
  if (selected.length < 3) {
    if (selection.nodeIds.length >= 3)
      toast.info('Select at least three unlocked items to distribute.');
    return;
  }
  const positions = computeDistributedPositions(selected, axis, getViewCommands().getNodeSizes());
  moveNodes(positions);
}

const SAME_SIZE_LABEL: Record<SameSizeMode, string> = {
  width: 'width',
  height: 'height',
  both: 'size',
};

/**
 * Gives every selected item (swimlanes and locked items excepted) the largest rendered width
 * and/or height in the selection, as one undo step.
 */
export function makeSameSize(mode: SameSizeMode): void {
  const { nodes, selection, bulkUpdateNodes } = useGraphStore.getState();
  const selectedIds = new Set(selection.nodeIds);
  const targets = sizeableNodes(nodes.filter((node) => selectedIds.has(node.id)));
  if (targets.length < 2) {
    toast.info('Select at least two unlocked items to match their size.');
    return;
  }
  const patch = sameSizePatch(targets, mode, renderedSizeOf());
  bulkUpdateNodes(
    targets.map((node) => node.id),
    patch,
  );
  toast(`Matched ${SAME_SIZE_LABEL[mode]} of ${targets.length} items`, {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

/** Selects a node and moves the camera to it (used by search and connection lists). */
