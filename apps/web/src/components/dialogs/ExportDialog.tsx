import {
  Camera,
  Check,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  ImageDown,
  Printer,
  Share2,
  Video,
} from 'lucide-react';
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
import { Switch } from '@/components/ui/switch';
import {
  copyCanvasPngToClipboard,
  exportAllSheetsPdf,
  exportBoardCsv,
  exportBoardDrawio,
  exportBoardExcalidraw,
  exportBoardHtml,
  exportBoardJson,
  exportBoardMarkdown,
  exportBoardMermaid,
  exportBoardPdf,
  exportImage,
  exportWorkbookJson,
  recordWalkthroughVideo,
} from '@/lib/actions';
import { buildMermaidExport } from '@/lib/mermaidInterop';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const SCALE_LABELS: Record<2 | 3 | 4, string> = { 2: '2×', 3: '3× HD', 4: '4× Ultra' };

export function ExportDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.exportDialogOpen);
  const setOpen = useUiStore((state) => state.setExportDialogOpen);
  const viewMode = useUiStore((state) => state.viewMode);
  const boardName = useGraphStore((state) => state.boardName);
  const [pngScale, setPngScale] = useState<2 | 3 | 4>(3);
  const [transparent, setTransparent] = useState(false);
  const [copiedMermaid, setCopiedMermaid] = useState(false);
  const [busy, setBusy] = useState(false);

  /** Runs one export at a time so slow captures can't be double-triggered. */
  async function runExport(task: () => void | Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (error) {
      toast.error('Export failed', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyMermaid(): Promise<void> {
    const { nodes, edges } = useGraphStore.getState();
    const code = buildMermaidExport(nodes, edges);
    try {
      await navigator.clipboard.writeText(code);
      setCopiedMermaid(true);
      toast.success('Copied Mermaid flowchart to clipboard');
      window.setTimeout(() => setCopiedMermaid(false), 1800);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="size-5 text-primary" />
            Export “{boardName || 'Sheet'}”
          </DialogTitle>
          <DialogDescription>
            Export high-resolution images, Excalidraw/Draw.io/Mermaid diagrams, reports, or your
            entire multi-sheet workbook.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* High-Quality Image Export */}
          <section className="space-y-2.5 rounded-lg border bg-muted/20 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                High-Quality Visual Image
              </h3>
              <div className="flex items-center gap-1 rounded-md bg-muted p-0.5">
                {([2, 3, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={pngScale === s}
                    onClick={() => setPngScale(s)}
                    className={cn(
                      'rounded px-2 py-0.5 text-xs font-semibold transition-colors',
                      pngScale === s
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {SCALE_LABELS[s]}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex cursor-pointer items-center justify-between text-xs">
              <span>Transparent background</span>
              <Switch checked={transparent} onCheckedChange={setTransparent} />
            </label>
            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
              <Button
                variant="default"
                size="sm"
                className="gap-1.5"
                disabled={busy}
                onClick={() =>
                  void runExport(() => exportImage('png', { scale: pngScale, transparent }))
                }
              >
                <ImageDown className="size-4" /> PNG ({pngScale}×)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={busy}
                onClick={() => void runExport(copyCanvasPngToClipboard)}
              >
                <Camera className="size-4" /> Copy PNG
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={busy || viewMode === '3d'}
                title={viewMode === '3d' ? 'SVG export is available in the 2D view' : undefined}
                onClick={() => void runExport(() => exportImage('svg', { transparent }))}
              >
                <ImageDown className="size-4" /> Vector SVG
              </Button>
            </div>
          </section>

          {/* Diagram Interoperability (Excalidraw, Draw.io, Mermaid) */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Diagram Tools &amp; Code Interop
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={exportBoardExcalidraw}
              >
                <Share2 className="size-4 text-primary" /> Excalidraw (.excalidraw)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={exportBoardDrawio}
              >
                <FileCode2 className="size-4 text-sky-600" /> Draw.io / Diagrams.net (.drawio)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={exportBoardMermaid}
              >
                <FileCode2 className="size-4 text-emerald-600" /> Mermaid Flowchart (.mmd)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={() => void handleCopyMermaid()}
              >
                {copiedMermaid ? (
                  <Check className="size-4 text-emerald-600" />
                ) : (
                  <Copy className="size-4" />
                )}
                {copiedMermaid ? 'Copied Mermaid!' : 'Copy Mermaid code'}
              </Button>
            </div>
          </section>

          {/* Reports & Backup */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Reports &amp; Workbook Backup
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy}
                onClick={() => void runExport(exportBoardHtml)}
              >
                <FileCode2 className="size-4" /> Interactive HTML Report
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy}
                onClick={() => void runExport(exportBoardPdf)}
              >
                <Printer className="size-4" /> Print / Save as PDF
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={exportBoardMarkdown}
              >
                <FileText className="size-4" /> Markdown (.md)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={exportBoardCsv}
              >
                <FileSpreadsheet className="size-4" /> CSV Spreadsheet (.csv)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={exportBoardJson}
              >
                <FileJson className="size-4" /> Current Sheet (.flowforge.json)
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="justify-start gap-2"
                disabled={busy}
                onClick={() => void runExport(exportWorkbookJson)}
              >
                <FolderArchive className="size-4 text-primary" /> All Sheets Workbook (.json)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy}
                onClick={() => void runExport(exportAllSheetsPdf)}
              >
                <Printer className="size-4 text-primary" /> All Sheets Multi-Page PDF
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={() => {
                  setOpen(false);
                  void recordWalkthroughVideo();
                }}
              >
                <Video className="size-4 text-rose-500" /> Record Walkthrough (.webm)
              </Button>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
