import type { Board } from '@flowforge/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearPendingEdits,
  loadPendingEdits,
  rebaseAfterReconnect,
  savePendingEdits,
} from '@/lib/offlineQueue';

import { edge, node } from './testFixtures';

const apiMock = vi.hoisted(() => ({
  getBoard: vi.fn(),
  createNode: vi.fn(),
  updateNode: vi.fn(),
  deleteNode: vi.fn(),
  createEdge: vi.fn(),
  updateEdge: vi.fn(),
  deleteEdge: vi.fn(),
  updateBoard: vi.fn(),
  saveChanges: vi.fn(),
  boardEventsUrl: (id: string) => `/api/boards/${id}/events`,
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, isLocalStorageMode: () => false, api: apiMock };
});

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const SAVED = { added: 1, changed: 0, removed: 0, skipped: 0, textMerged: 0, textConflicts: 0 };

/** Titles of the nodes created by the bulk save calls, in call order. */
function createdTitles(): string[] {
  return apiMock.saveChanges.mock.calls.flatMap(
    (call) => (call[1].nodes?.create ?? []).map((created: { title: string }) => created.title),
  );
}

function board(nodes = [node('a')]): Board {
  return {
    id: 'b1',
    name: 'Sheet',
    description: '',
    tabColor: null,
    folder: null,
    freehandStrokes: [],
    versions: [],
    stories: [],
    comments: [],
    nodes,
    edges: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('offline queue storage', () => {
  it('saves, loads and clears pending edits per sheet', () => {
    const storage = memoryStorage();
    const edits = {
      boardId: 'b1',
      savedAt: '2026-01-01T00:00:00.000Z',
      baseline: { nodes: [node('a')], edges: [] },
      nodes: [node('a'), node('b')],
      edges: [],
      freehandStrokes: [],
    };
    expect(savePendingEdits(storage, edits)).toBe(true);
    expect(loadPendingEdits(storage, 'b1')).toEqual(edits);
    expect(loadPendingEdits(storage, 'other')).toBeNull();
    clearPendingEdits(storage, 'b1');
    expect(loadPendingEdits(storage, 'b1')).toBeNull();
  });

  it('discards unreadable entries', () => {
    const storage = memoryStorage();
    storage.setItem('flowforge:offlineEdits:b1', '{"boardId":"b1"}');
    expect(loadPendingEdits(storage, 'b1')).toBeNull();
    expect(storage.getItem('flowforge:offlineEdits:b1')).toBeNull();
  });
});

describe('rebaseAfterReconnect', () => {
  it('keeps others’ additions, skips half-saved creates and finished deletes', () => {
    const baseline = { nodes: [node('a'), node('gone')], edges: [edge('e1', 'a', 'gone')] };
    // Offline: created "mine", deleted "gone" (and its edge).
    const local = { nodes: [node('a'), node('mine')], edges: [] };
    // Server: "mine" already saved by a half-finished flush, "gone" already deleted,
    // and a teammate added "theirs".
    const server = { nodes: [node('a'), node('mine'), node('theirs')], edges: [] };
    const rebased = rebaseAfterReconnect(baseline, local, server);
    expect(rebased.nodes.map((n) => n.id)).toEqual(['a', 'mine']);
    expect(rebased.edges).toEqual([]);
  });
});

describe('BoardSyncEngine offline handling (server mode)', () => {
  let storage: Storage;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = memoryStorage();
    const target = new EventTarget();
    vi.stubGlobal('window', {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (id: number) => clearTimeout(id),
      localStorage: storage,
    });
    for (const fn of Object.values(apiMock)) {
      if (typeof fn === 'function' && 'mockReset' in fn) fn.mockReset();
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function setup() {
    const { BoardSyncEngine } = await import('@/lib/syncEngine');
    const { useGraphStore } = await import('@/store/graphStore');
    const { ApiError } = await import('@/lib/api');
    const callbacks = {
      onStatusChange: vi.fn(),
      onSaveError: vi.fn(),
      onRemoteChange: vi.fn(),
      onBoardDeleted: vi.fn(),
      onOfflineEditsRestored: vi.fn(),
    };
    return { BoardSyncEngine, useGraphStore, ApiError, callbacks };
  }

  it('keeps edits while offline and replays them when the browser is back online', async () => {
    const { BoardSyncEngine, useGraphStore, ApiError, callbacks } = await setup();
    const initial = board();
    useGraphStore.getState().loadBoard(initial);
    const engine = new BoardSyncEngine(initial, false, callbacks);
    engine.start();

    apiMock.saveChanges.mockRejectedValue(new ApiError(0, 'Cannot reach the FlowForge server.'));
    useGraphStore.getState().addNode({ position: { x: 10, y: 10 }, title: 'Offline idea' });
    await vi.advanceTimersByTimeAsync(1000);

    expect(apiMock.saveChanges).toHaveBeenCalledTimes(1);
    expect(callbacks.onSaveError).toHaveBeenCalledTimes(1);
    expect(loadPendingEdits(storage, 'b1')?.nodes).toHaveLength(2);

    // Another failing edit while still offline does not toast again.
    useGraphStore.getState().addNode({ position: { x: 20, y: 20 }, title: 'Second' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(callbacks.onSaveError).toHaveBeenCalledTimes(1);
    expect(loadPendingEdits(storage, 'b1')?.nodes).toHaveLength(3);

    // Back online: the server still has only the original node.
    apiMock.saveChanges.mockReset();
    apiMock.saveChanges.mockResolvedValue(SAVED);
    apiMock.getBoard.mockResolvedValue(board());
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(1000);

    // Both offline nodes go to the server in one request.
    expect(apiMock.saveChanges).toHaveBeenCalledTimes(1);
    expect(createdTitles().sort()).toEqual(['Offline idea', 'Second']);
    expect(loadPendingEdits(storage, 'b1')).toBeNull();
    expect(callbacks.onStatusChange).toHaveBeenLastCalledWith('saved');
    engine.stop();
  });

  it('restores edits kept from an earlier offline session when the sheet opens', async () => {
    const { BoardSyncEngine, useGraphStore, callbacks } = await setup();
    const initial = board();
    savePendingEdits(storage, {
      boardId: 'b1',
      savedAt: '2026-01-01T00:00:00.000Z',
      baseline: { nodes: initial.nodes, edges: [] },
      nodes: [...initial.nodes, node('kept', { boardId: 'b1', title: 'Kept offline' })],
      edges: [],
      freehandStrokes: [],
    });
    apiMock.saveChanges.mockResolvedValue(SAVED);
    apiMock.getBoard.mockResolvedValue(board([...initial.nodes, node('kept')]));

    useGraphStore.getState().loadBoard(initial);
    const engine = new BoardSyncEngine(initial, false, callbacks);
    engine.start();
    expect(callbacks.onOfflineEditsRestored).toHaveBeenCalledTimes(1);
    expect(useGraphStore.getState().nodes.map((n) => n.id)).toContain('kept');

    await vi.advanceTimersByTimeAsync(1000);
    expect(apiMock.saveChanges).toHaveBeenCalledTimes(1);
    expect(createdTitles()).toEqual(['Kept offline']);
    expect(loadPendingEdits(storage, 'b1')).toBeNull();
    engine.stop();
  });
});
