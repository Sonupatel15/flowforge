import { ServerCrash, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useFailureImpact } from '@/hooks/useDerivedGraph';
import { revealNode } from '@/lib/actions';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const MAX_LISTED = 6;

function NodeLinks({ ids }: { ids: string[] }): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const titles = new Map(nodes.map((node) => [node.id, node.title]));
  return (
    <span className="flex flex-wrap gap-1">
      {ids.slice(0, MAX_LISTED).map((id) => (
        <button
          key={id}
          type="button"
          className="rounded border bg-background px-1.5 py-0.5 text-[11px] hover:bg-accent"
          onClick={() => revealNode(id)}
        >
          {titles.get(id) ?? 'Unknown'}
        </button>
      ))}
      {ids.length > MAX_LISTED && (
        <span className="text-[11px] text-muted-foreground">+{ids.length - MAX_LISTED} more</span>
      )}
    </span>
  );
}

/** Failure what-if summary: what is down, what became unreachable and how latency changed. */
export function WhatIfPanel(): React.JSX.Element | null {
  const impact = useFailureImpact();
  const isPresenting = useUiStore((state) => state.presentation !== null);
  if (!impact || isPresenting) {
    return null;
  }
  const latencyChanged = impact.worstLatencyAfterMs !== impact.worstLatencyBeforeMs;

  return (
    <section
      role="status"
      aria-label="Failure what-if"
      className="absolute bottom-16 left-1/2 z-10 w-[min(520px,calc(100%-2rem))] -translate-x-1/2 space-y-2 rounded-xl border border-red-300 bg-card/95 p-3 text-xs shadow-lg backdrop-blur dark:border-red-900"
    >
      <div className="flex items-center gap-2">
        <ServerCrash className="size-4 text-red-600" aria-hidden />
        <span className="font-semibold">Failure what-if</span>
        <span className="text-muted-foreground">(simulation only, nothing is saved)</span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Clear failure simulation"
          onClick={() => useUiStore.getState().clearFailedNodes()}
        >
          <X />
        </Button>
      </div>
      <div className="grid grid-cols-[110px_1fr] items-start gap-x-2 gap-y-1.5">
        <span className="font-medium text-red-600">Down</span>
        <NodeLinks ids={impact.failedIds} />
        <span className="font-medium text-orange-600">Unreachable</span>
        {impact.unreachableIds.length > 0 ? (
          <NodeLinks ids={impact.unreachableIds} />
        ) : (
          <span className="text-muted-foreground">Nothing else is cut off.</span>
        )}
        <span className="font-medium text-amber-600">Slower route</span>
        {impact.slower.length > 0 ? (
          <NodeLinks ids={impact.slower.map((change) => change.nodeId)} />
        ) : (
          <span className="text-muted-foreground">No reroutes.</span>
        )}
        <span className="font-medium">Worst latency</span>
        <span>
          {impact.worstLatencyBeforeMs} ms → <strong>{impact.worstLatencyAfterMs} ms</strong>
          {latencyChanged ? '' : ' (unchanged)'}
          <span className="block text-[11px] text-muted-foreground">
            Best-case path from the entry points, summing each component&apos;s p99 latency. Broken
            connections: {impact.brokenEdgeIds.length}.
          </span>
        </span>
      </div>
    </section>
  );
}
