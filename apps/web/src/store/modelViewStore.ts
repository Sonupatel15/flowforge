import { useMemo } from 'react';
import { create } from 'zustand';

import { type PerspectiveVisibility, perspectiveVisibility } from '@/lib/model/perspectives';
import { defaultSizeOf } from '@/lib/swimlanes';
import { getViewCommands } from '@/lib/viewCommands';

import { useGraphStore } from './graphStore';

/**
 * View state of the model-based architecture tools: implied (roll-up) connections and the active
 * saved perspective. The implied-connections toggle is remembered per browser; the perspective
 * applies to the open sheet only (ids are unique, so another sheet's id never matches).
 */

const SHOW_IMPLIED_KEY = 'flowforge:showImpliedConnections';

function readShowImplied(): boolean {
  try {
    return localStorage.getItem(SHOW_IMPLIED_KEY) === 'true';
  } catch {
    // Storage can be unavailable (private mode, tests): start with the hint layer off.
    return false;
  }
}

function writeShowImplied(value: boolean): void {
  try {
    localStorage.setItem(SHOW_IMPLIED_KEY, String(value));
  } catch {
    // Storage can be unavailable: the option then lasts for this session only.
  }
}

interface ModelViewState {
  showImplied: boolean;
  activePerspectiveId: string | null;
  setShowImplied: (show: boolean) => void;
  setActivePerspective: (perspectiveId: string | null) => void;
}

export const useModelViewStore = create<ModelViewState>()((set) => ({
  showImplied: readShowImplied(),
  activePerspectiveId: null,
  setShowImplied: (showImplied) => {
    writeShowImplied(showImplied);
    set({ showImplied });
  },
  setActivePerspective: (activePerspectiveId) => {
    set({ activePerspectiveId });
  },
}));

/** Match / dim / hidden per node and edge of the open sheet, or null when no perspective is active. */
export function usePerspectiveVisibility(): PerspectiveVisibility | null {
  const activeId = useModelViewStore((state) => state.activePerspectiveId);
  const perspectives = useGraphStore((state) => state.perspectives);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  return useMemo(() => {
    const perspective = perspectives.find((item) => item.id === activeId);
    if (!perspective) return null;
    // Rendered sizes decide which items sit inside a frame, as on the canvas.
    const sizes = getViewCommands().getNodeSizes();
    return perspectiveVisibility(
      nodes,
      edges,
      perspective,
      (node) => sizes.get(node.id) ?? defaultSizeOf(node),
    );
  }, [activeId, perspectives, nodes, edges]);
}
