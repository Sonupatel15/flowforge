import type {
  Board,
  BoardComment,
  BoardVersion,
  ConnectionEdge,
  CustomEdgeType,
  CustomNodeType,
  DecisionRecord,
  FreehandStroke,
  HealthRule,
  Perspective,
  Position,
  RoleNode,
  Story,
  TagStyle,
  UpdateEdgeInput,
  UpdateNodeInput,
  VotingSession,
} from '@flowforge/shared';
import { DEFAULT_NODE_ICON } from '@flowforge/shared';
import { create, type StateCreator } from 'zustand';

import { carriedNodeIds } from '@/lib/containers';
import type { GraphSnapshot } from '@/lib/graphSnapshot';
import { jumpHistory } from '@/lib/historyTimeline';
import { createId, defaultZIndexForShape, nowIso } from '@/lib/utils';

const HISTORY_LIMIT = 100;
/** Edits with the same key inside this window become one undo step (e.g. typing a title). */
const HISTORY_MERGE_WINDOW_MS = 1200;
const DUPLICATE_OFFSET = 40;

export interface Selection {
  nodeIds: string[];
  edgeIds: string[];
}

export const EMPTY_SELECTION: Selection = { nodeIds: [], edgeIds: [] };

export interface NewNodeInput extends Partial<Omit<RoleNode, 'id' | 'boardId' | 'updatedAt'>> {
  position: Position;
}

export interface NewEdgeInput extends Partial<
  Omit<ConnectionEdge, 'id' | 'boardId' | 'updatedAt'>
> {
  source: string;
  target: string;
}

/** An undo step: the graph plus the freehand annotations drawn on it. */
export interface HistoryEntry extends GraphSnapshot {
  freehandStrokes: FreehandStroke[];
  /**
   * Optional description of the change next to this state (see lib/historyTimeline.ts); when
   * absent the history panel describes the change from the two snapshots.
   */
  label?: string;
}

export interface GraphClipboard {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
}

export interface GraphState {
  boardId: string | null;
  boardName: string;
  boardDescription: string;
  /** Sheet-level edit lock (persisted with the sheet): the canvas is view-only while true. */
  boardLocked: boolean;
  stories: Story[];
  comments: BoardComment[];
  freehandStrokes: FreehandStroke[];
  versions: BoardVersion[];
  customNodeTypes: CustomNodeType[];
  customEdgeTypes: CustomEdgeType[];
  healthRules: HealthRule[];
  /** Saved tag/category views of the sheet. */
  perspectives: Perspective[];
  /** Architecture decision records linked to elements of this sheet. */
  decisions: DecisionRecord[];
  /** Styles applied to nodes by tag (style theme as data). */
  tagStyles: TagStyle[];
  /** Sheet this sheet is a draft (future-state branch) of; null for normal sheets. */
  draftOf: string | null;
  votingSession: VotingSession | null;
  nodes: RoleNode[];
  edges: ConnectionEdge[];
  selection: Selection;
  clipboard: GraphClipboard | null;
  past: HistoryEntry[];
  future: HistoryEntry[];
  lastHistoryKey: string | null;
  lastHistoryAt: number;

  loadBoard: (board: Board) => void;
  replaceFromServer: (board: Board) => void;
  clearBoard: () => void;
  setBoardMeta: (meta: { name?: string; description?: string }) => void;
  setBoardLocked: (locked: boolean) => void;
  setStories: (stories: Story[]) => void;
  setComments: (comments: BoardComment[]) => void;
  setFreehandStrokes: (strokes: FreehandStroke[]) => void;
  addStroke: (stroke: FreehandStroke) => void;
  removeStroke: (strokeId: string) => void;
  /** Replaces one stroke with what is left of it after partial erasing (no pieces = removed). */
  splitStroke: (strokeId: string, pieces: FreehandStroke[]) => void;
  clearStrokes: () => void;
  setVersions: (versions: BoardVersion[]) => void;
  setCustomTypes: (types: { nodeTypes?: CustomNodeType[]; edgeTypes?: CustomEdgeType[] }) => void;
  setHealthRules: (rules: HealthRule[]) => void;
  setSheetModelMeta: (meta: {
    perspectives?: Perspective[];
    decisions?: DecisionRecord[];
    tagStyles?: TagStyle[];
    draftOf?: string | null;
  }) => void;
  setVotingSession: (session: VotingSession | null) => void;

  addNode: (input: NewNodeInput) => RoleNode | null;
  updateNode: (nodeId: string, patch: UpdateNodeInput, historyKey?: string) => void;
  bulkUpdateNodes: (nodeIds: string[], patch: UpdateNodeInput) => void;
  /**
   * Applies one patch to several connections as a single undo step. Locked connections only take
   * a patch that changes nothing but `locked`.
   */
  bulkUpdateEdges: (edgeIds: string[], patch: UpdateEdgeInput) => void;
  /**
   * Moves nodes as one undo step. With `clearBends`, unlocked connections whose two ends both
   * moved drop their hand-placed bend point / waypoints (they no longer fit the new layout).
   */
  moveNodes: (positions: Record<string, Position>, options?: { clearBends?: boolean }) => void;
  nudgeSelection: (dx: number, dy: number) => void;
  groupSelection: () => string | null;
  ungroupSelection: () => void;
  /** Adds one `emoji` vote; `by` records who added it. */
  toggleReaction: (nodeId: string, emoji: string, by?: string) => void;
  /** Takes one vote of `emoji` back off the node (the key disappears at zero). */
  removeReaction: (nodeId: string, emoji: string, by?: string) => void;
  clearReactions: (nodeId: string) => void;
  restoreSnapshot: (nodes: RoleNode[], edges: ConnectionEdge[], label?: string) => void;
  duplicateNodes: (nodeIds: string[], createdBy: string) => void;
  /**
   * Adds ready-made nodes and edges (fresh ids are assigned; edges are re-wired to them) as one
   * undo step and selects the new nodes. Returns the new node ids.
   */
  insertElements: (
    nodes: Array<Omit<RoleNode, 'boardId' | 'updatedAt'>>,
    edges: Array<Omit<ConnectionEdge, 'boardId' | 'updatedAt'>>,
  ) => string[];
  copySelection: () => number;
  pasteClipboard: (createdBy: string, offset?: number) => number;
  bringToFront: (nodeIds: string[]) => void;
  sendToBack: (nodeIds: string[]) => void;
  toggleLockNodes: (nodeIds: string[]) => void;
  /** Unlocks every locked node and connection on the sheet; returns how many were unlocked. */
  unlockAllNodes: () => number;
  /** Deletes the nodes (locked ones are kept); returns how many locked nodes were skipped. */
  deleteNodes: (nodeIds: string[]) => number;

  /** Adds a connection; source === target makes a self-loop. Refuses duplicates. */
  addEdge: (input: NewEdgeInput) => ConnectionEdge | null;
  /** Locked connections ignore every patch except one that only changes `locked`. */
  updateEdge: (edgeId: string, patch: UpdateEdgeInput, historyKey?: string) => void;
  /** Deletes the connections (locked ones are kept); returns how many locked ones were skipped. */
  deleteEdges: (edgeIds: string[]) => number;

  /**
   * Deletes the selection (locked nodes and connections are kept); returns how many locked items
   * were skipped.
   */
  deleteSelection: () => number;
  selectAll: () => void;
  setSelection: (selection: Selection) => void;
  selectNode: (nodeId: string) => void;
  selectEdge: (edgeId: string) => void;
  clearSelection: () => void;

  undo: () => void;
  redo: () => void;
  /** Undoes or redoes several steps at once; `target` indexes [...past, current, ...future]. */
  jumpToHistory: (target: number) => void;
}

type SetState = Parameters<StateCreator<GraphState>>[0];
type GetState = Parameters<StateCreator<GraphState>>[1];

const initialData = {
  boardId: null,
  boardName: '',
  boardDescription: '',
  boardLocked: false,
  stories: [],
  comments: [],
  freehandStrokes: [],
  versions: [],
  customNodeTypes: [],
  customEdgeTypes: [],
  healthRules: [],
  perspectives: [],
  decisions: [],
  tagStyles: [],
  draftOf: null,
  votingSession: null,
  nodes: [],
  edges: [],
  selection: EMPTY_SELECTION,
  clipboard: null,
  past: [],
  future: [],
  lastHistoryKey: null,
  lastHistoryAt: 0,
} satisfies Partial<GraphState>;

/**
 * Saves the current graph as an undo step before a change.
 * Consecutive changes with the same `historyKey` are merged into one step.
 */
function recordHistory(set: SetState, get: GetState, historyKey?: string, label?: string): void {
  const state = get();
  const now = Date.now();
  const isSameEdit =
    historyKey !== undefined &&
    historyKey === state.lastHistoryKey &&
    now - state.lastHistoryAt < HISTORY_MERGE_WINDOW_MS;

  if (isSameEdit) {
    set({ lastHistoryAt: now });
    return;
  }

  const snapshot: HistoryEntry = {
    nodes: state.nodes,
    edges: state.edges,
    freehandStrokes: state.freehandStrokes,
    ...(label ? { label } : {}),
  };
  set({
    past: [...state.past, snapshot].slice(-HISTORY_LIMIT),
    future: [],
    lastHistoryKey: historyKey ?? null,
    lastHistoryAt: now,
  });
}

function pruneSelection(selection: Selection, snapshot: GraphSnapshot): Selection {
  const nodeIds = new Set(snapshot.nodes.map((node) => node.id));
  const edgeIds = new Set(snapshot.edges.map((edge) => edge.id));
  return {
    nodeIds: selection.nodeIds.filter((id) => nodeIds.has(id)),
    edgeIds: selection.edgeIds.filter((id) => edgeIds.has(id)),
  };
}

/** True when a patch changes nothing but the lock, the only edit a locked connection accepts. */
function isLockOnlyPatch(patch: UpdateEdgeInput): boolean {
  const keys = Object.keys(patch);
  return keys.length > 0 && keys.every((key) => key === 'locked');
}

/** Whether `patch` may be applied to `edge` (locked connections only take lock-only patches). */
function canPatchEdge(edge: ConnectionEdge, patch: UpdateEdgeInput): boolean {
  return !edge.locked || isLockOnlyPatch(patch);
}

/** A copied connection starts unlocked, as copied nodes do. */
function unlockedCopy(edge: ConnectionEdge): ConnectionEdge {
  return edge.locked ? { ...edge, locked: false } : edge;
}

/**
 * Gives copied nodes their own groups: copies of one group share a new group id,
 * so moving or ungrouping the copies never affects the originals.
 */
function groupIdRemapper(): (groupId: string | null | undefined) => string | null {
  const groupMap = new Map<string, string>();
  return (groupId) => {
    if (!groupId) {
      return null;
    }
    let copyGroupId = groupMap.get(groupId);
    if (!copyGroupId) {
      copyGroupId = createId();
      groupMap.set(groupId, copyGroupId);
    }
    return copyGroupId;
  };
}

export const graphStoreCreator: StateCreator<GraphState> = (set, get) => ({
  ...initialData,

  loadBoard: (board) => {
    set({
      ...initialData,
      boardId: board.id,
      boardName: board.name,
      boardDescription: board.description,
      boardLocked: board.locked ?? false,
      stories: board.stories,
      comments: board.comments ?? [],
      freehandStrokes: board.freehandStrokes ?? [],
      versions: board.versions ?? [],
      customNodeTypes: board.customNodeTypes ?? [],
      customEdgeTypes: board.customEdgeTypes ?? [],
      healthRules: board.healthRules ?? [],
      perspectives: board.perspectives ?? [],
      decisions: board.decisions ?? [],
      tagStyles: board.tagStyles ?? [],
      draftOf: board.draftOf ?? null,
      votingSession: board.votingSession ?? null,
      nodes: board.nodes,
      edges: board.edges,
    });
  },

  replaceFromServer: (board) => {
    const snapshot = { nodes: board.nodes, edges: board.edges };
    set((state) => ({
      boardName: board.name,
      boardDescription: board.description,
      boardLocked: board.locked ?? false,
      stories: board.stories,
      comments: board.comments ?? [],
      freehandStrokes: board.freehandStrokes ?? [],
      versions: board.versions ?? [],
      customNodeTypes: board.customNodeTypes ?? [],
      customEdgeTypes: board.customEdgeTypes ?? [],
      healthRules: board.healthRules ?? [],
      perspectives: board.perspectives ?? [],
      decisions: board.decisions ?? [],
      tagStyles: board.tagStyles ?? [],
      draftOf: board.draftOf ?? null,
      votingSession: board.votingSession ?? null,
      nodes: board.nodes,
      edges: board.edges,
      selection: pruneSelection(state.selection, snapshot),
      // Someone else changed the board: local undo steps would overwrite their work.
      past: [],
      future: [],
      lastHistoryKey: null,
    }));
  },

  clearBoard: () => {
    set({ ...initialData });
  },

  setBoardMeta: ({ name, description }) => {
    set((state) => ({
      boardName: name ?? state.boardName,
      boardDescription: description ?? state.boardDescription,
    }));
  },

  setBoardLocked: (boardLocked) => {
    set({ boardLocked });
  },

  setStories: (stories) => {
    set({ stories });
  },

  setVotingSession: (votingSession) => {
    set({ votingSession });
  },

  setComments: (comments) => {
    set({ comments });
  },

  setFreehandStrokes: (freehandStrokes) => {
    set({ freehandStrokes });
  },

  addStroke: (stroke) => {
    recordHistory(set, get);
    set((state) => ({ freehandStrokes: [...state.freehandStrokes, stroke] }));
  },

  removeStroke: (strokeId) => {
    if (!get().freehandStrokes.some((s) => s.id === strokeId)) {
      return;
    }
    // One eraser drag across several strokes becomes a single undo step.
    recordHistory(set, get, 'erase-strokes');
    set((state) => ({
      freehandStrokes: state.freehandStrokes.filter((s) => s.id !== strokeId),
    }));
  },

  splitStroke: (strokeId, pieces) => {
    const index = get().freehandStrokes.findIndex((s) => s.id === strokeId);
    if (index < 0) {
      return;
    }
    // Shares the eraser's history key: one drag is one undo step.
    recordHistory(set, get, 'erase-strokes');
    set((state) => {
      const next = [...state.freehandStrokes];
      next.splice(index, 1, ...pieces);
      return { freehandStrokes: next };
    });
  },

  clearStrokes: () => {
    if (get().freehandStrokes.length === 0) {
      return;
    }
    recordHistory(set, get);
    set({ freehandStrokes: [] });
  },

  setVersions: (versions) => {
    set({ versions });
  },

  setCustomTypes: ({ nodeTypes, edgeTypes }) => {
    set((state) => ({
      customNodeTypes: nodeTypes ?? state.customNodeTypes,
      customEdgeTypes: edgeTypes ?? state.customEdgeTypes,
    }));
  },

  setHealthRules: (healthRules) => {
    set({ healthRules });
  },

  setSheetModelMeta: (meta) => {
    set((state) => ({
      perspectives: meta.perspectives ?? state.perspectives,
      decisions: meta.decisions ?? state.decisions,
      tagStyles: meta.tagStyles ?? state.tagStyles,
      draftOf: meta.draftOf !== undefined ? meta.draftOf : state.draftOf,
    }));
  },

  addNode: (input) => {
    const { boardId } = get();
    if (!boardId) {
      return null;
    }
    const shape = input.shape ?? 'card';
    const node: RoleNode = {
      id: createId(),
      boardId,
      title: input.title ?? 'New node',
      oneLiner: input.oneLiner ?? '',
      description: input.description ?? '',
      inputs: input.inputs ?? [],
      outputs: input.outputs ?? [],
      metrics: input.metrics ?? [],
      outcome: input.outcome ?? '',
      category: input.category ?? 'custom',
      color: input.color ?? null,
      icon: input.icon ?? DEFAULT_NODE_ICON,
      position: input.position,
      tags: input.tags ?? [],
      shape,
      width: input.width ?? null,
      height: input.height ?? null,
      fillStyle: input.fillStyle ?? 'solid',
      strokeStyle: input.strokeStyle ?? 'solid',
      strokeWidth: input.strokeWidth ?? 1,
      opacity: input.opacity ?? 100,
      fontFamily: input.fontFamily ?? (shape === 'sticky' ? 'hand' : 'sans'),
      fontSize: input.fontSize ?? 'md',
      textAlign: input.textAlign ?? 'left',
      zIndex: input.zIndex ?? defaultZIndexForShape(shape),
      locked: input.locked ?? false,
      groupId: input.groupId ?? null,
      imageUrl: input.imageUrl ?? null,
      codeLang: input.codeLang ?? null,
      tableColumns: input.tableColumns ?? [],
      reactions: input.reactions ?? {},
      reactors: input.reactors ?? {},
      sysMeta: input.sysMeta ?? null,
      customType: input.customType ?? null,
      linkedBoardId: input.linkedBoardId ?? null,
      createdBy: input.createdBy ?? '',
      updatedAt: nowIso(),
    };
    recordHistory(set, get);
    set((state) => ({
      nodes: [...state.nodes, node],
      selection: { nodeIds: [node.id], edgeIds: [] },
    }));
    return node;
  },

  updateNode: (nodeId, patch, historyKey) => {
    if (!get().nodes.some((node) => node.id === nodeId)) {
      return;
    }
    recordHistory(set, get, historyKey);
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId ? { ...node, ...patch, updatedAt: nowIso() } : node,
      ),
    }));
  },

  bulkUpdateNodes: (nodeIds, patch) => {
    if (nodeIds.length === 0) return;
    const setIds = new Set(nodeIds);
    recordHistory(set, get);
    set((state) => ({
      nodes: state.nodes.map((node) =>
        setIds.has(node.id) ? { ...node, ...patch, updatedAt: nowIso() } : node,
      ),
    }));
  },

  bulkUpdateEdges: (edgeIds, patch) => {
    const targetIds = new Set(
      get()
        .edges.filter((edge) => edgeIds.includes(edge.id) && canPatchEdge(edge, patch))
        .map((edge) => edge.id),
    );
    if (targetIds.size === 0) return;
    recordHistory(set, get);
    set((state) => ({
      edges: state.edges.map((edge) =>
        targetIds.has(edge.id) ? { ...edge, ...patch, updatedAt: nowIso() } : edge,
      ),
    }));
  },

  nudgeSelection: (dx, dy) => {
    const state = get();
    if (state.selection.nodeIds.length === 0 || (dx === 0 && dy === 0)) return;
    // Frames and swimlanes carry their contents along.
    const movingIds = state.selection.nodeIds.filter(
      (id) => !state.nodes.find((node) => node.id === id)?.locked,
    );
    const setIds = new Set([...movingIds, ...carriedNodeIds(movingIds, state.nodes)]);
    recordHistory(set, get, 'nudge');
    set({
      nodes: state.nodes.map((node) =>
        setIds.has(node.id) && !node.locked
          ? {
              ...node,
              position: { x: Math.round(node.position.x + dx), y: Math.round(node.position.y + dy) },
              updatedAt: nowIso(),
            }
          : node,
      ),
    });
  },

  groupSelection: () => {
    const state = get();
    if (state.selection.nodeIds.length < 2) return null;
    const groupId = createId();
    const setIds = new Set(state.selection.nodeIds);
    recordHistory(set, get);
    set({
      nodes: state.nodes.map((node) =>
        setIds.has(node.id) ? { ...node, groupId, updatedAt: nowIso() } : node,
      ),
    });
    return groupId;
  },

  ungroupSelection: () => {
    const state = get();
    if (state.selection.nodeIds.length === 0) return;
    const setIds = new Set(state.selection.nodeIds);
    const affectedGroups = new Set(
      state.nodes.filter((n) => setIds.has(n.id) && n.groupId).map((n) => n.groupId as string),
    );
    if (affectedGroups.size === 0) return;
    recordHistory(set, get);
    set({
      nodes: state.nodes.map((node) =>
        node.groupId && affectedGroups.has(node.groupId)
          ? { ...node, groupId: null, updatedAt: nowIso() }
          : node,
      ),
    });
  },

  toggleReaction: (nodeId, emoji, by) => {
    const state = get();
    const target = state.nodes.find((n) => n.id === nodeId);
    if (!target) return;
    const nextReactions = { ...(target.reactions ?? {}) };
    nextReactions[emoji] = (nextReactions[emoji] ?? 0) + 1;
    const nextReactors = { ...(target.reactors ?? {}) };
    if (by) {
      nextReactors[emoji] = [...(nextReactors[emoji] ?? []), by];
    }
    recordHistory(set, get);
    set({
      nodes: state.nodes.map((n) =>
        n.id === nodeId
          ? { ...n, reactions: nextReactions, reactors: nextReactors, updatedAt: nowIso() }
          : n,
      ),
    });
  },

  removeReaction: (nodeId, emoji, by) => {
    const state = get();
    const target = state.nodes.find((n) => n.id === nodeId);
    const current = target?.reactions?.[emoji] ?? 0;
    if (!target || current <= 0) return;
    const nextReactions = { ...target.reactions };
    if (current > 1) {
      nextReactions[emoji] = current - 1;
    } else {
      delete nextReactions[emoji];
    }
    const nextReactors = { ...(target.reactors ?? {}) };
    const names = [...(nextReactors[emoji] ?? [])];
    // Drop this person's name once; with no match, drop the newest name so counts stay in step.
    const nameIndex = by ? names.lastIndexOf(by) : -1;
    if (nameIndex >= 0) {
      names.splice(nameIndex, 1);
    } else if (names.length >= current) {
      names.pop();
    }
    if (names.length > 0 && nextReactions[emoji]) {
      nextReactors[emoji] = names;
    } else {
      delete nextReactors[emoji];
    }
    recordHistory(set, get);
    set({
      nodes: state.nodes.map((n) =>
        n.id === nodeId
          ? { ...n, reactions: nextReactions, reactors: nextReactors, updatedAt: nowIso() }
          : n,
      ),
    });
  },

  clearReactions: (nodeId) => {
    const state = get();
    const target = state.nodes.find((n) => n.id === nodeId);
    if (!target || Object.keys(target.reactions ?? {}).length === 0) return;
    recordHistory(set, get);
    set({
      nodes: state.nodes.map((n) =>
        n.id === nodeId ? { ...n, reactions: {}, reactors: {}, updatedAt: nowIso() } : n,
      ),
    });
  },

  restoreSnapshot: (nodes, edges, label) => {
    const { boardId } = get();
    if (!boardId) return;
    recordHistory(set, get, undefined, label ?? 'Restored a saved version');
    set({
      nodes: nodes.map((n) => ({ ...n, boardId })),
      edges: edges.map((e) => ({ ...e, boardId })),
      selection: EMPTY_SELECTION,
    });
  },

  moveNodes: (positions, options) => {
    const movedIds = Object.keys(positions);
    const hasRealMove = get().nodes.some((node) => {
      const next = positions[node.id];
      return next !== undefined && (next.x !== node.position.x || next.y !== node.position.y);
    });
    if (movedIds.length === 0 || !hasRealMove) {
      return;
    }
    recordHistory(set, get);
    const moved = (id: string) => positions[id] !== undefined;
    set((state) => ({
      nodes: state.nodes.map((node) => {
        const next = positions[node.id];
        return next ? { ...node, position: next, updatedAt: nowIso() } : node;
      }),
      edges: options?.clearBends
        ? state.edges.map((edge) =>
            !edge.locked &&
            moved(edge.source) &&
            moved(edge.target) &&
            (edge.controlPoint || (edge.waypoints && edge.waypoints.length > 0))
              ? { ...edge, controlPoint: null, waypoints: null, updatedAt: nowIso() }
              : edge,
          )
        : state.edges,
    }));
  },

  duplicateNodes: (nodeIds, createdBy) => {
    const state = get();
    const originals = state.nodes.filter((node) => nodeIds.includes(node.id));
    if (originals.length === 0) {
      return;
    }
    const idMap = new Map<string, string>();
    const copyGroupId = groupIdRemapper();
    const copies: RoleNode[] = originals.map((node) => {
      const copyId = createId();
      idMap.set(node.id, copyId);
      return {
        ...node,
        id: copyId,
        groupId: copyGroupId(node.groupId),
        title: `${node.title} (copy)`,
        position: { x: node.position.x + DUPLICATE_OFFSET, y: node.position.y + DUPLICATE_OFFSET },
        // A copy is meant to be moved, so it starts unlocked (as pasted copies do).
        locked: false,
        createdBy,
        updatedAt: nowIso(),
      };
    });
    // Edges between duplicated nodes are copied too, so a duplicated group keeps its wiring.
    const copiedEdges: ConnectionEdge[] = state.edges
      .filter((edge) => idMap.has(edge.source) && idMap.has(edge.target))
      .map((edge) => ({
        ...unlockedCopy(edge),
        id: createId(),
        source: idMap.get(edge.source) as string,
        target: idMap.get(edge.target) as string,
        createdBy,
        updatedAt: nowIso(),
      }));

    recordHistory(set, get);
    set({
      nodes: [...state.nodes, ...copies],
      edges: [...state.edges, ...copiedEdges],
      selection: { nodeIds: copies.map((node) => node.id), edgeIds: [] },
    });
  },

  insertElements: (nodesToAdd, edgesToAdd) => {
    const { boardId } = get();
    if (!boardId || nodesToAdd.length === 0) {
      return [];
    }
    const idMap = new Map<string, string>();
    const copyGroupId = groupIdRemapper();
    const nodes: RoleNode[] = nodesToAdd.map((node) => {
      const id = createId();
      idMap.set(node.id, id);
      return { ...node, id, boardId, groupId: copyGroupId(node.groupId), updatedAt: nowIso() };
    });
    const edges: ConnectionEdge[] = edgesToAdd
      .filter((edge) => idMap.has(edge.source) && idMap.has(edge.target))
      .map((edge) => ({
        ...edge,
        id: createId(),
        boardId,
        source: idMap.get(edge.source) as string,
        target: idMap.get(edge.target) as string,
        updatedAt: nowIso(),
      }));
    recordHistory(set, get);
    set((state) => ({
      nodes: [...state.nodes, ...nodes],
      edges: [...state.edges, ...edges],
      selection: { nodeIds: nodes.map((node) => node.id), edgeIds: [] },
    }));
    return nodes.map((node) => node.id);
  },

  copySelection: () => {
    const state = get();
    const selectedSet = new Set(state.selection.nodeIds);
    const nodes = state.nodes.filter((n) => selectedSet.has(n.id));
    if (nodes.length === 0) {
      return 0;
    }
    const edges = state.edges.filter((e) => selectedSet.has(e.source) && selectedSet.has(e.target));
    set({ clipboard: { nodes, edges } });
    return nodes.length;
  },

  pasteClipboard: (createdBy, offset = DUPLICATE_OFFSET) => {
    const state = get();
    if (!state.boardId || !state.clipboard || state.clipboard.nodes.length === 0) {
      return 0;
    }
    const idMap = new Map<string, string>();
    const copyGroupId = groupIdRemapper();
    const copies: RoleNode[] = state.clipboard.nodes.map((node) => {
      const copyId = createId();
      idMap.set(node.id, copyId);
      return {
        ...node,
        id: copyId,
        groupId: copyGroupId(node.groupId),
        boardId: state.boardId as string,
        position: { x: node.position.x + offset, y: node.position.y + offset },
        locked: false,
        createdBy,
        updatedAt: nowIso(),
      };
    });
    const copiedEdges: ConnectionEdge[] = state.clipboard.edges
      .filter((edge) => idMap.has(edge.source) && idMap.has(edge.target))
      .map((edge) => ({
        ...unlockedCopy(edge),
        id: createId(),
        boardId: state.boardId as string,
        source: idMap.get(edge.source) as string,
        target: idMap.get(edge.target) as string,
        createdBy,
        updatedAt: nowIso(),
      }));
    recordHistory(set, get);
    set({
      nodes: [...state.nodes, ...copies],
      edges: [...state.edges, ...copiedEdges],
      selection: { nodeIds: copies.map((n) => n.id), edgeIds: [] },
      // Shift clipboard so repeated Ctrl+V cascades neatly
      clipboard: { nodes: copies, edges: copiedEdges },
    });
    return copies.length;
  },

  bringToFront: (nodeIds) => {
    if (nodeIds.length === 0) {
      return;
    }
    const state = get();
    const maxZ = state.nodes.reduce((acc, n) => Math.max(acc, n.zIndex ?? 0), 0);
    const targetSet = new Set(nodeIds);
    recordHistory(set, get);
    set({
      nodes: state.nodes.map((n) =>
        targetSet.has(n.id) ? { ...n, zIndex: Math.min(1000, maxZ + 1), updatedAt: nowIso() } : n,
      ),
    });
  },

  sendToBack: (nodeIds) => {
    if (nodeIds.length === 0) {
      return;
    }
    const state = get();
    const minZ = state.nodes.reduce((acc, n) => Math.min(acc, n.zIndex ?? 0), 0);
    const targetSet = new Set(nodeIds);
    recordHistory(set, get);
    set({
      nodes: state.nodes.map((n) =>
        targetSet.has(n.id) ? { ...n, zIndex: Math.max(-100, minZ - 1), updatedAt: nowIso() } : n,
      ),
    });
  },

  toggleLockNodes: (nodeIds) => {
    if (nodeIds.length === 0) {
      return;
    }
    const state = get();
    const targetSet = new Set(nodeIds);
    const anyUnlocked = state.nodes.some((n) => targetSet.has(n.id) && !n.locked);
    recordHistory(set, get);
    set({
      nodes: state.nodes.map((n) =>
        targetSet.has(n.id) ? { ...n, locked: anyUnlocked, updatedAt: nowIso() } : n,
      ),
    });
  },

  unlockAllNodes: () => {
    const lockedNodes = get().nodes.filter((node) => node.locked).length;
    const lockedEdges = get().edges.filter((edge) => edge.locked).length;
    if (lockedNodes + lockedEdges === 0) {
      return 0;
    }
    recordHistory(set, get);
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.locked ? { ...node, locked: false, updatedAt: nowIso() } : node,
      ),
      edges: state.edges.map((edge) =>
        edge.locked ? { ...edge, locked: false, updatedAt: nowIso() } : edge,
      ),
    }));
    return lockedNodes + lockedEdges;
  },

  deleteNodes: (nodeIds) => {
    if (nodeIds.length === 0) {
      return 0;
    }
    const lockedIds = new Set(get().nodes.filter((node) => node.locked).map((node) => node.id));
    const removed = new Set(nodeIds.filter((id) => !lockedIds.has(id)));
    const skipped = nodeIds.length - removed.size;
    if (removed.size === 0) {
      return skipped;
    }
    recordHistory(set, get);
    set((state) => {
      const snapshot = {
        nodes: state.nodes.filter((node) => !removed.has(node.id)),
        edges: state.edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target)),
      };
      return { ...snapshot, selection: pruneSelection(state.selection, snapshot) };
    });
    return skipped;
  },

  addEdge: (input) => {
    const state = get();
    if (!state.boardId) {
      return null;
    }
    const nodeIds = new Set(state.nodes.map((node) => node.id));
    if (!nodeIds.has(input.source) || !nodeIds.has(input.target)) {
      return null;
    }
    const alreadyConnected = state.edges.some(
      (edge) => edge.source === input.source && edge.target === input.target,
    );
    if (alreadyConnected) {
      return null;
    }
    const edge: ConnectionEdge = {
      id: createId(),
      boardId: state.boardId,
      source: input.source,
      target: input.target,
      label: input.label ?? '',
      whatFlows: input.whatFlows ?? '',
      description: input.description ?? '',
      outcome: input.outcome ?? '',
      type: input.type ?? 'custom',
      direction: input.direction ?? 'one-way',
      style: input.style ?? 'solid',
      color: input.color ?? null,
      controlPoint: input.controlPoint ?? null,
      sourceAnchor: input.sourceAnchor ?? null,
      targetAnchor: input.targetAnchor ?? null,
      routing: input.routing ?? null,
      waypoints: input.waypoints ?? null,
      customType: input.customType ?? null,
      ...(input.via ? { via: input.via } : {}),
      ...(input.locked ? { locked: true } : {}),
      createdBy: input.createdBy ?? '',
      updatedAt: nowIso(),
    };
    recordHistory(set, get);
    set({ edges: [...state.edges, edge], selection: { nodeIds: [], edgeIds: [edge.id] } });
    return edge;
  },

  updateEdge: (edgeId, patch, historyKey) => {
    const current = get().edges.find((edge) => edge.id === edgeId);
    if (!current || !canPatchEdge(current, patch)) {
      return;
    }
    recordHistory(set, get, historyKey);
    set((state) => ({
      edges: state.edges.map((edge) =>
        edge.id === edgeId ? { ...edge, ...patch, updatedAt: nowIso() } : edge,
      ),
    }));
  },

  deleteEdges: (edgeIds) => {
    if (edgeIds.length === 0) {
      return 0;
    }
    const lockedIds = new Set(get().edges.filter((edge) => edge.locked).map((edge) => edge.id));
    const removed = new Set(edgeIds.filter((id) => !lockedIds.has(id)));
    const skipped = edgeIds.length - removed.size;
    if (removed.size === 0) {
      return skipped;
    }
    recordHistory(set, get);
    set((state) => {
      const snapshot = {
        nodes: state.nodes,
        edges: state.edges.filter((edge) => !removed.has(edge.id)),
      };
      return { edges: snapshot.edges, selection: pruneSelection(state.selection, snapshot) };
    });
    return skipped;
  },

  deleteSelection: () => {
    const { selection, nodes, edges } = get();
    if (selection.nodeIds.length === 0 && selection.edgeIds.length === 0) {
      return 0;
    }
    // Locked items survive a delete; they stay selected so the person sees what was kept.
    // A locked connection still goes with a deleted card (it cannot dangle).
    const lockedIds = new Set(nodes.filter((node) => node.locked).map((node) => node.id));
    const lockedEdgeIds = new Set(edges.filter((edge) => edge.locked).map((edge) => edge.id));
    const keptNodeIds = selection.nodeIds.filter((id) => lockedIds.has(id));
    const keptEdgeIds = selection.edgeIds.filter((id) => lockedEdgeIds.has(id));
    const skipped = keptNodeIds.length + keptEdgeIds.length;
    const removedNodes = new Set(selection.nodeIds.filter((id) => !lockedIds.has(id)));
    const removedEdges = new Set(selection.edgeIds.filter((id) => !lockedEdgeIds.has(id)));
    if (removedNodes.size === 0 && removedEdges.size === 0) {
      return skipped;
    }
    recordHistory(set, get);
    const remainingEdges = edges.filter(
      (edge) =>
        !removedEdges.has(edge.id) &&
        !removedNodes.has(edge.source) &&
        !removedNodes.has(edge.target),
    );
    const remainingEdgeIds = new Set(remainingEdges.map((edge) => edge.id));
    const survivingEdgeIds = keptEdgeIds.filter((id) => remainingEdgeIds.has(id));
    set({
      nodes: nodes.filter((node) => !removedNodes.has(node.id)),
      edges: remainingEdges,
      selection: { nodeIds: keptNodeIds, edgeIds: survivingEdgeIds },
    });
    return keptNodeIds.length + survivingEdgeIds.length;
  },

  selectAll: () => {
    const state = get();
    const hiddenIds = new Set(state.nodes.filter((n) => n.hidden).map((n) => n.id));
    set({
      selection: {
        // Hidden items (Layers panel) are not on the canvas, so they are not selected.
        nodeIds: state.nodes.filter((n) => !n.hidden).map((n) => n.id),
        edgeIds: state.edges
          .filter((e) => !hiddenIds.has(e.source) && !hiddenIds.has(e.target))
          .map((e) => e.id),
      },
    });
  },

  setSelection: (selection) => {
    set({ selection });
  },

  selectNode: (nodeId) => {
    set({ selection: { nodeIds: [nodeId], edgeIds: [] } });
  },

  selectEdge: (edgeId) => {
    set({ selection: { nodeIds: [], edgeIds: [edgeId] } });
  },

  clearSelection: () => {
    set({ selection: EMPTY_SELECTION });
  },

  undo: () => {
    const state = get();
    const previous = state.past[state.past.length - 1];
    if (!previous) {
      return;
    }
    const current: HistoryEntry = {
      nodes: state.nodes,
      edges: state.edges,
      freehandStrokes: state.freehandStrokes,
    };
    if (previous.label) {
      current.label = previous.label;
    }
    set({
      nodes: previous.nodes,
      edges: previous.edges,
      freehandStrokes: previous.freehandStrokes,
      past: state.past.slice(0, -1),
      future: [current, ...state.future],
      selection: pruneSelection(state.selection, previous),
      lastHistoryKey: null,
    });
  },

  redo: () => {
    const state = get();
    const next = state.future[0];
    if (!next) {
      return;
    }
    const current: HistoryEntry = {
      nodes: state.nodes,
      edges: state.edges,
      freehandStrokes: state.freehandStrokes,
    };
    if (next.label) {
      current.label = next.label;
    }
    set({
      nodes: next.nodes,
      edges: next.edges,
      freehandStrokes: next.freehandStrokes,
      past: [...state.past, current],
      future: state.future.slice(1),
      selection: pruneSelection(state.selection, next),
      lastHistoryKey: null,
    });
  },

  jumpToHistory: (target) => {
    const state = get();
    const current: HistoryEntry = {
      nodes: state.nodes,
      edges: state.edges,
      freehandStrokes: state.freehandStrokes,
    };
    const result = jumpHistory(state.past, current, state.future, target);
    if (!result) {
      return;
    }
    set({
      nodes: result.current.nodes,
      edges: result.current.edges,
      freehandStrokes: result.current.freehandStrokes,
      past: result.past,
      future: result.future,
      selection: pruneSelection(state.selection, result.current),
      lastHistoryKey: null,
    });
  },
});

export const useGraphStore = create<GraphState>()(graphStoreCreator);
