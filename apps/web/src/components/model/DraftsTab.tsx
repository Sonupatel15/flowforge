import type { BoardSummary } from '@flowforge/shared';
import { ExternalLink, GitBranch, GitCompare, GitMerge, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  createDraftOfCurrentSheet,
  discardDraft,
  type DraftComparison,
  loadDraftComparison,
  mergeDraftIntoOriginal,
} from '@/lib/actions/model';
import { api } from '@/lib/api';
import { type ChangeKind, mergePlanCounts } from '@/lib/model/drafts';
import { navigateToBoard } from '@/lib/router';
import { DIFF_KIND_COLORS } from '@/lib/versionDiff';
import { useGraphStore } from '@/store/graphStore';

const KIND_LABELS: Record<ChangeKind, string> = {
  added: 'Added',
  removed: 'Removed',
  changed: 'Changed',
};

const FIELD_LABELS: Record<string, string> = {
  oneLiner: 'summary',
  outcome: 'value',
  color: 'colour',
  width: 'size',
  height: 'size',
  whatFlows: 'what flows',
  controlPoint: 'bend',
  sourceAnchor: 'anchor',
  targetAnchor: 'anchor',
};

function describeFields(fields: string[]): string {
  const labels = [...new Set(fields.map((field) => FIELD_LABELS[field] ?? field))];
  return labels.slice(0, 4).join(', ') + (labels.length > 4 ? '…' : '');
}

interface ChangeRow {
  key: string;
  kind: ChangeKind;
  label: string;
  detail: string;
}

function comparisonRows(comparison: DraftComparison): ChangeRow[] {
  const { changes, original } = comparison;
  const titles = new Map<string, string>();
  for (const node of original.nodes) titles.set(node.id, node.title);
  for (const node of useGraphStore.getState().nodes) titles.set(node.id, node.title);
  for (const item of changes.nodes) {
    if (item.base) titles.set(item.base.id, item.base.title);
  }
  const nodeRows = changes.nodes.map((item) => ({
    key: `n-${(item.draft ?? item.base)?.id}`,
    kind: item.kind,
    label: (item.draft ?? item.base)?.title || 'Untitled',
    detail: item.kind === 'changed' ? describeFields(item.fields) : 'item',
  }));
  const edgeRows = changes.edges.map((item) => {
    const edge = item.draft ?? item.base;
    const from = edge ? (titles.get(edge.source) ?? 'Unknown') : '';
    const to = edge ? (titles.get(edge.target) ?? 'Unknown') : '';
    return {
      key: `e-${edge?.id}`,
      kind: item.kind,
      label: `${from} → ${to}`,
      detail: item.kind === 'changed' ? describeFields(item.fields) : 'connection',
    };
  });
  return [...nodeRows, ...edgeRows];
}

/** Drafts (future-state branches) of the sheet: create, compare, merge back and discard. */
export function DraftsTab({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const draftOf = useGraphStore((state) => state.draftOf);
  const [sheets, setSheets] = useState<BoardSummary[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [comparison, setComparison] = useState<DraftComparison | null>(null);
  const [confirm, setConfirm] = useState<'merge' | 'discard' | null>(null);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listBoards()
      .then((boards) => {
        if (!cancelled) setSheets(boards);
      })
      .catch((error: unknown) => {
        console.warn('Drafts: could not list sheets', error);
      });
    return () => {
      cancelled = true;
    };
  }, [boardId, reloadKey]);

  // A comparison belongs to the sheet it was made on.
  useEffect(() => {
    setComparison(null);
    setConfirm(null);
  }, [boardId]);

  const drafts = useMemo(
    () => sheets.filter((sheet) => boardId && sheet.draftOf === boardId),
    [sheets, boardId],
  );
  const original = draftOf ? sheets.find((sheet) => sheet.id === draftOf) : undefined;

  async function run(task: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  }

  async function handleCompare(): Promise<void> {
    await run(async () => setComparison(await loadDraftComparison()));
  }

  async function handleMerge(): Promise<void> {
    setConfirm(null);
    await run(async () => {
      if (await mergeDraftIntoOriginal()) setComparison(await loadDraftComparison());
    });
  }

  async function handleDiscard(draftId: string): Promise<void> {
    setConfirm(null);
    setConfirmDiscardId(null);
    await run(() => discardDraft(draftId));
    setReloadKey((key) => key + 1);
  }

  if (!draftOf) {
    return (
      <div className="space-y-3 p-3">
        <p className="text-[11px] text-muted-foreground">
          A draft is a copy of this sheet for a future-state design. Change it freely, compare it
          with this sheet and merge it back when it is agreed.
        </p>
        {!readOnly && (
          <Button size="sm" disabled={busy} onClick={() => void run(createDraftOfCurrentSheet)}>
            <GitBranch /> Create draft of this sheet
          </Button>
        )}
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Drafts of this sheet
        </h3>
        {drafts.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            No drafts yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {drafts.map((draft) => (
              <li key={draft.id} className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5">
                <div className="truncate text-sm font-medium">{draft.name}</div>
                <div className="text-[11px] text-muted-foreground">
                  {draft.nodeCount} items · {draft.edgeCount} connections
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2"
                    onClick={() => navigateToBoard(draft.id)}
                  >
                    <ExternalLink /> Open
                  </Button>
                  {!readOnly && confirmDiscardId !== draft.id && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Discard ${draft.name}`}
                      title="Discard draft"
                      onClick={() => setConfirmDiscardId(draft.id)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                  {!readOnly && confirmDiscardId === draft.id && (
                    <>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-7 px-2"
                        disabled={busy}
                        onClick={() => void handleDiscard(draft.id)}
                      >
                        Discard
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2"
                        onClick={() => setConfirmDiscardId(null)}
                      >
                        Cancel
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const counts = comparison ? mergePlanCounts(comparison.plan) : null;
  const rows = comparison ? comparisonRows(comparison) : [];

  return (
    <div className="space-y-3 p-3">
      <div className="space-y-1.5 rounded-lg border border-primary/40 bg-primary/5 p-2.5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <GitBranch className="size-4 text-primary" aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            Draft of “{original?.name ?? 'a deleted sheet'}”
          </span>
        </div>
        {original && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2"
            onClick={() => navigateToBoard(original.id)}
          >
            <ExternalLink /> Open original
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !original}
          onClick={() => void handleCompare()}
        >
          <GitCompare /> Compare with original
        </Button>
        {!readOnly && (
          <Button
            size="sm"
            disabled={busy || !original}
            onClick={() =>
              // Load the comparison first so the confirmation shows what will change.
              void run(async () => {
                const next = await loadDraftComparison();
                setComparison(next);
                if (next) setConfirm('merge');
              })
            }
          >
            <GitMerge /> Merge into original
          </Button>
        )}
        {!readOnly && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm('discard')}>
            <Trash2 /> Discard draft
          </Button>
        )}
      </div>

      {confirm === 'merge' && (
        <div className="space-y-2 rounded-lg border bg-muted/30 p-2.5 text-xs" role="alert">
          <p>
            Apply this draft’s changes to “{original?.name}”? A checkpoint of the original is saved
            in its Version History first. Locked items are left unchanged.
          </p>
          {counts && (
            <p className="font-medium">
              {counts.added} to add, {counts.changed} to change, {counts.removed} to remove
              {counts.skipped > 0 ? `, ${counts.skipped} skipped` : ''}.
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => void handleMerge()}>
              Merge
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {confirm === 'discard' && boardId && (
        <div
          className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 text-xs"
          role="alert"
        >
          <p>Delete this draft sheet? Unmerged changes are lost.</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void handleDiscard(boardId)}
            >
              Discard draft
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {comparison && counts && (
        <section aria-label="Draft changes" className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]" role="status">
            <Badge variant="secondary">{counts.added} to add</Badge>
            <Badge variant="secondary">{counts.changed} to change</Badge>
            <Badge variant="secondary">{counts.removed} to remove</Badge>
            {counts.skipped > 0 && <Badge variant="outline">{counts.skipped} skipped</Badge>}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {comparison.changes.usedBase
              ? 'Changes made in this draft since it was created.'
              : 'Differences between this draft and the original as it is now.'}
          </p>
          {rows.length === 0 ? (
            <p className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
              No changes.
            </p>
          ) : (
            <ul className="max-h-72 space-y-0.5 overflow-y-auto">
              {rows.map((row) => (
                <li
                  key={row.key}
                  className="flex items-center gap-2 rounded-md px-1.5 py-1 text-xs"
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: DIFF_KIND_COLORS[row.kind] }}
                    aria-hidden
                  />
                  <span className="sr-only">{KIND_LABELS[row.kind]}:</span>
                  <span className="min-w-0 flex-1 truncate">{row.label}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{row.detail}</span>
                </li>
              ))}
            </ul>
          )}
          {comparison.plan.skipped.length > 0 && (
            <div className="space-y-1">
              <h4 className="text-[11px] font-semibold text-muted-foreground">Will be skipped</h4>
              <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                {comparison.plan.skipped.map((item, index) => (
                  <li key={`${item.title}-${index}`} className="truncate">
                    {item.title} — {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
