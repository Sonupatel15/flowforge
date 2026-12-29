import { ChevronRight, X } from 'lucide-react';

import { navigateToBoard } from '@/lib/router';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

/** Path of sheets opened through drill-down links, so the reader can step back out. */
export function BreadcrumbBar(): React.JSX.Element | null {
  const breadcrumbs = useUiStore((state) => state.breadcrumbs);
  const boardId = useGraphStore((state) => state.boardId);
  const boardName = useGraphStore((state) => state.boardName);
  const trail = breadcrumbs.filter((crumb) => crumb.boardId !== boardId);
  if (trail.length === 0) {
    return null;
  }
  return (
    <nav
      aria-label="Drill-down path"
      className="absolute left-1/2 top-3 z-30 flex max-w-[70%] -translate-x-1/2 items-center gap-1 rounded-full border bg-background/95 px-3 py-1 text-xs shadow-md backdrop-blur"
      data-export-ignore="true"
    >
      {trail.map((crumb) => (
        <span key={crumb.boardId} className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            className="truncate font-medium text-primary hover:underline"
            onClick={() => {
              const ui = useUiStore.getState();
              ui.truncateBreadcrumbs(ui.breadcrumbs.findIndex((item) => item.boardId === crumb.boardId));
              navigateToBoard(crumb.boardId);
            }}
          >
            {crumb.name || 'Untitled sheet'}
          </button>
          <ChevronRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        </span>
      ))}
      <span className="truncate font-semibold" aria-current="page">
        {boardName || 'Untitled sheet'}
      </span>
      <button
        type="button"
        className="ml-1 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label="Clear drill-down path"
        title="Clear path"
        onClick={() => useUiStore.getState().truncateBreadcrumbs(0)}
      >
        <X className="size-3" aria-hidden />
      </button>
    </nav>
  );
}
