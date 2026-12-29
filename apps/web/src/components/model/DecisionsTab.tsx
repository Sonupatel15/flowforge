import type { DecisionRecord } from '@flowforge/shared';
import { DECISION_STATUSES } from '@flowforge/shared';
import { Download, FileText, Link2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { revealEdge, revealNode } from '@/lib/actions';
import {
  exportAllDecisionsMarkdown,
  exportDecisionMarkdown,
  saveDecisions,
} from '@/lib/actions/decisions';
import {
  DECISION_STATUS_LABELS,
  decisionsForElements,
  type DecisionStatus,
  elementLabel,
  formatDecisionNumber,
  isoDateOf,
  linkElements,
  nextDecisionNumber,
  sortDecisions,
} from '@/lib/model/decisions';
import { cn, createId } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';

const STATUS_CLASSES: Record<DecisionStatus, string> = {
  proposed: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  accepted: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  superseded: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  deprecated: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  rejected: 'bg-red-500/15 text-red-700 dark:text-red-300',
};

type Draft = Omit<DecisionRecord, 'id' | 'number'> & { id: string | null };

function emptyDraft(): Draft {
  return {
    id: null,
    title: '',
    status: 'proposed',
    date: isoDateOf(new Date()),
    context: '',
    decision: '',
    consequences: '',
    elementIds: [],
  };
}

/** Architecture decision records of the sheet, linked to the nodes and connections they are about. */
export function DecisionsTab({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const decisions = useGraphStore((state) => state.decisions);
  const selection = useGraphStore((state) => state.selection);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [onlySelection, setOnlySelection] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedIds = useMemo(
    () => [...selection.nodeIds, ...selection.edgeIds],
    [selection.nodeIds, selection.edgeIds],
  );
  const visible = useMemo(
    () => (onlySelection ? decisionsForElements(decisions, selectedIds) : sortDecisions(decisions)),
    [decisions, onlySelection, selectedIds],
  );

  async function persist(next: DecisionRecord[], successMessage: string): Promise<boolean> {
    setSaving(true);
    const saved = await saveDecisions(next);
    setSaving(false);
    if (saved) toast.success(successMessage);
    return saved;
  }

  async function handleSave(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!draft || readOnly) return;
    const title = draft.title.trim();
    if (!title) {
      toast.error('A decision needs a title');
      return;
    }
    const { id, ...fields } = draft;
    let next: DecisionRecord[];
    let record: DecisionRecord;
    if (id) {
      const existing = decisions.find((decision) => decision.id === id);
      if (!existing) {
        toast.error('This decision no longer exists');
        setDraft(null);
        return;
      }
      record = { ...existing, ...fields, title };
      next = decisions.map((decision) => (decision.id === id ? record : decision));
    } else {
      record = { ...fields, title, id: createId(), number: nextDecisionNumber(decisions) };
      next = [...decisions, record];
    }
    if (await persist(next, `Saved ${formatDecisionNumber(record.number)}`)) setDraft(null);
  }

  async function handleDelete(decision: DecisionRecord): Promise<void> {
    setConfirmDeleteId(null);
    await persist(
      decisions.filter((candidate) => candidate.id !== decision.id),
      `Deleted ${formatDecisionNumber(decision.number)}`,
    );
  }

  if (draft) {
    return (
      <DecisionForm
        draft={draft}
        readOnly={readOnly}
        saving={saving}
        selectedIds={selectedIds}
        onChange={setDraft}
        onSubmit={(event) => void handleSave(event)}
        onClose={() => setDraft(null)}
      />
    );
  }

  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && (
          <Button size="sm" onClick={() => setDraft(emptyDraft())}>
            <Plus /> New decision
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={decisions.length === 0}
          onClick={exportAllDecisionsMarkdown}
        >
          <Download /> Export all
        </Button>
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
        <Switch checked={onlySelection} onCheckedChange={setOnlySelection} />
        Only decisions about the selection
      </label>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
          {onlySelection
            ? 'No decisions are linked to the selected items.'
            : 'No decisions yet. Record why the architecture looks the way it does.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((decision) => (
            <li key={decision.id} className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5">
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => setDraft({ ...decision })}
                >
                  <span className="block text-[10px] font-semibold text-muted-foreground">
                    {formatDecisionNumber(decision.number)}
                    {decision.date ? ` · ${decision.date}` : ''}
                  </span>
                  <span className="block truncate text-sm font-medium">{decision.title}</span>
                </button>
                <Badge className={cn('shrink-0', STATUS_CLASSES[decision.status])}>
                  {DECISION_STATUS_LABELS[decision.status]}
                </Badge>
              </div>
              <ElementChips elementIds={decision.elementIds} />
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={readOnly ? 'View decision' : 'Edit decision'}
                  title={readOnly ? 'View' : 'Edit'}
                  onClick={() => setDraft({ ...decision })}
                >
                  {readOnly ? <FileText /> : <Pencil />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Export as Markdown"
                  title="Export as Markdown"
                  onClick={() => exportDecisionMarkdown(decision)}
                >
                  <Download />
                </Button>
                {!readOnly && confirmDeleteId !== decision.id && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Delete decision"
                    title="Delete"
                    className="ml-auto text-destructive hover:text-destructive"
                    onClick={() => setConfirmDeleteId(decision.id)}
                  >
                    <Trash2 />
                  </Button>
                )}
                {!readOnly && confirmDeleteId === decision.id && (
                  <span className="ml-auto flex items-center gap-1">
                    <Button
                      variant="destructive"
                      size="sm"
                      className="h-7"
                      disabled={saving}
                      onClick={() => void handleDelete(decision)}
                    >
                      Delete
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </Button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Linked elements as chips: click shows the element, × unlinks it (when `onUnlink` is given). */
function ElementChips({
  elementIds,
  onUnlink,
}: {
  elementIds: string[];
  onUnlink?: (elementId: string) => void;
}): React.JSX.Element | null {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  if (elementIds.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {elementIds.map((id) => {
        const { label, kind } = elementLabel(id, nodes, edges);
        return (
          <span
            key={id}
            className={cn(
              'inline-flex max-w-full items-center gap-0.5 rounded-full border bg-background text-[11px]',
              kind === 'missing' && 'border-dashed text-muted-foreground',
            )}
          >
            <button
              type="button"
              disabled={kind === 'missing'}
              className="truncate rounded-full py-0.5 pl-2 pr-1 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:text-muted-foreground"
              title={kind === 'missing' ? 'This element was removed' : 'Show on the canvas'}
              onClick={() => {
                if (kind === 'node') revealNode(id);
                else revealEdge(id);
              }}
            >
              {label}
            </button>
            {onUnlink && (
              <button
                type="button"
                aria-label={`Unlink ${label}`}
                className="mr-1 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => onUnlink(id)}
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}

function DecisionForm({
  draft,
  readOnly,
  saving,
  selectedIds,
  onChange,
  onSubmit,
  onClose,
}: {
  draft: Draft;
  readOnly: boolean;
  saving: boolean;
  selectedIds: string[];
  onChange: (draft: Draft) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}): React.JSX.Element {
  const update = (patch: Partial<Draft>): void => onChange({ ...draft, ...patch });
  const textField = (
    key: 'context' | 'decision' | 'consequences',
    label: string,
    placeholder: string,
  ): React.JSX.Element => (
    <div className="space-y-1">
      <label htmlFor={`decision-${key}`} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Textarea
        id={`decision-${key}`}
        value={draft[key]}
        readOnly={readOnly}
        placeholder={placeholder}
        rows={4}
        className="font-mono text-xs"
        onChange={(event) => update({ [key]: event.target.value })}
      />
    </div>
  );

  return (
    <form onSubmit={onSubmit} className="space-y-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide">
          {draft.id ? 'Decision' : 'New decision'}
        </h3>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="space-y-1">
        <label htmlFor="decision-title" className="text-xs font-medium text-muted-foreground">
          Title
        </label>
        <Input
          id="decision-title"
          value={draft.title}
          readOnly={readOnly}
          maxLength={200}
          placeholder="Use PostgreSQL for orders"
          className="h-8 text-sm"
          onChange={(event) => update({ title: event.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label htmlFor="decision-status" className="text-xs font-medium text-muted-foreground">
            Status
          </label>
          <NativeSelect
            id="decision-status"
            value={draft.status}
            disabled={readOnly}
            className="h-8 text-xs"
            onChange={(event) => update({ status: event.target.value as DecisionStatus })}
          >
            {DECISION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {DECISION_STATUS_LABELS[status]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <label htmlFor="decision-date" className="text-xs font-medium text-muted-foreground">
            Date
          </label>
          <Input
            id="decision-date"
            type="date"
            value={draft.date}
            readOnly={readOnly}
            className="h-8 text-xs"
            onChange={(event) => update({ date: event.target.value })}
          />
        </div>
      </div>
      {textField('context', 'Context', 'What forces are at play? (Markdown)')}
      {textField('decision', 'Decision', 'What did we decide? (Markdown)')}
      {textField('consequences', 'Consequences', 'What becomes easier or harder? (Markdown)')}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">Related elements</span>
          {!readOnly && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7"
              disabled={selectedIds.length === 0}
              title={selectedIds.length === 0 ? 'Select nodes or connections first' : undefined}
              onClick={() => update({ elementIds: linkElements(draft.elementIds, selectedIds) })}
            >
              <Link2 /> Link selected items
            </Button>
          )}
        </div>
        {draft.elementIds.length === 0 ? (
          <p className="text-xs text-muted-foreground">No linked elements.</p>
        ) : (
          <ElementChips
            elementIds={draft.elementIds}
            onUnlink={
              readOnly
                ? undefined
                : (id) => update({ elementIds: draft.elementIds.filter((other) => other !== id) })
            }
          />
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {readOnly ? 'Close' : 'Cancel'}
        </Button>
        {!readOnly && (
          <Button type="submit" size="sm" disabled={saving}>
            Save
          </Button>
        )}
      </div>
    </form>
  );
}
