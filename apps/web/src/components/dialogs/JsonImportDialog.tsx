import { ClipboardPaste, FileJson, Upload } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { downloadImportJsonSchema, importPastedJson } from '@/lib/actions';
import { modKeyLabel } from '@/lib/utils';
import { useUiStore } from '@/store/uiStore';

/** Paste an AI agent's reply (or raw FlowForge JSON) and import it without saving a file first. */
export function JsonImportDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.jsonImportOpen);
  const setOpen = useUiStore((state) => state.setJsonImportOpen);
  const [source, setSource] = useState('');
  const canImport = source.trim() !== '';

  /** Parses the paste and hands it to the Import Preview; sheets are created only after confirming there. */
  function handleImport(): void {
    if (!canImport) return;
    if (importPastedJson(source)) {
      setSource('');
      setOpen(false);
    }
  }

  async function handlePasteFromClipboard(): Promise<void> {
    try {
      setSource(await navigator.clipboard.readText());
    } catch {
      // Clipboard read can be denied by the browser; the user can still paste manually.
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileJson className="size-5 text-primary" />
            Paste JSON to Import
          </DialogTitle>
          <DialogDescription>
            Paste a FlowForge workbook or sheet JSON — or the whole reply from your AI agent. The
            JSON is extracted automatically (from a <code>```json</code> block if present) and
            imported as new sheets. Press {modKeyLabel}+Enter to import.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label
              htmlFor="json-import-source"
              className="text-xs font-medium text-muted-foreground"
            >
              JSON or agent reply
            </label>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="text-xs font-medium text-primary hover:underline"
              >
                Paste from clipboard
              </button>
              <button
                type="button"
                onClick={downloadImportJsonSchema}
                className="text-xs font-medium text-primary hover:underline"
              >
                Download JSON Schema
              </button>
            </div>
          </div>
          <Textarea
            id="json-import-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                handleImport();
              }
            }}
            rows={14}
            spellCheck={false}
            className="font-mono text-xs"
            placeholder={
              '{\n  "format": "flowforge-workbook",\n  "version": 1,\n  "exportedAt": "…",\n  "boards": [ … ]\n}'
            }
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={() => handleImport()} disabled={!canImport} className="gap-1.5">
            {source.trim() === '' ? (
              <ClipboardPaste className="size-4" />
            ) : (
              <Upload className="size-4" />
            )}
            Preview import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
