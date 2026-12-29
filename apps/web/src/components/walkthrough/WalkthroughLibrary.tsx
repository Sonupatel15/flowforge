import { Circle, Download, Pencil, Play, Trash2, Video } from 'lucide-react';
import { useEffect, useState } from 'react';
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
import { downloadWalkthrough, playWalkthrough, startWalkthroughRecording } from '@/lib/actions';
import { errorMessage } from '@/lib/actions/shared';
import { formatBytes, formatDuration, isStorageLow } from '@/lib/walkthrough/timeline';
import {
  deleteWalkthrough,
  getStorageEstimate,
  listWalkthroughs,
  renameWalkthrough,
  type StorageEstimate,
  type WalkthroughRecord,
} from '@/lib/walkthrough/walkthroughStorage';
import { useGraphStore } from '@/store/graphStore';
import { useWalkthroughStore } from '@/store/walkthroughStore';

const NAME_MAX = 200;
const FREE_FORM = '';

export function WalkthroughLibrary(): React.JSX.Element {
  const open = useWalkthroughStore((state) => state.libraryOpen);
  const revision = useWalkthroughStore((state) => state.revision);
  const boardId = useGraphStore((state) => state.boardId);
  const stories = useGraphStore((state) => state.stories);

  const [records, setRecords] = useState<WalkthroughRecord[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<StorageEstimate | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [recordTarget, setRecordTarget] = useState(FREE_FORM);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setLoadError(null);
    if (!boardId) {
      setRecords([]);
    } else {
      listWalkthroughs(boardId)
        .then((list) => {
          if (!cancelled) {
            setRecords(list);
          }
        })
        .catch((error: unknown) => {
          console.warn('Could not list walkthroughs', error);
          if (!cancelled) {
            setLoadError(errorMessage(error));
            setRecords([]);
          }
        });
    }
    void getStorageEstimate().then((value) => {
      if (!cancelled) {
        setEstimate(value);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, boardId, revision]);

  function setOpen(next: boolean): void {
    if (!next) {
      setRenaming(null);
      setConfirmDeleteId(null);
    }
    useWalkthroughStore.getState().setLibraryOpen(next);
  }

  function storyLabel(record: WalkthroughRecord): string {
    if (record.storyId === null) {
      return 'Free-form';
    }
    const name =
      stories.find((story) => story.id === record.storyId)?.name ?? record.story?.name ?? '';
    return name ? `Story: ${name}` : 'Story';
  }

  async function commitRename(): Promise<void> {
    if (!renaming) {
      return;
    }
    const name = renaming.name.trim().slice(0, NAME_MAX);
    const current = records?.find((record) => record.id === renaming.id);
    setRenaming(null);
    if (!name || name === current?.name) {
      return;
    }
    try {
      await renameWalkthrough(renaming.id, name);
      useWalkthroughStore.getState().bumpRevision();
    } catch (error) {
      console.warn('Could not rename walkthrough', error);
      toast.error('Could not rename the walkthrough', { description: errorMessage(error) });
    }
  }

  async function remove(id: string): Promise<void> {
    setConfirmDeleteId(null);
    try {
      await deleteWalkthrough(id);
      useWalkthroughStore.getState().bumpRevision();
      toast.success('Walkthrough deleted');
    } catch (error) {
      console.warn('Could not delete walkthrough', error);
      toast.error('Could not delete the walkthrough', { description: errorMessage(error) });
    }
  }

  function record(): void {
    setOpen(false);
    startWalkthroughRecording(recordTarget === FREE_FORM ? null : recordTarget);
  }

  const sheetBytes = (records ?? []).reduce((total, item) => total + item.blob.size, 0);
  const storageLow = isStorageLow(estimate);
  const presentableStories = stories.filter((story) => story.steps.length > 0);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="max-w-2xl"
        onEscapeKeyDown={(event) => {
          // Escape cancels a rename in progress instead of closing the dialog.
          if (renaming) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Walkthroughs</DialogTitle>
          <DialogDescription>
            Voice (and camera) recordings of this sheet that replay the canvas in sync. Recordings
            are kept in this browser only: they are not uploaded or shared, and clearing site data
            removes them. Download one to keep or share it.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/35 p-3">
          <label className="min-w-48 flex-1 space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              New recording
            </span>
            <NativeSelect
              value={recordTarget}
              onChange={(event) => setRecordTarget(event.target.value)}
              className="h-8 text-xs"
            >
              <option value={FREE_FORM}>Free-form (records your moves on the canvas)</option>
              {presentableStories.map((story) => (
                <option key={story.id} value={story.id}>
                  Story: {story.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button size="sm" disabled={!boardId} onClick={record}>
            <Circle className="fill-current" /> Record walkthrough
          </Button>
        </div>

        {loadError && (
          <p className="text-sm text-destructive" role="alert">
            Could not load recordings: {loadError}
          </p>
        )}

        <ul className="max-h-[50vh] space-y-2 overflow-y-auto" aria-label="Recordings">
          {records === null && <li className="text-sm text-muted-foreground">Loading…</li>}
          {records?.length === 0 && !loadError && (
            <li className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No walkthroughs on this sheet yet.
            </li>
          )}
          {records?.map((item) => (
            <li key={item.id} className="flex items-center gap-2 rounded-lg border bg-card p-3">
              <div className="min-w-0 flex-1">
                {renaming?.id === item.id ? (
                  <Input
                    autoFocus
                    aria-label="Walkthrough name"
                    value={renaming.name}
                    maxLength={NAME_MAX}
                    className="h-8"
                    onChange={(event) => setRenaming({ id: item.id, name: event.target.value })}
                    onBlur={() => void commitRename()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void commitRename();
                      } else if (event.key === 'Escape') {
                        setRenaming(null);
                      }
                    }}
                  />
                ) : (
                  <p className="truncate text-sm font-medium" title={item.name}>
                    {item.name}
                  </p>
                )}
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span>{new Date(item.createdAt).toLocaleString()}</span>
                  <span>{formatDuration(item.durationMs)}</span>
                  <span>{storyLabel(item)}</span>
                  <span>{formatBytes(item.blob.size)}</span>
                  {item.hasVideo && (
                    <span className="inline-flex items-center gap-1">
                      <Video className="size-3" /> Camera
                    </span>
                  )}
                </p>
              </div>
              {confirmDeleteId === item.id ? (
                <div
                  className="flex shrink-0 items-center gap-1"
                  role="group"
                  aria-label="Confirm delete"
                >
                  <span className="text-xs">Delete?</span>
                  <Button variant="destructive" size="sm" onClick={() => void remove(item.id)}>
                    Delete
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>
                    Keep
                  </Button>
                </div>
              ) : (
                <div className="flex shrink-0 items-center gap-1">
                  <Button size="sm" onClick={() => playWalkthrough(item.id)}>
                    <Play /> Play
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Rename ${item.name}`}
                    title="Rename"
                    onClick={() => setRenaming({ id: item.id, name: item.name })}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Download ${item.name}`}
                    title="Download the recording and its timeline (.json)"
                    onClick={() => downloadWalkthrough(item)}
                  >
                    <Download />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="hover:text-destructive"
                    aria-label={`Delete ${item.name}`}
                    title="Delete"
                    onClick={() => setConfirmDeleteId(item.id)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>

        <p className="text-xs text-muted-foreground" role="status">
          This sheet: {formatBytes(sheetBytes)}
          {estimate && estimate.quota > 0 && (
            <>
              {' '}
              · Browser storage used by FlowForge: {formatBytes(estimate.usage)} of{' '}
              {formatBytes(estimate.quota)}
            </>
          )}
        </p>
        {storageLow && (
          <p className="text-xs text-amber-600 dark:text-amber-400" role="alert">
            Browser storage is almost full. New recordings may fail to save; delete or download old
            ones to free space.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
