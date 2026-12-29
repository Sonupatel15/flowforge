import { NODE_SHAPE_META } from '@flowforge/shared';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Search,
  Unlock,
  X,
} from 'lucide-react';
import { type DragEvent, type KeyboardEvent, type MouseEvent, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { renderedSizeOf, revealNode } from '@/lib/actions';
import {
  buildLayerRows,
  computeZReorder,
  idRange,
  layerDescendantIds,
  type LayerDropPlacement,
  type LayerRow,
  matchesLayerFilter,
} from '@/lib/layers';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';

const LAYER_DRAG_MIME = 'application/x-flowforge-layer';

/** Gives every drag-reorder its own undo step, even when two happen back to back. */
let reorderRun = 0;

interface LayersPanelProps {
  readOnly: boolean;
  onClose: () => void;
}

interface DropHint {
  id: string;
  placement: LayerDropPlacement;
}

/**
 * The open sheet's items in stacking order (front first), with frames and swimlanes showing the
 * items inside them. Show / hide and lock items, select them (Ctrl / Shift for several), double-
 * click to show one on the canvas, and drag rows to change what sits in front.
 */
export function LayersPanel({ readOnly, onClose }: LayersPanelProps): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const selectedIds = useGraphStore((state) => state.selection.nodeIds);
  const boardLocked = useGraphStore((state) => state.boardLocked);
  const editLocked = readOnly || boardLocked;
  const [query, setQuery] = useState('');
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [dragIds, setDragIds] = useState<string[] | null>(null);
  const [dropHint, setDropHint] = useState<DropHint | null>(null);

  const rows = useMemo(() => buildLayerRows(nodes, renderedSizeOf()), [nodes]);
  const filtering = query.trim() !== '' || hiddenOnly;
  const visibleRows = useMemo((): LayerRow[] => {
    if (filtering) {
      // Matches are listed flat, still front first.
      return rows
        .filter((row) => matchesLayerFilter(row.node, query, hiddenOnly))
        .map((row) => ({ ...row, depth: 0, hasChildren: false }));
    }
    const folded = new Set<string>();
    return rows.filter((row) => {
      if (row.parentId && (collapsed.has(row.parentId) || folded.has(row.parentId))) {
        folded.add(row.node.id);
        return false;
      }
      return true;
    });
  }, [rows, filtering, query, hiddenOnly, collapsed]);
  const hiddenCount = nodes.filter((node) => node.hidden).length;

  function selectRow(event: MouseEvent | KeyboardEvent, id: string): void {
    const graph = useGraphStore.getState();
    if (event.shiftKey && anchorId) {
      const range = idRange(
        visibleRows.map((row) => row.node.id),
        anchorId,
        id,
      );
      graph.setSelection({ nodeIds: range, edgeIds: [] });
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const current = graph.selection.nodeIds;
      const next = current.includes(id)
        ? current.filter((selected) => selected !== id)
        : [...current, id];
      graph.setSelection({ nodeIds: next, edgeIds: [] });
      setAnchorId(id);
      return;
    }
    graph.setSelection({ nodeIds: [id], edgeIds: [] });
    setAnchorId(id);
  }

  /** Hides or shows an item; a container takes the (unlocked) items inside it along. */
  function toggleHidden(row: LayerRow): void {
    const graph = useGraphStore.getState();
    const hidden = !row.node.hidden;
    const lockedIds = new Set(graph.nodes.filter((node) => node.locked).map((node) => node.id));
    const ids = [row.node.id, ...layerDescendantIds(rows, row.node.id)].filter(
      (id) => !lockedIds.has(id),
    );
    if (ids.length === 0) return;
    graph.bulkUpdateNodes(ids, { hidden });
    if (hidden) {
      // Hidden items should not stay selected, where Delete or arrow keys would still reach them.
      const hiddenIds = new Set(ids);
      const selection = useGraphStore.getState().selection;
      if (selection.nodeIds.some((id) => hiddenIds.has(id))) {
        graph.setSelection({
          ...selection,
          nodeIds: selection.nodeIds.filter((id) => !hiddenIds.has(id)),
        });
      }
    }
  }

  function toggleCollapsed(id: string): void {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleDragStart(event: DragEvent<HTMLLIElement>, row: LayerRow): void {
    const lockedIds = new Set(nodes.filter((node) => node.locked).map((node) => node.id));
    const ids = selectedIds.includes(row.node.id)
      ? selectedIds.filter((id) => !lockedIds.has(id))
      : [row.node.id];
    // Firefox only starts a drag when data is set.
    event.dataTransfer.setData(LAYER_DRAG_MIME, row.node.id);
    event.dataTransfer.effectAllowed = 'move';
    setDragIds(ids);
  }

  function handleDragOver(event: DragEvent<HTMLLIElement>, row: LayerRow): void {
    if (!dragIds || dragIds.includes(row.node.id)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const placement: LayerDropPlacement =
      event.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
    if (dropHint?.id !== row.node.id || dropHint.placement !== placement) {
      setDropHint({ id: row.node.id, placement });
    }
  }

  function handleDrop(event: DragEvent<HTMLLIElement>, row: LayerRow): void {
    event.preventDefault();
    const ids = dragIds;
    const placement = dropHint?.id === row.node.id ? dropHint.placement : 'above';
    setDragIds(null);
    setDropHint(null);
    if (!ids || ids.length === 0 || ids.includes(row.node.id)) return;
    const graph = useGraphStore.getState();
    const zIndexes = computeZReorder(graph.nodes, ids, row.node.id, placement);
    if (zIndexes === null) {
      toast.info('A locked item is in the way — unlock it to reorder here.');
      return;
    }
    reorderRun += 1;
    const historyKey = `layers-reorder-${reorderRun}`;
    for (const [id, zIndex] of Object.entries(zIndexes)) {
      graph.updateNode(id, { zIndex }, historyKey);
    }
  }

  function handleRowKeyDown(event: KeyboardEvent<HTMLLIElement>, id: string): void {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      revealNode(id);
    } else if (event.key === ' ') {
      event.preventDefault();
      selectRow(event, id);
    }
  }

  return (
    <aside
      aria-label="Layers"
      className="absolute right-3 top-3 z-20 flex max-h-[calc(100%-9rem)] w-72 flex-col rounded-xl border bg-card/95 shadow-lg backdrop-blur"
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Layers className="size-4 text-primary" aria-hidden />
        <h2 className="text-sm font-semibold">Layers</h2>
        <span className="text-xs text-muted-foreground">({nodes.length})</span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close layers"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div className="flex items-center gap-1.5 border-b px-2 py-1.5">
        <label className="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md border bg-muted/40 px-1.5 text-xs">
          <Search className="size-3 shrink-0 text-muted-foreground" aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter layers"
            aria-label="Filter layers"
            className="min-w-0 flex-1 bg-transparent outline-none"
          />
        </label>
        <Button
          variant={hiddenOnly ? 'secondary' : 'ghost'}
          size="sm"
          className="h-7 shrink-0 gap-1 px-2 text-xs"
          aria-pressed={hiddenOnly}
          title="Show hidden items only"
          onClick={() => setHiddenOnly((value) => !value)}
        >
          <EyeOff className="size-3.5" /> {hiddenCount}
        </Button>
      </div>
      {visibleRows.length === 0 ? (
        <p className="p-4 text-center text-xs text-muted-foreground">
          {filtering ? 'No layers match.' : 'This sheet is empty.'}
        </p>
      ) : (
        <ul
          role="listbox"
          aria-label="Layers, front first"
          aria-multiselectable
          className="min-h-0 flex-1 overflow-y-auto p-1.5"
        >
          {visibleRows.map((row) => {
            const { node } = row;
            const isSelected = selectedIds.includes(node.id);
            const isExpanded = row.hasChildren && !collapsed.has(node.id);
            const title = node.title || 'Untitled';
            const canDrag = !editLocked && !node.locked;
            return (
              <li
                key={node.id}
                role="option"
                aria-selected={isSelected}
                aria-label={`${title}${node.hidden ? ' (hidden)' : ''}${node.locked ? ' (locked)' : ''}`}
                tabIndex={0}
                draggable={canDrag}
                onDragStart={(event) => handleDragStart(event, row)}
                onDragOver={(event) => handleDragOver(event, row)}
                onDragLeave={() => {
                  if (dropHint?.id === node.id) setDropHint(null);
                }}
                onDrop={(event) => handleDrop(event, row)}
                onDragEnd={() => {
                  setDragIds(null);
                  setDropHint(null);
                }}
                onClick={(event) => selectRow(event, node.id)}
                onDoubleClick={() => revealNode(node.id)}
                onKeyDown={(event) => handleRowKeyDown(event, node.id)}
                className={cn(
                  'group/layer flex cursor-pointer items-center gap-1 rounded-md border-y-2 border-transparent py-0.5 pr-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                  isSelected && 'bg-primary/10 text-primary',
                  node.hidden && 'text-muted-foreground',
                  dragIds?.includes(node.id) && 'opacity-50',
                  dropHint?.id === node.id && dropHint.placement === 'above' && 'border-t-primary',
                  dropHint?.id === node.id && dropHint.placement === 'below' && 'border-b-primary',
                )}
                style={{ paddingLeft: `${row.depth * 14 + 4}px` }}
              >
                {row.hasChildren ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={isExpanded ? `Collapse ${title}` : `Expand ${title}`}
                    className="flex size-4 shrink-0 items-center justify-center rounded hover:bg-muted"
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleCollapsed(node.id);
                    }}
                  >
                    {isExpanded ? (
                      <ChevronDown className="size-3" />
                    ) : (
                      <ChevronRight className="size-3" />
                    )}
                  </button>
                ) : (
                  <span className="size-4 shrink-0" />
                )}
                <span
                  className={cn('min-w-0 flex-1 truncate font-medium', node.hidden && 'italic')}
                >
                  {title}
                </span>
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  {NODE_SHAPE_META[node.shape ?? 'card']?.label ?? node.shape}
                </span>
                {(!editLocked || node.hidden) && (
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={editLocked || node.locked}
                    aria-label={node.hidden ? `Show ${title}` : `Hide ${title}`}
                    title={node.locked ? 'Unlock to show or hide' : 'Show / hide'}
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40',
                      !node.hidden && 'opacity-0 group-hover/layer:opacity-100',
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleHidden(row);
                    }}
                  >
                    {node.hidden ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                  </button>
                )}
                {(!editLocked || node.locked) && (
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={editLocked}
                    aria-label={node.locked ? `Unlock ${title}` : `Lock ${title}`}
                    title={node.locked ? 'Unlock' : 'Lock (no moving or editing)'}
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none',
                      !node.locked && 'opacity-0 group-hover/layer:opacity-100',
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      useGraphStore.getState().toggleLockNodes([node.id]);
                    }}
                  >
                    {node.locked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">
        {editLocked
          ? 'Click to select · double-click to show it on the canvas.'
          : 'Drag to change what sits in front · Ctrl / Shift-click selects several · double-click shows it.'}
      </p>
    </aside>
  );
}
