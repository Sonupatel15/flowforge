import type { Board, BoardEvent, FreehandStroke } from '@flowforge/shared';

import { useGraphStore } from '@/store/graphStore';

import { api, ApiError, isLocalStorageMode } from './api';
import type { GraphSnapshot } from './graphSnapshot';
import { CLIENT_ID } from './identity';
import { subscribeLocalBoardEvents } from './localDb';
import {
  clearPendingEdits,
  loadPendingEdits,
  rebaseAfterReconnect,
  savePendingEdits,
} from './offlineQueue';
import { diffGraphs, type SyncOperation, toSaveChanges } from './sync';
import { openVisibleEventSource, type VisibleEventSource } from './visibleEventSource';

/** Upper bound per bulk save request (the server accepts up to 2000 per list). */
const MAX_OPERATIONS_PER_REQUEST = 1000;

/** Browser saves are cheap; server saves are batched a little more. */
function saveDebounceMs(): number {
  return isLocalStorageMode() ? 200 : 450;
}

export type SyncStatus = 'saving' | 'saved' | 'error';

export interface SyncEngineCallbacks {
  onStatusChange: (status: SyncStatus) => void;
  onSaveError: (message: string) => void;
  onRemoteChange: (actor: string | null) => void;
  onBoardDeleted: () => void;
  /** Edits saved in this browser while offline were found and are being synced. */
  onOfflineEditsRestored?: () => void;
}

function snapshotOf(board: Pick<Board, 'nodes' | 'edges'>): GraphSnapshot {
  return { nodes: board.nodes, edges: board.edges };
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** The request never reached the server (offline, server down); status 0 comes from api.ts. */
function isUnreachable(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Keeps one board in sync with the server:
 *  - local store changes are diffed against the last saved snapshot and sent as REST calls (autosave)
 *  - Server-Sent Events from other people trigger a refresh of the board
 */
export class BoardSyncEngine {
  private readonly boardId: string;
  private readonly readOnly: boolean;
  private readonly callbacks: SyncEngineCallbacks;
  private lastSynced: GraphSnapshot;
  private lastSyncedStrokes: FreehandStroke[];
  private strokeSaveTimer: number | null = null;
  private isSavingStrokes = false;
  private saveTimer: number | null = null;
  private isFlushing = false;
  private flushRequestedWhileBusy = false;
  private refreshRequested = false;
  private pendingActor: string | null = null;
  private hadConnectionError = false;
  private eventSource: VisibleEventSource | null = null;
  private unsubscribeLocalEvents: (() => void) | null = null;
  private unsubscribeStore: (() => void) | null = null;
  private stopped = false;
  private readonly initialBoard: Board;
  /** Unsaved edits are waiting for the server to become reachable again. */
  private offlinePending = false;
  private offlineNotified = false;
  private hasStoredOfflineEdits = false;
  private readonly handleOnline = (): void => {
    if (this.offlinePending) {
      void this.resumeAfterReconnect();
    }
  };

  constructor(board: Board, readOnly: boolean, callbacks: SyncEngineCallbacks) {
    this.boardId = board.id;
    this.readOnly = readOnly;
    this.callbacks = callbacks;
    this.lastSynced = snapshotOf(board);
    this.lastSyncedStrokes = board.freehandStrokes ?? [];
    this.initialBoard = board;
  }

  start(): void {
    if (!this.readOnly) {
      this.unsubscribeStore = useGraphStore.subscribe((state, previous) => {
        if (state.boardId !== this.boardId) {
          return;
        }
        const graphChanged = state.nodes !== previous.nodes || state.edges !== previous.edges;
        if (graphChanged) {
          this.scheduleSave();
        }
        const strokesChanged =
          state.freehandStrokes !== previous.freehandStrokes &&
          state.freehandStrokes !== this.lastSyncedStrokes &&
          !(state.freehandStrokes.length === 0 && this.lastSyncedStrokes.length === 0);
        if (strokesChanged) {
          this.scheduleStrokeSave();
        }
      });
      window.addEventListener('online', this.handleOnline);
      this.restoreOfflineEdits();
    }
    this.connectEvents();
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribeStore?.();
    window.removeEventListener('online', this.handleOnline);
    this.unsubscribeLocalEvents?.();
    this.eventSource?.close();
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
      void this.flush();
    }
    if (this.strokeSaveTimer !== null) {
      window.clearTimeout(this.strokeSaveTimer);
      this.strokeSaveTimer = null;
      void this.saveStrokes();
    }
  }

  hasPendingChanges(): boolean {
    return (
      this.saveTimer !== null ||
      this.isFlushing ||
      this.strokeSaveTimer !== null ||
      this.isSavingStrokes
    );
  }

  private scheduleStrokeSave(): void {
    if (this.strokeSaveTimer !== null) {
      window.clearTimeout(this.strokeSaveTimer);
    }
    this.callbacks.onStatusChange('saving');
    this.strokeSaveTimer = window.setTimeout(() => {
      this.strokeSaveTimer = null;
      void this.saveStrokes();
    }, saveDebounceMs());
  }

  /** Freehand annotations are stored on the board itself, so they are saved as one list. */
  private async saveStrokes(): Promise<void> {
    if (this.isSavingStrokes) {
      this.scheduleStrokeSave();
      return;
    }
    const strokes = useGraphStore.getState().freehandStrokes;
    if (strokes === this.lastSyncedStrokes) {
      return;
    }
    this.isSavingStrokes = true;
    try {
      await api.updateBoard(this.boardId, { freehandStrokes: strokes });
      this.lastSyncedStrokes = strokes;
      if (!this.hasPendingGraphChanges()) {
        this.callbacks.onStatusChange('saved');
      }
      this.clearOfflineEditsIfSynced();
    } catch (error) {
      if (isUnreachable(error)) {
        this.keepOfflineEdits();
        return;
      }
      this.stopOfflineReplay();
      this.callbacks.onStatusChange('error');
      this.callbacks.onSaveError(
        error instanceof Error ? error.message : 'Could not save drawings.',
      );
    } finally {
      this.isSavingStrokes = false;
    }
    await this.runRequestedRefresh();
  }

  private hasPendingGraphChanges(): boolean {
    return this.saveTimer !== null || this.isFlushing;
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.callbacks.onStatusChange('saving');
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, saveDebounceMs());
  }

  private async flush(): Promise<void> {
    if (this.isFlushing) {
      this.flushRequestedWhileBusy = true;
      return;
    }
    const { nodes, edges } = useGraphStore.getState();
    const target: GraphSnapshot = { nodes, edges };
    const operations = diffGraphs(this.lastSynced, target);

    if (operations.length === 0) {
      this.callbacks.onStatusChange('saved');
      await this.runRequestedRefresh();
      return;
    }

    this.isFlushing = true;
    try {
      if (isLocalStorageMode()) {
        for (const operation of operations) {
          await this.runOperation(operation);
        }
      } else {
        await this.saveToServer(operations);
      }
      this.lastSynced = target;
      this.callbacks.onStatusChange('saved');
      this.clearOfflineEditsIfSynced();
    } catch (error) {
      if (isUnreachable(error)) {
        // Keep the old baseline: once reconnected it is rebased and only our edits are replayed.
        this.keepOfflineEdits();
      } else {
        this.stopOfflineReplay();
        this.callbacks.onStatusChange('error');
        this.callbacks.onSaveError(
          error instanceof Error ? error.message : 'Could not save changes.',
        );
        await this.resyncBaseline();
      }
    } finally {
      this.isFlushing = false;
    }

    if (this.flushRequestedWhileBusy) {
      this.flushRequestedWhileBusy = false;
      this.scheduleSave();
      return;
    }
    await this.runRequestedRefresh();
  }

  /**
   * Server mode: the whole save goes in one request (in chunks only for very large saves; the
   * operation order keeps every chunk valid on its own).
   */
  private async saveToServer(operations: SyncOperation[]): Promise<void> {
    for (let start = 0; start < operations.length; start += MAX_OPERATIONS_PER_REQUEST) {
      const chunk = operations.slice(start, start + MAX_OPERATIONS_PER_REQUEST);
      const result = await api.saveChanges(this.boardId, toSaveChanges(chunk));
      // The server's copy differs from ours (merged text, or changes to deleted items): reload it.
      if (result.skipped > 0 || result.textMerged > 0 || result.textConflicts > 0) {
        this.refreshRequested = true;
      }
    }
  }

  private async runOperation(operation: SyncOperation): Promise<void> {
    switch (operation.kind) {
      case 'create-node':
        await api.createNode(this.boardId, operation.node);
        return;
      case 'update-node':
        await api.updateNode(operation.id, operation.patch);
        return;
      case 'delete-node':
        await this.ignoreNotFound(api.deleteNode(operation.id));
        return;
      case 'create-edge':
        await api.createEdge(this.boardId, operation.edge);
        return;
      case 'update-edge':
        await api.updateEdge(operation.id, operation.patch);
        return;
      case 'delete-edge':
        // Deleting a node already removes its edges on the server, so 404 is fine here.
        await this.ignoreNotFound(api.deleteEdge(operation.id));
        return;
    }
  }

  private async ignoreNotFound(request: Promise<void>): Promise<void> {
    try {
      await request;
    } catch (error) {
      if (!isNotFound(error)) {
        throw error;
      }
    }
  }

  /** Remembers unsaved edits in this browser until the server is reachable again. */
  private keepOfflineEdits(): void {
    this.offlinePending = true;
    this.callbacks.onStatusChange('error');
    const storage = browserStorage();
    if (storage) {
      const { nodes, edges, freehandStrokes } = useGraphStore.getState();
      this.hasStoredOfflineEdits = savePendingEdits(storage, {
        boardId: this.boardId,
        savedAt: new Date().toISOString(),
        baseline: this.lastSynced,
        nodes,
        edges,
        freehandStrokes,
      });
    }
    if (!this.offlineNotified) {
      this.offlineNotified = true;
      this.callbacks.onSaveError(
        'The server cannot be reached. Your edits are kept in this browser and will sync when you are back online.',
      );
    }
  }

  private clearOfflineEditsIfSynced(): void {
    const state = useGraphStore.getState();
    const synced =
      state.nodes === this.lastSynced.nodes &&
      state.edges === this.lastSynced.edges &&
      this.strokesSynced(state.freehandStrokes);
    if (synced) this.stopOfflineReplay();
  }

  private strokesSynced(strokes: FreehandStroke[]): boolean {
    return (
      strokes === this.lastSyncedStrokes ||
      (strokes.length === 0 && this.lastSyncedStrokes.length === 0)
    );
  }

  /** The server rejected a save: fall back to the normal error handling (no replay loop). */
  private stopOfflineReplay(): void {
    this.offlinePending = false;
    this.offlineNotified = false;
    if (this.hasStoredOfflineEdits) {
      this.hasStoredOfflineEdits = false;
      const storage = browserStorage();
      if (storage) clearPendingEdits(storage, this.boardId);
    }
  }

  /** Back online: rebase the saved baseline on the server state, then save our edits. */
  private async resumeAfterReconnect(): Promise<void> {
    let board: Board;
    try {
      board = await api.getBoard(this.boardId);
    } catch (error) {
      if (isNotFound(error)) {
        this.callbacks.onBoardDeleted();
      }
      // Still unreachable: the next edit or `online` event tries again.
      return;
    }
    if (this.stopped) return;
    const { nodes, edges, freehandStrokes } = useGraphStore.getState();
    this.lastSynced = rebaseAfterReconnect(this.lastSynced, { nodes, edges }, snapshotOf(board));
    this.offlineNotified = false;
    // Pick up what others changed meanwhile once our edits are saved.
    this.refreshRequested = true;
    this.scheduleSave();
    if (!this.strokesSynced(freehandStrokes)) {
      this.scheduleStrokeSave();
    }
  }

  /** Edits kept in this browser from an earlier offline session are replayed on open. */
  private restoreOfflineEdits(): void {
    if (isLocalStorageMode()) return;
    const storage = browserStorage();
    const pending = storage ? loadPendingEdits(storage, this.boardId) : null;
    if (!pending) return;
    this.hasStoredOfflineEdits = true;
    this.offlinePending = true;
    this.lastSynced = rebaseAfterReconnect(
      pending.baseline,
      pending,
      snapshotOf(this.initialBoard),
    );
    this.refreshRequested = true;
    // The store subscription sees the change and schedules the saves.
    useGraphStore.getState().replaceFromServer({
      ...this.initialBoard,
      nodes: pending.nodes,
      edges: pending.edges,
      freehandStrokes: pending.freehandStrokes,
    });
    this.callbacks.onOfflineEditsRestored?.();
  }

  /** After a failed save, diff future saves against what the server really has. */
  private async resyncBaseline(): Promise<void> {
    try {
      const board = await api.getBoard(this.boardId);
      this.lastSynced = snapshotOf(board);
    } catch {
      // Server unreachable – keep the old baseline and try again on the next change.
    }
  }

  private connectEvents(): void {
    if (isLocalStorageMode()) {
      this.unsubscribeLocalEvents = subscribeLocalBoardEvents(this.boardId, (event) => {
        if (event.type === 'board-deleted') {
          this.callbacks.onBoardDeleted();
          return;
        }
        this.requestRefresh(event.actor);
      });
      return;
    }
    if (typeof EventSource === 'undefined') {
      return;
    }
    // Closed while the tab is hidden; changes made meanwhile are fetched when it reopens.
    this.eventSource = openVisibleEventSource(
      api.boardEventsUrl(this.boardId),
      (source) => this.attachEventHandlers(source),
      () => this.requestRefresh(null),
    );
  }

  private attachEventHandlers(source: EventSource): void {
    source.onmessage = (message: MessageEvent<string>) => {
      let event: BoardEvent;
      try {
        event = JSON.parse(message.data) as BoardEvent;
      } catch {
        return;
      }
      if (event.clientId === CLIENT_ID) {
        return;
      }
      if (event.type === 'board-deleted') {
        this.callbacks.onBoardDeleted();
        return;
      }
      this.requestRefresh(event.actor);
    };

    source.onerror = () => {
      this.hadConnectionError = true;
    };

    source.onopen = () => {
      // After a reconnect we may have missed events, so fetch the latest board once.
      if (this.hadConnectionError) {
        this.hadConnectionError = false;
        this.requestRefresh(null);
      }
    };
  }

  private requestRefresh(actor: string | null): void {
    this.refreshRequested = true;
    this.pendingActor = actor;
    if (!this.hasPendingChanges()) {
      void this.runRequestedRefresh();
    }
  }

  private async runRequestedRefresh(): Promise<void> {
    if (!this.refreshRequested || this.stopped) {
      return;
    }
    if (this.offlinePending) {
      // Loading the server copy now would overwrite edits made offline: save them first.
      void this.resumeAfterReconnect();
      return;
    }
    this.refreshRequested = false;
    const actor = this.pendingActor;
    this.pendingActor = null;

    let board: Board;
    try {
      board = await api.getBoard(this.boardId);
    } catch (error) {
      if (isNotFound(error)) {
        this.callbacks.onBoardDeleted();
      }
      return;
    }

    // Local edits started while we were fetching: save them first, refresh afterwards.
    if (this.stopped || this.hasPendingChanges()) {
      this.refreshRequested = true;
      this.pendingActor = actor;
      return;
    }
    this.lastSynced = snapshotOf(board);
    this.lastSyncedStrokes = board.freehandStrokes ?? [];
    useGraphStore.getState().replaceFromServer(board);
    this.callbacks.onRemoteChange(actor);
  }
}
