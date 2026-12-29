import type { Board } from '@flowforge/shared';
import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRightLeft,
  Boxes,
  Camera,
  Contrast,
  Download,
  Eye,
  FileCode2,
  FileJson,
  FolderOpen,
  GitCompare,
  Grid2x2Check,
  History,
  Layers,
  LayoutTemplate,
  Link,
  ListTree,
  Lock,
  Maximize,
  Moon,
  Orbit,
  Paintbrush,
  PenTool,
  Plus,
  Presentation,
  RectangleHorizontal,
  Replace,
  Route,
  Rows3,
  Scaling,
  Search,
  ShieldAlert,
  Sparkles,
  Square as SquareIcon,
  Unlock,
  Video,
} from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { RoleAvatar } from '@/components/details/AppearancePicker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  addStencilNode,
  copyCanvasPngToClipboard,
  copyStyle,
  createBoard,
  exportBoardExcalidraw,
  exportC4PlantUml,
  exportFramesPdf,
  exportFramesPptx,
  exportNativeSvg,
  exportStructurizrWorkspace,
  makeSameSize,
  openLocalJsonFile,
  openWalkthroughLibrary,
  pasteStyle,
  rerouteAllConnections,
  revealNode,
  runAutoLayout,
  runPackLayout,
  runRadialLayout,
  runSwimlaneLayout,
  runTidyUp,
  startFramePresentation,
  startWalkthroughRecording,
  toggleEdgeLock,
  toggleSheetLock,
  unlockAllNodes,
} from '@/lib/actions';
import { api } from '@/lib/api';
import { canOpenLocalFiles } from '@/lib/fileAccess';
import { navigateToBoard } from '@/lib/router';
import { SYSTEM_DESIGN_STENCILS } from '@/lib/systemDesignLibrary';
import { cn, modKeyLabel, nextSheetName } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { useModelViewStore } from '@/store/modelViewStore';
import { usePlatformUiStore } from '@/store/platformUiStore';
import { useUiStore } from '@/store/uiStore';
import { useViewAidsStore } from '@/store/viewAidsStore';

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  group: 'Action' | 'Add Component' | 'Jump to Node';
  icon?: React.ReactNode;
  run: () => void;
}

const DEFAULT_VISIBLE = 14;
const MAX_VISIBLE = 24;
const CROSS_SHEET_TIMEOUT_MS = 5000;

/** Navigates to another sheet and reveals the node once that sheet has actually loaded. */
function revealNodeOnSheet(boardId: string, nodeId: string, readOnly: boolean): void {
  const isLoaded = (): boolean => {
    const state = useGraphStore.getState();
    return state.boardId === boardId && state.nodes.some((node) => node.id === nodeId);
  };
  let timeoutId = 0;
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    unsubscribe();
    window.clearTimeout(timeoutId);
    // Give the editor a frame to mount and register its view commands.
    window.setTimeout(() => revealNode(nodeId), 120);
  };
  const unsubscribe = useGraphStore.subscribe(() => {
    if (isLoaded()) finish();
  });
  timeoutId = window.setTimeout(unsubscribe, CROSS_SHEET_TIMEOUT_MS);
  navigateToBoard(boardId, { readOnly });
  if (isLoaded()) finish();
}

export function CommandPaletteDialog({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const open = useUiStore((state) => state.commandPaletteOpen);
  const setOpen = useUiStore((state) => state.setCommandPaletteOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden p-0">
        <DialogHeader className="sr-only">
          <DialogTitle>Command Palette</DialogTitle>
          <DialogDescription>
            Search commands, components and nodes. Use the arrow keys to move and Enter to run.
          </DialogDescription>
        </DialogHeader>
        <CommandPaletteBody readOnly={readOnly} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while open, so the query and selection start fresh every time. */
function CommandPaletteBody({
  readOnly,
  onClose,
}: {
  readOnly: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const nodes = useGraphStore((state) => state.nodes);
  // A locked sheet hides editing commands; only the route's read-only mode hides the lock toggle.
  const boardLocked = useGraphStore((state) => state.boardLocked);
  const editLocked = readOnly || boardLocked;
  const [allBoards, setAllBoards] = useState<Board[]>([]);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listFullBoards()
      .then((boards) => {
        if (!cancelled) setAllBoards(boards);
      })
      .catch((error: unknown) => {
        console.warn('Command palette could not load other sheets', error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const items = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [
      {
        id: 'act-arch-model',
        label: 'Model elements catalogue (shared across sheets)',
        hint: 'Architecture',
        group: 'Action',
        icon: <Boxes className="size-4" />,
        run: () => useUiStore.getState().openArchitecturePanel('model'),
      },
      {
        id: 'act-arch-perspectives',
        label: 'Saved perspectives / tag views',
        hint: 'Architecture',
        group: 'Action',
        icon: <Boxes className="size-4" />,
        run: () => useUiStore.getState().openArchitecturePanel('perspectives'),
      },
      {
        id: 'act-arch-dependencies',
        label: 'Dependencies of the selected item',
        hint: 'Architecture',
        group: 'Action',
        icon: <Boxes className="size-4" />,
        run: () => useUiStore.getState().openArchitecturePanel('dependencies'),
      },
      {
        id: 'act-arch-decisions',
        label: 'Architecture decision records (ADRs)',
        hint: 'Architecture',
        group: 'Action',
        icon: <Boxes className="size-4" />,
        run: () => useUiStore.getState().openArchitecturePanel('decisions'),
      },
      {
        id: 'act-arch-drafts',
        label: 'Drafts: branch, compare and merge this sheet',
        hint: 'Architecture',
        group: 'Action',
        icon: <Boxes className="size-4" />,
        run: () => useUiStore.getState().openArchitecturePanel('drafts'),
      },
      {
        id: 'act-arch-code',
        label: 'Edit the diagram as code',
        hint: 'Architecture',
        group: 'Action',
        icon: <Boxes className="size-4" />,
        run: () => useUiStore.getState().openArchitecturePanel('code'),
      },
      {
        id: 'act-arch-styles',
        label: 'Tag style themes (JSON)',
        hint: 'Architecture',
        group: 'Action',
        icon: <Boxes className="size-4" />,
        run: () => useUiStore.getState().openArchitecturePanel('styles'),
      },
      {
        id: 'act-implied-connections',
        label: 'Show or hide implied connections',
        hint: 'Architecture',
        group: 'Action',
        icon: <Boxes className="size-4" />,
        run: () => {
          const view = useModelViewStore.getState();
          view.setShowImplied(!view.showImplied);
        },
      },
      {
        id: 'act-layers-panel',
        label: 'Show or hide the layers panel',
        hint: 'Layers',
        group: 'Action',
        icon: <Layers className="size-4" />,
        run: () => useUiStore.getState().setLayersPanelOpen(!useUiStore.getState().layersPanelOpen),
      },
      ...(!editLocked
        ? [
            {
              id: 'act-quick-insert',
              label: 'Quick insert…',
              hint: `${modKeyLabel}+/`,
              group: 'Action' as const,
              icon: <Plus className="size-4" />,
              run: () => useUiStore.getState().setQuickInsertOpen(true),
            },
            {
              id: 'act-layout-radial',
              label: 'Radial layout (hub in the middle)',
              hint: 'Select one item to make it the hub',
              group: 'Action' as const,
              icon: <Orbit className="size-4" />,
              run: () => runRadialLayout(),
            },
            {
              id: 'act-layout-swimlanes-lr',
              label: 'Arrange inside swimlanes (left → right)',
              hint: 'Swimlanes',
              group: 'Action' as const,
              icon: <Rows3 className="size-4" />,
              run: () => runSwimlaneLayout('LR'),
            },
            {
              id: 'act-layout-swimlanes-tb',
              label: 'Arrange inside swimlanes (top → bottom)',
              hint: 'Swimlanes',
              group: 'Action' as const,
              icon: <Rows3 className="size-4" />,
              run: () => runSwimlaneLayout('TB'),
            },
            {
              id: 'act-lock-edges',
              label: 'Lock or unlock selected connections',
              hint: 'Connections',
              group: 'Action' as const,
              icon: <Lock className="size-4" />,
              run: () => toggleEdgeLock(useGraphStore.getState().selection.edgeIds),
            },
          ]
        : []),
      ...(!editLocked
        ? [
            {
              id: 'act-new-sheet',
              label: 'New blank sheet',
              hint: 'Create sheet',
              group: 'Action' as const,
              icon: <Plus className="size-4" />,
              run: () => void createBoard(nextSheetName(allBoards.map((board) => board.name))),
            },
            {
              id: 'act-mermaid',
              label: 'Import Mermaid diagram…',
              hint: 'Text → Diagram',
              group: 'Action' as const,
              icon: <FileCode2 className="size-4" />,
              run: () => useUiStore.getState().setMermaidDialogOpen(true),
            },
            {
              id: 'act-infra-import',
              label: 'Import infrastructure code (Compose, K8s, Terraform, CloudFormation, OpenAPI, C4)…',
              hint: 'Infra → Diagram',
              group: 'Action' as const,
              icon: <Boxes className="size-4" />,
              run: () => useUiStore.getState().setInfraImportOpen(true),
            },
            {
              id: 'act-versions',
              label: 'Open Sheet Version History…',
              hint: 'Save / Restore snapshots',
              group: 'Action' as const,
              icon: <History className="size-4" />,
              run: () => useUiStore.getState().setVersionHistoryOpen(true),
            },
            {
              id: 'act-layout-tb',
              label: 'Auto-layout top-down',
              hint: 'L',
              group: 'Action' as const,
              icon: <ArrowDownWideNarrow className="size-4" />,
              run: () => runAutoLayout('TB'),
            },
            {
              id: 'act-layout-lr',
              label: 'Auto-layout left-right',
              hint: 'Shift+L',
              group: 'Action' as const,
              icon: <ArrowRightLeft className="size-4" />,
              run: () => runAutoLayout('LR'),
            },
            {
              id: 'act-pack-screen',
              label: 'Fit into rectangle (compact grid)',
              hint: 'Alt+L',
              group: 'Action' as const,
              icon: <RectangleHorizontal className="size-4" />,
              run: () => runPackLayout('screen'),
            },
            {
              id: 'act-pack-square',
              label: 'Fit into square (compact grid)',
              hint: 'Alt+Shift+L',
              group: 'Action' as const,
              icon: <SquareIcon className="size-4" />,
              run: () => runPackLayout('square'),
            },
            {
              id: 'act-undo-history',
              label: 'Show undo history (jump back to a change)',
              hint: 'History',
              group: 'Action' as const,
              icon: <History className="size-4" />,
              run: () => usePlatformUiStore.getState().setHistoryPanelOpen(true),
            },
            {
              id: 'act-save-template',
              label: 'Save sheet as template…',
              hint: 'My & team templates',
              group: 'Action' as const,
              icon: <LayoutTemplate className="size-4" />,
              run: () => usePlatformUiStore.getState().setSaveTemplateOpen(true),
            },
            {
              id: 'act-tidy',
              label: 'Tidy up (snap to grid, line up rows & columns)',
              hint: 'Alt+T',
              group: 'Action' as const,
              icon: <Grid2x2Check className="size-4" />,
              run: () => runTidyUp('auto'),
            },
            {
              id: 'act-tidy-sheet',
              label: 'Tidy entire sheet (grid + even spacing)',
              hint: 'Alt+Shift+T',
              group: 'Action' as const,
              icon: <Grid2x2Check className="size-4" />,
              run: () => runTidyUp('sheet'),
            },
            {
              id: 'act-unlock-all',
              label: 'Unlock all locked items on this sheet',
              group: 'Action' as const,
              icon: <Unlock className="size-4" />,
              run: () => unlockAllNodes(),
            },
            {
              id: 'act-copy-style',
              label: 'Copy style of the selected item',
              hint: 'Ctrl+Alt+C',
              group: 'Action' as const,
              icon: <Paintbrush className="size-4" />,
              run: () => copyStyle(),
            },
            {
              id: 'act-paste-style',
              label: 'Paste style onto the selection',
              hint: 'Ctrl+Alt+V',
              group: 'Action' as const,
              icon: <Paintbrush className="size-4" />,
              run: () => pasteStyle(),
            },
            {
              id: 'act-tool-lock',
              label: 'Toggle tool lock (keep the connect tool after each link)',
              group: 'Action' as const,
              icon: <Lock className="size-4" />,
              run: () => {
                const ui = useUiStore.getState();
                ui.setToolLock(!ui.toolLock);
                toast.info(ui.toolLock ? 'Tool lock off' : 'Tool lock on');
              },
            },
            ...(canOpenLocalFiles()
              ? [
                  {
                    id: 'act-open-local',
                    label: 'Open local file (Ctrl+S saves back)…',
                    group: 'Action' as const,
                    icon: <FolderOpen className="size-4" />,
                    run: () => void openLocalJsonFile(),
                  },
                ]
              : []),
            {
              id: 'act-same-size',
              label: 'Make selected items the same size (match the largest)',
              hint: 'Selection',
              group: 'Action' as const,
              icon: <Scaling className="size-4" />,
              run: () => makeSameSize('both'),
            },
            {
              id: 'act-reroute-all',
              label: 'Re-route all connections (Smart, around cards)',
              hint: 'Lines',
              group: 'Action' as const,
              icon: <Route className="size-4" />,
              run: rerouteAllConnections,
            },
          ]
        : []),
      {
        id: 'act-share',
        label: 'Share link (view / comment / edit, expiry)…',
        hint: 'Share',
        group: 'Action',
        icon: <Link className="size-4" />,
        run: () => usePlatformUiStore.getState().setShareDialogOpen(true),
      },
      {
        id: 'act-lint',
        label: 'Run Architecture Health & SPOF Linter',
        hint: 'SPOF, Latency, Sequence',
        group: 'Action',
        icon: <ShieldAlert className="size-4" />,
        run: () => useUiStore.getState().setArchitectureLintOpen(true),
      },
      {
        id: 'act-traffic',
        label: 'Toggle Live Traffic Flow Simulation',
        hint: 'Animate packets',
        group: 'Action',
        icon: <Activity className="size-4" />,
        run: () =>
          useUiStore.getState().setTrafficSimulation(!useUiStore.getState().trafficSimulation),
      },
      {
        id: 'act-sketch',
        label: 'Toggle Excalidraw Sketch Mode',
        hint: 'Hand-drawn style',
        group: 'Action',
        icon: <PenTool className="size-4" />,
        run: () => useUiStore.getState().setSketchMode(!useUiStore.getState().sketchMode),
      },
      {
        id: 'act-zen',
        label: 'Toggle Zen Mode',
        hint: 'Alt+Z',
        group: 'Action',
        icon: <Maximize className="size-4" />,
        run: () => useUiStore.getState().setZenMode(!useUiStore.getState().zenMode),
      },
      {
        id: 'act-export-excalidraw',
        label: 'Export as .excalidraw',
        hint: 'Excalidraw format',
        group: 'Action',
        icon: <Download className="size-4" />,
        run: () => exportBoardExcalidraw(),
      },
      ...(!readOnly
        ? [
            {
              id: 'act-lock-sheet',
              label: boardLocked ? 'Unlock this sheet' : 'Lock this sheet (stop editing)',
              hint: 'Ctrl+Shift+L',
              group: 'Action' as const,
              icon: <Lock className="size-4" />,
              run: () => void toggleSheetLock(),
            },
          ]
        : []),
      {
        id: 'act-find-replace',
        label: 'Find & replace…',
        hint: 'Ctrl+H',
        group: 'Action',
        icon: <Replace className="size-4" />,
        run: () => useUiStore.getState().setFindReplaceOpen(true),
      },
      {
        id: 'act-walkthroughs',
        label: 'Recorded walkthroughs (voice & camera)…',
        group: 'Action',
        icon: <Video className="size-4" />,
        run: () => openWalkthroughLibrary(),
      },
      {
        id: 'act-record-walkthrough',
        label: 'Record a walkthrough of this sheet',
        group: 'Action',
        icon: <Video className="size-4" />,
        run: () => startWalkthroughRecording(),
      },
      {
        id: 'act-save-json',
        label: 'Save as JSON… (location, size, options)',
        hint: 'Ctrl+S',
        group: 'Action',
        icon: <FileJson className="size-4" />,
        run: () => useUiStore.getState().setJsonExportOpen(true),
      },
      {
        id: 'act-copy-screen',
        label: 'Copy current screen as PNG',
        group: 'Action',
        icon: <Camera className="size-4" />,
        run: () => void copyCanvasPngToClipboard({ scope: 'viewport' }),
      },
      {
        id: 'act-copy-diagram',
        label: 'Copy entire diagram as PNG',
        group: 'Action',
        icon: <Camera className="size-4" />,
        run: () => void copyCanvasPngToClipboard({ scope: 'diagram' }),
      },
      {
        id: 'act-native-svg',
        label: 'Export lightweight SVG (pure vector)',
        group: 'Action',
        icon: <Download className="size-4" />,
        run: () => void exportNativeSvg(),
      },
      {
        id: 'act-frames-pptx',
        label: 'Export frames as PowerPoint (.pptx)',
        group: 'Action',
        icon: <Presentation className="size-4" />,
        run: () => void exportFramesPptx(),
      },
      {
        id: 'act-frames-pdf',
        label: 'Export frames as PDF deck',
        group: 'Action',
        icon: <Download className="size-4" />,
        run: () => void exportFramesPdf(),
      },
      {
        id: 'act-structurizr',
        label: 'Export Structurizr DSL workspace (.dsl)',
        group: 'Action',
        icon: <Download className="size-4" />,
        run: () => void exportStructurizrWorkspace(),
      },
      {
        id: 'act-c4-plantuml',
        label: 'Export C4-PlantUML (.puml)',
        group: 'Action',
        icon: <Download className="size-4" />,
        run: () => void exportC4PlantUml(),
      },
      {
        id: 'act-present-frames',
        label: 'Present frames as slides',
        group: 'Action',
        icon: <Presentation className="size-4" />,
        run: () => startFramePresentation(),
      },
      {
        id: 'act-page-guides',
        label: 'Cycle page guides (none / slide / A4 / Letter)',
        group: 'Action',
        icon: <RectangleHorizontal className="size-4" />,
        run: () => {
          const ui = useUiStore.getState();
          const order = ['none', 'slide', 'a4', 'letter'] as const;
          ui.setPageGuide(order[(order.indexOf(ui.pageGuide) + 1) % order.length]);
        },
      },
      {
        id: 'act-export-dialog',
        label: 'Open High-Quality Export dialog…',
        hint: 'PNG 4× / SVG / Draw.io / Mermaid',
        group: 'Action',
        icon: <Download className="size-4" />,
        run: () => useUiStore.getState().setExportDialogOpen(true),
      },
      {
        id: 'act-fit',
        label: 'Fit diagram to view',
        hint: 'F',
        group: 'Action',
        icon: <Maximize className="size-4" />,
        run: () => getViewCommands().fitView(),
      },
      {
        id: 'act-outline',
        label: 'Show / hide outline (tree view)',
        hint: 'Alt+O',
        group: 'Action',
        icon: <ListTree className="size-4" />,
        run: () => {
          const ui = useUiStore.getState();
          ui.setOutlineOpen(!ui.outlineOpen);
        },
      },
      {
        id: 'act-theme',
        label: 'Toggle light / dark theme',
        group: 'Action',
        icon: <Moon className="size-4" />,
        run: () => {
          const isDark = document.documentElement.classList.contains('dark');
          useUiStore.getState().setTheme(isDark ? 'light' : 'dark');
        },
      },
      {
        id: 'act-high-contrast',
        label: 'Toggle high-contrast mode',
        hint: 'Accessibility',
        group: 'Action',
        icon: <Contrast className="size-4" />,
        run: () => {
          const aids = useViewAidsStore.getState();
          aids.setHighContrast(!aids.highContrast);
        },
      },
      {
        id: 'act-color-blind',
        label: 'Toggle colour-blind-safe connection colours',
        hint: 'Accessibility',
        group: 'Action',
        icon: <Eye className="size-4" />,
        run: () => {
          const aids = useViewAidsStore.getState();
          aids.setColorBlindSafe(!aids.colorBlindSafe);
        },
      },
      {
        id: 'act-lint-badges',
        label: 'Show / hide health warnings on the canvas',
        hint: 'Lint badges',
        group: 'Action',
        icon: <ShieldAlert className="size-4" />,
        run: () => {
          const aids = useViewAidsStore.getState();
          aids.setShowLintBadges(!aids.showLintBadges);
        },
      },
      {
        id: 'act-detect-cycles',
        label: 'Turn circular-dependency check on / off (system design)',
        hint: 'Cycles',
        group: 'Action',
        icon: <ShieldAlert className="size-4" />,
        run: () => {
          const aids = useViewAidsStore.getState();
          aids.setDetectCycles(!aids.detectCycles);
          toast.info(
            aids.detectCycles
              ? 'Circular-dependency check is off'
              : 'Circular-dependency check is on for system-design components',
          );
        },
      },
      {
        id: 'act-compare-versions',
        label: 'Compare saved versions…',
        hint: 'Visual diff',
        group: 'Action',
        icon: <GitCompare className="size-4" />,
        run: () => useUiStore.getState().setVersionHistoryOpen(true),
      },
    ];

    const stencils: CommandItem[] = editLocked
      ? []
      : SYSTEM_DESIGN_STENCILS.map((stencil) => ({
          id: `stencil-${stencil.id}`,
          label: `Add ${stencil.label}`,
          hint: stencil.subtitle,
          group: 'Add Component',
          icon: <RoleAvatar icon={stencil.icon} color={stencil.color} className="size-4" />,
          run: () => addStencilNode(stencil),
        }));

    const nodeItems: CommandItem[] = nodes.map((n) => ({
      id: `node-${n.id}`,
      label: n.title || 'Untitled',
      hint: n.oneLiner || n.category,
      group: 'Jump to Node',
      icon: <Sparkles className="size-3.5 text-muted-foreground" />,
      run: () => revealNode(n.id),
    }));

    const crossSheetItems: CommandItem[] = allBoards
      .filter((b) => b.id !== boardId)
      .flatMap((b) =>
        b.nodes.map((n) => ({
          id: `cross-${b.id}-${n.id}`,
          label: n.title || 'Untitled',
          hint: `in sheet “${b.name}”`,
          group: 'Jump to Node' as const,
          icon: <Sparkles className="size-3.5 text-primary" />,
          run: () => revealNodeOnSheet(b.id, n.id, readOnly),
        })),
      );

    return [...actions, ...stencils, ...nodeItems, ...crossSheetItems];
  }, [allBoards, boardId, nodes, readOnly, boardLocked, editLocked]);

  const visible = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return items.slice(0, DEFAULT_VISIBLE);
    }
    return items
      .filter(
        (item) =>
          item.label.toLowerCase().includes(trimmed) ||
          (item.hint?.toLowerCase().includes(trimmed) ?? false) ||
          item.group.toLowerCase().includes(trimmed),
      )
      .slice(0, MAX_VISIBLE);
  }, [items, query]);

  const safeActiveIndex = Math.min(activeIndex, Math.max(visible.length - 1, 0));

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${safeActiveIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [safeActiveIndex]);

  function execute(item: CommandItem): void {
    onClose();
    item.run();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (visible.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((safeActiveIndex + 1) % visible.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((safeActiveIndex - 1 + visible.length) % visible.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(visible.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      execute(visible[safeActiveIndex]);
    }
  }

  return (
    <>
      <div className="flex items-center border-b px-3 py-2">
        <Search className="mr-2 size-4 shrink-0 text-muted-foreground" />
        <Input
          autoFocus
          value={query}
          role="combobox"
          aria-expanded
          aria-controls="command-palette-list"
          aria-activedescendant={
            visible[safeActiveIndex] ? `command-${visible[safeActiveIndex].id}` : undefined
          }
          aria-label="Search commands"
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type a command, component (Kafka, Redis, Sticky…), or node…"
          className="border-0 shadow-none focus-visible:ring-0"
        />
      </div>
      <div
        ref={listRef}
        id="command-palette-list"
        role="listbox"
        aria-label="Commands"
        className="max-h-80 overflow-y-auto p-1.5"
      >
        {visible.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">No matching commands.</p>
        ) : (
          visible.map((item, index) => (
            <button
              key={item.id}
              id={`command-${item.id}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === safeActiveIndex}
              data-index={index}
              onClick={() => execute(item)}
              onMouseMove={() => {
                if (index !== safeActiveIndex) setActiveIndex(index);
              }}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm',
                index === safeActiveIndex && 'bg-accent',
              )}
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded bg-muted/60">
                {item.icon}
              </span>
              <span className="flex-1 truncate font-medium">{item.label}</span>
              {item.hint && (
                <span className="max-w-[160px] truncate text-xs text-muted-foreground">
                  {item.hint}
                </span>
              )}
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                {item.group}
              </span>
            </button>
          ))
        )}
      </div>
    </>
  );
}
