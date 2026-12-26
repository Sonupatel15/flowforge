import type { Board, BoardEvent, FreehandStroke } from '@flowforge/shared';

import { useGraphStore } from '@/store/graphStore';

import { api, ApiError, isLocalStorageMode } from './api';
import type { GraphSnapshot } from './graphSnapshot';
import { CLIENT_ID } from './identity';
import { subscribeLocalBoardEvents } from './localDb';
import { diffGraphs, type SyncOperation } from './sync';

const SAVE_DEBOUNCE_MS = isLocalStorageMode() ? 200 : 450;

export type SyncStatus = 'saving' | 'saved' | 'error';

export interface SyncEngineCallbacks {
  onStatusChange: (status: SyncStatus) => void;
  onSaveError: (message: string) => void;
  onRemoteChange: (actor: string | null) => void;
  onBoardDeleted: () => void;
}

function snapshotOf(board: Pick<Board, 'nodes' | 'edges'>): GraphSnapshot {
  return { nodes: board.nodes, edges: board.edges };
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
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
  private eventSource: EventSource | null = null;
  private unsubscribeLocalEvents: (() => void) | null = null;
  private unsubscribeStore: (() => void) | null = null;
  private stopped = false;

  constructor(board: Board, readOnly: boolean, callbacks: SyncEngineCallbacks) {
    this.boardId = board.id;
    this.readOnly = readOnly;
    this.callbacks = callbacks;
    this.lastSynced = snapshotOf(board);
    this.lastSyncedStrokes = board.freehandStrokes ?? [];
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
    }
    this.connectEvents();
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribeStore?.();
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
    }, SAVE_DEBOUNCE_MS);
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
    } catch (error) {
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
    }, SAVE_DEBOUNCE_MS);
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
      for (const operation of operations) {
        await this.runOperation(operation);
      }
      this.lastSynced = target;
      this.callbacks.onStatusChange('saved');
    } catch (error) {
      this.callbacks.onStatusChange('error');
      this.callbacks.onSaveError(
        error instanceof Error ? error.message : 'Could not save changes.',
      );
      await this.resyncBaseline();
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
    const source = new EventSource(api.boardEventsUrl(this.boardId));
    this.eventSource = source;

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
