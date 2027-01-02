import {
  type Board,
  type BoardComment,
  type BoardSummary,
  buildBoardComment,
  type ConnectionEdge,
  type CreateBoardInput,
  type CreateCommentInput,
  type CreateEdgeInput,
  type CreateNodeInput,
  DEFAULT_NODE_ICON,
  type RoleNode,
  type UpdateBoardInput,
  type UpdateCommentInput,
  type UpdateEdgeInput,
  type UpdateNodeInput,
  withoutCommentThread,
} from '@flowforge/shared';

import { CLIENT_ID } from './identity';
import { createId, defaultZIndexForShape, nowIso } from './utils';

const DB_NAME = 'flowforge-workspace-v1';
const STORE_NAME = 'boards';
const DB_VERSION = 1;
const LS_FALLBACK_KEY = 'flowforge:local-boards-v1';
const LS_ORDER_KEY = 'flowforge:sheet-order-v1';
const LS_CUSTOM_LOGOS_KEY = 'flowforge:custom-logos-v1';
export const BOARDS_CHANGED_EVENT = 'flowforge:boards-changed';

export interface SavedCustomLogo {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: string;
}

export function listCustomLogos(): SavedCustomLogo[] {
  try {
    const raw = localStorage.getItem(LS_CUSTOM_LOGOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedCustomLogo[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomLogo(name: string, dataUrl: string): SavedCustomLogo {
  const existing = listCustomLogos();
  const already = existing.find((l) => l.dataUrl === dataUrl);
  if (already) return already;
  const item: SavedCustomLogo = {
    id: createId(),
    name: name.slice(0, 40) || 'Logo',
    dataUrl,
    createdAt: nowIso(),
  };
  try {
    localStorage.setItem(LS_CUSTOM_LOGOS_KEY, JSON.stringify([item, ...existing].slice(0, 40)));
  } catch {
    // Ignore quota errors
  }
  return item;
}

export function deleteCustomLogo(id: string): void {
  const filtered = listCustomLogos().filter((l) => l.id !== id);
  try {
    localStorage.setItem(LS_CUSTOM_LOGOS_KEY, JSON.stringify(filtered));
  } catch {
    // Ignore storage errors
  }
}
const BROADCAST_CHANNEL_NAME = 'flowforge:local-sync';

let currentLocalUser = '';
let cachedDb: IDBDatabase | null = null;
let broadcastChannel: BroadcastChannel | null = null;

export function setLocalDbUserName(name: string): void {
  currentLocalUser = name;
}

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
  }
  return broadcastChannel;
}

export function subscribeLocalBoardEvents(
  boardId: string,
  onEvent: (event: { type: 'board-updated' | 'board-deleted'; boardId: string; actor: string | null }) => void,
): () => void {
  const channel = getChannel();
  if (!channel) {
    return () => undefined;
  }
  const handler = (msg: MessageEvent): void => {
    const data = msg.data as {
      type?: 'board-updated' | 'board-deleted';
      boardId?: string;
      clientId?: string;
      actor?: string | null;
    } | null;
    if (!data || data.clientId === CLIENT_ID || data.boardId !== boardId || !data.type) {
      return;
    }
    onEvent({ type: data.type, boardId: data.boardId, actor: data.actor ?? null });
  };
  channel.addEventListener('message', handler);
  return () => channel.removeEventListener('message', handler);
}

function notifyBoardsChanged(boardId?: string, type: 'board-updated' | 'board-deleted' = 'board-updated'): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(BOARDS_CHANGED_EVENT));
  }
  if (boardId) {
    try {
      getChannel()?.postMessage({
        type,
        boardId,
        clientId: CLIENT_ID,
        actor: currentLocalUser || null,
      });
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
}

function readSheetOrder(): string[] {
  try {
    const raw = localStorage.getItem(LS_ORDER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeSheetOrder(order: string[]): void {
  try {
    localStorage.setItem(LS_ORDER_KEY, JSON.stringify(order));
  } catch {
    // Ignore storage errors
  }
}

function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openIdb(): Promise<IDBDatabase> {
  if (cachedDb) {
    return Promise.resolve(cachedDb);
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      cachedDb = request.result;
      cachedDb.onclose = () => {
        cachedDb = null;
      };
      resolve(cachedDb);
    };
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

function readLocalStorageBoards(): Map<string, Board> {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return new Map();
    const list = JSON.parse(raw) as Board[];
    return new Map(list.map((b) => [b.id, b]));
  } catch {
    return new Map();
  }
}

function writeLocalStorageBoards(map: Map<string, Board>): void {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify([...map.values()]));
  } catch {
    // Ignore quota errors on fallback
  }
}

async function getAllRawBoards(): Promise<Board[]> {
  if (!hasIndexedDB()) {
    return [...readLocalStorageBoards().values()];
  }
  try {
    const db = await openIdb();
    return await new Promise<Board[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as Board[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [...readLocalStorageBoards().values()];
  }
}

async function getRawBoard(boardId: string): Promise<Board | null> {
  if (!hasIndexedDB()) {
    return readLocalStorageBoards().get(boardId) ?? null;
  }
  try {
    const db = await openIdb();
    return await new Promise<Board | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(boardId);
      req.onsuccess = () => resolve((req.result as Board | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readLocalStorageBoards().get(boardId) ?? null;
  }
}

async function putRawBoard(board: Board): Promise<void> {
  if (!hasIndexedDB()) {
    const map = readLocalStorageBoards();
    map.set(board.id, board);
    writeLocalStorageBoards(map);
    return;
  }
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(board);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const map = readLocalStorageBoards();
    map.set(board.id, board);
    writeLocalStorageBoards(map);
  }
}

async function deleteRawBoard(boardId: string): Promise<void> {
  if (!hasIndexedDB()) {
    const map = readLocalStorageBoards();
    map.delete(boardId);
    writeLocalStorageBoards(map);
    return;
  }
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(boardId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const map = readLocalStorageBoards();
    map.delete(boardId);
    writeLocalStorageBoards(map);
  }
}

function normalizeNode(boardId: string, input: CreateNodeInput, idOverride?: string): RoleNode {
  const shape = input.shape ?? 'card';
  return {
    id: idOverride ?? input.id ?? createId(),
    boardId,
    title: input.title,
    oneLiner: input.oneLiner ?? '',
    description: input.description ?? '',
    inputs: input.inputs ?? [],
    outputs: input.outputs ?? [],
    metrics: input.metrics ?? [],
    outcome: input.outcome ?? '',
    category: input.category ?? 'custom',
    color: input.color ?? null,
    icon: input.icon ?? DEFAULT_NODE_ICON,
    position: input.position ?? { x: 100, y: 100 },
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
    modelId: input.modelId ?? null,
    hidden: input.hidden ?? false,
    masterId: input.masterId ?? null,
    createdBy: input.createdBy ?? currentLocalUser,
    updatedAt: nowIso(),
  };
}

function normalizeEdge(
  boardId: string,
  input: CreateEdgeInput,
  source: string,
  target: string,
  idOverride?: string,
): ConnectionEdge {
  return {
    id: idOverride ?? input.id ?? createId(),
    boardId,
    source,
    target,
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
    via: input.via ?? null,
    locked: input.locked ?? false,
    createdBy: input.createdBy ?? currentLocalUser,
    updatedAt: nowIso(),
  };
}

function toSummary(board: Board): BoardSummary {
  return {
    id: board.id,
    name: board.name,
    description: board.description,
    tabColor: board.tabColor ?? null,
    folder: board.folder ?? null,
    locked: board.locked ?? false,
    draftOf: board.draftOf ?? null,
    nodeCount: board.nodes.length,
    edgeCount: board.edges.length,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
  };
}

function sortBoardsByOrder(boards: Board[]): Board[] {
  const order = readSheetOrder();
  const orderIndex = new Map(order.map((id, idx) => [id, idx]));
  return [...boards].sort((a, b) => {
    const ai = orderIndex.get(a.id);
    const bi = orderIndex.get(b.id);
    if (ai !== undefined && bi !== undefined) return ai - bi;
    if (ai !== undefined) return -1;
    if (bi !== undefined) return 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

async function findBoardContainingNode(nodeId: string): Promise<Board | null> {
  const boards = await getAllRawBoards();
  return boards.find((b) => b.nodes.some((n) => n.id === nodeId)) ?? null;
}

async function findBoardContainingEdge(edgeId: string): Promise<Board | null> {
  const boards = await getAllRawBoards();
  return boards.find((b) => b.edges.some((e) => e.id === edgeId)) ?? null;
}

export const localDb = {
  async listBoards(): Promise<BoardSummary[]> {
    const boards = sortBoardsByOrder(await getAllRawBoards());
    return boards.map(toSummary);
  },

  async listFullBoards(): Promise<Board[]> {
    return sortBoardsByOrder(await getAllRawBoards());
  },

  async getBoard(boardId: string): Promise<Board | null> {
    return getRawBoard(boardId);
  },

  async createBoard(input: CreateBoardInput): Promise<Board> {
    const id = createId();
    const now = nowIso();
    const nodeIdMap = new Map<string, string>();
    const edgeIdMap = new Map<string, string>();

    const nodes: RoleNode[] = (input.nodes ?? []).map((n) => {
      const newId = createId();
      nodeIdMap.set(n.id, newId);
      return normalizeNode(id, n, newId);
    });

    const edges: ConnectionEdge[] = (input.edges ?? [])
      .map((e) => {
        const source = nodeIdMap.get(e.source) ?? e.source;
        const target = nodeIdMap.get(e.target) ?? e.target;
        if (!nodes.some((n) => n.id === source) || !nodes.some((n) => n.id === target)) {
          return null;
        }
        const newId = createId();
        if (e.id) edgeIdMap.set(e.id, newId);
        return normalizeEdge(id, e, source, target, newId);
      })
      .filter((e): e is ConnectionEdge => e !== null);

    const stories = (input.stories ?? []).map((story) => ({
      ...story,
      id: createId(),
      steps: story.steps.map((step) => ({
        ...step,
        id: createId(),
        targetId:
          step.targetType === 'node'
            ? (nodeIdMap.get(step.targetId) ?? step.targetId)
            : (edgeIdMap.get(step.targetId) ?? step.targetId),
      })),
    }));

    const remapTargetId = (targetType: string, targetId: string | null): string | null => {
      if (!targetId) return targetId;
      if (targetType === 'node') return nodeIdMap.get(targetId) ?? targetId;
      if (targetType === 'edge') return edgeIdMap.get(targetId) ?? targetId;
      return targetId;
    };
    const comments = (input.comments ?? []).map((c) => ({
      ...c,
      id: createId(),
      targetId: remapTargetId(c.targetType, c.targetId),
    }));

    const board: Board = {
      id,
      name: input.name.trim() || 'Untitled Sheet',
      description: input.description ?? '',
      tabColor: input.tabColor ?? null,
      folder: input.folder ?? null,
      locked: input.locked ?? false,
      freehandStrokes: input.freehandStrokes ?? [],
      versions: [],
      customNodeTypes: input.customNodeTypes ?? [],
      customEdgeTypes: input.customEdgeTypes ?? [],
      healthRules: input.healthRules ?? [],
      perspectives: input.perspectives ?? [],
      decisions: input.decisions ?? [],
      tagStyles: input.tagStyles ?? [],
      draftOf: input.draftOf ?? null,
      stories,
      comments,
      nodes,
      edges,
      createdAt: now,
      updatedAt: now,
    };

    await putRawBoard(board);
    const order = readSheetOrder();
    if (!order.includes(id)) {
      writeSheetOrder([...order, id]);
    }
    notifyBoardsChanged(id, 'board-updated');
    return board;
  },

  async duplicateBoard(boardId: string): Promise<Board | null> {
    const existing = await getRawBoard(boardId);
    if (!existing) return null;
    return this.createBoard({
      name: `${existing.name} (Copy)`,
      description: existing.description,
      stories: existing.stories,
      comments: existing.comments,
      tabColor: existing.tabColor,
      folder: existing.folder,
      freehandStrokes: existing.freehandStrokes,
      customNodeTypes: existing.customNodeTypes,
      customEdgeTypes: existing.customEdgeTypes,
      healthRules: existing.healthRules,
      perspectives: existing.perspectives,
      decisions: existing.decisions,
      tagStyles: existing.tagStyles,
      nodes: existing.nodes.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
      edges: existing.edges.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
    });
  },

  async reorderBoards(orderedIds: string[]): Promise<void> {
    writeSheetOrder(orderedIds);
    notifyBoardsChanged();
  },

  async updateBoard(boardId: string, patch: UpdateBoardInput): Promise<Board | null> {
    const board = await getRawBoard(boardId);
    if (!board) return null;
    const updated: Board = {
      ...board,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.tabColor !== undefined ? { tabColor: patch.tabColor } : {}),
      ...(patch.folder !== undefined ? { folder: patch.folder } : {}),
      ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
      ...(patch.freehandStrokes !== undefined ? { freehandStrokes: patch.freehandStrokes } : {}),
      ...(patch.versions !== undefined ? { versions: patch.versions } : {}),
      ...(patch.stories !== undefined ? { stories: patch.stories } : {}),
      ...(patch.comments !== undefined ? { comments: patch.comments } : {}),
      ...(patch.customNodeTypes !== undefined ? { customNodeTypes: patch.customNodeTypes } : {}),
      ...(patch.customEdgeTypes !== undefined ? { customEdgeTypes: patch.customEdgeTypes } : {}),
      ...(patch.healthRules !== undefined ? { healthRules: patch.healthRules } : {}),
      ...(patch.perspectives !== undefined ? { perspectives: patch.perspectives } : {}),
      ...(patch.decisions !== undefined ? { decisions: patch.decisions } : {}),
      ...(patch.tagStyles !== undefined ? { tagStyles: patch.tagStyles } : {}),
      ...(patch.draftOf !== undefined ? { draftOf: patch.draftOf } : {}),
      ...(patch.votingSession !== undefined ? { votingSession: patch.votingSession } : {}),
      updatedAt: nowIso(),
    };
    await putRawBoard(updated);
    notifyBoardsChanged(boardId, 'board-updated');
    return updated;
  },

  async getStorageUsageBytes(): Promise<number> {
    const boards = await getAllRawBoards();
    try {
      return new Blob([JSON.stringify(boards)]).size;
    } catch {
      return JSON.stringify(boards).length;
    }
  },

  async deleteBoard(boardId: string): Promise<boolean> {
    const existing = await getRawBoard(boardId);
    if (!existing) return false;
    await deleteRawBoard(boardId);
    writeSheetOrder(readSheetOrder().filter((id) => id !== boardId));
    notifyBoardsChanged(boardId, 'board-deleted');
    return true;
  },

  async createNode(boardId: string, input: CreateNodeInput): Promise<RoleNode | null> {
    const board = await getRawBoard(boardId);
    if (!board) return null;
    const node = normalizeNode(boardId, input);
    const exists = board.nodes.some((n) => n.id === node.id);
    const nodes = exists
      ? board.nodes.map((n) => (n.id === node.id ? node : n))
      : [...board.nodes, node];
    await putRawBoard({ ...board, nodes, updatedAt: nowIso() });
    notifyBoardsChanged(boardId, 'board-updated');
    return node;
  },

  async updateNode(nodeId: string, patch: UpdateNodeInput): Promise<RoleNode | null> {
    const board = await findBoardContainingNode(nodeId);
    if (!board) return null;
    let updatedNode: RoleNode | null = null;
    const nodes = board.nodes.map((n) => {
      if (n.id !== nodeId) return n;
      updatedNode = { ...n, ...patch, updatedAt: nowIso() };
      return updatedNode;
    });
    if (!updatedNode) return null;
    await putRawBoard({ ...board, nodes, updatedAt: nowIso() });
    notifyBoardsChanged(board.id, 'board-updated');
    return updatedNode;
  },

  async deleteNode(nodeId: string): Promise<boolean> {
    const board = await findBoardContainingNode(nodeId);
    if (!board) return false;
    const nodes = board.nodes.filter((n) => n.id !== nodeId);
    const edges = board.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
    await putRawBoard({ ...board, nodes, edges, updatedAt: nowIso() });
    notifyBoardsChanged(board.id, 'board-updated');
    return true;
  },

  async createEdge(boardId: string, input: CreateEdgeInput): Promise<ConnectionEdge | null> {
    const board = await getRawBoard(boardId);
    if (!board) return null;
    const edge = normalizeEdge(boardId, input, input.source, input.target);
    const exists = board.edges.some((e) => e.id === edge.id);
    const edges = exists
      ? board.edges.map((e) => (e.id === edge.id ? edge : e))
      : [...board.edges, edge];
    await putRawBoard({ ...board, edges, updatedAt: nowIso() });
    notifyBoardsChanged(boardId, 'board-updated');
    return edge;
  },

  async updateEdge(edgeId: string, patch: UpdateEdgeInput): Promise<ConnectionEdge | null> {
    const board = await findBoardContainingEdge(edgeId);
    if (!board) return null;
    let updatedEdge: ConnectionEdge | null = null;
    const edges = board.edges.map((e) => {
      if (e.id !== edgeId) return e;
      updatedEdge = { ...e, ...patch, updatedAt: nowIso() };
      return updatedEdge;
    });
    if (!updatedEdge) return null;
    await putRawBoard({ ...board, edges, updatedAt: nowIso() });
    notifyBoardsChanged(board.id, 'board-updated');
    return updatedEdge;
  },

  async deleteEdge(edgeId: string): Promise<boolean> {
    const board = await findBoardContainingEdge(edgeId);
    if (!board) return false;
    const edges = board.edges.filter((e) => e.id !== edgeId);
    await putRawBoard({ ...board, edges, updatedAt: nowIso() });
    notifyBoardsChanged(board.id, 'board-updated');
    return true;
  },

  async addComment(boardId: string, input: CreateCommentInput): Promise<BoardComment | null> {
    const board = await getRawBoard(boardId);
    if (!board) return null;
    // Keeps the canvas spot and reply thread too (see buildBoardComment).
    const comment = buildBoardComment(board.comments ?? [], input, {
      id: createId(),
      author: input.author || currentLocalUser || 'Reviewer',
      createdAt: nowIso(),
    });
    const comments = [...(board.comments ?? []), comment];
    await putRawBoard({ ...board, comments, updatedAt: nowIso() });
    notifyBoardsChanged(boardId, 'board-updated');
    return comment;
  },

  async updateComment(
    boardId: string,
    commentId: string,
    patch: UpdateCommentInput,
  ): Promise<BoardComment | null> {
    const board = await getRawBoard(boardId);
    if (!board) return null;
    let updated: BoardComment | null = null;
    const comments = (board.comments ?? []).map((c) => {
      if (c.id !== commentId) return c;
      updated = { ...c, ...patch };
      return updated;
    });
    if (!updated) return null;
    await putRawBoard({ ...board, comments, updatedAt: nowIso() });
    notifyBoardsChanged(boardId, 'board-updated');
    return updated;
  },

  async deleteComment(boardId: string, commentId: string): Promise<boolean> {
    const board = await getRawBoard(boardId);
    if (!board) return false;
    // Deleting the first comment of a thread deletes its replies too.
    const comments = withoutCommentThread(board.comments ?? [], commentId);
    await putRawBoard({ ...board, comments, updatedAt: nowIso() });
    notifyBoardsChanged(boardId, 'board-updated');
    return true;
  },
};
