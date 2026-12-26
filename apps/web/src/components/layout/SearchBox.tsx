import { resolveNodeColor } from '@flowforge/shared';
import { Search } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';

import { Kbd } from '@/components/ui/kbd';
import { revealNode } from '@/lib/actions';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';

const MAX_RESULTS = 8;
export const SEARCH_INPUT_ID = 'flowforge-search';
const RESULTS_ID = 'flowforge-search-results';

export function SearchBox(): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return [];
    }
    return nodes
      .filter((node) =>
        [node.title, node.oneLiner, ...node.tags].some((text) =>
          text.toLowerCase().includes(needle),
        ),
      )
      .slice(0, MAX_RESULTS);
  }, [nodes, query]);

  useEffect(() => setActiveIndex(0), [query]);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent): void {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  function choose(nodeId: string): void {
    revealNode(nodeId);
    setIsOpen(false);
    setQuery('');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      choose(results[activeIndex].id);
    } else if (event.key === 'Escape') {
      setIsOpen(false);
      event.currentTarget.blur();
    }
  }

  const showResults = isOpen && query.trim() !== '';
  const activeResult = showResults ? results[activeIndex] : undefined;

  return (
    <div ref={containerRef} className="relative w-full max-w-sm">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        id={SEARCH_INPUT_ID}
        type="search"
        role="combobox"
        aria-expanded={showResults}
        aria-controls={RESULTS_ID}
        aria-activedescendant={activeResult ? `${RESULTS_ID}-${activeResult.id}` : undefined}
        aria-label="Search roles"
        autoComplete="off"
        placeholder="Search roles…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        className="h-9 w-full rounded-md border border-input bg-muted/40 pl-8 pr-8 text-sm placeholder:text-muted-foreground focus-visible:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {query === '' && (
        <span className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 gap-0.5">
          <Kbd>/</Kbd>
        </span>
      )}
      {showResults && (
        <ul
          id={RESULTS_ID}
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-lg border bg-popover p-1 shadow-lg"
        >
          {results.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">No roles match.</li>
          )}
          {results.map((node, index) => (
            <li
              key={node.id}
              id={`${RESULTS_ID}-${node.id}`}
              role="option"
              aria-selected={index === activeIndex}
            >
              <button
                type="button"
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(node.id)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left',
                  index === activeIndex && 'bg-accent',
                )}
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: resolveNodeColor(node.category, node.color) }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {node.title || 'Untitled'}
                  </span>
                  {node.oneLiner && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {node.oneLiner}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
