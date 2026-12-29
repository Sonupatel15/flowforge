import { useReactFlow, useViewport } from '@xyflow/react';
import { useState } from 'react';

import { useGraphStore } from '@/store/graphStore';

/** Current zoom level; click for zoom presets, fit to view and zoom to selection. */
export function ZoomPill(): React.JSX.Element {
  const { zoom } = useViewport();
  const reactFlow = useReactFlow();
  const selection = useGraphStore((state) => state.selection);
  const [open, setOpen] = useState(false);

  return (
    <div className="pointer-events-auto relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="rounded-md border bg-card px-2 py-1 text-xs font-semibold tabular-nums shadow-sm hover:bg-accent"
        title="Zoom level (click for presets)"
      >
        {Math.round(zoom * 100)}%
      </button>
      {open && (
        <div className="absolute bottom-9 left-0 z-50 w-36 rounded-lg border bg-popover p-1 text-xs shadow-lg">
          {[0.5, 0.75, 1, 1.5, 2].map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => {
                void reactFlow.zoomTo(lvl, { duration: 250 });
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1 hover:bg-accent"
            >
              <span>{Math.round(lvl * 100)}%</span>
            </button>
          ))}
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            onClick={() => {
              void reactFlow.fitView({ padding: 0.2, duration: 350 });
              setOpen(false);
            }}
            className="flex w-full items-center rounded px-2 py-1 hover:bg-accent"
          >
            Fit to view (F)
          </button>
          {selection.nodeIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void reactFlow.fitView({
                  nodes: selection.nodeIds.map((id) => ({ id })),
                  padding: 0.35,
                  duration: 350,
                });
                setOpen(false);
              }}
              className="flex w-full items-center rounded px-2 py-1 hover:bg-accent"
            >
              Zoom to selection
            </button>
          )}
        </div>
      )}
    </div>
  );
}
