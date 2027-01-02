import { LayoutTemplate, Plus, Search, Sparkles, X } from 'lucide-react';
import { type DragEvent, useState } from 'react';

import { RoleAvatar } from '@/components/details/AppearancePicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addNode, addStencilNode, createBoardFromTemplate } from '@/lib/actions';
import { rankItems } from '@/lib/globalSearch';
import {
  ARCHITECTURE_TEMPLATES,
  type ArchitectureTemplate,
  STENCIL_GROUPS,
  type StencilGroup,
  type StencilItem,
  SYSTEM_DESIGN_STENCILS,
} from '@/lib/systemDesignLibrary';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/store/uiStore';

import { UserTemplatesSection } from './UserTemplatesSection';

export const STENCIL_DRAG_MIME = 'application/x-flowforge-stencil';

export function ComponentLibraryPanel(): React.JSX.Element | null {
  const open = useUiStore((state) => state.libraryOpen);
  const setOpen = useUiStore((state) => state.setLibraryOpen);
  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState<StencilGroup | 'all'>('all');
  const [activeTemplateCategory, setActiveTemplateCategory] = useState<string>('All');
  const [tab, setTab] = useState<'components' | 'templates'>('components');
  const [creatingTemplateId, setCreatingTemplateId] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const templateCategories = ['All', ...new Set(ARCHITECTURE_TEMPLATES.map((t) => t.category))];
  const trimmed = query.trim();
  // One search box for both tabs: every word must match (name, description, group), best first.
  const templatesInCategory =
    activeTemplateCategory === 'All'
      ? ARCHITECTURE_TEMPLATES
      : ARCHITECTURE_TEMPLATES.filter((t) => t.category === activeTemplateCategory);
  const filteredTemplates = trimmed
    ? rankItems(
        templatesInCategory,
        trimmed,
        (t) => ({ title: t.name, keywords: `${t.description} ${t.category}` }),
        templatesInCategory.length,
      )
    : templatesInCategory;

  const stencilsInGroup = SYSTEM_DESIGN_STENCILS.filter(
    (item) => activeGroup === 'all' || item.group === activeGroup,
  );
  const filtered = trimmed
    ? rankItems(
        stencilsInGroup,
        trimmed,
        (item) => ({ title: item.label, keywords: `${item.subtitle} ${item.group} ${item.shape}` }),
        stencilsInGroup.length,
      )
    : stencilsInGroup;
  const searchField = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
      <Input
        value={query}
        aria-label={tab === 'components' ? 'Search components' : 'Search templates'}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query) {
            event.stopPropagation();
            setQuery('');
          }
        }}
        placeholder={tab === 'components' ? 'Search Kafka, Redis, LB, Sticky…' : 'Search onboarding, incident, CRM…'}
        className="h-8 pl-8 text-xs"
      />
    </div>
  );

  async function handleCreateFromTemplate(template: ArchitectureTemplate): Promise<void> {
    if (creatingTemplateId) return;
    setCreatingTemplateId(template.id);
    try {
      await createBoardFromTemplate(template);
    } finally {
      setCreatingTemplateId(null);
    }
  }

  function handleDragStart(event: DragEvent<HTMLButtonElement>, stencil: StencilItem): void {
    event.dataTransfer.setData(STENCIL_DRAG_MIME, stencil.id);
    event.dataTransfer.effectAllowed = 'copy';
  }

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-background/40 backdrop-blur-[1px] md:hidden"
        aria-hidden
        onClick={() => setOpen(false)}
      />
      <aside
        aria-label="System Design Component Library"
        className="absolute inset-y-0 left-10 z-40 flex w-[min(18rem,calc(100vw-3rem))] shrink-0 flex-col border-r bg-background shadow-xl sm:left-12 md:static md:z-auto md:w-72 md:shadow-none"
      >
      <div className="flex items-center justify-between border-b px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <Sparkles className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">Library &amp; Stencils</h2>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setOpen(false)}
          aria-label="Close library"
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="border-b px-2.5 py-2">
        <Button
          size="sm"
          className="w-full gap-1.5 text-xs"
          onClick={() => addNode()}
        >
          <Plus className="size-3.5" /> Add Role / Node
        </Button>
      </div>

      <div className="flex border-b p-1.5">
        <button
          type="button"
          onClick={() => setTab('components')}
          className={cn(
            'flex-1 rounded-md py-1 text-xs font-semibold transition-colors',
            tab === 'components'
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-muted',
          )}
        >
          Components ({SYSTEM_DESIGN_STENCILS.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('templates')}
          className={cn(
            'flex-1 rounded-md py-1 text-xs font-semibold transition-colors',
            tab === 'templates'
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-muted',
          )}
        >
          Templates ({ARCHITECTURE_TEMPLATES.length})
        </button>
      </div>

      {tab === 'components' ? (
        <>
          <div className="space-y-2 border-b p-2.5">
            {searchField}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setActiveGroup('all')}
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors',
                  activeGroup === 'all'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                All
              </button>
              {STENCIL_GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveGroup(g.id)}
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors',
                    activeGroup === g.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5">
            <p className="mb-2 text-[11px] text-muted-foreground">
              Click or drag onto canvas to add.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  draggable
                  onDragStart={(e) => handleDragStart(e, item)}
                  onClick={() => addStencilNode(item)}
                  title={`${item.label} — ${item.subtitle}`}
                  className="group flex flex-col items-start gap-1.5 rounded-lg border bg-card p-2 text-left transition-all hover:border-primary/60 hover:shadow-sm active:scale-[0.98]"
                >
                  <div className="flex w-full items-center justify-between">
                    <span
                      className="flex size-7 items-center justify-center rounded-md"
                      style={{ backgroundColor: `${item.color}1a`, color: item.color }}
                    >
                      <RoleAvatar icon={item.icon} color={item.color} className="size-4" />
                    </span>
                    <span className="rounded bg-muted px-1 py-0.5 text-[9px] font-medium uppercase text-muted-foreground">
                      {item.shape}
                    </span>
                  </div>
                  <div className="w-full">
                    <div className="truncate text-xs font-semibold text-foreground">
                      {item.label}
                    </div>
                    <div className="line-clamp-1 text-[10px] text-muted-foreground">
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              ))}
            </div>
            {filtered.length === 0 && (
              <div className="space-y-2 py-8 text-center text-xs text-muted-foreground">
                <p>No matching components{activeGroup === 'all' ? '' : ' in this group'}.</p>
                {activeGroup !== 'all' && (
                  <button type="button" className="text-primary underline" onClick={() => setActiveGroup('all')}>
                    Search all groups
                  </button>
                )}
                {filteredTemplates.length > 0 && (
                  <button type="button" className="block w-full text-primary underline" onClick={() => setTab('templates')}>
                    {filteredTemplates.length} matching template{filteredTemplates.length === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="border-b px-2.5 pt-2.5">{searchField}</div>
          <div className="flex flex-wrap gap-1 border-b p-2">
            {templateCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveTemplateCategory(cat)}
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors',
                  activeTemplateCategory === cat
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
            <UserTemplatesSection />
            <p className="text-[11px] text-muted-foreground">
              Start a new sheet from Business process, Product, Org, Workflow, ER Schema,
              Brainstorm or System Design templates.
            </p>
            {filteredTemplates.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">No matching templates.</p>
            )}
            {filteredTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={creatingTemplateId !== null}
                aria-busy={creatingTemplateId === tpl.id}
                onClick={() => void handleCreateFromTemplate(tpl)}
                className="flex w-full flex-col gap-1 rounded-lg border bg-card p-3 text-left transition-all hover:border-primary/60 hover:shadow-sm disabled:cursor-wait disabled:opacity-60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <LayoutTemplate className="size-3.5 text-primary" />
                    {tpl.name}
                  </span>
                  <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    {tpl.category}
                  </span>
                </div>
                <p className="text-[11px] leading-snug text-muted-foreground">{tpl.description}</p>
              </button>
            ))}
          </div>
        </div>
      )}
      </aside>
    </>
  );
}
