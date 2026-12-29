import {
  CATEGORY_META,
  NODE_CATEGORIES,
  type NodeCategory,
  type Perspective,
  PERSPECTIVE_MODES,
} from '@flowforge/shared';
import { Eye, EyeOff, Pencil, Plus, Trash2, X } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { savePerspectives } from '@/lib/actions/model';
import { isEmptyPerspective, sheetTags } from '@/lib/model/perspectives';
import { cn, createId } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useModelViewStore, usePerspectiveVisibility } from '@/store/modelViewStore';

type PerspectiveMode = (typeof PERSPECTIVE_MODES)[number];

const MODE_LABELS: Record<PerspectiveMode, string> = {
  highlight: 'Highlight (dim the rest)',
  filter: 'Filter (hide the rest)',
};

type Draft = Omit<Perspective, 'id'> & { id: string | null };

function emptyDraft(): Draft {
  return { id: null, name: '', tags: [], categories: [], mode: 'highlight' };
}

function summarize(perspective: Perspective): string {
  const parts = [
    ...perspective.tags.map((tag) => `#${tag}`),
    ...(perspective.categories ?? []).map((category) => CATEGORY_META[category]?.label ?? category),
  ];
  return parts.length > 0 ? parts.join(', ') : 'Everything';
}

/** Saved views of the sheet: items with chosen tags or categories stand out. */
export function PerspectivesTab({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const perspectives = useGraphStore((state) => state.perspectives);
  const activeId = useModelViewStore((state) => state.activePerspectiveId);
  const setActive = useModelViewStore((state) => state.setActivePerspective);
  const visibility = usePerspectiveVisibility();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function persist(next: Perspective[], message: string): Promise<boolean> {
    setSaving(true);
    const saved = await savePerspectives(next);
    setSaving(false);
    if (saved) toast.success(message);
    return saved;
  }

  async function handleSave(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!draft || readOnly) return;
    const name = draft.name.trim();
    if (!name) {
      toast.error('A perspective needs a name');
      return;
    }
    const { id, ...fields } = draft;
    const record: Perspective = { ...fields, name, id: id ?? createId() };
    const next = id
      ? perspectives.map((perspective) => (perspective.id === id ? record : perspective))
      : [...perspectives, record];
    if (await persist(next, `Saved perspective “${name}”`)) {
      setDraft(null);
      setActive(record.id);
    }
  }

  async function handleDelete(perspective: Perspective): Promise<void> {
    setConfirmDeleteId(null);
    const saved = await persist(
      perspectives.filter((candidate) => candidate.id !== perspective.id),
      `Deleted perspective “${perspective.name}”`,
    );
    if (saved && activeId === perspective.id) setActive(null);
  }

  if (draft) {
    return (
      <PerspectiveForm
        draft={draft}
        saving={saving}
        onChange={setDraft}
        onSubmit={(event) => void handleSave(event)}
        onClose={() => setDraft(null)}
      />
    );
  }

  const active = perspectives.find((perspective) => perspective.id === activeId);

  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && (
          <Button size="sm" onClick={() => setDraft(emptyDraft())}>
            <Plus /> New perspective
          </Button>
        )}
        {active && (
          <Button size="sm" variant="outline" onClick={() => setActive(null)}>
            <EyeOff /> Show everything
          </Button>
        )}
      </div>
      {active && visibility && (
        <p className="text-[11px] text-muted-foreground" role="status">
          Showing “{active.name}”: {visibility.matchCount} matching item
          {visibility.matchCount === 1 ? '' : 's'}.
        </p>
      )}

      {perspectives.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
          No perspectives yet. Save views such as “Security” or “Payments domain” by tag or
          category.
        </p>
      ) : (
        <ul className="space-y-2">
          {perspectives.map((perspective) => {
            const isActive = perspective.id === activeId;
            return (
              <li
                key={perspective.id}
                className={cn(
                  'space-y-1.5 rounded-lg border bg-muted/20 p-2.5',
                  isActive && 'border-primary/50 bg-primary/5',
                )}
              >
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    aria-pressed={isActive}
                    className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setActive(isActive ? null : perspective.id)}
                  >
                    <span className="block truncate text-sm font-medium">{perspective.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {summarize(perspective)}
                    </span>
                  </button>
                  <Badge variant="secondary" className="shrink-0">
                    {perspective.mode === 'filter' ? 'Filter' : 'Highlight'}
                  </Badge>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant={isActive ? 'secondary' : 'ghost'}
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => setActive(isActive ? null : perspective.id)}
                  >
                    {isActive ? <EyeOff /> : <Eye />}
                    {isActive ? 'Turn off' : 'Show'}
                  </Button>
                  {!readOnly && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${perspective.name}`}
                      title="Edit"
                      onClick={() =>
                        setDraft({ ...perspective, categories: perspective.categories ?? [] })
                      }
                    >
                      <Pencil />
                    </Button>
                  )}
                  {!readOnly && confirmDeleteId !== perspective.id && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${perspective.name}`}
                      title="Delete"
                      onClick={() => setConfirmDeleteId(perspective.id)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                  {!readOnly && confirmDeleteId === perspective.id && (
                    <>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-7 px-2"
                        disabled={saving}
                        onClick={() => void handleDelete(perspective)}
                      >
                        Delete
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function PerspectiveForm({
  draft,
  saving,
  onChange,
  onSubmit,
  onClose,
}: {
  draft: Draft;
  saving: boolean;
  onChange: (draft: Draft) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const [tagInput, setTagInput] = useState('');
  const suggestions = useMemo(() => sheetTags(nodes), [nodes]);
  const chosenTags = new Set(draft.tags.map((tag) => tag.toLowerCase()));
  const categories = draft.categories ?? [];
  const extraTags = draft.tags.filter(
    (tag) => !suggestions.some((suggestion) => suggestion.toLowerCase() === tag.toLowerCase()),
  );

  function toggleTag(tag: string): void {
    const exists = chosenTags.has(tag.toLowerCase());
    onChange({
      ...draft,
      tags: exists
        ? draft.tags.filter((item) => item.toLowerCase() !== tag.toLowerCase())
        : [...draft.tags, tag],
    });
  }

  function toggleCategory(category: NodeCategory): void {
    onChange({
      ...draft,
      categories: categories.includes(category)
        ? categories.filter((item) => item !== category)
        : [...categories, category],
    });
  }

  function addTypedTag(): void {
    const tag = tagInput.trim();
    if (!tag) return;
    if (!chosenTags.has(tag.toLowerCase())) onChange({ ...draft, tags: [...draft.tags, tag] });
    setTagInput('');
  }

  const chipClass = (on: boolean): string =>
    cn(
      'rounded-full border px-2 py-0.5 text-[11px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      on && 'border-primary/50 bg-primary/10 text-primary',
    );

  return (
    <form className="space-y-3 p-3" onSubmit={onSubmit}>
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold">
          {draft.id ? 'Edit perspective' : 'New perspective'}
        </h3>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="perspective-name">Name</Label>
        <Input
          id="perspective-name"
          value={draft.name}
          maxLength={200}
          autoFocus
          onChange={(event) => onChange({ ...draft, name: event.target.value })}
          placeholder="e.g. Security boundary"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="perspective-mode">Others</Label>
        <NativeSelect
          id="perspective-mode"
          value={draft.mode ?? 'highlight'}
          onChange={(event) => onChange({ ...draft, mode: event.target.value as PerspectiveMode })}
        >
          {PERSPECTIVE_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {MODE_LABELS[mode]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Tags</legend>
        <div className="flex flex-wrap gap-1">
          {[...suggestions, ...extraTags].map((tag) => (
            <button
              key={tag}
              type="button"
              aria-pressed={chosenTags.has(tag.toLowerCase())}
              className={chipClass(chosenTags.has(tag.toLowerCase()))}
              onClick={() => toggleTag(tag)}
            >
              #{tag}
            </button>
          ))}
          {suggestions.length === 0 && extraTags.length === 0 && (
            <span className="text-[11px] text-muted-foreground">No tags on this sheet yet.</span>
          )}
        </div>
        <div className="flex gap-1.5">
          <Input
            value={tagInput}
            onChange={(event) => setTagInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addTypedTag();
              }
            }}
            placeholder="Add a tag"
            aria-label="Add a tag"
            className="h-8 text-xs"
          />
          <Button type="button" size="sm" variant="outline" onClick={addTypedTag}>
            Add
          </Button>
        </div>
      </fieldset>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Categories</legend>
        <div className="flex flex-wrap gap-1">
          {NODE_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={categories.includes(category)}
              className={chipClass(categories.includes(category))}
              onClick={() => toggleCategory(category)}
            >
              {CATEGORY_META[category]?.label ?? category}
            </button>
          ))}
        </div>
      </fieldset>
      {isEmptyPerspective(draft) && (
        <p className="text-[11px] text-muted-foreground">
          Pick at least one tag or category; an empty perspective shows everything.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}
