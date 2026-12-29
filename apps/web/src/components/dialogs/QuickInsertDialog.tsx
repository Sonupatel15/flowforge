import { NODE_SHAPE_META, type Position } from '@flowforge/shared';
import { FilePlus2, Search } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { RoleAvatar } from '@/components/details/AppearancePicker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { addStencilNode } from '@/lib/actions';
import {
  buildQuickInsertItems,
  type QuickInsertItem,
  rankQuickInsertItems,
  readRecentInsertIds,
  rememberInsertId,
} from '@/lib/quickInsert';
import type { StencilItem } from '@/lib/systemDesignLibrary';
import { createSheetFromUserTemplate } from '@/lib/templateActions';
import { useUserTemplates } from '@/lib/userTemplates';
import { cn } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';

const MAX_VISIBLE = 40;

interface QuickInsertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  readOnly: boolean;
}

/** Slash / Ctrl+/ menu: search shapes, components and templates and insert one at the pointer. */
export function QuickInsertDialog({
  open,
  onOpenChange,
  readOnly,
}: QuickInsertDialogProps): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-0 overflow-hidden p-0">
        <DialogHeader className="sr-only">
          <DialogTitle>Quick insert</DialogTitle>
          <DialogDescription>
            Search shapes, components and templates. Use the arrow keys to move, Enter to insert and
            Escape to close.
          </DialogDescription>
        </DialogHeader>
        <QuickInsertBody readOnly={readOnly} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Where a stencil goes: centred on the pointer when it is over the canvas, else the view centre. */
function insertPosition(stencil: StencilItem): Position {
  const view = getViewCommands();
  const pointer = view.getPointerPosition?.() ?? null;
  if (!pointer) return view.getNewNodePosition();
  const meta = NODE_SHAPE_META[stencil.shape];
  const width = stencil.width ?? meta.defaultWidth;
  const height = stencil.height ?? meta.defaultHeight;
  return { x: Math.round(pointer.x - width / 2), y: Math.round(pointer.y - height / 2) };
}

/** Mounted only while open, so the query and highlight start fresh every time. */
function QuickInsertBody({
  readOnly,
  onClose,
}: {
  readOnly: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const boardLocked = useGraphStore((state) => state.boardLocked);
  const editLocked = readOnly || boardLocked;
  const templates = useUserTemplates();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentIds] = useState(() => readRecentInsertIds(window.localStorage));
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => buildQuickInsertItems(templates), [templates]);
  const visible = useMemo(
    () => rankQuickInsertItems(items, query, recentIds).slice(0, MAX_VISIBLE),
    [items, query, recentIds],
  );
  const safeActiveIndex = Math.min(activeIndex, Math.max(visible.length - 1, 0));

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${safeActiveIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [safeActiveIndex]);

  function insert(item: QuickInsertItem): void {
    onClose();
    rememberInsertId(window.localStorage, item.id);
    if (item.kind === 'stencil') {
      addStencilNode(item.stencil, insertPosition(item.stencil));
      return;
    }
    const template = templates.find((candidate) => candidate.id === item.templateId);
    if (!template) {
      toast.error('That template is no longer available.');
      return;
    }
    void createSheetFromUserTemplate(template);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (visible.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((safeActiveIndex + 1) % visible.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((safeActiveIndex - 1 + visible.length) % visible.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(visible.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      insert(visible[safeActiveIndex]);
    }
  }

  if (editLocked) {
    return (
      <p className="px-4 py-8 text-center text-sm text-muted-foreground">
        This sheet is read-only, so nothing can be inserted.
      </p>
    );
  }

  return (
    <>
      <div className="flex items-center border-b px-3 py-2">
        <Search className="mr-2 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <Input
          autoFocus
          value={query}
          role="combobox"
          aria-expanded
          aria-controls="quick-insert-list"
          aria-activedescendant={
            visible[safeActiveIndex] ? `quick-insert-${visible[safeActiveIndex].id}` : undefined
          }
          aria-label="Search items to insert"
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Insert a shape, component or template…"
          className="border-0 shadow-none focus-visible:ring-0"
        />
      </div>
      <div
        ref={listRef}
        id="quick-insert-list"
        role="listbox"
        aria-label="Items to insert"
        className="max-h-80 overflow-y-auto p-1.5"
      >
        {visible.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">Nothing matches.</p>
        ) : (
          visible.map((item, index) => (
            <button
              key={item.id}
              id={`quick-insert-${item.id}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === safeActiveIndex}
              data-index={index}
              onClick={() => insert(item)}
              onMouseMove={() => {
                if (index !== safeActiveIndex) setActiveIndex(index);
              }}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm',
                index === safeActiveIndex && 'bg-accent',
              )}
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded bg-muted/60">
                {item.kind === 'stencil' ? (
                  <RoleAvatar
                    icon={item.stencil.icon}
                    color={item.stencil.color}
                    className="size-4"
                  />
                ) : (
                  <FilePlus2 className="size-4 text-muted-foreground" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.label}</span>
                {item.hint && (
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {item.hint}
                  </span>
                )}
              </span>
              {!query.trim() && recentIds.includes(item.id) && (
                <span className="text-[10px] text-muted-foreground">Recent</span>
              )}
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                {item.group}
              </span>
            </button>
          ))
        )}
      </div>
    </>
  );
}
