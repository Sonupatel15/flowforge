import {
  BookOpen,
  Box,
  ChevronDown,
  ClipboardPaste,
  Command,
  Download,
  Eye,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  HelpCircle,
  ImageDown,
  Link,
  ListOrdered,
  Monitor,
  Moon,
  Play,
  Printer,
  Share2,
  SlidersHorizontal,
  Square,
  Sun,
  Table2,
  Upload,
  UserRound,
  Workflow,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import { NamePromptDialog } from '@/components/dialogs/NamePromptDialog';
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
import {
  copyShareLink,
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
  importBoardFile,
  startCyclePreview,
  startPresentation,
} from '@/lib/actions';
import { PREVIEW_CYCLE_META, type PreviewCyclePreset } from '@/lib/flowAnalysis';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { type ThemePreference, useUiStore } from '@/store/uiStore';

import { BoardMenu } from './BoardMenu';
import { SearchBox } from './SearchBox';
import { WorkshopTimer } from './WorkshopTimer';

interface TopBarProps {
  readOnly: boolean;
}

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
};

function runReportExport(task: () => Promise<void>): void {
  task().catch((error: unknown) => {
    toast.error('Export failed', {
      description: error instanceof Error ? error.message : undefined,
    });
  });
}

function ThemeToggle(): React.JSX.Element {
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  let Icon = Monitor;
  if (theme === 'light') {
    Icon = Sun;
  } else if (theme === 'dark') {
    Icon = Moon;
  }
  return (
    <Tooltip
      content={`Theme: ${theme}`}
      description="Click to cycle between System, Light, and Dark themes."
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="size-8 shrink-0"
        onClick={() => setTheme(NEXT_THEME[theme])}
        aria-label={`Theme: ${theme}`}
      >
        <Icon className="size-4" />
      </Button>
    </Tooltip>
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

function PresentMenu({ readOnly }: TopBarProps): React.JSX.Element {
  const stories = useGraphStore((state) => state.stories);
  const cycles: PreviewCyclePreset[] = ['complete', 'feature', 'bug', 'revenue'];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="gap-1.5" aria-label="Preview">
          <Play /> <span className="hidden lg:inline">Preview</span>
          <ChevronDown className="opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Quick Cycle Previews</DropdownMenuLabel>
        {cycles.map((preset) => (
          <DropdownMenuItem key={preset} onSelect={() => startCyclePreview(preset)}>
            <Play />
            <span className="flex-1 truncate">{PREVIEW_CYCLE_META[preset].label}</span>
          </DropdownMenuItem>
        ))}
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
          </DropdownMenuItem>
        ))}
        {!readOnly && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => useUiStore.getState().setStoryEditorOpen(true)}>
              <ListOrdered /> Arrange preview order &amp; stories…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ExportMenu({ readOnly }: TopBarProps): React.JSX.Element {
  const fileInputRef = useRef<HTMLInputElement>(null);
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
          {!readOnly && (
            <>
              <DropdownMenuItem onSelect={() => useUiStore.getState().setMermaidDialogOpen(true)}>
                <FileCode2 /> Import Mermaid diagram…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => useUiStore.getState().setInfraImportOpen(true)}>
                <FileCode2 /> Import Docker Compose / OpenAPI…
              </DropdownMenuItem>
            </>
          )}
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
          <DropdownMenuItem onSelect={exportBoardJson}>
            <FileJson /> Export current sheet (.flowforge.json)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportWorkbookJson()}>
            <FolderArchive /> Export all sheets workbook (.json)
          </DropdownMenuItem>
          {!readOnly && (
            <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
              <Upload /> Import (.flowforge.json / .excalidraw / .drawio / .mmd)…
            </DropdownMenuItem>
          )}
          {!readOnly && (
            <DropdownMenuItem onSelect={() => useUiStore.getState().setJsonImportOpen(true)}>
              <ClipboardPaste /> Paste JSON / AI agent reply…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void copyShareLink()}>
            <Link /> Copy shareable link
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json,.excalidraw,.drawio,.xml,.mmd,.mermaid,.tf,.puml,.plantuml,.iuml,.dsl"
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
  const userName = useUiStore((state) => state.userName);
  const [nameDialogOpen, setNameDialogOpen] = useState(false);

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
            <Eye className="size-3" /> View only
          </Badge>
        )}
      </div>

      {/* Center: Search */}
      <div className="hidden min-w-[140px] max-w-xs flex-1 justify-center px-1 sm:flex">
        <SearchBox />
      </div>

      {/* Right: Tools, Guide, Commands, View, Export & User */}
      <div className="flex shrink-0 items-center gap-1.5">
        <WorkshopTimer />
        <Tooltip
          content="Platform Guide & Instructions"
          description="Step-by-step instructions explaining every tool, icon, shape, and workflow."
        >
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5 px-2.5 text-xs"
            aria-label="Platform Guide"
            onClick={() => useUiStore.getState().setGuideOpen(true)}
          >
            <BookOpen className="size-3.5 text-primary" />
            <span className="hidden lg:inline">Guide</span>
          </Button>
        </Tooltip>
        <Tooltip
          content="Command Palette (Ctrl+K)"
          description="Quickly insert any component, run actions, or search nodes across all sheets."
        >
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5 px-2.5 text-xs text-muted-foreground"
            aria-label="Commands"
            onClick={() => useUiStore.getState().setCommandPaletteOpen(true)}
          >
            <Command className="size-3.5" />
            <span className="hidden xl:inline">Commands</span>
          </Button>
        </Tooltip>
        <ViewToggle />
        <Tooltip
          content="Analyze Inputs & Outputs"
          description="View a structured I/O matrix and end-to-end flow chains across all nodes."
        >
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5 px-2.5"
            aria-label="Analyze I/O"
            onClick={() => useUiStore.getState().setAnalysisOpen(true)}
          >
            <Table2 className="size-3.5" />
            <span className="hidden 2xl:inline">Analyze I/O</span>
          </Button>
        </Tooltip>
        <PresentMenu readOnly={readOnly} />
        <ExportMenu readOnly={readOnly} />
        <div className="mx-0.5 h-5 w-px shrink-0 bg-border" />
        <ThemeToggle />
        <Tooltip
          content="Keyboard Shortcuts (?)"
          description="View the quick keyboard shortcut reference."
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-8 shrink-0"
            onClick={() => useUiStore.getState().setHelpOpen(true)}
            aria-label="Keyboard shortcuts"
          >
            <HelpCircle className="size-4" />
          </Button>
        </Tooltip>
        {!readOnly && (
          <Tooltip
            content={userName ? `Signed in as ${userName}` : 'Set your display name'}
            description="Your name is recorded as the author on nodes and comments you create."
          >
            <Button
              variant="ghost"
              size="sm"
              className="h-8 max-w-[130px] shrink-0 gap-1.5 px-2"
              onClick={() => setNameDialogOpen(true)}
              aria-label="Change your name"
            >
              <UserRound className="size-4 shrink-0" />
              <span className="hidden truncate 2xl:inline">{userName || 'Set name'}</span>
            </Button>
          </Tooltip>
        )}
      </div>
      <NamePromptDialog open={nameDialogOpen} onOpenChange={setNameDialogOpen} />
    </header>
  );
}
