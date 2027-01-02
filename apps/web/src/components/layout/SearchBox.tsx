import {
  type BoardSummary,
  CATEGORY_META,
  NODE_SHAPE_META,
  type NodeCategory,
  type NodeShape,
  resolveNodeColor,
} from '@flowforge/shared';
import {
  FileStack,
  LayoutTemplate,
  Link2,
  ListOrdered,
  MessageSquare,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';

import { RoleAvatar } from '@/components/details/AppearancePicker';
import { buildCommandActions } from '@/components/dialogs/commandActions';
import { Kbd } from '@/components/ui/kbd';
import { addStencilNode, createBoardFromTemplate, revealEdge, revealNode } from '@/lib/actions';
import { api } from '@/lib/api';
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
import { rankItems } from '@/lib/globalSearch';
import { navigateToBoard } from '@/lib/router';
import { ARCHITECTURE_TEMPLATES, SYSTEM_DESIGN_STENCILS } from '@/lib/systemDesignLibrary';
import { cn, modKeyLabel } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

export const SEARCH_INPUT_ID = 'flowforge-search';
const RESULTS_ID = 'flowforge-search-results';

const KIND_LABELS: Record<SearchKind, string> = {
  node: 'Cards',
  edge: 'Connections',
  comment: 'Comments',
};

/** Results beyond the current sheet's content. */
type ExtraKind = 'feature' | 'library' | 'sheet';

const EXTRA_KIND_LABELS: Record<ExtraKind, string> = {
  feature: 'Features',
  library: 'Library',
  sheet: 'Sheets',
};

const EXTRA_GROUP_LABELS = {
  story: 'Story steps',
  feature: 'Features & commands',
  stencil: 'Add from the library',
  template: 'New sheet from a template',
  sheet: 'Open another sheet',
} as const;

const MAX_STORY_STEPS = 5;
const MAX_FEATURES = 6;
const MAX_STENCILS = 5;
const MAX_TEMPLATES = 3;
const MAX_SHEETS = 5;

/** A non-sheet result: a command to run, a stencil to add, a template or another sheet. */
interface ExtraOption {
  id: string;
  group: keyof typeof EXTRA_GROUP_LABELS;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

type SearchOption = { type: 'hit'; hit: SearchHit } | { type: 'extra'; option: ExtraOption };

function optionId(option: SearchOption): string {
  return option.type === 'hit'
    ? `${RESULTS_ID}-${option.hit.kind}-${option.hit.id}`
    : `${RESULTS_ID}-${option.option.id}`;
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

/**
 * One search for everything: this sheet's cards, connections and comments first, then matching
 * features (commands), library components and templates, and other sheets.
 */
export function SearchBox({ readOnly = false }: { readOnly?: boolean }): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const boardLocked = useGraphStore((state) => state.boardLocked);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const comments = useGraphStore((state) => state.comments);
  const stories = useGraphStore((state) => state.stories);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<SearchFilters>(EMPTY_SEARCH_FILTERS);
  const [extraKinds, setExtraKinds] = useState<ExtraKind[]>([]);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const editLocked = readOnly || boardLocked;

  // Sheet names for "Open another sheet", refreshed each time the search opens.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    api
      .listBoards()
      .then((list) => {
        if (!cancelled) setBoards(list);
      })
      .catch((error: unknown) => {
        console.warn('Search could not load the sheet list', error);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Sheet content is hidden when only feature / library / sheet chips are on, and vice versa.
  const showSheetHits = extraKinds.length === 0 || filters.kinds.length > 0;
  const showExtra = (kind: ExtraKind): boolean =>
    extraKinds.length === 0 ? filters.kinds.length === 0 : extraKinds.includes(kind);

  const results = useMemo(
    () => searchBoard(query, { nodes, edges, comments }, filters),
    [query, nodes, edges, comments, filters],
  );
  const hits = useMemo(
    () => (showSheetHits ? [...results.node, ...results.edge, ...results.comment] : []),
    [results, showSheetHits],
  );

  const extraOptions = useMemo<ExtraOption[]>(() => {
    if (query.trim() === '') return [];
    const options: ExtraOption[] = [];
    // Story steps are sheet content: shown with the sheet's results unless a kind filter is on.
    if (showSheetHits && filters.kinds.length === 0) {
      const steps = stories.flatMap((story) =>
        story.steps.map((step, index) => ({ story, step, index })),
      );
      const rankedSteps = rankItems(
        steps,
        query,
        (entry) => ({
          title: entry.step.title,
          keywords: `${entry.step.caption} ${entry.step.notes ?? ''} ${entry.story.name}`,
        }),
        MAX_STORY_STEPS,
      );
      for (const { story, step, index } of rankedSteps) {
        options.push({
          id: `story-${story.id}-${step.id}`,
          group: 'story',
          label: step.title || step.caption || 'Untitled step',
          hint: `${story.name} · step ${index + 1}`,
          icon: <ListOrdered className="size-4 text-primary" />,
          run: () => {
            const exists =
              step.targetType === 'node'
                ? nodes.some((node) => node.id === step.targetId)
                : edges.some((edge) => edge.id === step.targetId);
            if (!exists) {
              useUiStore.getState().setStoryEditorOpen(true);
            } else if (step.targetType === 'node') {
              revealNode(step.targetId);
            } else {
              revealEdge(step.targetId);
            }
          },
        });
      }
    }
    if (showExtra('feature')) {
      const actions = buildCommandActions({
        readOnly,
        boardLocked,
        boardNames: boards.map((board) => board.name),
      });
      for (const action of rankItems(actions, query, (item) => ({ title: item.label, keywords: item.hint }), MAX_FEATURES)) {
        options.push({ ...action, id: `feature-${action.id}`, group: 'feature', icon: action.icon ?? null });
      }
    }
    if (showExtra('library')) {
      if (!editLocked) {
        const stencils = rankItems(
          SYSTEM_DESIGN_STENCILS,
          query,
          (item) => ({ title: item.label, keywords: `${item.subtitle} ${item.group}` }),
          MAX_STENCILS,
        );
        for (const stencil of stencils) {
          options.push({
            id: `stencil-${stencil.id}`,
            group: 'stencil',
            label: `Add ${stencil.label}`,
            hint: stencil.subtitle,
            icon: <RoleAvatar icon={stencil.icon} color={stencil.color} className="size-4" />,
            run: () => addStencilNode(stencil),
          });
        }
      }
      const templates = rankItems(
        ARCHITECTURE_TEMPLATES,
        query,
        (item) => ({ title: item.name, keywords: `${item.description} ${item.category}` }),
        MAX_TEMPLATES,
      );
      for (const template of templates) {
        options.push({
          id: `template-${template.id}`,
          group: 'template',
          label: template.name,
          hint: template.category,
          icon: <LayoutTemplate className="size-4 text-primary" />,
          run: () => void createBoardFromTemplate(template),
        });
      }
    }
    if (showExtra('sheet')) {
      const others = boards.filter((board) => board.id !== boardId);
      for (const board of rankItems(others, query, (item) => ({ title: item.name }), MAX_SHEETS)) {
        options.push({
          id: `sheet-${board.id}`,
          group: 'sheet',
          label: board.name,
          icon: <FileStack className="size-4 text-muted-foreground" />,
          run: () => navigateToBoard(board.id, { readOnly }),
        });
      }
    }
    return options;
    // showExtra only reads extraKinds and filters.kinds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, readOnly, boardLocked, editLocked, boards, boardId, extraKinds, filters.kinds, stories, nodes, edges, showSheetHits]);

  const flat = useMemo<SearchOption[]>(
    () => [
      ...hits.map((hit) => ({ type: 'hit' as const, hit })),
      ...extraOptions.map((option) => ({ type: 'extra' as const, option })),
    ],
    [hits, extraOptions],
  );
  const firstTerm = searchTerms(query)[0] ?? '';

  const filterOptions = useMemo(() => {
    const categories = [...new Set(nodes.map((node) => node.category))] as NodeCategory[];
    const shapes = [...new Set(nodes.map((node) => node.shape ?? 'card'))] as NodeShape[];
    return { categories, shapes, tags: collectTags(nodes) };
  }, [nodes]);

  const cardFilterCount = filters.categories.length + filters.shapes.length + filters.tags.length;
  const filtersActive = cardFilterCount > 0 || filters.kinds.length > 0 || extraKinds.length > 0;

  useEffect(() => setActiveIndex(0), [query, filters, extraKinds]);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent): void {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  function choose(option: SearchOption): void {
    if (option.type === 'extra') {
      option.option.run();
    } else if (option.hit.kind === 'node') {
      revealNode(option.hit.id);
    } else if (option.hit.kind === 'edge') {
      revealEdge(option.hit.id);
    } else {
      revealComment(option.hit);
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
  const hiddenCount = showSheetHits ? results.total - hits.length : 0;

  function renderGroup(kind: SearchKind, offset: number): React.JSX.Element | null {
    const groupHits = showSheetHits ? results[kind] : [];
    if (groupHits.length === 0) {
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
        {groupHits.map((hit, index) => {
          const flatIndex = offset + index;
          const node = kind === 'node' ? nodes.find((candidate) => candidate.id === hit.id) : undefined;
          return (
            <div
              key={hit.id}
              id={optionId({ type: 'hit', hit })}
              role="option"
              aria-selected={flatIndex === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(flatIndex)}
              onClick={() => choose({ type: 'hit', hit })}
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

  function renderExtraGroups(offset: number): React.JSX.Element[] {
    const groups: React.JSX.Element[] = [];
    let index = offset;
    for (const group of Object.keys(EXTRA_GROUP_LABELS) as Array<keyof typeof EXTRA_GROUP_LABELS>) {
      const options = extraOptions.filter((option) => option.group === group);
      if (options.length === 0) continue;
      const headingId = `${RESULTS_ID}-${group}-heading`;
      groups.push(
        <div role="group" aria-labelledby={headingId} key={group}>
          <div
            id={headingId}
            role="presentation"
            className="px-2.5 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {EXTRA_GROUP_LABELS[group]}
          </div>
          {options.map((option) => {
            const flatIndex = index++;
            return (
              <div
                key={option.id}
                id={optionId({ type: 'extra', option })}
                role="option"
                aria-selected={flatIndex === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(flatIndex)}
                onClick={() => choose({ type: 'extra', option })}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left',
                  flatIndex === activeIndex && 'bg-accent',
                )}
              >
                <span className="flex size-5 shrink-0 items-center justify-center" aria-hidden>
                  {option.icon}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{option.label}</span>
                {option.hint && (
                  <span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground">{option.hint}</span>
                )}
              </div>
            );
          })}
        </div>,
      );
    }
    return groups;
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
        aria-label="Search this sheet, features, library and sheets"
        autoComplete="off"
        placeholder="Search sheet, features, library…"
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
              {(['feature', 'library', 'sheet'] as ExtraKind[]).map((kind) => (
                <FilterChip
                  key={kind}
                  label={EXTRA_KIND_LABELS[kind]}
                  pressed={extraKinds.includes(kind)}
                  onToggle={() => setExtraKinds((current) => toggleFilterValue(current, kind))}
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
                  onClick={() => {
                    setFilters(EMPTY_SEARCH_FILTERS);
                    setExtraKinds([]);
                  }}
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
              Type to search this sheet (titles, descriptions, inputs/outputs, tags, connections,
              comments), plus features, library components, templates and your other sheets.
            </p>
          )}
          {showPanel && flat.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              Nothing matches. Try fewer words, or press {modKeyLabel}+K for every command.
            </p>
          )}
          {showPanel && flat.length > 0 && (
            <div
              id={RESULTS_ID}
              role="listbox"
              aria-label="Search results"
              className="max-h-[60dvh] overflow-y-auto p-1"
            >
              {renderGroup('node', 0)}
              {renderGroup('edge', showSheetHits ? results.node.length : 0)}
              {renderGroup('comment', showSheetHits ? results.node.length + results.edge.length : 0)}
              {renderExtraGroups(hits.length)}
            </div>
          )}
          {showPanel && hiddenCount > 0 && (
            <p className="px-3 pb-1.5 text-[11px] text-muted-foreground">
              {hiddenCount} more — refine the search or add a filter.
            </p>
          )}
          <div className="sr-only" role="status" aria-live="polite">
            {showPanel ? `${flat.length} result${flat.length === 1 ? '' : 's'}` : ''}
          </div>
        </div>
      )}
    </div>
  );
}
