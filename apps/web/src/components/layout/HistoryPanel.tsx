import { History, Redo2, Undo2, X } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { buildHistoryList } from '@/lib/historyTimeline';
import { cn } from '@/lib/utils';
import { type HistoryEntry, useGraphStore } from '@/store/graphStore';
import { usePlatformUiStore } from '@/store/platformUiStore';

/** Recent changes on this sheet, newest first; click one to jump back (or forward) to it. */
export function HistoryPanel(): React.JSX.Element {
  const past = useGraphStore((state) => state.past);
  const future = useGraphStore((state) => state.future);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const freehandStrokes = useGraphStore((state) => state.freehandStrokes);

  const items = useMemo(() => {
    const current: HistoryEntry = { nodes, edges, freehandStrokes };
    return buildHistoryList(past, current, future);
  }, [past, future, nodes, edges, freehandStrokes]);
  const redoCount = future.length;

  return (
    <aside
      aria-label="Undo history"
      className="absolute bottom-3 right-3 top-3 z-20 flex w-72 flex-col rounded-xl border bg-card/95 shadow-lg backdrop-blur"
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <History className="size-4 text-primary" aria-hidden />
        <h2 className="text-sm font-semibold">History</h2>
        <span className="text-xs text-muted-foreground">({past.length} steps)</span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close history"
          onClick={() => usePlatformUiStore.getState().setHistoryPanelOpen(false)}
        >
          <X />
        </Button>
      </div>
      <p className="border-b px-3 py-1.5 text-[11px] text-muted-foreground">
        Click a change to undo it and everything after it. Greyed changes were undone; click one to
        redo up to it. Kept for this session only.
      </p>
      {items.length === 0 ? (
        <p className="p-4 text-center text-xs text-muted-foreground">
          No changes yet. Edits you make on this sheet will appear here.
        </p>
      ) : (
        <ol className="flex-1 space-y-0.5 overflow-y-auto p-1.5">
          {redoCount === 0 && (
            <li className="rounded-md bg-primary/10 px-2 py-1.5 text-xs font-medium text-primary">
              Current state
            </li>
          )}
          {items.map((item, index) => {
            const isRedo = item.kind === 'redo';
            const showCurrentAfter = !isRedo && index === redoCount && redoCount > 0;
            return (
              <li key={`${item.kind}-${item.target}`}>
                {showCurrentAfter && (
                  <div className="mb-0.5 rounded-md bg-primary/10 px-2 py-1.5 text-xs font-medium text-primary">
                    Current state
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => useGraphStore.getState().jumpToHistory(item.target)}
                  title={isRedo ? 'Redo up to this change' : 'Undo this and later changes'}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isRedo && 'text-muted-foreground line-through decoration-muted-foreground/50',
                  )}
                >
                  {isRedo ? (
                    <Redo2 className="size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <Undo2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <span className="sr-only">
                    {isRedo ? '(undone, click to redo)' : '(click to undo)'}
                  </span>
                </button>
              </li>
            );
          })}
          {redoCount > 0 && past.length === 0 && (
            <li className="rounded-md bg-primary/10 px-2 py-1.5 text-xs font-medium text-primary">
              Current state (nothing left to undo)
            </li>
          )}
        </ol>
      )}
    </aside>
  );
}
