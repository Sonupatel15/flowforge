/** Model-based architecture: shared model elements, saved perspectives and draft sheets. */
import type { Board, ConnectionEdge, Perspective, RoleNode } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { api } from '../api';
import {
  DRAFT_BASE_VERSION_NAME,
  type DraftChanges,
  draftChanges,
  draftContent,
  draftLinkFor,
  findDraftBase,
  type MergePlan,
  mergePlanCounts,
  planDraftMerge,
  resolveNodeRef,
} from '../model/drafts';
import { modelKeyOf, placementCopy, syncPatch } from '../model/modelElements';
import { navigateToBoard } from '../router';
import { createId } from '../utils';
import { makeCheckpoint, MAX_VERSIONS, withCheckpoint } from '../versionCheckpoints';
import { getViewCommands } from '../viewCommands';
import { deleteBoardById } from './boards';
import { revealNode } from './navigation';
import { errorMessage } from './shared';

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/* ---------- Workbook cache ---------- */

/** Full sheets are costly to load in server mode; panels share one recent copy. */
const WORKBOOK_MAX_AGE_MS = 15_000;
let workbookCache: { at: number; boards: Promise<Board[]> } | null = null;

/** Every sheet with its nodes and edges, reusing a copy loaded in the last few seconds. */
export function loadWorkbook({ fresh = false }: { fresh?: boolean } = {}): Promise<Board[]> {
  if (!fresh && workbookCache && Date.now() - workbookCache.at < WORKBOOK_MAX_AGE_MS) {
    return workbookCache.boards;
  }
  const boards = api.listFullBoards();
  workbookCache = { at: Date.now(), boards };
  // A failed load must not be served from the cache.
  boards.catch(() => {
    if (workbookCache?.boards === boards) workbookCache = null;
  });
  return boards;
}

function invalidateWorkbook(): void {
  workbookCache = null;
}

/* ---------- Shared model elements ---------- */

function editableNode(nodeId: string): RoleNode | null {
  const { nodes, boardLocked } = useGraphStore.getState();
  const node = nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return null;
  if (boardLocked || node.locked) {
    toast.error(boardLocked ? 'This sheet is locked' : 'This item is locked', {
      description: 'Unlock it to change its model element.',
    });
    return null;
  }
  return node;
}

/** Turns the node into a shared model element that other sheets can place and sync. */
export function makeModelElement(nodeId: string): void {
  const node = editableNode(nodeId);
  if (!node) return;
  if (modelKeyOf(node)) {
    toast.info('This item is already a model element');
    return;
  }
  useGraphStore.getState().updateNode(nodeId, { modelId: createId() });
  invalidateWorkbook();
  toast.success(`“${node.title}” is now a model element`, {
    description: 'Place it on other sheets from Architecture → Catalogue.',
  });
}

export function unlinkModelElement(nodeId: string): void {
  const node = editableNode(nodeId);
  if (!node || !modelKeyOf(node)) return;
  useGraphStore.getState().updateNode(nodeId, { modelId: null });
  invalidateWorkbook();
  toast.success(`“${node.title}” is no longer linked to the model element`);
}

/** Adds a linked copy of a model element's node at the centre of the view. */
export function placeModelElement(source: RoleNode): void {
  const graph = useGraphStore.getState();
  if (!graph.boardId) return;
  if (graph.boardLocked) {
    toast.error('This sheet is locked', { description: 'Unlock it to place elements.' });
    return;
  }
  const { userName } = useUiStore.getState();
  const position = getViewCommands().getNewNodePosition();
  const ids = graph.insertElements([placementCopy(source, position, createId(), userName)], []);
  if (ids.length === 0) return;
  invalidateWorkbook();
  useUiStore.getState().setDetailsOpen(true);
  toast.success(`Placed “${source.title}” on this sheet`);
}

/**
 * Copies the node's title, description, one-liner, category, icon and tags to every other node of
 * the same model element: on this sheet as one undo step, on other sheets directly. Locked items
 * and sheets, and draft sheets, are left alone.
 */
export async function syncModelElementFromNode(nodeId: string): Promise<void> {
  const graph = useGraphStore.getState();
  const source = graph.nodes.find((node) => node.id === nodeId);
  const modelId = source ? modelKeyOf(source) : null;
  if (!source || !modelId || !graph.boardId) return;
  let updated = 0;
  let lockedNodes = 0;
  let failed = 0;
  const lockedSheets: string[] = [];

  for (const node of graph.nodes) {
    if (node.id === source.id || modelKeyOf(node) !== modelId) continue;
    if (graph.boardLocked || node.locked) {
      lockedNodes += 1;
      continue;
    }
    const patch = syncPatch(source, node);
    if (!patch) continue;
    graph.updateNode(node.id, patch, `model-sync:${modelId}`);
    updated += 1;
  }

  let boards: Board[];
  try {
    boards = await loadWorkbook({ fresh: true });
  } catch (error) {
    toast.error('Could not load the other sheets', { description: errorMessage(error) });
    return;
  }
  for (const board of boards) {
    if (board.id === graph.boardId || board.draftOf) continue;
    const targets = board.nodes.filter((node) => modelKeyOf(node) === modelId);
    if (targets.length === 0) continue;
    if (board.locked) {
      lockedSheets.push(board.name);
      continue;
    }
    for (const node of targets) {
      if (node.locked) {
        lockedNodes += 1;
        continue;
      }
      const patch = syncPatch(source, node);
      if (!patch) continue;
      try {
        await api.updateNode(node.id, patch);
        updated += 1;
      } catch (error) {
        failed += 1;
        console.warn(`Model sync: could not update a node on “${board.name}”`, error);
      }
    }
  }
  invalidateWorkbook();

  const notes: string[] = [];
  if (lockedNodes > 0) notes.push(`${plural(lockedNodes, 'locked item')} skipped`);
  if (lockedSheets.length > 0) notes.push(`locked sheets skipped: ${lockedSheets.join(', ')}`);
  if (failed > 0) notes.push(`${plural(failed, 'item')} could not be saved`);
  const description = notes.length > 0 ? `${notes.join('; ')}.` : undefined;
  if (failed > 0) {
    toast.warning(`Synced ${plural(updated, 'copy')} of “${source.title}”`, { description });
  } else if (updated === 0) {
    toast.info('Every copy already matches this node', { description });
  } else {
    toast.success(`Synced ${plural(updated, 'copy')} of “${source.title}”`, { description });
  }
}

const REVEAL_DELAY_MS = 350;
const REVEAL_TIMEOUT_MS = 10_000;

/** Opens a sheet and, once it has loaded, selects and shows the node. */
export function showNodeOnSheet(boardId: string, nodeId: string): void {
  if (useGraphStore.getState().boardId === boardId) {
    revealNode(nodeId);
    return;
  }
  let timer = 0;
  const unsubscribe = useGraphStore.subscribe((state) => {
    if (state.boardId !== boardId || !state.nodes.some((node) => node.id === nodeId)) return;
    stop();
    // Let the canvas mount and measure the new sheet before moving the camera.
    window.setTimeout(() => revealNode(nodeId), REVEAL_DELAY_MS);
  });
  function stop(): void {
    unsubscribe();
    window.clearTimeout(timer);
  }
  timer = window.setTimeout(stop, REVEAL_TIMEOUT_MS);
  navigateToBoard(boardId);
}

/* ---------- Saved perspectives ---------- */

export async function savePerspectives(perspectives: Perspective[]): Promise<boolean> {
  const { boardId } = useGraphStore.getState();
  if (!boardId) return false;
  try {
    const board = await api.updateBoard(boardId, { perspectives });
    useGraphStore
      .getState()
      .setSheetModelMeta({ perspectives: board.perspectives ?? perspectives });
    return true;
  } catch (error) {
    toast.error('Could not save perspectives', { description: errorMessage(error) });
    return false;
  }
}

/* ---------- Drafts (future-state branches) ---------- */

const MAX_SHEET_NAME = 200;

/** Points the draft's "via" links at the draft's own copies (sheet creation re-generates ids). */
async function relinkDraftVia(board: Board, originalNodeIds: string[]): Promise<ConnectionEdge[]> {
  if (!board.edges.some((edge) => edge.via)) return board.edges;
  if (board.nodes.length !== originalNodeIds.length) {
    console.warn('Draft: node count changed on creation; "via" links were not re-linked.');
    return board.edges;
  }
  // Sheet creation keeps the node order, so position i is the copy of original node i.
  const copyOf = new Map(originalNodeIds.map((id, index) => [id, board.nodes[index].id]));
  const edges: ConnectionEdge[] = [];
  for (const edge of board.edges) {
    const via = edge.via ? (copyOf.get(edge.via) ?? null) : null;
    if (!edge.via || via === edge.via) {
      edges.push(edge);
      continue;
    }
    try {
      await api.updateEdge(edge.id, { via });
      edges.push({ ...edge, via });
    } catch (error) {
      console.warn('Draft: could not re-link a connection’s "via" item', error);
      edges.push(edge);
    }
  }
  return edges;
}

/** Copies the open sheet into a new draft sheet linked to it, then opens the draft. */
export async function createDraftOfCurrentSheet(): Promise<void> {
  const graph = useGraphStore.getState();
  if (!graph.boardId) return;
  if (graph.draftOf) {
    toast.info('This sheet is already a draft', {
      description: 'Drafts of drafts are not supported.',
    });
    return;
  }
  try {
    const content = draftContent({ nodes: graph.nodes, edges: graph.edges });
    const board = await api.createBoard({
      name: `${graph.boardName} (draft)`.slice(0, MAX_SHEET_NAME),
      description: graph.boardDescription,
      customNodeTypes: graph.customNodeTypes,
      customEdgeTypes: graph.customEdgeTypes,
      healthRules: graph.healthRules,
      perspectives: graph.perspectives,
      tagStyles: graph.tagStyles,
      stories: graph.stories,
      freehandStrokes: graph.freehandStrokes,
      draftOf: graph.boardId,
      nodes: content.nodes,
      edges: content.edges,
    });
    const edges = await relinkDraftVia(
      board,
      content.nodes.map((node) => node.id),
    );
    // The starting point lets compare/merge apply only what the draft itself changed.
    try {
      await api.updateBoard(board.id, {
        versions: [makeCheckpoint(DRAFT_BASE_VERSION_NAME, board.nodes, edges)],
      });
    } catch (error) {
      console.warn('Draft: could not save its starting point; it will be compared two-way', error);
    }
    invalidateWorkbook();
    navigateToBoard(board.id);
    toast.success(`Created draft “${board.name}”`, {
      description: 'Change it freely, then compare and merge it from Architecture → Drafts.',
    });
  } catch (error) {
    toast.error('Could not create the draft', { description: errorMessage(error) });
  }
}

export interface DraftComparison {
  original: Board;
  changes: DraftChanges;
  plan: MergePlan;
}

/** What the open draft changed compared with its original, and how a merge would apply it. */
export async function loadDraftComparison(): Promise<DraftComparison | null> {
  const graph = useGraphStore.getState();
  if (!graph.boardId || !graph.draftOf) return null;
  let original: Board;
  try {
    original = await api.getBoard(graph.draftOf);
  } catch (error) {
    toast.error('Could not load the original sheet', { description: errorMessage(error) });
    return null;
  }
  const base = findDraftBase(graph.versions);
  const draft = { nodes: graph.nodes, edges: graph.edges };
  const changes = draftChanges(original, draft, base);
  return { original, changes, plan: planDraftMerge(original, draft, changes) };
}

/**
 * Executes a merge plan on the original, filling `createdIds` (draft node id → new node id).
 * Returns how many planned connections could not be created because an end was missing.
 */
async function applyMergePlan(
  originalId: string,
  plan: MergePlan,
  createdIds: Map<string, string>,
): Promise<number> {
  let unresolved = 0;
  for (const { draftId, input } of plan.createNodes) {
    const node = await api.createNode(originalId, input);
    createdIds.set(draftId, node.id);
  }
  for (const { id, patch } of plan.updateNodes) {
    await api.updateNode(id, patch);
  }
  for (const id of plan.deleteEdges) {
    await api.deleteEdge(id);
  }
  for (const { source, target, via, input } of plan.createEdges) {
    const sourceId = resolveNodeRef(source, createdIds);
    const targetId = resolveNodeRef(target, createdIds);
    if (!sourceId || !targetId) {
      unresolved += 1;
      continue;
    }
    const viaId = via ? resolveNodeRef(via, createdIds) : null;
    await api.createEdge(originalId, { ...input, source: sourceId, target: targetId, via: viaId });
  }
  for (const { id, patch, via } of plan.updateEdges) {
    const viaPatch = via === undefined ? {} : { via: via ? resolveNodeRef(via, createdIds) : null };
    await api.updateEdge(id, { ...patch, ...viaPatch });
  }
  for (const id of plan.deleteNodes) {
    await api.deleteNode(id);
  }
  return unresolved;
}

/**
 * After a merge: links the draft's new items to the nodes created on the original and makes the
 * draft's current content its new starting point, so the next merge applies only later changes.
 */
async function rebaseDraft(draftId: string, createdIds: Map<string, string>): Promise<void> {
  const graph = useGraphStore.getState();
  if (graph.boardId !== draftId) return;
  for (const [draftNodeId, originalNodeId] of createdIds) {
    const node = graph.nodes.find((candidate) => candidate.id === draftNodeId);
    const link = draftLinkFor({ id: originalNodeId, modelId: null });
    if (node && !modelKeyOf(node) && link) {
      graph.updateNode(draftNodeId, { modelId: link }, 'draft-merge-link');
    }
  }
  const after = useGraphStore.getState();
  const versions = [
    makeCheckpoint(DRAFT_BASE_VERSION_NAME, after.nodes, after.edges),
    ...after.versions.filter((version) => version.name !== DRAFT_BASE_VERSION_NAME),
  ].slice(0, MAX_VERSIONS);
  try {
    await api.updateBoard(draftId, { versions });
    after.setVersions(versions);
  } catch (error) {
    console.warn('Draft merge: could not save the new starting point', error);
    toast.warning('The draft’s starting point was not updated', {
      description: 'Merging again may apply the same changes twice.',
    });
  }
}

/** Applies the open draft's changes to its original sheet, after saving a checkpoint there. */
export async function mergeDraftIntoOriginal(): Promise<boolean> {
  const comparison = await loadDraftComparison();
  if (!comparison) return false;
  const { original, plan } = comparison;
  const draftId = useGraphStore.getState().boardId as string;
  const draftName = useGraphStore.getState().boardName;
  if (original.locked) {
    toast.error(`“${original.name}” is locked`, { description: 'Unlock it to merge the draft.' });
    return false;
  }
  const counts = mergePlanCounts(plan);
  if (counts.added + counts.changed + counts.removed === 0) {
    toast.info('Nothing to merge', {
      description:
        counts.skipped > 0
          ? `${plural(counts.skipped, 'change')} cannot be applied (locked or missing on the original).`
          : 'The original already matches this draft.',
    });
    return false;
  }
  try {
    const checkpoint = makeCheckpoint(
      `Before merging “${draftName}”`,
      original.nodes,
      original.edges,
    );
    await api.updateBoard(original.id, {
      versions: withCheckpoint(original.versions ?? [], checkpoint),
    });
  } catch (error) {
    toast.error('Could not save a checkpoint on the original; nothing was merged', {
      description: errorMessage(error),
    });
    return false;
  }

  const createdIds = new Map<string, string>();
  let unresolved = 0;
  try {
    unresolved = await applyMergePlan(original.id, plan, createdIds);
  } catch (error) {
    await rebaseDraft(draftId, createdIds);
    invalidateWorkbook();
    toast.error('The merge stopped part-way', {
      description: `${errorMessage(error)} Restore “Before merging” from the original’s Version History to undo.`,
    });
    return false;
  }
  await rebaseDraft(draftId, createdIds);
  invalidateWorkbook();
  const skipped = counts.skipped + unresolved;
  const parts = [
    `${counts.added - unresolved} added`,
    `${counts.changed} changed`,
    `${counts.removed} removed`,
  ];
  if (skipped > 0) parts.push(`${skipped} skipped (locked or missing on the original)`);
  toast.success(`Merged into “${original.name}”`, {
    description: `${parts.join(', ')}. A checkpoint was saved in its Version History.`,
  });
  return true;
}

/** Deletes a draft sheet; when it is open, goes back to its original. */
export async function discardDraft(draftId: string): Promise<void> {
  const { boardId, draftOf } = useGraphStore.getState();
  const wasOpen = boardId === draftId;
  await deleteBoardById(draftId);
  invalidateWorkbook();
  if (!wasOpen || !draftOf) return;
  try {
    const boards = await api.listBoards();
    const deleted = !boards.some((board) => board.id === draftId);
    if (deleted && boards.some((board) => board.id === draftOf)) {
      navigateToBoard(draftOf, { replace: true });
    }
  } catch (error) {
    console.warn('Discard draft: could not open the original sheet', error);
  }
}
