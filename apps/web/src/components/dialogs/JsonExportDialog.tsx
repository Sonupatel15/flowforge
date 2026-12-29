import { AlertTriangle, FileJson, FolderOpen, Save } from 'lucide-react';
import { useEffect, useState } from 'react';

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
import { currentSheetSource, saveJsonFile } from '@/lib/actions';
import { api } from '@/lib/api';
import {
  buildBoardExport,
  buildWorkbookExport,
  formatBytes,
  type JsonExportOptions,
  type JsonFileStats,
  measureJsonFile,
} from '@/lib/boardFile';
import { canPickSaveLocation } from '@/lib/fileAccess';
import { cn, slugify } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

type JsonScope = 'sheet' | 'selection' | 'workbook';

/** Images above this share of the file get a warning (they are usually what makes files big). */
const IMAGE_SHARE_WARNING = 0.7;

function defaultFileName(scope: JsonScope, boardName: string): string {
  const base = slugify(boardName) || 'sheet';
  if (scope === 'workbook') return 'flowforge-workbook.json';
  if (scope === 'selection') return `${base}-selection.flowforge.json`;
  return `${base}.flowforge.json`;
}

/** Save a sheet or workbook as JSON: file name, location, contents and the resulting size. */
export function JsonExportDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.jsonExportOpen);
  const setOpen = useUiStore((state) => state.setJsonExportOpen);
  const boardName = useGraphStore((state) => state.boardName);
  const selectionCount = useGraphStore((state) => state.selection.nodeIds.length);
  const [scope, setScope] = useState<JsonScope>('sheet');
  const [fileName, setFileName] = useState('');
  const [fileNameEdited, setFileNameEdited] = useState(false);
  const [pretty, setPretty] = useState(true);
  const [includeImages, setIncludeImages] = useState(true);
  const [includeComments, setIncludeComments] = useState(true);
  const [includeStrokes, setIncludeStrokes] = useState(true);
  const [linkToSheet, setLinkToSheet] = useState(true);
  const [prepared, setPrepared] = useState<{ text: string; stats: JsonFileStats } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pickerAvailable = canPickSaveLocation();

  useEffect(() => {
    if (open) {
      setScope('sheet');
      setFileNameEdited(false);
    }
  }, [open]);

  useEffect(() => {
    if (!fileNameEdited) {
      setFileName(defaultFileName(scope, boardName));
    }
  }, [scope, boardName, fileNameEdited]);

  // Build the file whenever the options change, so the size shown is exactly what will be saved.
  useEffect(() => {
    if (!open) {
      setPrepared(null);
      return;
    }
    let cancelled = false;
    const options: JsonExportOptions = {
      includeImages,
      includeComments,
      includeStrokes,
      nodeIds: scope === 'selection' ? useGraphStore.getState().selection.nodeIds : undefined,
    };
    const build = async (): Promise<{ text: string; stats: JsonFileStats }> => {
      if (scope === 'workbook') {
        const file = buildWorkbookExport(await api.listFullBoards(), options);
        const text = JSON.stringify(file, null, pretty ? 2 : undefined);
        return { text, stats: measureJsonFile(text, file.boards) };
      }
      const file = buildBoardExport(await currentSheetSource(), options);
      const text = JSON.stringify(file, null, pretty ? 2 : undefined);
      return { text, stats: measureJsonFile(text, [file.board]) };
    };
    setError(null);
    build()
      .then((result) => {
        if (!cancelled) setPrepared(result);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setPrepared(null);
          setError(reason instanceof Error ? reason.message : 'Could not prepare the file');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, scope, pretty, includeImages, includeComments, includeStrokes]);

  async function handleSave(pickLocation: boolean): Promise<void> {
    if (!prepared || saving) return;
    const name = fileName.trim() || defaultFileName(scope, boardName);
    setSaving(true);
    try {
      const saved = await saveJsonFile({
        fileName: name.endsWith('.json') ? name : `${name}.json`,
        text: prepared.text,
        pickLocation,
        linkToSheet: linkToSheet && scope === 'sheet' && pickLocation,
      });
      if (saved) setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  const stats = prepared?.stats;
  const imageShare = stats && stats.bytes > 0 ? stats.imageBytes / stats.bytes : 0;
  const scopes: Array<{ value: JsonScope; label: string; disabled?: boolean }> = [
    { value: 'sheet', label: 'This sheet' },
    { value: 'selection', label: `Selection (${selectionCount})`, disabled: selectionCount === 0 },
    { value: 'workbook', label: 'All sheets' },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileJson className="size-5 text-primary" /> Save as JSON
          </DialogTitle>
          <DialogDescription>
            A lossless FlowForge file you can re-import, share, or keep in a repository.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-0.5 rounded-md bg-muted p-0.5" role="radiogroup" aria-label="What to save">
            {scopes.map((item) => (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={scope === item.value}
                disabled={item.disabled}
                onClick={() => setScope(item.value)}
                className={cn(
                  'flex-1 rounded px-2 py-1 text-xs font-semibold transition-colors disabled:opacity-40',
                  scope === item.value
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">File name</span>
            <Input
              value={fileName}
              maxLength={200}
              onChange={(event) => {
                setFileName(event.target.value);
                setFileNameEdited(true);
              }}
            />
          </label>

          <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
              <span>Readable formatting</span>
              <Switch checked={pretty} onCheckedChange={setPretty} />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
              <span>Images &amp; uploaded logos</span>
              <Switch checked={includeImages} onCheckedChange={setIncludeImages} />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
              <span>Reviewer comments</span>
              <Switch checked={includeComments} onCheckedChange={setIncludeComments} />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
              <span>Pen drawings</span>
              <Switch checked={includeStrokes} onCheckedChange={setIncludeStrokes} />
            </label>
          </div>

          <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs">
            {error && <p className="text-destructive">{error}</p>}
            {!error && !stats && <p className="text-muted-foreground">Preparing…</p>}
            {stats && (
              <>
                <p>
                  <span className="font-semibold">{formatBytes(stats.bytes)}</span>
                  <span className="text-muted-foreground">
                    {' '}
                    · {stats.sheets > 1 ? `${stats.sheets} sheets · ` : ''}
                    {stats.nodes} nodes · {stats.edges} connections
                    {stats.stories > 0 ? ` · ${stats.stories} stories` : ''}
                    {stats.comments > 0 ? ` · ${stats.comments} comments` : ''}
                    {stats.strokes > 0 ? ` · ${stats.strokes} drawings` : ''}
                    {stats.images > 0 ? ` · ${stats.images} images (${formatBytes(stats.imageBytes)})` : ''}
                  </span>
                </p>
                {imageShare > IMAGE_SHARE_WARNING && (
                  <p className="mt-1 flex items-start gap-1 text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />
                    Images make up {Math.round(imageShare * 100)}% of this file. Turn off “Images” for a
                    much smaller file (images are replaced by empty placeholders).
                  </p>
                )}
              </>
            )}
          </div>

          {pickerAvailable && scope === 'sheet' && (
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
              <span>
                Keep this sheet linked to the file
                <span className="block text-muted-foreground">Ctrl+S then saves back to the same file.</span>
              </span>
              <Switch checked={linkToSheet} onCheckedChange={setLinkToSheet} />
            </label>
          )}
          {!pickerAvailable && (
            <p className="text-xs text-muted-foreground">
              This browser saves to your downloads folder. Chrome and Edge also let you choose the
              folder and save back with Ctrl+S.
            </p>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant={pickerAvailable ? 'outline' : 'default'}
            disabled={!prepared || saving}
            onClick={() => void handleSave(false)}
          >
            <Save /> Download
          </Button>
          {pickerAvailable && (
            <Button disabled={!prepared || saving} onClick={() => void handleSave(true)}>
              <FolderOpen /> Save as…
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
