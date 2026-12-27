import type { ConnectionEdge, FreehandStroke, RoleNode } from '@flowforge/shared';

import type { GraphSnapshot } from './graphSnapshot';

/**
 * Edits made while the server was unreachable (server mode only). Stored in the browser so they
 * survive a reload, and replayed as a diff against `baseline` (the last state known to be saved)
 * once the server is reachable again.
 */
export interface PendingOfflineEdits {
  boardId: string;
  savedAt: string;
  baseline: GraphSnapshot;
  nodes: RoleNode[];
  edges: ConnectionEdge[];
  freehandStrokes: FreehandStroke[];
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY_PREFIX = 'flowforge:offlineEdits:';

function keyFor(boardId: string): string {
  return `${KEY_PREFIX}${boardId}`;
}

/** Returns false when the browser refused to store them (e.g. quota exceeded). */
export function savePendingEdits(storage: StorageLike, edits: PendingOfflineEdits): boolean {
  try {
    storage.setItem(keyFor(edits.boardId), JSON.stringify(edits));
    return true;
  } catch (error) {
    console.warn('Could not keep offline edits in this browser', error);
    return false;
  }
}

export function loadPendingEdits(
  storage: StorageLike,
  boardId: string,
): PendingOfflineEdits | null {
  let raw: string | null;
  try {
    raw = storage.getItem(keyFor(boardId));
  } catch (error) {
    console.warn('Could not read offline edits', error);
    return null;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingOfflineEdits>;
    const valid =
      value.boardId === boardId &&
      Array.isArray(value.nodes) &&
      Array.isArray(value.edges) &&
      Array.isArray(value.baseline?.nodes) &&
      Array.isArray(value.baseline?.edges);
    if (!valid) throw new Error('Unexpected shape');
    return { ...(value as PendingOfflineEdits), freehandStrokes: value.freehandStrokes ?? [] };
  } catch (error) {
    console.warn('Discarding unreadable offline edits', error);
    clearPendingEdits(storage, boardId);
    return null;
  }
}

export function clearPendingEdits(storage: StorageLike, boardId: string): void {
  try {
    storage.removeItem(keyFor(boardId));
  } catch (error) {
    console.warn('Could not clear offline edits', error);
  }
}

function rebaseItems<T extends { id: string }>(baseline: T[], local: T[], server: T[]): T[] {
  const baselineIds = new Set(baseline.map((item) => item.id));
  const localIds = new Set(local.map((item) => item.id));
  const serverById = new Map(server.map((item) => [item.id, item]));
  // Items this client created that already reached the server (a save that failed half-way):
  // treat them as saved so they are updated instead of created twice.
  const alreadySaved = local
    .filter((item) => !baselineIds.has(item.id) && serverById.has(item.id))
    .map((item) => serverById.get(item.id) as T);
  // Items this client deleted that the server no longer has: nothing left to delete.
  const kept = baseline.filter((item) => localIds.has(item.id) || serverById.has(item.id));
  return [...kept, ...alreadySaved];
}

/**
 * The baseline to diff offline edits against once the server is reachable again. Starting from
 * the last saved state keeps the replay to *this client's* changes, so things other people added
 * meanwhile are not deleted; adjusting it with the server state avoids re-creating items that a
 * half-finished save already stored.
 */
export function rebaseAfterReconnect(
  baseline: GraphSnapshot,
  local: GraphSnapshot,
  server: GraphSnapshot,
): GraphSnapshot {
  return {
    nodes: rebaseItems(baseline.nodes, local.nodes, server.nodes),
    edges: rebaseItems(baseline.edges, local.edges, server.edges),
  };
}
