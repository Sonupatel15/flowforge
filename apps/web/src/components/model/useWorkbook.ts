import type { Board } from '@flowforge/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { loadWorkbook } from '@/lib/actions/model';
import { useGraphStore } from '@/store/graphStore';

interface WorkbookState {
  /** Every sheet; the open sheet carries its live (possibly unsaved) nodes and edges. */
  boards: Board[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

/** Loads the whole workbook for the model panels (shared, briefly cached copy). */
export function useWorkbook(enabled = true): WorkbookState {
  const boardId = useGraphStore((state) => state.boardId);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const [loaded, setLoaded] = useState<Board[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState({ count: 0, fresh: false });

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    setLoading(true);
    loadWorkbook({ fresh: request.fresh })
      .then((boards) => {
        if (cancelled) return;
        setLoaded(boards);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        console.warn('Model panel: could not load the workbook', cause);
        setError(cause instanceof Error ? cause.message : 'Could not load the sheets.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, boardId, request]);

  const refresh = useCallback(
    () => setRequest((current) => ({ count: current.count + 1, fresh: true })),
    [],
  );

  const boards = useMemo(
    () => loaded.map((board) => (board.id === boardId ? { ...board, nodes, edges } : board)),
    [loaded, boardId, nodes, edges],
  );

  return { boards, loading, error, refresh };
}
