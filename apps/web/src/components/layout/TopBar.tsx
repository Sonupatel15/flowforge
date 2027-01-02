import {
  BookOpen,
  Box,
  Boxes,
  Camera,
  ChevronDown,
  Circle,
  ClipboardPaste,
  Command,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileDown,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  FolderOpen,
  HelpCircle,
  ImageDown,
  Layers,
  LayoutTemplate,
  ListOrdered,
  Lock,
  Monitor,
  Moon,
  MoreHorizontal,
  Pencil,
  Play,
  Presentation,
  Printer,
  Replace,
  Route,
  Save,
  Share2,
  SlidersHorizontal,
  Square,
  Sun,
  Table2,
  Trash2,
  Unlock,
  Upload,
  UserRound,
  Video,
  Workflow,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import { NamePromptDialog } from '@/components/dialogs/NamePromptDialog';
import { TextPromptDialog } from '@/components/dialogs/TextPromptDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip } from '@/components/ui/tooltip';
import { useSheetAccess } from '@/hooks/useSheetAccess';
import {
  copyCanvasPngToClipboard,
  deleteStory,
  duplicateStory,
  exportBoardCsv,
  exportBoardDrawio,
  exportBoardExcalidraw,
  exportBoardHtml,
  exportBoardJson,
  exportBoardMarkdown,
  exportBoardMermaid,
  exportBoardPdf,
  exportC4PlantUml,
  exportFramesPdf,
  exportFramesPptx,
  exportImage,
  exportNativeSvg,
  exportStoryPptx,
  exportStructurizrWorkspace,
  exportWorkbookJson,
  importBoardFile,
  openLocalJsonFile,
  openWalkthroughLibrary,
  renameStory,
  saveToLinkedFile,
  startCyclePreview,
  startFlowPreview,
  startPresentation,
  startSelectionPreview,
  toggleSheetLock,
} from '@/lib/actions';
import { canOpenLocalFiles, useLinkedFileStore } from '@/lib/fileAccess';
import { PREVIEW_CYCLE_META, type PreviewCyclePreset } from '@/lib/flowAnalysis';
import { detectFlows, type FlowGroup } from '@/lib/flowStories';
import { useSessionStore } from '@/lib/session';
import { exportStory, startStoryRecording } from '@/lib/storyTools';
import { cn, modKeyLabel } from '@/lib/utils';
import {
  type CaptureScope,
  EXPORT_BACKGROUND_LABELS,
  EXPORT_BACKGROUNDS,
  type ExportBackground,
} from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { usePlatformUiStore } from '@/store/platformUiStore';
import { type ThemePreference, useUiStore } from '@/store/uiStore';

import { AccountMenu } from './AccountMenu';
import { AppConnectivity } from './AppConnectivity';
import { BoardMenu } from './BoardMenu';
import { CollaborateMenu } from './CollaborateMenu';
import { SearchBox } from './SearchBox';
import { VotingSessionControl } from './VotingSessionControl';
import { WorkshopTimer } from './WorkshopTimer';

interface TopBarProps {
  readOnly: boolean;
}

function runReportExport(task: () => Promise<void>): void {
  task().catch((error: unknown) => {
    toast.error('Export failed', {
      description: error instanceof Error ? error.message : undefined,
    });
  });
}

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: typeof Monitor }> = [
  { value: 'system', label: 'System theme', icon: Monitor },
  { value: 'light', label: 'Light theme', icon: Sun },
  { value: 'dark', label: 'Dark theme', icon: Moon },
];

/**
 * Less frequent tools in one menu, so the bar never needs scrolling: command palette,
 * I/O analysis, theme and keyboard shortcuts.
 */
function MoreMenu({ showNameItem }: { showNameItem: boolean }): React.JSX.Element {
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  return (
    <>
      <DropdownMenu>
        <Tooltip content="More" description="Command palette, find & replace, panels, theme and shortcuts.">
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="size-8 shrink-0" aria-label="More tools">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onSelect={() => useUiStore.getState().setCommandPaletteOpen(true)}>
            <Command /> Command palette
            <DropdownMenuShortcut>Ctrl+K</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => useUiStore.getState().setFindReplaceOpen(true)}>
            <Replace /> Find &amp; replace
            <DropdownMenuShortcut>Ctrl+H</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => useUiStore.getState().openArchitecturePanel()}>
            <Boxes /> Architecture (model, views, ADRs, drafts, code)
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              useUiStore.getState().setLayersPanelOpen(!useUiStore.getState().layersPanelOpen)
            }
          >
            <Layers /> Layers panel
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openWalkthroughLibrary()}>
            <Video /> Recorded walkthroughs…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => useUiStore.getState().setAnalysisOpen(true)}>
            <Table2 /> Analyze inputs &amp; outputs
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => useUiStore.getState().setHelpOpen(true)}>
            <HelpCircle /> Keyboard shortcuts
            <DropdownMenuShortcut>?</DropdownMenuShortcut>
          </DropdownMenuItem>
          {showNameItem && (
            <DropdownMenuItem onSelect={() => setNameDialogOpen(true)}>
              <UserRound /> Display name…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Theme</DropdownMenuLabel>
          {THEME_OPTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <DropdownMenuItem
                key={option.value}
                role="menuitemradio"
                aria-checked={theme === option.value}
                onSelect={(event) => {
                  event.preventDefault();
                  setTheme(option.value);
                }}
                className={cn(theme === option.value && 'bg-primary/10 text-primary')}
              >
                <Icon /> {option.label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <NamePromptDialog open={nameDialogOpen} onOpenChange={setNameDialogOpen} />
    </>
  );
}

/** Lock indicator for the whole sheet: a closed lock while locked, an open one otherwise. */
function SheetLockControl(): React.JSX.Element {
  const boardLocked = useGraphStore((state) => state.boardLocked);
  return (
    <Tooltip content={boardLocked ? 'Sheet locked' : 'Sheet unlocked'} description={`${modKeyLabel}+Shift+L`}>
      <Button
        variant={boardLocked ? 'secondary' : 'ghost'}
        size="icon-sm"
        className={cn(
          'size-8 shrink-0',
          boardLocked && 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300',
        )}
        aria-label="Lock sheet"
        aria-pressed={boardLocked}
        onClick={() => void toggleSheetLock()}
      >
        {boardLocked ? <Lock className="size-4" /> : <Unlock className="size-4" />}
      </Button>
    </Tooltip>
  );
}

/** File name of the local file this sheet saves back to, with an unsaved-changes dot. */
function LinkedFileIndicator(): React.JSX.Element | null {
  const boardId = useGraphStore((state) => state.boardId);
  const linkedBoardId = useLinkedFileStore((state) => state.boardId);
  const handle = useLinkedFileStore((state) => state.handle);
  const dirty = useLinkedFileStore((state) => state.dirty);
  if (!handle || linkedBoardId !== boardId) {
    return null;
  }
  return (
    <Tooltip
      content={dirty ? 'Unsaved changes' : 'Saved to local file'}
      description={`${handle.name} — ${modKeyLabel}+S saves the sheet back to this file.`}
    >
      <button
        type="button"
        onClick={() => void saveToLinkedFile()}
        className="inline-flex max-w-[180px] shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Save className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">{handle.name}</span>
        {dirty && <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-label="Unsaved changes" />}
      </button>
    </Tooltip>
  );
}

/** Tiny preview of an image background pattern. */
function BackgroundSwatch({ pattern }: { pattern: ExportBackground }): React.JSX.Element {
  let backgroundImage: string | undefined;
  if (pattern === 'dots') {
    backgroundImage = 'radial-gradient(currentColor 0.8px, transparent 0.8px)';
  } else if (pattern === 'grid') {
    backgroundImage =
      'linear-gradient(currentColor 0.5px, transparent 0.5px), linear-gradient(90deg, currentColor 0.5px, transparent 0.5px)';
  }
  return (
    <span
      aria-hidden
      className="size-3 shrink-0 rounded-sm border border-current/40 opacity-70"
      style={{ backgroundImage, backgroundSize: '4px 4px' }}
    />
  );
}

const SCREENSHOT_SCOPES: Array<{ scope: CaptureScope; label: string }> = [
  { scope: 'viewport', label: 'Current screen' },
  { scope: 'diagram', label: 'Entire diagram' },
  { scope: 'selection', label: 'Selection only' },
];

/**
 * One-click screenshots: copy or download the visible area, the whole diagram or the selection,
 * with or without the dot / grid pattern behind it (remembered with the export settings).
 */
function ScreenshotMenu(): React.JSX.Element {
  const viewMode = useUiStore((state) => state.viewMode);
  const selectionCount = useGraphStore((state) => state.selection.nodeIds.length);
  const background = useUiStore((state) => state.exportPrefs.background);
  const optionsFor = (scope: CaptureScope) => ({
    scope,
    nodeIds: scope === 'selection' ? useGraphStore.getState().selection.nodeIds : undefined,
  });
  return (
    <DropdownMenu>
      <Tooltip content="Screenshot" description="Copy or download a clean image of the screen, diagram or selection.">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-8 shrink-0"
            aria-label="Screenshot"
            disabled={viewMode !== '2d'}
          >
            <Camera className="size-4" />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Background</DropdownMenuLabel>
        {/* Menu items (not plain buttons) so arrow keys reach them; picking keeps the menu open. */}
        <div className="mx-2 mb-1.5 flex rounded-md bg-muted p-0.5" role="group" aria-label="Image background">
          {EXPORT_BACKGROUNDS.map((value) => (
            <DropdownMenuItem
              key={value}
              role="menuitemradio"
              aria-checked={background === value}
              onSelect={(event) => {
                event.preventDefault();
                useUiStore.getState().setExportPrefs({ background: value });
              }}
              className={cn(
                'flex-1 justify-center gap-1 rounded px-2 py-1 text-xs font-medium text-muted-foreground focus:bg-background/70',
                background === value && 'bg-background text-foreground shadow-sm',
              )}
            >
              <BackgroundSwatch pattern={value} />
              {EXPORT_BACKGROUND_LABELS[value]}
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Copy to clipboard (PNG)</DropdownMenuLabel>
        {SCREENSHOT_SCOPES.map((item) => (
          <DropdownMenuItem
            key={`copy-${item.scope}`}
            disabled={item.scope === 'selection' && selectionCount === 0}
            onSelect={() => void copyCanvasPngToClipboard(optionsFor(item.scope))}
          >
            <Copy /> {item.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Download PNG</DropdownMenuLabel>
        {SCREENSHOT_SCOPES.map((item) => (
          <DropdownMenuItem
            key={`download-${item.scope}`}
            disabled={item.scope === 'selection' && selectionCount === 0}
            onSelect={() => void exportImage('png', optionsFor(item.scope))}
          >
            <ImageDown /> {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ViewToggle(): React.JSX.Element {
  const viewMode = useUiStore((state) => state.viewMode);
  const setViewMode = useUiStore((state) => state.setViewMode);
  return (
    <div className="flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="2D or 3D view">
      {(['2d', '3d'] as const).map((mode) => (
        <Tooltip key={mode} content={mode === '2d' ? '2D editor (G)' : '3D explain view (G)'}>
          <button
            type="button"
            role="radio"
            aria-checked={viewMode === mode}
            onClick={() => setViewMode(mode)}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold uppercase text-muted-foreground transition-colors',
              viewMode === mode && 'bg-background text-foreground shadow-sm',
            )}
          >
            {mode === '2d' ? <Square className="size-3.5" /> : <Box className="size-3.5" />}
            {mode}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

interface StoryRowActionProps {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  destructive?: boolean;
  onClick: () => void;
}

/** Small icon button inside a story's menu row that acts without starting the preview. */
function StoryRowAction({
  label,
  icon: Icon,
  destructive,
  onClick,
}: StoryRowActionProps): React.JSX.Element {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cn(
        'rounded p-1 text-muted-foreground',
        destructive
          ? 'hover:bg-destructive/10 hover:text-destructive'
          : 'hover:bg-foreground/10 hover:text-foreground',
      )}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onClick();
      }}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

function PresentMenu({ readOnly }: TopBarProps): React.JSX.Element {
  const stories = useGraphStore((state) => state.stories);
  const cycles: PreviewCyclePreset[] = ['complete', 'feature', 'bug', 'revenue'];
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [namingRecording, setNamingRecording] = useState(false);
  // Read when the menu opens (not subscribed), so dragging cards does not re-render the top bar.
  const [flows, setFlows] = useState<FlowGroup[]>([]);
  const [selectedCount, setSelectedCount] = useState(0);

  function handleOpenChange(next: boolean): void {
    if (next) {
      const { nodes, edges, selection } = useGraphStore.getState();
      setFlows(detectFlows(nodes, edges));
      setSelectedCount(selection.nodeIds.length);
    }
    setMenuOpen(next);
  }

  return (
    <>
    <DropdownMenu open={menuOpen} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="gap-1.5" aria-label="Preview">
          <Play /> <span className="hidden lg:inline">Preview</span>
          <ChevronDown className="opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Quick Cycle Previews</DropdownMenuLabel>
        {cycles.map((preset) => (
          <DropdownMenuItem key={preset} onSelect={() => startCyclePreview(preset)}>
            <Play />
            <span className="flex-1 truncate">{PREVIEW_CYCLE_META[preset].label}</span>
          </DropdownMenuItem>
        ))}
        {selectedCount >= 2 && (
          <DropdownMenuItem onSelect={() => startSelectionPreview()}>
            <Play />
            <span className="flex-1 truncate">Preview selected flow</span>
            <DropdownMenuShortcut>{selectedCount} items</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        {flows.length >= 2 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Flows on this sheet ({flows.length})</DropdownMenuLabel>
            {flows.map((flow) => (
              <DropdownMenuItem
                key={flow.id}
                title="Main path first, then each branch"
                onSelect={() => startFlowPreview(flow.nodeIds, flow.name)}
              >
                <Play />
                <span className="flex-1 truncate">{flow.name}</span>
                <DropdownMenuShortcut>{flow.nodeIds.length} cards</DropdownMenuShortcut>
              </DropdownMenuItem>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Custom Stories</DropdownMenuLabel>
        {stories.length === 0 && (
          <DropdownMenuItem disabled>No custom stories yet</DropdownMenuItem>
        )}
        {stories.map((story) => (
          <DropdownMenuItem key={story.id} onSelect={() => startPresentation(story.id)}>
            <Play />
            <span className="flex-1 truncate">{story.name}</span>
            <DropdownMenuShortcut>{story.steps.length} steps</DropdownMenuShortcut>
            {story.steps.length > 0 && (
              <span className="-mr-1 flex items-center">
                <StoryRowAction
                  label={`Show story “${story.name}” on the canvas as a numbered path`}
                  icon={Route}
                  onClick={() => {
                    setMenuOpen(false);
                    useUiStore.getState().setStoryPath({ name: story.name, steps: story.steps });
                  }}
                />
                <StoryRowAction
                  label={`Export story “${story.name}” as PDF`}
                  icon={FileDown}
                  onClick={() => {
                    setMenuOpen(false);
                    void exportStory(story.id, 'print');
                  }}
                />
                <StoryRowAction
                  label={`Export story “${story.name}” as slides (HTML)`}
                  icon={Presentation}
                  onClick={() => {
                    setMenuOpen(false);
                    void exportStory(story.id, 'slides');
                  }}
                />
                <StoryRowAction
                  label={`Export story “${story.name}” as PowerPoint`}
                  icon={FileDown}
                  onClick={() => {
                    setMenuOpen(false);
                    void exportStoryPptx(story.id);
                  }}
                />
              </span>
            )}
            {!readOnly && (
              <span className="-mr-1 flex items-center">
                <StoryRowAction
                  label={`Rename story “${story.name}”`}
                  icon={Pencil}
                  onClick={() => {
                    setMenuOpen(false);
                    setRenaming({ id: story.id, name: story.name });
                  }}
                />
                <StoryRowAction
                  label={`Duplicate story “${story.name}”`}
                  icon={Copy}
                  onClick={() => void duplicateStory(story.id)}
                />
                <StoryRowAction
                  label={`Delete story “${story.name}”`}
                  icon={Trash2}
                  destructive
                  onClick={() => void deleteStory(story.id)}
                />
              </span>
            )}
          </DropdownMenuItem>
        ))}
        {!readOnly && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => useUiStore.getState().setStoryEditorOpen(true)}>
              <ListOrdered /> Arrange preview order &amp; stories…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNamingRecording(true)}>
              <Circle className="fill-red-500 text-red-500" /> Record a story from clicks…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    <TextPromptDialog
      open={renaming !== null}
      title="Rename story"
      label="Story name"
      initialValue={renaming?.name ?? ''}
      confirmLabel="Rename"
      onConfirm={(name) => {
        if (renaming) {
          void renameStory(renaming.id, name);
        }
      }}
      onOpenChange={(open) => {
        if (!open) {
          setRenaming(null);
        }
      }}
    />
    <TextPromptDialog
      open={namingRecording}
      title="Record a story from clicks"
      description="After you start, click cards and connections in order; each click adds a step. Press Done to save or Esc to cancel."
      label="Story name"
      initialValue={`Story ${stories.length + 1}`}
      confirmLabel="Start recording"
      onConfirm={(name) => startStoryRecording({ name })}
      onOpenChange={setNamingRecording}
    />
    </>
  );
}

function ExportMenu({ readOnly }: TopBarProps): React.JSX.Element {
  const viewMode = useUiStore((state) => state.viewMode);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1.5" aria-label="Export">
            <Download /> <span className="hidden lg:inline">Export</span>
            <ChevronDown className="opacity-70" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuItem onSelect={() => useUiStore.getState().setExportDialogOpen(true)}>
            <SlidersHorizontal /> Export Center (4× PNG, SVG, Interop)…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Visual diagram</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => void exportImage('png', { scale: 3 })}>
            <ImageDown /> PNG (3×)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportImage('png', { scale: 4 })}>
            <ImageDown /> PNG (4×)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportImage('svg')} disabled={viewMode === '3d'}>
            <ImageDown /> Vector SVG
            {viewMode === '3d' && <DropdownMenuShortcut>2D only</DropdownMenuShortcut>}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportNativeSvg()}>
            <ImageDown /> Lightweight SVG (pure vector)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportFramesPptx()} disabled={viewMode === '3d'}>
            <Presentation /> Frames as PowerPoint (.pptx)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportFramesPdf()} disabled={viewMode === '3d'}>
            <FileDown /> Frames as PDF deck
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Diagram tools (Excalidraw / Draw.io / Mermaid)</DropdownMenuLabel>
          <DropdownMenuItem onSelect={exportBoardExcalidraw}>
            <Share2 /> Export as Excalidraw (.excalidraw)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={exportBoardDrawio}>
            <FileCode2 /> Export as Draw.io (.drawio)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={exportBoardMermaid}>
            <FileCode2 /> Export as Mermaid (.mmd)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportStructurizrWorkspace()}>
            <FileCode2 /> Structurizr DSL, all sheets (.dsl)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportC4PlantUml()}>
            <FileCode2 /> C4-PlantUML (.puml)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Presentation &amp; reports</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => runReportExport(exportBoardHtml)}>
            <FileCode2 /> Interactive HTML report (.html)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => runReportExport(exportBoardPdf)}>
            <Printer /> Print / Save as PDF
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={exportBoardMarkdown}>
            <FileText /> Markdown report (.md)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={exportBoardCsv}>
            <FileSpreadsheet /> Spreadsheet (.csv)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Sheets &amp; Workbook</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => useUiStore.getState().setJsonExportOpen(true)}>
            <Save /> Save sheet as JSON… (location, size, options)
            <DropdownMenuShortcut>{modKeyLabel}+S</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportBoardJson()}>
            <FileJson /> Quick download current sheet (.flowforge.json)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportWorkbookJson()}>
            <FolderArchive /> Export all sheets workbook (.json)
          </DropdownMenuItem>
          {!readOnly && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => usePlatformUiStore.getState().setSaveTemplateOpen(true)}>
                <LayoutTemplate /> Save sheet as template…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/** Bringing diagrams in: files, a local file to save back to, pasted JSON, Mermaid and infra code. */
function ImportMenu(): React.JSX.Element {
  const fileInputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <DropdownMenu>
        <Tooltip content="Import" description="Open a file, paste JSON from an AI agent, or generate a sheet from Mermaid or infrastructure code.">
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1.5" aria-label="Import">
              <Upload /> <span className="hidden lg:inline">Import</span>
              <ChevronDown className="opacity-70" />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>Files</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
            <Upload />
            <span className="flex-1">
              Import file…
              <span className="block text-[11px] text-muted-foreground">
                .flowforge.json, .excalidraw, .drawio, .mmd, PNG / SVG with diagram
              </span>
            </span>
          </DropdownMenuItem>
          {canOpenLocalFiles() && (
            <DropdownMenuItem onSelect={() => void openLocalJsonFile()}>
              <FolderOpen /> Open local file (saves back with {modKeyLabel}+S)…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Generate a sheet</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => useUiStore.getState().setJsonImportOpen(true)}>
            <ClipboardPaste /> Paste JSON / AI agent reply…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => useUiStore.getState().setMermaidDialogOpen(true)}>
            <FileCode2 /> Mermaid diagram…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => useUiStore.getState().setInfraImportOpen(true)}>
            <Boxes />
            <span className="flex-1">
              Infrastructure &amp; API code…
              <span className="block text-[11px] text-muted-foreground">
                Docker Compose, Kubernetes, Terraform, OpenAPI, C4
              </span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json,.excalidraw,.drawio,.xml,.mmd,.mermaid,.tf,.puml,.plantuml,.iuml,.dsl,.png,.svg"
        className="hidden"
        aria-hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) {
            void importBoardFile(file);
          }
        }}
      />
    </>
  );
}

export function TopBar({ readOnly }: TopBarProps): React.JSX.Element {
  const canCommentOnly = useSheetAccess().grant?.permission === 'comment';
  const authEnabled = useSessionStore((state) => state.auth?.enabled ?? false);
  const signedIn = useSessionStore((state) => state.user !== null);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 overflow-x-auto overflow-y-hidden border-b bg-background px-2 sm:px-3">
      {/* Left: Brand & Board Selector */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="flex shrink-0 items-center gap-2 pr-0.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Workflow className="size-4.5" aria-hidden />
          </div>
          <span className="hidden text-base font-bold tracking-tight 2xl:inline">FlowForge</span>
        </div>
        <BoardMenu readOnly={readOnly} />
        {readOnly && (
          <Badge variant="secondary" className="shrink-0 gap-1">
            <Eye className="size-3" /> {canCommentOnly ? 'View & comment' : 'View only'}
          </Badge>
        )}
        {!readOnly && <SheetLockControl />}
        <LinkedFileIndicator />
      </div>

      {/* Center: Search */}
      <div className="hidden min-w-[140px] max-w-xs flex-1 justify-center px-1 sm:flex">
        <SearchBox readOnly={readOnly} />
      </div>

      {/* Right: guide, collaboration, view, present, import / export / share, more, account */}
      <div className="flex shrink-0 items-center gap-1.5">
        <Tooltip content="Platform Guide & instructions" description="How every tool works, with examples.">
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-1.5 px-2 text-primary"
            aria-label="Platform Guide and instructions"
            onClick={() => useUiStore.getState().setGuideOpen(true)}
          >
            <BookOpen className="size-4" />
            <span className="hidden text-xs xl:inline">Guide</span>
          </Button>
        </Tooltip>
        <CollaborateMenu readOnly={readOnly} />
        {/* Live chips: only visible while a vote or the timer is running. */}
        <VotingSessionControl readOnly={readOnly} />
        <WorkshopTimer />
        <AppConnectivity />
        <div className="mx-0.5 h-5 w-px shrink-0 bg-border" />
        <ScreenshotMenu />
        <ViewToggle />
        <PresentMenu readOnly={readOnly} />
        {!readOnly && <ImportMenu />}
        <ExportMenu readOnly={readOnly} />
        <Tooltip
          content="Share"
          description={
            signedIn
              ? 'Invite people by email to view, comment or edit this sheet together.'
              : 'Copy a link to this sheet. Sign in to collaborate live.'
          }
        >
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5 px-2.5"
            aria-label="Share"
            onClick={() => usePlatformUiStore.getState().setShareDialogOpen(true)}
          >
            <Share2 className="size-3.5" />
            <span className="hidden lg:inline">Share</span>
          </Button>
        </Tooltip>
        <div className="mx-0.5 h-5 w-px shrink-0 bg-border" />
        <MoreMenu showNameItem={authEnabled && !signedIn && !readOnly} />
        <AccountMenu readOnly={readOnly} />
      </div>
    </header>
  );
}
