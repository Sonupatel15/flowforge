import { CATEGORY_META, resolveNodeColor } from '@flowforge/shared';
import { Boxes, MapPin, RefreshCcw, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';

import { RoleAvatar } from '@/components/details/AppearancePicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  makeModelElement,
  placeModelElement,
  showNodeOnSheet,
  syncModelElementFromNode,
} from '@/lib/actions/model';
import { groupModelElements, type ModelElement, modelKeyOf } from '@/lib/model/modelElements';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useModelViewStore } from '@/store/modelViewStore';

import { useWorkbook } from './useWorkbook';

/** Every shared model element of the workbook, with the sheets it appears on. */
export function ModelCatalogTab({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const nodes = useGraphStore((state) => state.nodes);
  const selectedIds = useGraphStore((state) => state.selection.nodeIds);
  const { boards, loading, error, refresh } = useWorkbook();
  const [query, setQuery] = useState('');
  const [syncing, setSyncing] = useState(false);
  const showImplied = useModelViewStore((state) => state.showImplied);
  const setShowImplied = useModelViewStore((state) => state.setShowImplied);

  const elements = useMemo(() => groupModelElements(boards), [boards]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return elements;
    return elements.filter((element) =>
      element.titles.some((title) => title.toLowerCase().includes(needle)),
    );
  }, [elements, query]);

  const selected =
    selectedIds.length === 1 ? nodes.find((node) => node.id === selectedIds[0]) : undefined;
  const selectedModelId = selected ? modelKeyOf(selected) : null;

  async function handleSync(nodeId: string): Promise<void> {
    setSyncing(true);
    await syncModelElementFromNode(nodeId);
    setSyncing(false);
    refresh();
  }

  return (
    <div className="space-y-3 p-3">
      <p className="text-[11px] text-muted-foreground">
        A model element is one component shown on several sheets. Edit it once, then sync the
        copies.
      </p>
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
        <Switch checked={showImplied} onCheckedChange={setShowImplied} />
        Show implied connections (frame and model roll-ups)
      </label>

      {selected && !readOnly && (
        <div className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5 text-xs">
          <div className="truncate font-medium">Selected: {selected.title || 'Untitled'}</div>
          {selectedModelId ? (
            <Button
              size="sm"
              variant="outline"
              disabled={syncing || Boolean(selected.locked)}
              onClick={() => void handleSync(selected.id)}
            >
              <RefreshCcw /> Sync copies from this node
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={Boolean(selected.locked)}
              onClick={() => {
                makeModelElement(selected.id);
                refresh();
              }}
            >
              <Boxes /> Make model element
            </Button>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search elements"
            aria-label="Search model elements"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Reload catalogue"
          title="Reload"
          disabled={loading}
          onClick={refresh}
        >
          <RefreshCw className={cn(loading && 'animate-spin')} />
        </Button>
      </div>

      {error && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
          {error}
        </p>
      )}

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
          {loading && 'Loading…'}
          {!loading &&
            elements.length === 0 &&
            'No model elements yet. Select a node and choose “Make model element”.'}
          {!loading && elements.length > 0 && 'No element matches the search.'}
        </p>
      ) : (
        <ul className="space-y-2" aria-label="Model elements">
          {visible.map((element) => (
            <CatalogueItem
              key={element.modelId}
              element={element}
              boardId={boardId}
              readOnly={readOnly}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function CatalogueItem({
  element,
  boardId,
  readOnly,
}: {
  element: ModelElement;
  boardId: string | null;
  readOnly: boolean;
}): React.JSX.Element {
  const { representative } = element;
  const color = resolveNodeColor(representative.category, representative.color);
  const onThisSheet = element.appearances.some((item) => item.boardId === boardId);
  return (
    <li className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5">
      <div className="flex items-start gap-2">
        <span
          className="flex size-7 shrink-0 items-center justify-center rounded-md"
          style={{ backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)` }}
        >
          <RoleAvatar icon={representative.icon} color={color} className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{representative.title || 'Untitled'}</div>
          <div className="text-[11px] text-muted-foreground">
            {CATEGORY_META[representative.category]?.label ?? representative.category}
          </div>
        </div>
        <Badge variant="secondary" title="Copies across all sheets">
          {element.total}
        </Badge>
      </div>
      {element.titles.length > 1 && (
        <p className="flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
          <TriangleAlert className="size-3 shrink-0" aria-hidden />
          Copies differ: {element.titles.join(' · ')}
        </p>
      )}
      <ul className="flex flex-wrap gap-1" aria-label="Sheets">
        {element.appearances.map((appearance) => (
          <li key={appearance.boardId}>
            <button
              type="button"
              onClick={() => showNodeOnSheet(appearance.boardId, appearance.nodeIds[0])}
              className={cn(
                'inline-flex max-w-[12rem] items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                appearance.boardId === boardId && 'border-primary/50 bg-primary/10 text-primary',
              )}
              title={`Show on “${appearance.boardName}”`}
            >
              <span className="truncate">{appearance.boardName}</span>
              {appearance.nodeIds.length > 1 && <span>×{appearance.nodeIds.length}</span>}
            </button>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2"
          onClick={() => placeModelElement(representative)}
          title={onThisSheet ? 'Already on this sheet; adds another copy' : undefined}
        >
          <MapPin /> Place on this sheet
        </Button>
      )}
    </li>
  );
}
