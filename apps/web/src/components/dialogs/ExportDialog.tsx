import {
  Boxes,
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  ImageDown,
  Presentation,
  Printer,
  Share2,
  Video,
  Workflow,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import {
  copyCanvasPngToClipboard,
  exportAllSheetsPdf,
  exportAltText,
  exportBoardCsv,
  exportBoardDrawio,
  exportBoardExcalidraw,
  exportBoardHtml,
  exportBoardMarkdown,
  exportBoardMermaid,
  exportBoardPdf,
  exportC4PlantUml,
  exportFramesPdf,
  exportFramesPptx,
  exportImage,
  exportNativeSvg,
  exportStoryPptx,
  exportStorySequence,
  exportStructurizrWorkspace,
  exportWorkbookJson,
  imageExportOptions,
  recordWalkthroughVideo,
  sheetSourceFromState,
} from '@/lib/actions';
import { buildBoardExport, formatBytes, measureJsonFile } from '@/lib/boardFile';
import {
  dataUrlByteLength,
  estimateEmbeddedSceneBytes,
  estimateImageBytes,
  type RenderedSample,
} from '@/lib/export/sizeEstimate';
import { buildMermaidExport } from '@/lib/mermaidInterop';
import { cn } from '@/lib/utils';
import {
  type CaptureScope,
  EXPORT_BACKGROUND_LABELS,
  EXPORT_BACKGROUNDS,
  type ExportTheme,
  getViewCommands,
  type ImageFormat,
} from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

type Scale = 1 | 2 | 3 | 4;
const SCALES: Scale[] = [1, 2, 3, 4];
const SCALE_LABELS: Record<Scale, string> = { 1: '1×', 2: '2×', 3: '3× HD', 4: '4× Ultra' };
const SCOPES: Array<{ value: CaptureScope; label: string }> = [
  { value: 'diagram', label: 'Entire diagram' },
  { value: 'viewport', label: 'Current screen' },
  { value: 'selection', label: 'Selection' },
];
const FORMATS: Array<{ value: ImageFormat; label: string }> = [
  { value: 'png', label: 'PNG' },
  { value: 'svg', label: 'SVG' },
  { value: 'jpeg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
];
const PADDINGS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'None' },
  { value: 48, label: 'Normal' },
  { value: 120, label: 'Wide' },
];
const THEMES: Array<{ value: ExportTheme; label: string }> = [
  { value: 'current', label: 'As shown' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

interface SegmentedProps<T extends string | number> {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  onChange: (value: T) => void;
}

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: SegmentedProps<T>): React.JSX.Element {
  const enabled = options.filter((option) => !option.disabled);
  const selectedEnabled = enabled.some((option) => option.value === value);

  /** Radio-group keys: arrows move to (and choose) the previous / next option. */
  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step || enabled.length === 0) return;
    event.preventDefault();
    const current = enabled.findIndex((option) => option.value === value);
    const next = enabled[(current + step + enabled.length) % enabled.length];
    onChange(next.value);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons[options.indexOf(next)]?.focus();
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div
        className="flex items-center gap-0.5 rounded-md bg-muted p-0.5"
        role="radiogroup"
        aria-label={label}
        onKeyDown={handleKeyDown}
      >
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            disabled={option.disabled}
            // One tab stop for the group: the chosen option (or the first one if none is).
            tabIndex={value === option.value || (!selectedEnabled && option === enabled[0]) ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'rounded px-2 py-0.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
              value === option.value
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ExportDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.exportDialogOpen);
  const setOpen = useUiStore((state) => state.setExportDialogOpen);
  const viewMode = useUiStore((state) => state.viewMode);
  const prefs = useUiStore((state) => state.exportPrefs);
  const setPrefs = useUiStore((state) => state.setExportPrefs);
  const boardName = useGraphStore((state) => state.boardName);
  const selectionCount = useGraphStore((state) => state.selection.nodeIds.length);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const stories = useGraphStore((state) => state.stories);
  const [copiedMermaid, setCopiedMermaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<(RenderedSample & { dataUrl: string }) | null>(null);
  const [pickedStoryId, setPickedStoryId] = useState('');
  const storyId = stories.some((story) => story.id === pickedStoryId)
    ? pickedStoryId
    : (stories[0]?.id ?? '');
  const frameCount = nodes.filter((node) => node.shape === 'frame').length;

  const is2d = viewMode === '2d';
  // Selection scope falls back to the whole diagram when nothing is selected.
  const scope: CaptureScope = prefs.scope === 'selection' && selectionCount === 0 ? 'diagram' : prefs.scope;
  const options = imageExportOptions({ scope });
  const canvasSize = open && is2d ? (getViewCommands().measureCapture?.(options) ?? null) : null;
  const outputWidth = canvasSize ? Math.round(canvasSize.width * prefs.scale) : 0;
  const outputHeight = canvasSize ? Math.round(canvasSize.height * prefs.scale) : 0;
  const canTransparent = prefs.format === 'png' || prefs.format === 'svg' || prefs.format === 'webp';
  const canEmbed = prefs.format === 'png' || prefs.format === 'svg';

  // Size of the sheet as .flowforge.json; also the basis for the embedded-diagram estimate.
  const jsonBytes = useMemo(() => {
    if (!open) return 0;
    const file = buildBoardExport({ ...sheetSourceFromState(), nodes, edges, stories });
    return measureJsonFile(JSON.stringify(file, null, 2), []).bytes;
  }, [open, nodes, edges, stories]);

  let outputSize: string | null = null;
  if (canvasSize) {
    const format = is2d ? prefs.format : 'png';
    const imageBytes = estimateImageBytes({
      format,
      width: outputWidth,
      height: outputHeight,
      sample: preview?.format === format ? preview : null,
      nodeCount: scope === 'selection' ? selectionCount : nodes.length,
      edgeCount: scope === 'selection' ? 0 : edges.length,
    });
    const sceneBytes = prefs.embedScene && canEmbed ? estimateEmbeddedSceneBytes(jsonBytes) : 0;
    outputSize = `${outputWidth} × ${outputHeight} px · ~${formatBytes(imageBytes + sceneBytes)}`;
  }

  function updatePrefs(patch: Partial<typeof prefs>): void {
    setPreview(null);
    setPrefs(patch);
  }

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

  async function handlePreview(): Promise<void> {
    const capture = getViewCommands().captureImage;
    if (!capture) return;
    // Rendered at 1× in the chosen format: a thumbnail, and a sample for the file-size estimate.
    const image = await capture(prefs.format, { ...options, scale: 1, embedScene: false });
    setPreview({
      dataUrl: image.dataUrl,
      format: prefs.format,
      bytes: dataUrlByteLength(image.dataUrl),
      width: image.width,
      height: image.height,
    });
  }

  async function handleCopyAltText(): Promise<void> {
    const { description } = exportAltText(options);
    try {
      await navigator.clipboard.writeText(description);
      toast.success('Copied alt text', { description });
    } catch (error) {
      toast.error('Could not copy the alt text', {
        description: error instanceof Error ? error.message : 'Clipboard access was refused.',
      });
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setPreview(null);
        setOpen(next);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="size-5 text-primary" />
            Export “{boardName || 'Sheet'}”
          </DialogTitle>
          <DialogDescription>
            Export clean high-resolution images, Excalidraw/Draw.io/Mermaid diagrams, reports, or your
            entire multi-sheet workbook.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Clean image export */}
          <section className="space-y-2.5 rounded-lg border bg-muted/20 p-3.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Image
            </h3>
            {!is2d && (
              <p className="text-xs text-muted-foreground">
                Switch to the 2D view for scope, format and size options. The 3D view exports a PNG
                of the current camera.
              </p>
            )}
            <Segmented
              label="Area"
              value={scope}
              options={SCOPES.map((item) => ({
                ...item,
                disabled: !is2d || (item.value === 'selection' && selectionCount === 0),
              }))}
              onChange={(value) => updatePrefs({ scope: value })}
            />
            <Segmented
              label="Format"
              value={prefs.format}
              options={FORMATS.map((item) => ({ ...item, disabled: !is2d && item.value !== 'png' }))}
              onChange={(value) => updatePrefs({ format: value })}
            />
            <Segmented
              label="Resolution"
              value={prefs.scale}
              options={SCALES.map((value) => ({ value, label: SCALE_LABELS[value] }))}
              onChange={(value) => updatePrefs({ scale: value })}
            />
            <Segmented
              label="Margin"
              value={prefs.padding}
              options={PADDINGS}
              onChange={(value) => updatePrefs({ padding: value })}
            />
            <Segmented
              label="Theme"
              value={prefs.theme}
              options={THEMES.map((item) => ({ ...item, disabled: !is2d }))}
              onChange={(value) => updatePrefs({ theme: value })}
            />
            <Segmented
              label="Background"
              value={prefs.background}
              options={EXPORT_BACKGROUNDS.map((value) => ({
                value,
                label: EXPORT_BACKGROUND_LABELS[value],
                disabled: !is2d,
              }))}
              onChange={(value) => updatePrefs({ background: value })}
            />
            <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 pt-1 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
                <span>Transparent background</span>
                <Switch
                  checked={prefs.transparent && canTransparent}
                  disabled={!canTransparent}
                  onCheckedChange={(checked) => updatePrefs({ transparent: checked })}
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
                <span>Comment &amp; warning badges</span>
                <Switch
                  checked={prefs.showBadges}
                  onCheckedChange={(checked) => updatePrefs({ showBadges: checked })}
                />
              </label>
              <label
                className="flex cursor-pointer items-center justify-between gap-2 text-xs"
                title="Stores the diagram inside the PNG / SVG so dropping the image back into FlowForge re-opens it as an editable sheet."
              >
                <span>Embed editable diagram</span>
                <Switch
                  checked={prefs.embedScene && canEmbed}
                  disabled={!canEmbed}
                  onCheckedChange={(checked) => updatePrefs({ embedScene: checked })}
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span
                title={
                  preview
                    ? 'Estimated from the rendered preview.'
                    : 'Rough estimate; render a preview for a closer figure.'
                }
              >
                {outputSize ? `Output about ${outputSize}` : 'Nothing to export yet'}
              </span>
              <span className="flex items-center gap-3">
                <button
                  type="button"
                  className="font-medium text-primary hover:underline disabled:opacity-50"
                  disabled={nodes.length === 0}
                  title="Copy a text description of the exported area for alt text"
                  onClick={() => void handleCopyAltText()}
                >
                  <Copy className="mr-1 inline size-3" aria-hidden />
                  Copy alt text
                </button>
                {is2d && (
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline disabled:opacity-50"
                    disabled={busy || !canvasSize}
                    onClick={() => void runExport(handlePreview)}
                  >
                    <Eye className="mr-1 inline size-3" aria-hidden />
                    {preview ? 'Refresh preview' : 'Preview'}
                  </button>
                )}
              </span>
            </div>
            {preview && (
              <div className="flex max-h-48 items-center justify-center overflow-hidden rounded-md border bg-[repeating-conic-gradient(#e5e7eb_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] p-2">
                <img src={preview.dataUrl} alt="Export preview" className="max-h-44 object-contain" />
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
              <Button
                variant="default"
                size="sm"
                className="gap-1.5"
                disabled={busy || (is2d && !canvasSize)}
                onClick={() => void runExport(() => exportImage(is2d ? prefs.format : 'png', { scope }))}
              >
                <ImageDown className="size-4" /> Download {is2d ? prefs.format.toUpperCase() : 'PNG'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={busy}
                onClick={() => void runExport(() => copyCanvasPngToClipboard({ scope }))}
              >
                <Camera className="size-4" /> Copy PNG
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={busy}
                title="Pure vector SVG drawn from the diagram data: small, sharp and editable in vector tools."
                onClick={() => void runExport(exportNativeSvg)}
              >
                <ImageDown className="size-4" /> Lightweight SVG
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

          {/* Slides & decks */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Slides &amp; Decks
            </h3>
            {stories.length > 0 && (
              <NativeSelect
                aria-label="Story to export"
                value={storyId}
                onChange={(event) => setPickedStoryId(event.target.value)}
                className="h-8 text-xs"
              >
                {stories.map((story) => (
                  <option key={story.id} value={story.id}>
                    {story.name} ({story.steps.length} step{story.steps.length === 1 ? '' : 's'})
                  </option>
                ))}
              </NativeSelect>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy || !is2d || !storyId}
                title={is2d ? undefined : 'Available in the 2D view'}
                onClick={() => void runExport(() => exportStoryPptx(storyId))}
              >
                <Presentation className="size-4 text-orange-600" /> Story as PowerPoint (.pptx)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy || !is2d || frameCount === 0}
                title={is2d ? undefined : 'Available in the 2D view'}
                onClick={() => void runExport(exportFramesPptx)}
              >
                <Presentation className="size-4 text-orange-600" /> Frames as PowerPoint (.pptx)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy || !is2d || frameCount === 0}
                title={is2d ? undefined : 'Available in the 2D view'}
                onClick={() => void runExport(exportFramesPdf)}
              >
                <Printer className="size-4" /> Frames as PDF deck
              </Button>
            </div>
          </section>

          {/* Code & models */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Code &amp; Models
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy}
                title="Every sheet as one Structurizr C4 workspace"
                onClick={() => void runExport(exportStructurizrWorkspace)}
              >
                <Boxes className="size-4 text-primary" /> Structurizr DSL, all sheets (.dsl)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy}
                onClick={() => void runExport(exportC4PlantUml)}
              >
                <Boxes className="size-4 text-sky-600" /> C4-PlantUML (.puml)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy || !storyId}
                title="The selected story as a Mermaid sequence diagram"
                onClick={() => void runExport(() => exportStorySequence(storyId, 'mermaid'))}
              >
                <Workflow className="size-4 text-emerald-600" /> Story sequence, Mermaid (.mmd)
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                disabled={busy || !storyId}
                title="The selected story as a PlantUML sequence diagram"
                onClick={() => void runExport(() => exportStorySequence(storyId, 'plantuml'))}
              >
                <Workflow className="size-4 text-sky-600" /> Story sequence, PlantUML (.puml)
              </Button>
            </div>
            {stories.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                Add a story to export it as slides or a sequence diagram.
              </p>
            )}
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
                onClick={() => {
                  setOpen(false);
                  useUiStore.getState().setJsonExportOpen(true);
                }}
              >
                <FileJson className="size-4" /> Current Sheet (.flowforge.json)…
                {jsonBytes > 0 && (
                  <span className="ml-auto text-[11px] font-normal text-muted-foreground">
                    ~{formatBytes(jsonBytes)}
                  </span>
                )}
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
