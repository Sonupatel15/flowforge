/** Node and edge editing: creation, clipboard, images, deletion, locking, style copy and quick creation. */
import type { EdgeAnchor, Position } from '@flowforge/shared';
import { DEFAULT_NODE_ICON, NODE_SHAPE_META } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { api } from '../api';
import { carriedNodeIds } from '../containers';
import {
  defaultSizeOf,
  fitLanes,
  isLane,
  type LaneBox,
  nextLanePlacement,
  type SizeOf,
  stackResizeFor,
} from '../swimlanes';
import type { StencilItem } from '../systemDesignLibrary';
import { defaultZIndexForShape, modKeyLabel } from '../utils';
import { getViewCommands } from '../viewCommands';
import { errorMessage, LANE_COLORS } from './shared';

/* ---------- Editing ---------- */

export function addNode(position = getViewCommands().getNewNodePosition()): void {
  const { userName } = useUiStore.getState();
  const node = useGraphStore.getState().addNode({ position, createdBy: userName });
  if (node) {
    useUiStore.getState().setDetailsOpen(true);
  }
}

export function addStencilNode(
  stencil: StencilItem,
  position: Position = getViewCommands().getNewNodePosition(),
): void {
  const { userName } = useUiStore.getState();
  const node = useGraphStore.getState().addNode({
    title: stencil.label,
    oneLiner: stencil.subtitle,
    category: stencil.category,
    shape: stencil.shape,
    icon: stencil.icon,
    color: stencil.color,
    width: stencil.width ?? null,
    height: stencil.height ?? null,
    fillStyle: stencil.fillStyle ?? 'solid',
    strokeStyle: stencil.strokeStyle ?? 'solid',
    inputs: stencil.inputs ?? [],
    outputs: stencil.outputs ?? [],
    tags: stencil.tags ?? [],
    zIndex: defaultZIndexForShape(stencil.shape),
    position,
    createdBy: userName,
  });
  if (node) {
    useUiStore.getState().setDetailsOpen(true);
  }
}

/** Sizes as rendered in the 2D view, falling back to stored / default sizes. */
/** Node sizes as rendered on the canvas, falling back to stored / default sizes. */
export function renderedSizeOf(): SizeOf {
  const sizes = getViewCommands().getNodeSizes();
  return (node) => sizes.get(node.id) ?? defaultSizeOf(node);
}

/** Adds a swimlane: stacked under the existing lanes (same x and width) or at the view centre. */
export function addSwimlane(): void {
  const graph = useGraphStore.getState();
  const { userName } = useUiStore.getState();
  const laneCount = graph.nodes.filter(isLane).length;
  const placement = nextLanePlacement(
    graph.nodes,
    getViewCommands().getNewNodePosition(),
    renderedSizeOf(),
  );
  const node = graph.addNode({
    title: `Actor ${laneCount + 1}`,
    shape: 'lane',
    category: 'custom',
    icon: 'Users',
    color: LANE_COLORS[laneCount % LANE_COLORS.length],
    fillStyle: 'tinted',
    width: placement.width,
    height: NODE_SHAPE_META.lane.defaultHeight,
    position: placement.position,
    createdBy: userName,
  });
  if (node) {
    useUiStore.getState().setDetailsOpen(true);
  }
}

/**
 * Grows swimlanes to fit their nodes and keeps stacked lanes aligned (shared width, touching,
 * members shifting with their lane). With `shrink`, lanes are also trimmed to their contents.
 */
export function fitSwimlanes(options: { shrink?: boolean } = {}): void {
  const graph = useGraphStore.getState();
  if (!graph.nodes.some(isLane)) return;
  const result = fitLanes(graph.nodes, renderedSizeOf(), options);
  for (const [id, size] of Object.entries(result.sizes)) {
    graph.updateNode(id, size, 'fit-lanes');
  }
  if (Object.keys(result.positions).length > 0) {
    graph.moveNodes(result.positions);
  }
}

/**
 * Saves a node's new box after a resize. A resized swimlane takes its whole stack with it (same
 * left edge and width); then lanes grow to fit their nodes again. One undo step.
 */
export function resizeNodeBox(nodeId: string, box: LaneBox): void {
  const graph = useGraphStore.getState();
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return;
  const historyKey = `resize-${nodeId}`;
  const stackChanges = isLane(node)
    ? stackResizeFor(graph.nodes, nodeId, box, renderedSizeOf())
    : {};
  // Resizing from the top or left edge also moves the node, so save the position too.
  graph.updateNode(
    nodeId,
    {
      width: Math.round(box.width),
      height: Math.round(box.height),
      position: { x: Math.round(box.x), y: Math.round(box.y) },
    },
    historyKey,
  );
  for (const [laneId, change] of Object.entries(stackChanges)) {
    graph.updateNode(laneId, change, historyKey);
  }
  fitSwimlanes();
}

/** Selects a frame or swimlane together with everything inside it (and the links between them). */
export function selectContainerWithContents(containerId: string, includeContainer = true): void {
  const graph = useGraphStore.getState();
  const container = graph.nodes.find((node) => node.id === containerId);
  if (!container) return;
  const inside = carriedNodeIds([containerId], graph.nodes, renderedSizeOf());
  const nodeIds = includeContainer ? [containerId, ...inside] : [...inside];
  if (nodeIds.length === 0) {
    toast.info('Nothing is inside this yet.');
    return;
  }
  const picked = new Set(nodeIds);
  graph.setSelection({
    nodeIds,
    edgeIds: graph.edges
      .filter((edge) => picked.has(edge.source) && picked.has(edge.target))
      .map((edge) => edge.id),
  });
}

export function copySelection(): void {
  const count = useGraphStore.getState().copySelection();
  if (count > 0) {
    toast.success(`Copied ${count} item${count === 1 ? '' : 's'}`);
  }
}

export function pasteSelection(): void {
  const count = useGraphStore.getState().pasteClipboard(useUiStore.getState().userName);
  if (count > 0) {
    toast.success(`Pasted ${count} item${count === 1 ? '' : 's'}`);
  }
}

export function cutSelection(): void {
  const count = useGraphStore.getState().copySelection();
  if (count === 0) {
    return;
  }
  deleteSelection();
  toast.success(`Cut ${count} item${count === 1 ? '' : 's'}`);
}

/** RoleNodeSchema allows image data URLs up to 1.5 MB; stay safely below it. */
const IMAGE_MAX_DATA_URL_LENGTH = 1_400_000;
const IMAGE_MAX_SIDE_PX = 1600;
const IMAGE_NODE_WIDTH = 320;
const IMAGE_FALLBACK_SIZE = { width: 800, height: 600 };

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image format could not be read.'));
    };
    image.src = url;
  });
}

/** Scales an image down and re-encodes it so it fits the saved size limit. */
async function imageFileToDataUrl(
  file: File,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const image = await loadImage(file);
  // SVGs without intrinsic size report 0×0.
  const naturalWidth = image.naturalWidth || IMAGE_FALLBACK_SIZE.width;
  const naturalHeight = image.naturalHeight || IMAGE_FALLBACK_SIZE.height;
  const scale = Math.min(1, IMAGE_MAX_SIDE_PX / Math.max(naturalWidth, naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Your browser could not process this image.');
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > IMAGE_MAX_DATA_URL_LENGTH) {
    // JPEG has no transparency, so flatten onto white first.
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.8, 0.65, 0.5]) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= IMAGE_MAX_DATA_URL_LENGTH) {
        break;
      }
    }
  }
  if (dataUrl.length > IMAGE_MAX_DATA_URL_LENGTH) {
    throw new Error('This image is too large to place on the canvas.');
  }
  return { dataUrl, width: naturalWidth, height: naturalHeight };
}

/** Adds an image node centred on `center` (flow coordinates), or near the middle of the view. */
export async function addImageNodeFromFile(file: File, center?: Position): Promise<void> {
  try {
    const image = await imageFileToDataUrl(file);
    const width = IMAGE_NODE_WIDTH;
    const height = Math.round(Math.min(640, Math.max(80, (width * image.height) / image.width)));
    const position = center
      ? { x: Math.round(center.x - width / 2), y: Math.round(center.y - height / 2) }
      : getViewCommands().getNewNodePosition();
    const node = useGraphStore.getState().addNode({
      title: file.name.replace(/\.[^.]+$/, '') || 'Image',
      shape: 'image',
      imageUrl: image.dataUrl,
      width,
      height,
      position,
      createdBy: useUiStore.getState().userName,
    });
    if (node) {
      toast.success('Image added to the canvas');
    }
  } catch (error) {
    toast.error('Could not add the image', { description: errorMessage(error) });
  }
}

export function duplicateSelection(): void {
  const { selection, duplicateNodes } = useGraphStore.getState();
  if (selection.nodeIds.length === 0) {
    return;
  }
  duplicateNodes(selection.nodeIds, useUiStore.getState().userName);
}

export function deleteSelection(): void {
  const { selection, deleteSelection: removeSelected } = useGraphStore.getState();
  const count = selection.nodeIds.length + selection.edgeIds.length;
  if (count === 0) {
    return;
  }
  const skipped = removeSelected();
  const deleted = count - skipped;
  const remaining = new Set(useGraphStore.getState().nodes.map((node) => node.id));
  const focus = useUiStore.getState().focus;
  if (focus && !remaining.has(focus.nodeId)) {
    useUiStore.getState().setFocus(null);
  }
  if (deleted === 0) {
    toast.info(
      `${skipped} locked item${skipped === 1 ? '' : 's'} cannot be deleted — unlock ${skipped === 1 ? 'it' : 'them'} first.`,
    );
    return;
  }
  const skippedNote = skipped > 0 ? ` · skipped ${skipped} locked` : '';
  toast(`Deleted ${deleted} item${deleted === 1 ? '' : 's'}${skippedNote}`, {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

/* ---------- Locking ---------- */

/** Locks or unlocks editing of the whole sheet (saved with the sheet). */
export async function toggleSheetLock(): Promise<void> {
  const { boardId, boardLocked, setBoardLocked } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  const locked = !boardLocked;
  setBoardLocked(locked);
  if (locked) {
    useUiStore.getState().setCanvasTool('select');
  }
  try {
    await api.updateBoard(boardId, { locked });
    toast.success(
      locked ? 'Sheet locked — editing is disabled' : 'Sheet unlocked — editing enabled',
      {
        description: locked ? 'Viewing, presenting, analysis and export still work.' : undefined,
      },
    );
  } catch (error) {
    setBoardLocked(!locked);
    toast.error('Could not change the sheet lock', { description: errorMessage(error) });
  }
}

/**
 * Locks the connections (or unlocks them when all are already locked). A locked connection
 * cannot be edited, re-routed or deleted until unlocked.
 */
export function toggleEdgeLock(edgeIds: string[]): void {
  const { edges, bulkUpdateEdges } = useGraphStore.getState();
  const wanted = new Set(edgeIds);
  const targets = edges.filter((edge) => wanted.has(edge.id));
  if (targets.length === 0) {
    toast.info('Select a connection to lock or unlock it.');
    return;
  }
  const locked = targets.some((edge) => !edge.locked);
  bulkUpdateEdges(
    targets.map((edge) => edge.id),
    { locked },
  );
  const noun = `connection${targets.length === 1 ? '' : 's'}`;
  toast(locked ? `Locked ${targets.length} ${noun}` : `Unlocked ${targets.length} ${noun}`, {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

/** Connects a card to itself (a self-loop, e.g. a retry or a recurring step). */
export function addSelfLoop(nodeId: string): void {
  const graph = useGraphStore.getState();
  if (!graph.nodes.some((node) => node.id === nodeId)) {
    return;
  }
  if (graph.edges.some((edge) => edge.source === nodeId && edge.target === nodeId)) {
    toast.info('This card already connects to itself.');
    return;
  }
  const edge = graph.addEdge({
    source: nodeId,
    target: nodeId,
    createdBy: useUiStore.getState().userName,
  });
  if (!edge) {
    toast.error('Could not add the self-loop.');
    return;
  }
  useUiStore.getState().setDetailsOpen(true);
}

export function unlockAllNodes(): void {
  const count = useGraphStore.getState().unlockAllNodes();
  if (count === 0) {
    toast.info('Nothing on this sheet is locked.');
    return;
  }
  toast(`Unlocked ${count} item${count === 1 ? '' : 's'}`, {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

/* ---------- Style copy / paste ---------- */

/** Copies the visual style of the first selected node (Ctrl+Alt+C). */
export function copyStyle(): void {
  const { nodes, selection } = useGraphStore.getState();
  const source = nodes.find((node) => node.id === selection.nodeIds[0]);
  if (!source) {
    toast.info('Select an item to copy its style.');
    return;
  }
  useUiStore.getState().setCopiedStyle({
    color: source.color,
    fillStyle: source.fillStyle ?? 'solid',
    strokeStyle: source.strokeStyle ?? 'solid',
    strokeWidth: source.strokeWidth ?? 1,
    opacity: source.opacity ?? 100,
    fontFamily: source.fontFamily ?? 'sans',
    fontSize: source.fontSize ?? 'md',
    textAlign: source.textAlign ?? 'left',
  });
  toast.success(`Copied style of “${source.title}”`, {
    description: `Select items and press ${modKeyLabel}+Alt+V to apply it.`,
  });
}

/** Applies the copied style to every selected, unlocked node (Ctrl+Alt+V). */
export function pasteStyle(): void {
  const style = useUiStore.getState().copiedStyle;
  const { nodes, selection, bulkUpdateNodes } = useGraphStore.getState();
  if (!style) {
    toast.info(`Copy a style first (${modKeyLabel}+Alt+C).`);
    return;
  }
  const selected = new Set(selection.nodeIds);
  const targets = nodes.filter((node) => selected.has(node.id) && !node.locked);
  if (targets.length === 0) {
    toast.info('Select one or more unlocked items to apply the style.');
    return;
  }
  bulkUpdateNodes(
    targets.map((node) => node.id),
    style,
  );
  toast(`Applied style to ${targets.length} item${targets.length === 1 ? '' : 's'}`, {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

/* ---------- Quick creation ---------- */

export type QuickAddSide = 'top' | 'right' | 'bottom' | 'left';

const QUICK_ADD_GAP = 96;

/**
 * Creates a sibling of `nodeId` on one side (same shape, colour and size) and connects them —
 * the "+" arrows around a hovered card. Returns the new node's id.
 */
export function quickAddConnectedNode(nodeId: string, side: QuickAddSide): string | null {
  const graph = useGraphStore.getState();
  const source = graph.nodes.find((node) => node.id === nodeId);
  if (!source) {
    return null;
  }
  const size = renderedSizeOf()(source);
  const offsets: Record<QuickAddSide, Position> = {
    right: { x: size.width + QUICK_ADD_GAP, y: 0 },
    left: { x: -(size.width + QUICK_ADD_GAP), y: 0 },
    bottom: { x: 0, y: size.height + QUICK_ADD_GAP },
    top: { x: 0, y: -(size.height + QUICK_ADD_GAP) },
  };
  // Step further out while the spot is taken, so repeated clicks fan out instead of stacking.
  const sizeOf = renderedSizeOf();
  let position = {
    x: source.position.x + offsets[side].x,
    y: source.position.y + offsets[side].y,
  };
  const occupied = (candidate: Position): boolean =>
    graph.nodes.some((node) => {
      if (node.shape === 'lane' || node.shape === 'frame') return false;
      const other = sizeOf(node);
      return (
        candidate.x < node.position.x + other.width &&
        node.position.x < candidate.x + size.width &&
        candidate.y < node.position.y + other.height &&
        node.position.y < candidate.y + size.height
      );
    });
  const stepAcross =
    side === 'left' || side === 'right'
      ? { x: 0, y: size.height + 32 }
      : { x: size.width + 32, y: 0 };
  for (let attempt = 0; attempt < 8 && occupied(position); attempt += 1) {
    position = { x: position.x + stepAcross.x, y: position.y + stepAcross.y };
  }
  const userName = useUiStore.getState().userName;
  const created = graph.addNode({
    position: { x: Math.round(position.x), y: Math.round(position.y) },
    shape: source.shape,
    category: source.category,
    color: source.color,
    icon: source.icon,
    width: source.width,
    height: source.height,
    fillStyle: source.fillStyle,
    strokeStyle: source.strokeStyle,
    fontFamily: source.fontFamily,
    customType: source.customType ?? null,
    createdBy: userName,
  });
  if (!created) {
    return null;
  }
  useGraphStore.getState().addEdge({ source: source.id, target: created.id, createdBy: userName });
  useGraphStore.getState().selectNode(created.id);
  return created.id;
}

/** Splits pasted text into lines (bullets and numbering removed) for sticky notes / cards. */
export function linesFromPastedText(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•◦▪]|\d+[.)]|\[[ xX]\])\s+/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, 100);
}

/** Creates one sticky note (or card) per line, in a tidy grid at the centre of the view. */
export function createNodesFromLines(lines: string[], shape: 'sticky' | 'card'): void {
  if (lines.length === 0) return;
  const origin = getViewCommands().getNewNodePosition();
  const width =
    shape === 'sticky' ? NODE_SHAPE_META.sticky.defaultWidth : NODE_SHAPE_META.card.defaultWidth;
  const height = shape === 'sticky' ? NODE_SHAPE_META.sticky.defaultHeight : 140;
  const columns = Math.ceil(Math.sqrt(lines.length));
  const gap = 32;
  const userName = useUiStore.getState().userName;
  const nodes = lines.map((line, index) => {
    const title = line.slice(0, 200);
    return {
      id: `paste-${index}`,
      title: shape === 'sticky' ? title.slice(0, 60) : title,
      oneLiner: shape === 'sticky' ? line.slice(0, 2000) : '',
      description: '',
      inputs: [],
      outputs: [],
      metrics: [],
      outcome: '',
      category: 'custom' as const,
      color: shape === 'sticky' ? '#f59e0b' : null,
      icon: DEFAULT_NODE_ICON,
      position: {
        x: Math.round(origin.x + (index % columns) * (width + gap)),
        y: Math.round(origin.y + Math.floor(index / columns) * (height + gap)),
      },
      tags: [],
      shape,
      width: shape === 'sticky' ? width : null,
      height: null,
      fillStyle: 'solid' as const,
      strokeStyle: 'solid' as const,
      strokeWidth: 1,
      opacity: 100,
      fontFamily: shape === 'sticky' ? ('hand' as const) : ('sans' as const),
      fontSize: 'md' as const,
      textAlign: 'left' as const,
      zIndex: defaultZIndexForShape(shape),
      locked: false,
      groupId: null,
      imageUrl: null,
      codeLang: null,
      tableColumns: [],
      reactions: {},
      reactors: {},
      sysMeta: null,
      customType: null,
      linkedBoardId: null,
      createdBy: userName,
    };
  });
  const ids = useGraphStore.getState().insertElements(nodes, []);
  toast(
    `Created ${ids.length} ${shape === 'sticky' ? 'sticky note' : 'card'}${ids.length === 1 ? '' : 's'}`,
    {
      action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
    },
  );
}

/** Reverses a connection; pinned anchors belong to their node, so they swap with the ends. */
export function swapEdgeDirection(edgeId: string): void {
  const { edges, updateEdge } = useGraphStore.getState();
  const connection = edges.find((edge) => edge.id === edgeId);
  if (!connection) {
    return;
  }
  if (connection.locked) {
    toast.info('This connection is locked — unlock it first.');
    return;
  }
  if (connection.source === connection.target) {
    toast.info('A self-loop starts and ends on the same card, so there is nothing to swap.');
    return;
  }
  const reverseExists = edges.some(
    (edge) => edge.source === connection.target && edge.target === connection.source,
  );
  if (reverseExists) {
    toast.info('A connection already exists in the opposite direction.');
    return;
  }
  updateEdge(edgeId, {
    source: connection.target,
    target: connection.source,
    sourceAnchor: connection.targetAnchor ?? null,
    targetAnchor: connection.sourceAnchor ?? null,
  });
}

/**
 * Moves one end of a connection onto another card (dragging an end handle onto it); moving it
 * onto the card at the other end makes a self-loop. Refuses locked connections and duplicates
 * with a toast; returns whether the connection changed.
 */
export function reconnectEdgeEnd(
  edgeId: string,
  end: 'source' | 'target',
  nodeId: string,
  anchor: EdgeAnchor | null,
): boolean {
  const { edges, updateEdge } = useGraphStore.getState();
  const connection = edges.find((edge) => edge.id === edgeId);
  if (!connection) {
    return false;
  }
  if (connection.locked) {
    toast.info('This connection is locked — unlock it first.');
    return false;
  }
  const source = end === 'source' ? nodeId : connection.source;
  const target = end === 'target' ? nodeId : connection.target;
  const duplicate = edges.some(
    (edge) => edge.id !== edgeId && edge.source === source && edge.target === target,
  );
  if (duplicate) {
    toast.info('Those cards are already connected in this direction.');
    return false;
  }
  updateEdge(edgeId, {
    source,
    target,
    ...(end === 'source' ? { sourceAnchor: anchor } : { targetAnchor: anchor }),
    controlPoint: null,
    waypoints: null,
  });
  toast.success('Connection moved to the new card', {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
  return true;
}

/** Switches every connection on the sheet to Smart routing (one undo step). */
export function rerouteAllConnections(): void {
  const { edges, bulkUpdateEdges } = useGraphStore.getState();
  if (edges.length === 0) {
    toast.info('There are no connections on this sheet yet.');
    return;
  }
  // Locked connections keep their route.
  const unlocked = edges.filter((edge) => !edge.locked);
  if (unlocked.length === 0) {
    toast.info('Every connection on this sheet is locked — unlock them first.');
    return;
  }
  bulkUpdateEdges(
    unlocked.map((edge) => edge.id),
    { routing: 'smart', controlPoint: null, waypoints: null },
  );
  const skipped = edges.length - unlocked.length;
  const skippedNote = skipped > 0 ? ` · skipped ${skipped} locked` : '';
  toast(
    `Re-routed ${unlocked.length} connection${unlocked.length === 1 ? '' : 's'} around cards${skippedNote}`,
    { action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() } },
  );
}

/** Adds this browser's `emoji` vote to a node, or takes it back if it was already added here. */
export function toggleMyReaction(nodeId: string, emoji: string): void {
  const graph = useGraphStore.getState();
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) {
    return;
  }
  const ui = useUiStore.getState();
  const alreadyMine =
    (ui.myReactions[nodeId] ?? []).includes(emoji) && (node.reactions?.[emoji] ?? 0) > 0;
  const by = ui.userName.trim() || 'Anonymous';
  if (alreadyMine) {
    graph.removeReaction(nodeId, emoji, by);
  } else {
    graph.toggleReaction(nodeId, emoji, by);
  }
  ui.setMyReaction(nodeId, emoji, !alreadyMine);
}

export function clearNodeReactions(nodeId: string): void {
  const node = useGraphStore.getState().nodes.find((candidate) => candidate.id === nodeId);
  if (!node || Object.keys(node.reactions ?? {}).length === 0) {
    return;
  }
  useGraphStore.getState().clearReactions(nodeId);
  useUiStore.getState().clearMyReactions(nodeId);
  toast('Reactions cleared', {
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

/**
 * Which items an arrange command touches: `selection` = the selected items, `sheet` = everything,
 * `auto` = the selection when 2+ items are selected, otherwise the whole sheet.
 */
