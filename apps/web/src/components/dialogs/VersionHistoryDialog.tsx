import type { BoardVersion } from '@flowforge/shared';
import { GitCompare, History, ImageDown, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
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
import { NativeSelect } from '@/components/ui/native-select';
import { exportVersionDiffImage } from '@/lib/actions';
import { api } from '@/lib/api';
import { createId, formatRelativeTime, nowIso } from '@/lib/utils';
import { MAX_VERSIONS } from '@/lib/versionCheckpoints';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';
import { type CompareTarget, useViewAidsStore } from '@/store/viewAidsStore';

function errorDescription(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

export function VersionHistoryDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.versionHistoryOpen);
  const setOpen = useUiStore((state) => state.setVersionHistoryOpen);
  const boardId = useGraphStore((state) => state.boardId);
  const versions = useGraphStore((state) => state.versions);
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [compareBaseId, setCompareBaseId] = useState('');
  const [compareTarget, setCompareTarget] = useState<CompareTarget>('current');
  const [exportingDiff, setExportingDiff] = useState(false);
  // Defaults: the newest checkpoint against the live sheet.
  const baseId = versions.some((v) => v.id === compareBaseId) ? compareBaseId : (versions[0]?.id ?? '');
  const targetId =
    compareTarget === 'current' || versions.some((v) => v.id === compareTarget)
      ? compareTarget
      : 'current';

  async function saveCheckpoint(): Promise<void> {
    if (!boardId || saving) return;
    const state = useGraphStore.getState();
    const version: BoardVersion = {
      id: createId(),
      name: label.trim() || `Snapshot ${versions.length + 1}`,
      createdAt: nowIso(),
      nodes: state.nodes,
      edges: state.edges,
    };
    const next = [version, ...versions].slice(0, MAX_VERSIONS);
    setSaving(true);
    try {
      await api.updateBoard(boardId, { versions: next });
      state.setVersions(next);
      setLabel('');
      toast.success(`Saved checkpoint “${version.name}”`);
    } catch (error) {
      toast.error('Could not save the checkpoint', { description: errorDescription(error) });
    } finally {
      setSaving(false);
    }
  }

  async function deleteVersion(version: BoardVersion): Promise<void> {
    if (!boardId || deletingId) return;
    const next = versions.filter((v) => v.id !== version.id);
    setDeletingId(version.id);
    try {
      await api.updateBoard(boardId, { versions: next });
      useGraphStore.getState().setVersions(next);
      toast.success(`Deleted “${version.name}”`);
    } catch (error) {
      toast.error('Could not delete the checkpoint', { description: errorDescription(error) });
    } finally {
      setDeletingId(null);
    }
  }

  function startCompare(base: string, target: CompareTarget): void {
    if (!boardId || !base) return;
    if (base === target) {
      toast.error('Pick two different versions to compare');
      return;
    }
    useViewAidsStore.getState().startCompare({ boardId, baseVersionId: base, target });
    setOpen(false);
    toast.success('Comparing versions on the canvas', {
      description: 'Green added · red removed · amber moved · blue changed. Close the panel to exit.',
    });
  }

  async function exportDiffImage(base: string, target: CompareTarget): Promise<void> {
    if (!boardId || !base || exportingDiff) return;
    if (base === target) {
      toast.error('Pick two different versions to compare');
      return;
    }
    setExportingDiff(true);
    try {
      await exportVersionDiffImage({ boardId, baseVersionId: base, target });
    } finally {
      setExportingDiff(false);
    }
  }

  function handleRestore(version: BoardVersion): void {
    useGraphStore.getState().restoreSnapshot(version.nodes, version.edges);
    toast.success(`Restored “${version.name}”`, {
      description: 'Use Ctrl+Z if you want to undo this restore.',
    });
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-5 text-primary" />
            Sheet Version History
          </DialogTitle>
          <DialogDescription>
            Save named checkpoints of this sheet and restore any version anytime. The latest{' '}
            {MAX_VERSIONS} are kept.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Checkpoint name (e.g. Before Redis sharding)…"
            aria-label="Checkpoint name"
            maxLength={120}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void saveCheckpoint();
              }
            }}
          />
          <Button
            onClick={() => void saveCheckpoint()}
            disabled={saving || !boardId}
            className="shrink-0 gap-1.5"
          >
            <Plus className="size-4" /> {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>

        {versions.length > 0 && (
          <fieldset className="space-y-1.5 rounded-lg border bg-muted/25 p-2.5">
            <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Compare on canvas
            </legend>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="min-w-0 flex-1">
                <NativeSelect
                  aria-label="Compare from version"
                  value={baseId}
                  onChange={(e) => setCompareBaseId(e.target.value)}
                  className="h-8 text-xs"
                >
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <span aria-hidden>→</span>
              <div className="min-w-0 flex-1">
                <NativeSelect
                  aria-label="Compare to"
                  value={targetId}
                  onChange={(e) => setCompareTarget(e.target.value)}
                  className="h-8 text-xs"
                >
                  <option value="current">Current sheet</option>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button
                size="sm"
                className="h-8 shrink-0 gap-1.5"
                onClick={() => startCompare(baseId, targetId)}
                disabled={!boardId || !baseId}
              >
                <GitCompare className="size-3.5" /> Compare
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 shrink-0 gap-1.5"
                onClick={() => void exportDiffImage(baseId, targetId)}
                disabled={!boardId || !baseId || exportingDiff}
                title="Download a PNG of the diagram with the comparison outlines"
              >
                <ImageDown className="size-3.5" /> {exportingDiff ? 'Exporting…' : 'Export diff image'}
              </Button>
            </div>
          </fieldset>
        )}

        <div className="max-h-72 space-y-2 overflow-y-auto pt-1">
          {versions.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No saved checkpoints yet. Click Save to capture the current diagram state.
            </p>
          ) : (
            versions.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{v.name}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {formatRelativeTime(v.createdAt)} · {v.nodes.length} nodes, {v.edges.length}{' '}
                    links
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="size-7"
                    onClick={() => startCompare(v.id, 'current')}
                    aria-label={`Compare ${v.name} with the current sheet`}
                    title="Compare with the current sheet"
                  >
                    <GitCompare className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => handleRestore(v)}
                  >
                    <RotateCcw className="size-3" /> Restore
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="size-7 text-destructive"
                    disabled={deletingId !== null}
                    onClick={() => void deleteVersion(v)}
                    aria-label={`Delete ${v.name}`}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
