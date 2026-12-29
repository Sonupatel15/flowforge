import type { Board } from '@flowforge/shared';
import { Replace, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { revealEdge, revealNode } from '@/lib/actions';
import { api } from '@/lib/api';
import {
  buildMatcher,
  edgeReplacementPatch,
  findInGraph,
  type FindMatch,
  type FindOptions,
  nodeReplacementPatch,
  revertPatch,
} from '@/lib/findReplace';
import { navigateToBoard } from '@/lib/router';
import { cn } from '@/lib/utils';
import { makeCheckpoint, withCheckpoint } from '@/lib/versionCheckpoints';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

type FindScope = 'sheet' | 'workbook';

interface SheetMatches {
  boardId: string;
  boardName: string;
  locked: boolean;
  matches: FindMatch[];
}

const MAX_LISTED = 200;

interface RevertEntry {
  kind: 'node' | 'edge';
  boardId: string;
  id: string;
  patch: Record<string, unknown>;
}

/** Puts back the text a workbook-wide replace changed (open sheet through the store). */
async function restoreReplaced(reverts: RevertEntry[]): Promise<void> {
  const graph = useGraphStore.getState();
  const historyKey = `find-replace-restore-${Date.now()}`;
  let failed = 0;
  for (const entry of reverts) {
    try {
      if (entry.boardId === graph.boardId && entry.kind === 'node') {
        graph.updateNode(entry.id, entry.patch, historyKey);
      } else if (entry.boardId === graph.boardId) {
        graph.updateEdge(entry.id, entry.patch, historyKey);
      } else if (entry.kind === 'node') {
        await api.updateNode(entry.id, entry.patch);
      } else {
        await api.updateEdge(entry.id, entry.patch);
      }
    } catch (error) {
      failed += 1;
      console.warn('FlowForge: could not restore a replaced item.', error);
    }
  }
  if (failed > 0) {
    toast.error(`Restored ${reverts.length - failed} of ${reverts.length} items`, {
      description: 'Open Version history on the affected sheets to restore the saved checkpoint.',
    });
  } else {
    toast.success(`Restored ${reverts.length} item${reverts.length === 1 ? '' : 's'}`);
  }
}

/** Find (and replace) text in titles, descriptions, inputs/outputs, tags and connection labels. */
export function FindReplaceDialog({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const open = useUiStore((state) => state.findReplaceOpen);
  const setOpen = useUiStore((state) => state.setFindReplaceOpen);
  const boardId = useGraphStore((state) => state.boardId);
  const boardName = useGraphStore((state) => state.boardName);
  const boardLocked = useGraphStore((state) => state.boardLocked);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [options, setOptions] = useState<FindOptions>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  });
  const [scope, setScope] = useState<FindScope>('sheet');
  const [otherSheets, setOtherSheets] = useState<Board[]>([]);
  const [loadingSheets, setLoadingSheets] = useState(false);
  const [replacing, setReplacing] = useState(false);

  const matcher = useMemo(() => buildMatcher(query, options), [query, options]);
  const invalidPattern = query.length > 0 && matcher === null;

  // Other sheets are loaded once per opening of the workbook scope.
  useEffect(() => {
    if (!open || scope !== 'workbook') return;
    let cancelled = false;
    setLoadingSheets(true);
    api
      .listFullBoards()
      .then((boards) => {
        if (!cancelled) setOtherSheets(boards.filter((board) => board.id !== boardId));
      })
      .catch((error: unknown) => {
        toast.error('Could not search the other sheets', {
          description: error instanceof Error ? error.message : undefined,
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingSheets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, scope, boardId]);

  const results = useMemo((): SheetMatches[] => {
    if (!matcher || !boardId) return [];
    const current: SheetMatches = {
      boardId,
      boardName,
      locked: boardLocked,
      matches: findInGraph(nodes, edges, matcher),
    };
    if (scope === 'sheet') return [current];
    return [
      current,
      ...otherSheets.map((board) => ({
        boardId: board.id,
        boardName: board.name,
        locked: board.locked ?? false,
        matches: findInGraph(board.nodes, board.edges, matcher),
      })),
    ].filter((sheet) => sheet.matches.length > 0);
  }, [matcher, boardId, boardName, boardLocked, nodes, edges, scope, otherSheets]);

  const total = results.reduce(
    (sum, sheet) => sum + sheet.matches.reduce((inner, match) => inner + match.count, 0),
    0,
  );

  function openMatch(sheet: SheetMatches, match: FindMatch): void {
    if (sheet.boardId !== boardId) {
      setOpen(false);
      navigateToBoard(sheet.boardId);
      return;
    }
    if (match.kind === 'node') revealNode(match.id);
    else revealEdge(match.id);
  }

  async function replaceAll(): Promise<void> {
    if (!matcher || replacing) return;
    setReplacing(true);
    let changed = 0;
    let skippedLocked = 0;
    // What each changed item held before, so Restore can put it back on every sheet.
    const reverts: RevertEntry[] = [];
    const checkpointName = `Before replacing “${query.slice(0, 60)}”`;
    try {
      // Current sheet: through the store, as one undo step.
      if (!boardLocked) {
        const graph = useGraphStore.getState();
        const nodePatches = graph.nodes
          .map((node) => ({ node, patch: nodeReplacementPatch(node, matcher, replacement) }))
          .filter((entry) => entry.patch !== null);
        const edgePatches = graph.edges
          .map((edge) => ({ edge, patch: edgeReplacementPatch(edge, matcher, replacement) }))
          .filter((entry) => entry.patch !== null);
        if (scope === 'workbook' && boardId && (nodePatches.length > 0 || edgePatches.length > 0)) {
          const versions = withCheckpoint(
            graph.versions,
            makeCheckpoint(checkpointName, graph.nodes, graph.edges),
          );
          await api.updateBoard(boardId, { versions });
          graph.setVersions(versions);
        }
        const historyKey = `find-replace-${Date.now()}`;
        for (const { node, patch } of nodePatches) {
          if (!patch) continue;
          if (node.locked) {
            skippedLocked += 1;
            continue;
          }
          graph.updateNode(node.id, patch, historyKey);
          reverts.push({
            kind: 'node',
            boardId: boardId ?? '',
            id: node.id,
            patch: revertPatch(node, patch),
          });
          changed += 1;
        }
        for (const { edge, patch } of edgePatches) {
          if (!patch) continue;
          graph.updateEdge(edge.id, patch, historyKey);
          reverts.push({
            kind: 'edge',
            boardId: boardId ?? '',
            id: edge.id,
            patch: revertPatch(edge, patch),
          });
          changed += 1;
        }
      }
      // Other sheets: a checkpoint is saved on each affected sheet first, then the edits.
      if (scope === 'workbook') {
        for (const board of otherSheets) {
          if (board.locked) continue;
          const nodePatches = board.nodes
            .map((node) => ({ node, patch: nodeReplacementPatch(node, matcher, replacement) }))
            .filter((entry) => entry.patch !== null);
          const edgePatches = board.edges
            .map((edge) => ({ edge, patch: edgeReplacementPatch(edge, matcher, replacement) }))
            .filter((entry) => entry.patch !== null);
          if (nodePatches.length === 0 && edgePatches.length === 0) continue;
          await api.updateBoard(board.id, {
            versions: withCheckpoint(
              board.versions ?? [],
              makeCheckpoint(checkpointName, board.nodes, board.edges),
            ),
          });
          for (const { node, patch } of nodePatches) {
            if (!patch) continue;
            if (node.locked) {
              skippedLocked += 1;
              continue;
            }
            await api.updateNode(node.id, patch);
            reverts.push({
              kind: 'node',
              boardId: board.id,
              id: node.id,
              patch: revertPatch(node, patch),
            });
            changed += 1;
          }
          for (const { edge, patch } of edgePatches) {
            if (!patch) continue;
            await api.updateEdge(edge.id, patch);
            reverts.push({
              kind: 'edge',
              boardId: board.id,
              id: edge.id,
              patch: revertPatch(edge, patch),
            });
            changed += 1;
          }
        }
        setOtherSheets(
          await api.listFullBoards().then((boards) => boards.filter((b) => b.id !== boardId)),
        );
      }
      const lockedNote = skippedLocked > 0 ? ` · ${skippedLocked} locked item(s) skipped` : '';
      if (changed === 0) {
        toast.info(`Nothing replaced${lockedNote}`);
      } else if (scope === 'workbook') {
        toast.success(`Replaced text in ${changed} item${changed === 1 ? '' : 's'}${lockedNote}`, {
          description: `A checkpoint “${checkpointName}” was saved on each changed sheet.`,
          duration: 12_000,
          action: { label: 'Restore', onClick: () => void restoreReplaced(reverts) },
        });
      } else {
        toast.success(`Replaced text in ${changed} item${changed === 1 ? '' : 's'}${lockedNote}`, {
          action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
        });
      }
    } catch (error) {
      toast.error('Replace stopped part-way', {
        description: `${changed} item(s) were changed. ${error instanceof Error ? error.message : ''}`,
        action:
          reverts.length > 0
            ? { label: 'Restore', onClick: () => void restoreReplaced(reverts) }
            : undefined,
      });
    } finally {
      setReplacing(false);
    }
  }

  const replaceBlocked = readOnly || (scope === 'sheet' && boardLocked);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[86vh] max-w-xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Search className="size-5 text-primary" /> Find &amp; replace
          </DialogTitle>
          <DialogDescription>
            Searches titles, one-liners, descriptions, value, inputs/outputs, tags and connection
            text.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5">
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find…"
            aria-label="Find"
            aria-invalid={invalidPattern}
          />
          {!readOnly && (
            <Input
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
              placeholder="Replace with…"
              aria-label="Replace with"
            />
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5">
              <Switch
                checked={options.caseSensitive}
                onCheckedChange={(caseSensitive) => setOptions({ ...options, caseSensitive })}
              />
              Match case
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <Switch
                checked={options.wholeWord}
                onCheckedChange={(wholeWord) => setOptions({ ...options, wholeWord })}
              />
              Whole word
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <Switch
                checked={options.regex}
                onCheckedChange={(regex) => setOptions({ ...options, regex })}
              />
              Regex
            </label>
            <div
              className="ml-auto flex items-center gap-0.5 rounded-md bg-muted p-0.5"
              role="radiogroup"
              aria-label="Where to search"
            >
              {(['sheet', 'workbook'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={scope === value}
                  onClick={() => setScope(value)}
                  className={cn(
                    'rounded px-2 py-0.5 font-semibold transition-colors',
                    scope === value
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {value === 'sheet' ? 'This sheet' : 'All sheets'}
                </button>
              ))}
            </div>
          </div>
          {invalidPattern && <p className="text-xs text-destructive">That pattern is not valid.</p>}
        </div>

        <div className="min-h-[120px] flex-1 overflow-y-auto rounded-md border text-xs">
          {loadingSheets && <p className="p-3 text-muted-foreground">Loading other sheets…</p>}
          {!loadingSheets && matcher && total === 0 && (
            <p className="p-3 text-muted-foreground">No matches.</p>
          )}
          {!matcher && !invalidPattern && (
            <p className="p-3 text-muted-foreground">Type to search.</p>
          )}
          {results.map((sheet) =>
            sheet.matches.length === 0 ? null : (
              <div key={sheet.boardId}>
                {scope === 'workbook' && (
                  <div className="sticky top-0 bg-muted px-3 py-1 font-semibold">
                    {sheet.boardName}
                    {sheet.locked && (
                      <span className="ml-1 font-normal text-muted-foreground">(locked)</span>
                    )}
                  </div>
                )}
                <ul>
                  {sheet.matches.slice(0, MAX_LISTED).map((match) => (
                    <li key={`${match.kind}-${match.id}-${match.field}`}>
                      <button
                        type="button"
                        className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-muted/60"
                        onClick={() => openMatch(sheet, match)}
                      >
                        <span className="w-28 shrink-0 truncate font-medium">{match.name}</span>
                        <span className="w-20 shrink-0 text-muted-foreground">{match.field}</span>
                        <span className="min-w-0 flex-1 truncate">{match.snippet}</span>
                        {match.count > 1 && (
                          <span className="text-muted-foreground">×{match.count}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ),
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-xs text-muted-foreground">
            {matcher ? `${total} match${total === 1 ? '' : 'es'}` : ''}
          </span>
          {!readOnly && (
            <Button
              disabled={!matcher || total === 0 || replacing || replaceBlocked}
              title={replaceBlocked ? 'This sheet is locked' : undefined}
              onClick={() => void replaceAll()}
            >
              <Replace /> {replacing ? 'Replacing…' : 'Replace all'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
