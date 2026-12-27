import {
  CATEGORY_META,
  NODE_SHAPE_META,
  type NodeCategory,
  type NodeShape,
  resolveNodeColor,
} from '@flowforge/shared';
import { Link2, MessageSquare, Search, SlidersHorizontal, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';

import { Kbd } from '@/components/ui/kbd';
import { revealEdge, revealNode } from '@/lib/actions';
import {
  collectTags,
  EMPTY_SEARCH_FILTERS,
  searchBoard,
  type SearchFilters,
  type SearchHit,
  type SearchKind,
  searchTerms,
  toggleFilterValue,
} from '@/lib/boardSearch';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

export const SEARCH_INPUT_ID = 'flowforge-search';
const RESULTS_ID = 'flowforge-search-results';

const KIND_LABELS: Record<SearchKind, string> = {
  node: 'Cards',
  edge: 'Connections',
  comment: 'Comments',
};

function optionId(hit: SearchHit): string {
  return `${RESULTS_ID}-${hit.kind}-${hit.id}`;
}

/** Shows the snippet with the first search term marked. */
function Highlighted({ text, term }: { text: string; term: string }): React.JSX.Element {
  const index = term ? text.toLowerCase().indexOf(term) : -1;
  if (index < 0) {
    return <>{text}</>;
  }
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded-sm bg-amber-300/60 px-0.5 text-inherit dark:bg-amber-400/40">
        {text.slice(index, index + term.length)}
      </mark>
      {text.slice(index + term.length)}
    </>
  );
}

function FilterChip({
  label,
  pressed,
  onToggle,
  swatch,
}: {
  label: string;
  pressed: boolean;
  onToggle: () => void;
  swatch?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      // Keep focus in the search field so arrow keys keep moving through the results.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onToggle}
      className={cn(
        'flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent',
        pressed && 'border-primary/50 bg-primary/10 text-primary',
      )}
    >
      {swatch && <span className="size-2 rounded-full" style={{ backgroundColor: swatch }} aria-hidden />}
      {label}
    </button>
  );
}

function revealComment(hit: SearchHit): void {
  const target = hit.target;
  if (target?.type === 'node' && target.id) {
    revealNode(target.id);
    return;
  }
  if (target?.type === 'edge' && target.id) {
    revealEdge(target.id);
    return;
  }
  // Sheet-level comments live in the details panel's sheet overview.
  useGraphStore.getState().clearSelection();
  useUiStore.getState().setDetailsOpen(true);
}

export function SearchBox(): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const comments = useGraphStore((state) => state.comments);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<SearchFilters>(EMPTY_SEARCH_FILTERS);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const results = useMemo(
    () => searchBoard(query, { nodes, edges, comments }, filters),
    [query, nodes, edges, comments, filters],
  );
  const flat = useMemo(
    () => [...results.node, ...results.edge, ...results.comment],
    [results],
  );
  const firstTerm = searchTerms(query)[0] ?? '';

  const filterOptions = useMemo(() => {
    const categories = [...new Set(nodes.map((node) => node.category))] as NodeCategory[];
    const shapes = [...new Set(nodes.map((node) => node.shape ?? 'card'))] as NodeShape[];
    return { categories, shapes, tags: collectTags(nodes) };
  }, [nodes]);

  const cardFilterCount = filters.categories.length + filters.shapes.length + filters.tags.length;
  const filtersActive = cardFilterCount > 0 || filters.kinds.length > 0;

  useEffect(() => setActiveIndex(0), [query, filters]);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent): void {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  function choose(hit: SearchHit): void {
    if (hit.kind === 'node') {
      revealNode(hit.id);
    } else if (hit.kind === 'edge') {
      revealEdge(hit.id);
    } else {
      revealComment(hit);
    }
    setIsOpen(false);
    setQuery('');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => Math.min(index + 1, flat.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && flat[activeIndex]) {
      event.preventDefault();
      choose(flat[activeIndex]);
    } else if (event.key === 'Escape') {
      setIsOpen(false);
      event.currentTarget.blur();
    }
  }

  function updateFilters(patch: Partial<SearchFilters>): void {
    setFilters((current) => ({ ...current, ...patch }));
  }

  const showPanel = isOpen && (query.trim() !== '' || filtersActive || showMoreFilters);
  const activeHit = showPanel ? flat[activeIndex] : undefined;
  const hiddenCount = results.total - flat.length;

  function renderGroup(kind: SearchKind, offset: number): React.JSX.Element | null {
    const hits = results[kind];
    if (hits.length === 0) {
      return null;
    }
    const headingId = `${RESULTS_ID}-${kind}-heading`;
    return (
      <div role="group" aria-labelledby={headingId} key={kind}>
        <div
          id={headingId}
          role="presentation"
          className="px-2.5 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {KIND_LABELS[kind]}
        </div>
        {hits.map((hit, index) => {
          const flatIndex = offset + index;
          const node = kind === 'node' ? nodes.find((candidate) => candidate.id === hit.id) : undefined;
          return (
            <div
              key={hit.id}
              id={optionId(hit)}
              role="option"
              aria-selected={flatIndex === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(flatIndex)}
              onClick={() => choose(hit)}
              className={cn(
                'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left',
                flatIndex === activeIndex && 'bg-accent',
              )}
            >
              {node && (
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: resolveNodeColor(node.category, node.color) }}
                  aria-hidden
                />
              )}
              {kind === 'edge' && <Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
              {kind === 'comment' && (
                <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{hit.title}</span>
                {hit.snippet && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {hit.field && hit.field !== 'Title' && hit.field !== 'Label' && (
                      <span className="font-medium">{hit.field}: </span>
                    )}
                    <Highlighted text={hit.snippet} term={firstTerm} />
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative w-full max-w-sm">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        id={SEARCH_INPUT_ID}
        type="search"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls={RESULTS_ID}
        aria-activedescendant={activeHit ? optionId(activeHit) : undefined}
        aria-label="Search cards, connections and comments"
        autoComplete="off"
        placeholder="Search cards, links, comments…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        className="h-9 w-full rounded-md border border-input bg-muted/40 pl-8 pr-8 text-sm placeholder:text-muted-foreground focus-visible:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {query === '' && !filtersActive && (
        <span className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 gap-0.5">
          <Kbd>/</Kbd>
        </span>
      )}
      {isOpen && (
        <div className="absolute left-0 top-full z-50 mt-1 w-[min(28rem,calc(100vw-1rem))] min-w-full overflow-hidden rounded-lg border bg-popover shadow-lg">
          <div className="space-y-1.5 border-b p-2" role="group" aria-label="Search filters">
            <div className="flex flex-wrap items-center gap-1">
              {(['node', 'edge', 'comment'] as SearchKind[]).map((kind) => (
                <FilterChip
                  key={kind}
                  label={KIND_LABELS[kind]}
                  pressed={filters.kinds.includes(kind)}
                  onToggle={() => updateFilters({ kinds: toggleFilterValue(filters.kinds, kind) })}
                />
              ))}
              <button
                type="button"
                aria-expanded={showMoreFilters}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setShowMoreFilters((value) => !value)}
                className={cn(
                  'ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-accent',
                  cardFilterCount > 0 && 'text-primary',
                )}
              >
                <SlidersHorizontal className="size-3" aria-hidden />
                Category, shape & tag{cardFilterCount > 0 ? ` (${cardFilterCount})` : ''}
              </button>
              {filtersActive && (
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setFilters(EMPTY_SEARCH_FILTERS)}
                  aria-label="Clear search filters"
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            {showMoreFilters && (
              <div className="max-h-40 space-y-1.5 overflow-y-auto">
                <div className="flex flex-wrap gap-1" role="group" aria-label="Category">
                  {filterOptions.categories.map((category) => (
                    <FilterChip
                      key={category}
                      label={CATEGORY_META[category]?.label ?? category}
                      swatch={CATEGORY_META[category]?.color}
                      pressed={filters.categories.includes(category)}
                      onToggle={() =>
                        updateFilters({ categories: toggleFilterValue(filters.categories, category) })
                      }
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Shape">
                  {filterOptions.shapes.map((shape) => (
                    <FilterChip
                      key={shape}
                      label={NODE_SHAPE_META[shape]?.label ?? shape}
                      pressed={filters.shapes.includes(shape)}
                      onToggle={() => updateFilters({ shapes: toggleFilterValue(filters.shapes, shape) })}
                    />
                  ))}
                </div>
                {filterOptions.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Tags">
                    {filterOptions.tags.map((tag) => (
                      <FilterChip
                        key={tag}
                        label={`#${tag}`}
                        pressed={filters.tags.includes(tag)}
                        onToggle={() => updateFilters({ tags: toggleFilterValue(filters.tags, tag) })}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          {!showPanel && (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              Type to search titles, descriptions, inputs/outputs, tags, connection text and comments.
            </p>
          )}
          {showPanel && flat.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">Nothing matches.</p>
          )}
          {showPanel && flat.length > 0 && (
            <div
              id={RESULTS_ID}
              role="listbox"
              aria-label="Search results"
              className="max-h-[60dvh] overflow-y-auto p-1"
            >
              {renderGroup('node', 0)}
              {renderGroup('edge', results.node.length)}
              {renderGroup('comment', results.node.length + results.edge.length)}
            </div>
          )}
          {showPanel && hiddenCount > 0 && (
            <p className="px-3 pb-1.5 text-[11px] text-muted-foreground">
              {hiddenCount} more — refine the search or add a filter.
            </p>
          )}
          <div className="sr-only" role="status" aria-live="polite">
            {showPanel ? `${results.total} result${results.total === 1 ? '' : 's'}` : ''}
          </div>
        </div>
      )}
    </div>
  );
}
