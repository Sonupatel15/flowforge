import {
  EDGE_ROUTINGS,
  EDGE_STYLES,
  type EdgeRouting,
  type EdgeStyle,
  type UpdateEdgeInput,
} from '@flowforge/shared';
import {
  ArrowLeftRight,
  ArrowRight,
  Eraser,
  Lock,
  PanelRightOpen,
  Repeat,
  RotateCcw,
  Trash2,
  Unlock,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { colorName, handleToolbarKeyDown } from '@/lib/a11y';
import { deleteSelection, swapEdgeDirection, toggleEdgeLock } from '@/lib/actions';
import { EDGE_ROUTING_DESCRIPTIONS, EDGE_ROUTING_LABELS } from '@/lib/edgeRouting';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const QUICK_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#64748b'];

const STYLE_LABELS: Record<EdgeStyle, string> = {
  solid: 'Solid',
  dashed: 'Dashed',
  dotted: 'Dotted',
  animated: 'Animated',
};

const SELECT_CLASS =
  'h-6 rounded bg-muted px-1.5 text-[11px] font-medium text-foreground outline-none';

interface FloatingConnectionToolbarProps {
  readOnly: boolean;
}

/** Quick style bar shown above the canvas while only connections are selected. */
export function FloatingConnectionToolbar({
  readOnly,
}: FloatingConnectionToolbarProps): React.JSX.Element | null {
  const selection = useGraphStore((state) => state.selection);
  const edges = useGraphStore((state) => state.edges);
  const canvasRouting = useUiStore((state) => state.edgeRouting);

  if (readOnly || selection.nodeIds.length > 0 || selection.edgeIds.length === 0) {
    return null;
  }
  const selectedIds = new Set(selection.edgeIds);
  const selected = edges.filter((edge) => selectedIds.has(edge.id));
  if (selected.length === 0) {
    return null;
  }
  const first = selected[0];
  const single = selected.length === 1;
  const anyBent = selected.some((edge) => edge.controlPoint);
  const anyWaypoints = selected.some((edge) => (edge.waypoints?.length ?? 0) > 0);
  const twoWay = first.direction === 'two-way';
  // Locked lines ignore style changes, so the style controls rest until they are unlocked.
  const allLocked = selected.every((edge) => edge.locked);

  function apply(patch: UpdateEdgeInput): void {
    useGraphStore.getState().bulkUpdateEdges(
      selected.map((edge) => edge.id),
      patch,
    );
  }

  return (
    <div
      className="pointer-events-auto absolute left-1/2 top-3 z-30 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center gap-1 rounded-full border bg-background/95 px-2.5 py-1 shadow-lg backdrop-blur"
      role="toolbar"
      aria-label={single ? 'Connection quick style' : `Quick style for ${selected.length} connections`}
      onKeyDown={handleToolbarKeyDown}
    >
      {!single && (
        <span className="px-1 text-[11px] font-semibold text-muted-foreground">
          {selected.length} lines
        </span>
      )}

      <select
        aria-label="Line shape"
        title="Line shape"
        value={first.routing ?? ''}
        disabled={allLocked}
        onChange={(event) =>
          apply({
            routing: (event.target.value || null) as EdgeRouting | null,
            // A bend made for one shape means something else in another, so start fresh.
            controlPoint: null,
            waypoints: null,
          })
        }
        className={SELECT_CLASS}
      >
        <option value="">Default ({EDGE_ROUTING_LABELS[canvasRouting]})</option>
        {EDGE_ROUTINGS.map((routing) => (
          <option key={routing} value={routing} title={EDGE_ROUTING_DESCRIPTIONS[routing]}>
            {EDGE_ROUTING_LABELS[routing]}
          </option>
        ))}
      </select>

      <select
        aria-label="Line style"
        title="Line style"
        value={first.style}
        disabled={allLocked}
        onChange={(event) => apply({ style: event.target.value as EdgeStyle })}
        className={SELECT_CLASS}
      >
        {EDGE_STYLES.map((style) => (
          <option key={style} value={style}>
            {STYLE_LABELS[style]}
          </option>
        ))}
      </select>

      <div className="h-4 w-px bg-border" aria-hidden />

      <div className="flex items-center gap-1">
        {QUICK_COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={`Line colour ${colorName(hex)}`}
            aria-pressed={first.color === hex}
            disabled={allLocked}
            onClick={() => apply({ color: hex })}
            className={cn(
              'size-4 rounded-full border border-black/15 transition-transform hover:scale-125 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100',
              first.color === hex && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
            )}
            style={{ backgroundColor: hex }}
          />
        ))}
        <Tooltip content="Use the connection type's colour">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6"
            disabled={allLocked || selected.every((edge) => !edge.color)}
            onClick={() => apply({ color: null })}
            aria-label="Reset line colour"
          >
            <RotateCcw className="size-3" />
          </Button>
        </Tooltip>
      </div>

      <div className="h-4 w-px bg-border" aria-hidden />

      <Tooltip content={twoWay ? 'Two-way · click for one-way' : 'One-way · click for two-way'}>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          disabled={allLocked}
          onClick={() => apply({ direction: twoWay ? 'one-way' : 'two-way' })}
          aria-label={twoWay ? 'Make one-way' : 'Make two-way'}
        >
          {twoWay ? <ArrowLeftRight className="size-3.5" /> : <ArrowRight className="size-3.5" />}
        </Button>
      </Tooltip>
      {single && (
        <Tooltip content="Swap direction">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            disabled={allLocked}
            onClick={() => swapEdgeDirection(first.id)}
            aria-label="Swap direction"
          >
            <Repeat className="size-3.5" />
          </Button>
        </Tooltip>
      )}
      {anyBent && (
        <Tooltip content="Reset custom bend">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            disabled={allLocked}
            onClick={() => apply({ controlPoint: null })}
            aria-label="Reset custom bend"
          >
            <RotateCcw className="size-3.5" />
          </Button>
        </Tooltip>
      )}

      {anyWaypoints && (
        <Tooltip content="Clear bend points (route automatically again)">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            disabled={allLocked}
            onClick={() => apply({ waypoints: null })}
            aria-label="Clear bend points"
          >
            <Eraser className="size-3.5" />
          </Button>
        </Tooltip>
      )}

      <div className="h-4 w-px bg-border" aria-hidden />

      <Tooltip content={allLocked ? 'Unlock' : 'Lock (no editing, re-routing or deleting)'}>
        <Button
          variant={allLocked ? 'secondary' : 'ghost'}
          size="icon-sm"
          className="size-7"
          onClick={() => toggleEdgeLock(selected.map((edge) => edge.id))}
          aria-label={allLocked ? 'Unlock connection' : 'Lock connection'}
          aria-pressed={allLocked}
        >
          {allLocked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
        </Button>
      </Tooltip>
      {single && (
        <Tooltip content="Open connection details">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 text-primary"
            onClick={() => useUiStore.getState().setDetailsOpen(true)}
            aria-label="Open connection details"
          >
            <PanelRightOpen className="size-3.5" />
          </Button>
        </Tooltip>
      )}
      <Tooltip content="Delete (Del)">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 text-destructive hover:text-destructive"
          disabled={allLocked}
          onClick={deleteSelection}
          aria-label={single ? 'Delete connection' : `Delete ${selected.length} connections`}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </Tooltip>
    </div>
  );
}
