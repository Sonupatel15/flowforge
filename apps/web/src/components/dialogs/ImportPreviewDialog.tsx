import { AlertTriangle, CheckCircle2, FileInput, Layers } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { type ConfirmImportOptions, confirmPendingImport } from '@/lib/actions';
import { api } from '@/lib/api';
import { formatBytes, hasDanglingReferences, summarizeImport } from '@/lib/boardFile';
import {
  type ImportLayoutChoice,
  measureImportGeometry,
  suggestedImportLayout,
} from '@/lib/importLayout';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const LAYOUT_CHOICES: Array<{ value: ImportLayoutChoice; label: string }> = [
  { value: 'keep', label: 'Keep positions' },
  { value: 'TB', label: 'Auto-layout ↓' },
  { value: 'LR', label: 'Auto-layout →' },
];

/**
 * Shows what an import will create — sheets, counts, and every connection / story step /
 * comment that points at a missing item — before anything touches the workbook.
 */
export function ImportPreviewDialog(): React.JSX.Element {
  const pending = useUiStore((state) => state.pendingImport);
  const setPending = useUiStore((state) => state.setPendingImport);
  const [existingNames, setExistingNames] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [layout, setLayout] = useState<ImportLayoutChoice>('keep');
  const [fitContainers, setFitContainers] = useState(true);
  const [mode, setMode] = useState<ConfirmImportOptions['mode']>('new');
  const hasOpenSheet = useGraphStore((state) => state.boardId !== null && !state.boardLocked);

  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    api
      .listBoards()
      .then((boards) => {
        if (!cancelled) setExistingNames(boards.map((board) => board.name));
      })
      .catch(() => {
        // The preview still works without clash detection; confirmPendingImport re-checks names.
      });
    return () => {
      cancelled = true;
    };
  }, [pending]);

  const geometries = useMemo(
    () => (pending ? pending.sheets.map((sheet) => measureImportGeometry(sheet)) : []),
    [pending],
  );

  // Suggest a layout when the file has no usable positions (all at 0,0 or heavily overlapping).
  useEffect(() => {
    if (!pending) return;
    setLayout(
      pending.sheets.map((sheet) => suggestedImportLayout(sheet)).find((choice) => choice !== 'keep') ??
        'keep',
    );
    setMode('new');
  }, [pending]);

  const summaries = useMemo(
    () => (pending ? summarizeImport(pending.sheets, existingNames) : []),
    [pending, existingNames],
  );
  const problemCount = summaries.reduce(
    (sum, s) =>
      sum +
      s.report.droppedEdges.length +
      s.report.brokenStorySteps.length +
      s.report.orphanedComments.length,
    0,
  );

  async function handleConfirm(): Promise<void> {
    setImporting(true);
    try {
      await confirmPendingImport({ layout, fitContainers, mode });
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
      <DialogContent className="flex max-h-[86vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileInput className="size-5 text-primary" />
            Import Preview
          </DialogTitle>
          <DialogDescription>
            From <strong>{pending?.source}</strong>
            {pending?.bytes !== undefined && ` (${formatBytes(pending.bytes)})`}. Nothing has been
            created yet — review the sheets below, then import or cancel.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <div
            className={
              problemCount > 0
                ? 'flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs'
                : 'flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs'
            }
            role="status"
          >
            {problemCount > 0 ? (
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
            ) : (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            )}
            <span>
              {problemCount > 0
                ? `${problemCount} reference problem${problemCount === 1 ? '' : 's'} found. Broken connections will be dropped; you can still import, or cancel and fix the file.`
                : 'All connections, story steps and comments point at existing items.'}
            </span>
          </div>

          <ul className="space-y-2" aria-label="Sheets to import">
            {summaries.map((summary, index) => (
              <li key={`${summary.name}-${index}`} className="rounded-lg border bg-card p-3">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Layers className="size-4 text-primary" />
                  {summary.finalName}
                  {summary.finalName !== summary.name && (
                    <span className="text-[11px] font-normal text-muted-foreground">
                      (a sheet named “{summary.name}” already exists)
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {geometries[index] && geometries[index].width > 0 && (
                    <span>
                      Canvas {Math.round(geometries[index].width)} × {Math.round(geometries[index].height)}
                    </span>
                  )}
                  <span>{summary.nodes} nodes</span>
                  <span>{summary.edges} connections</span>
                  <span>{summary.stories} stories</span>
                  <span>{summary.comments} comments</span>
                  {summary.customTypes > 0 && <span>{summary.customTypes} custom types</span>}
                  {summary.healthRules > 0 && <span>{summary.healthRules} health rules</span>}
                </div>
                {geometries[index] &&
                  (geometries[index].overlaps > 0 || geometries[index].missingPositions > 0) && (
                    <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                      {geometries[index].missingPositions > 0 &&
                        `${geometries[index].missingPositions} node(s) have no position. `}
                      {geometries[index].overlaps > 0 &&
                        `${geometries[index].overlaps} overlapping pair(s) of cards. `}
                      Auto-layout below will arrange them.
                    </p>
                  )}
                {hasDanglingReferences(summary.report) && (
                  <ul className="mt-2 space-y-0.5 rounded-md bg-amber-500/5 p-2 text-[11px] leading-snug text-amber-800 dark:text-amber-200">
                    {summary.report.droppedEdges.map((item) => (
                      <li key={`e-${item}`}>Connection will be dropped: {item}</li>
                    ))}
                    {summary.report.brokenStorySteps.map((item) => (
                      <li key={`s-${item}`}>Story step skipped: {item}</li>
                    ))}
                    {summary.report.orphanedComments.map((item) => (
                      <li key={`c-${item}`}>Comment target missing: {item}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">Layout</span>
            <div className="flex items-center gap-0.5 rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Layout">
              {LAYOUT_CHOICES.map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  role="radio"
                  aria-checked={layout === choice.value}
                  onClick={() => setLayout(choice.value)}
                  className={cn(
                    'rounded px-2 py-0.5 font-semibold transition-colors',
                    layout === choice.value
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span>Grow frames and swimlanes to fit their contents</span>
            <Switch checked={fitContainers} onCheckedChange={setFitContainers} />
          </label>
          {summaries.length === 1 && hasOpenSheet && (
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span>Add into the open sheet instead of creating a new sheet</span>
              <Switch
                checked={mode === 'merge'}
                onCheckedChange={(checked) => setMode(checked ? 'merge' : 'new')}
              />
            </label>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setPending(null)} disabled={importing}>
            Cancel
          </Button>
          <Button
            onClick={() => void handleConfirm()}
            disabled={importing || summaries.length === 0}
          >
            {importing && 'Importing…'}
            {!importing && mode === 'merge' && 'Add to this sheet'}
            {!importing &&
              mode === 'new' &&
              `Import ${summaries.length} sheet${summaries.length === 1 ? '' : 's'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
