import type { Board } from '@flowforge/shared';
import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRightLeft,
  Boxes,
  Contrast,
  Download,
  Eye,
  FileCode2,
  GitCompare,
  Grid2x2Check,
  History,
  LayoutTemplate,
  Link,
  ListTree,
  Maximize,
  Moon,
  PenTool,
  Plus,
  RectangleHorizontal,
  Route,
  Scaling,
  Search,
  ShieldAlert,
  Sparkles,
  Square as SquareIcon,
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
  createBoard,
  exportBoardExcalidraw,
  makeSameSize,
  rerouteAllConnections,
  revealNode,
  runAutoLayout,
  runPackLayout,
  runTidyUp,
} from '@/lib/actions';
import { api } from '@/lib/api';
import { navigateToBoard } from '@/lib/router';
import { SYSTEM_DESIGN_STENCILS } from '@/lib/systemDesignLibrary';
import { cn, nextSheetName } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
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
      ...(!readOnly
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
              run: runTidyUp,
            },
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

    const stencils: CommandItem[] = readOnly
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
  }, [allBoards, boardId, nodes, readOnly]);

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
