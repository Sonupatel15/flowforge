import type { RoleNode } from '@flowforge/shared';
import { useEffect } from 'react';
import type { StoreApi } from 'zustand';

import { changedMasterIds, deletedMasterIds, detachPatches, instancePatches } from '@/lib/masters';
import { nowIso } from '@/lib/utils';
import { type GraphState, useGraphStore } from '@/store/graphStore';

type GraphStoreApi = Pick<StoreApi<GraphState>, 'getState' | 'setState' | 'subscribe'>;

/**
 * Keeps instances in step with their master on the open sheet: when a master's synced fields
 * change, its (unlocked) instances get the same values; when a master is deleted, its instances
 * are unlinked. The follow-up change is written without a history entry of its own, so it joins
 * the undo step recorded for the master edit and one undo restores both. Undo / redo / history
 * jumps and sheet loads are left alone (they already hold consistent snapshots).
 */
export function subscribeMasterSync(store: GraphStoreApi): () => void {
  return store.subscribe((state, previous) => {
    if (state.nodes === previous.nodes || state.boardId !== previous.boardId) return;
    // Undo, redo, history jumps and server reloads swap `past` together with the nodes; ordinary
    // edits record history in an earlier update, so `past` is unchanged by the time nodes change.
    if (state.past !== previous.past) return;

    const changed = changedMasterIds(previous.nodes, state.nodes);
    const deleted = deletedMasterIds(previous.nodes, state.nodes);
    if (changed.length === 0 && deleted.length === 0) return;

    const patches: Record<string, Partial<RoleNode>> = {
      ...instancePatches(state.nodes, changed),
      ...detachPatches(state.nodes, deleted),
    };
    if (Object.keys(patches).length === 0) return;
    const updatedAt = nowIso();
    store.setState({
      nodes: state.nodes.map((node) => {
        const patch = patches[node.id];
        return patch ? { ...node, ...patch, updatedAt } : node;
      }),
    });
  });
}

/** Mount once in the app; does nothing while the sheet is read-only. */
export function useMasterSync(readOnly: boolean): void {
  useEffect(() => {
    if (readOnly) return undefined;
    return subscribeMasterSync(useGraphStore);
  }, [readOnly]);
}
