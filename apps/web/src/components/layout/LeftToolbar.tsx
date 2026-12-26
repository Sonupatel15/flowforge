import { CATEGORY_META, EDGE_TYPE_META, EDGE_TYPES, NODE_CATEGORIES } from '@flowforge/shared';
import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRightLeft,
  Blocks,
  Brush,
  FileCode2,
  Filter,
  Flame,
  Grid3X3,
  Hand,
  Link2,
  type LucideIcon,
  Map as MapIcon,
  Maximize,
  MessageSquare,
  MessageSquareOff,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  ShieldAlert,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import { runAutoLayout } from '@/lib/actions';
import { cn, modKeyLabel } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import {
  type CanvasBackground,
  type EdgeRouting,
  isDrawingCanvasTool,
  useUiStore,
} from '@/store/uiStore';

interface ToolButtonProps {
  label: string;
  description?: string;
  icon: LucideIcon;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
}

function ToolButton({
  label,
  description,
  icon: Icon,
  onClick,
  disabled,
  active,
}: ToolButtonProps): React.JSX.Element {
  return (
    <Tooltip content={label} description={description} side="right">
      <Button
        variant={active ? 'secondary' : 'ghost'}
        size="icon"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          'size-10 shrink-0 sm:size-11',
          active && 'bg-primary/15 text-primary ring-1 ring-primary/40',
        )}
      >
        <Icon className="size-5" />
      </Button>
    </Tooltip>
  );
}

function CanvasOptionsPopover({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const snapToGrid = useUiStore((state) => state.snapToGrid);
  const setSnapToGrid = useUiStore((state) => state.setSnapToGrid);
  const canvasBackground = useUiStore((state) => state.canvasBackground);
  const setCanvasBackground = useUiStore((state) => state.setCanvasBackground);
  const edgeRouting = useUiStore((state) => state.edgeRouting);
  const setEdgeRouting = useUiStore((state) => state.setEdgeRouting);
  const showCardIO = useUiStore((state) => state.showCardIO);
  const setShowCardIO = useUiStore((state) => state.setShowCardIO);
  const showCardValue = useUiStore((state) => state.showCardValue);
  const setShowCardValue = useUiStore((state) => state.setShowCardValue);
  const showEdgeFlow = useUiStore((state) => state.showEdgeFlow);
  const setShowEdgeFlow = useUiStore((state) => state.setShowEdgeFlow);

  const routingOptions: Array<{ value: EdgeRouting; label: string }> = [
    { value: 'bezier', label: 'Curved' },
    { value: 'smoothstep', label: 'Elbow' },
    { value: 'straight', label: 'Straight' },
  ];

  const backgroundOptions: Array<{ value: CanvasBackground; label: string }> = [
    { value: 'dots', label: 'Dots' },
    { value: 'lines', label: 'Grid' },
    { value: 'none', label: 'Blank' },
  ];

  return (
    <Popover>
      <Tooltip
        content="Canvas & Display Options"
        description="Change connector routing (Curved/Elbow/Straight), background grid, and card I/O visibility."
        side="right"
      >
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-10 shrink-0 sm:size-11"
            aria-label="Canvas and display options"
          >
            <SlidersHorizontal className="size-5" />
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="right"
        align="start"
        className="max-h-[80dvh] w-72 max-w-[calc(100vw-5rem)] space-y-4 overflow-y-auto"
      >
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Connector style
          </h3>
          <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Connector style">
            {routingOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={edgeRouting === option.value}
                onClick={() => setEdgeRouting(option.value)}
                className={cn(
                  'flex-1 rounded px-2 py-1 text-xs font-medium text-muted-foreground transition-colors',
                  edgeRouting === option.value && 'bg-background text-foreground shadow-sm',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Canvas background
          </h3>
          <div
            className="flex rounded-md bg-muted p-0.5"
            role="radiogroup"
            aria-label="Canvas background"
          >
            {backgroundOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={canvasBackground === option.value}
                onClick={() => setCanvasBackground(option.value)}
                className={cn(
                  'flex-1 rounded px-2 py-1 text-xs font-medium text-muted-foreground transition-colors',
                  canvasBackground === option.value && 'bg-background text-foreground shadow-sm',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Visibility & placement
          </h3>
          <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
            <span>Show inputs / outputs on cards</span>
            <Switch
              checked={showCardIO}
              onCheckedChange={setShowCardIO}
              aria-label="Show inputs and outputs on role cards"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
            <span>Show value brought on cards</span>
            <Switch
              checked={showCardValue}
              onCheckedChange={setShowCardValue}
              aria-label="Show value brought on role cards"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
            <span>Show flow & value on links</span>
            <Switch
              checked={showEdgeFlow}
              onCheckedChange={setShowEdgeFlow}
              aria-label="Show flow text on links"
            />
          </label>
          {!readOnly && (
            <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
              <div>
                <div>Snap to 16px grid</div>
                <div className="text-[11px] text-muted-foreground">
                  Off = freeform placement anywhere (auto-saved)
                </div>
              </div>
              <Switch
                checked={snapToGrid}
                onCheckedChange={setSnapToGrid}
                aria-label="Snap to grid"
              />
            </label>
          )}
        </section>
      </PopoverContent>
    </Popover>
  );
}

function FilterPopover(): React.JSX.Element {
  const hiddenCategories = useUiStore((state) => state.hiddenCategories);
  const hiddenEdgeTypes = useUiStore((state) => state.hiddenEdgeTypes);
  const toggleCategory = useUiStore((state) => state.toggleCategory);
  const toggleEdgeType = useUiStore((state) => state.toggleEdgeType);
  const resetFilters = useUiStore((state) => state.resetFilters);
  const activeFilterCount = hiddenCategories.length + hiddenEdgeTypes.length;

  return (
    <Popover>
      <Tooltip
        content="Filters & Legend"
        description="Show or hide specific node categories and connection protocol types."
        side="right"
      >
        <PopoverTrigger asChild>
          <Button
            variant={activeFilterCount > 0 ? 'secondary' : 'ghost'}
            size="icon"
            aria-label="Filters and legend"
            className="relative size-10 shrink-0 sm:size-11"
          >
            <Filter className="size-5" />
            {activeFilterCount > 0 && (
              <span className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                {activeFilterCount}
              </span>
            )}
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="right"
        align="start"
        className="max-h-[80dvh] w-72 max-w-[calc(100vw-5rem)] space-y-4 overflow-y-auto"
      >
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Role categories
          </h3>
          {NODE_CATEGORIES.map((category) => (
            <label key={category} className="flex cursor-pointer items-center gap-2 text-sm">
              <span
                className="size-3 rounded-full"
                style={{ backgroundColor: CATEGORY_META[category].color }}
              />
              <span className="flex-1">{CATEGORY_META[category].label}</span>
              <Switch
                checked={!hiddenCategories.includes(category)}
                onCheckedChange={() => toggleCategory(category)}
                aria-label={`Show ${CATEGORY_META[category].label} roles`}
              />
            </label>
          ))}
        </section>
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Connection types
          </h3>
          {EDGE_TYPES.map((edgeType) => (
            <label key={edgeType} className="flex cursor-pointer items-center gap-2 text-sm">
              <span
                className="h-1 w-4 rounded"
                style={{ backgroundColor: EDGE_TYPE_META[edgeType].color }}
              />
              <span className="flex-1">{EDGE_TYPE_META[edgeType].label}</span>
              <Switch
                checked={!hiddenEdgeTypes.includes(edgeType)}
                onCheckedChange={() => toggleEdgeType(edgeType)}
                aria-label={`Show ${EDGE_TYPE_META[edgeType].label} connections`}
              />
            </label>
          ))}
        </section>
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={resetFilters}
          disabled={activeFilterCount === 0}
        >
          Show everything
        </Button>
      </PopoverContent>
    </Popover>
  );
}

interface LeftToolbarProps {
  readOnly: boolean;
}

export function LeftToolbar({ readOnly }: LeftToolbarProps): React.JSX.Element {
  const canUndo = useGraphStore((state) => state.past.length > 0);
  const canRedo = useGraphStore((state) => state.future.length > 0);
  const viewMode = useUiStore((state) => state.viewMode);
  const canvasTool = useUiStore((state) => state.canvasTool);
  const setCanvasTool = useUiStore((state) => state.setCanvasTool);
  const snapToGrid = useUiStore((state) => state.snapToGrid);
  const setSnapToGrid = useUiStore((state) => state.setSnapToGrid);
  const libraryOpen = useUiStore((state) => state.libraryOpen);
  const setLibraryOpen = useUiStore((state) => state.setLibraryOpen);
  const sketchMode = useUiStore((state) => state.sketchMode);
  const setSketchMode = useUiStore((state) => state.setSketchMode);
  const showMinimap = useUiStore((state) => state.showMinimap);
  const setShowMinimap = useUiStore((state) => state.setShowMinimap);
  const trafficSimulation = useUiStore((state) => state.trafficSimulation);
  const setTrafficSimulation = useUiStore((state) => state.setTrafficSimulation);
  const showComments = useUiStore((state) => state.showComments);
  const setShowComments = useUiStore((state) => state.setShowComments);
  const openCommentCount = useGraphStore(
    (state) => state.comments.filter((comment) => !comment.resolved).length,
  );
  const is2D = viewMode === '2d';

  return (
    <nav
      className="flowforge-toolbar-scroll flex h-full w-14 shrink-0 flex-col items-center gap-1.5 overflow-y-auto overflow-x-hidden border-r bg-background px-1 py-2 sm:w-16 sm:py-2.5"
      aria-label="Tools"
    >
      {is2D && (
        <>
          {!readOnly && (
            <ToolButton
              label={libraryOpen ? 'Hide Library & Templates' : 'Show Library & Templates'}
              description="Open drag-and-drop System Design symbols, shapes, and ready-made templates."
              icon={Blocks}
              active={libraryOpen}
              onClick={() => setLibraryOpen(!libraryOpen)}
            />
          )}
          <ToolButton
            label="Select & Move (V)"
            description="Click to select, drag to reposition, or Shift+drag to box-select multiple items."
            icon={MousePointer2}
            active={canvasTool === 'select'}
            onClick={() => setCanvasTool('select')}
          />
          <ToolButton
            label="Hand / Pan Canvas (H)"
            description="Drag to pan across the infinite canvas. Tip: Hold Spacebar anytime to pan temporarily."
            icon={Hand}
            active={canvasTool === 'pan'}
            onClick={() => setCanvasTool('pan')}
          />
          {!readOnly && (
            <ToolButton
              label="Connect Nodes (C)"
              description="Click a source node, then click a target node to create a directional connection."
              icon={Link2}
              active={canvasTool === 'connect'}
              onClick={() => setCanvasTool(canvasTool === 'connect' ? 'select' : 'connect')}
            />
          )}
          <ToolButton
            label="Glowing Laser Pointer (K)"
            description="Point & highlight areas live during walkthroughs with a smooth fading neon trail."
            icon={Flame}
            active={canvasTool === 'laser'}
            onClick={() => setCanvasTool(canvasTool === 'laser' ? 'select' : 'laser')}
          />
          {!readOnly && (
            <ToolButton
              label="Freehand Pen & Highlighter (D)"
              description="Draw freehand sketches, circles, or highlights directly on the sheet."
              icon={Brush}
              active={isDrawingCanvasTool(canvasTool)}
              onClick={() => setCanvasTool(isDrawingCanvasTool(canvasTool) ? 'select' : 'pen')}
            />
          )}
          <ToolButton
            label={
              trafficSimulation
                ? 'Stop Traffic Simulation'
                : 'Simulate Live Traffic Flow'
            }
            description="Animate flowing packets along all connections to visualize live data & request flow."
            icon={Activity}
            active={trafficSimulation}
            onClick={() => setTrafficSimulation(!trafficSimulation)}
          />
          <ToolButton
            label="Architecture Health & SPOF Linter"
            description="Scan for Single Points of Failure, cycles, critical-path latency, and Mermaid sequence diagrams."
            icon={ShieldAlert}
            onClick={() => useUiStore.getState().setArchitectureLintOpen(true)}
          />
          <div className="my-1 h-px w-7 shrink-0 bg-border" />
        </>
      )}

      {!readOnly && (
        <>
          <ToolButton
            label="Add Role / Rich I/O Card (N)"
            description="Create a detailed card with custom uploaded logo, Inputs, Outputs, and KPIs."
            icon={Plus}
            onClick={() => useUiStore.getState().setCreateRoleOpen(true)}
          />
          <ToolButton
            label="Mermaid to Diagram"
            description="Paste Mermaid flowchart syntax to auto-generate an editable diagram sheet."
            icon={FileCode2}
            onClick={() => useUiStore.getState().setMermaidDialogOpen(true)}
          />
          <ToolButton
            label="Auto-Layout Top-Down (L)"
            description="Automatically arrange all nodes into a clean top-to-bottom hierarchy."
            icon={ArrowDownWideNarrow}
            onClick={() => runAutoLayout('TB')}
            disabled={!is2D}
          />
          <ToolButton
            label="Auto-Layout Left-Right (Shift+L)"
            description="Automatically arrange all nodes into a clean left-to-right flow."
            icon={ArrowRightLeft}
            onClick={() => runAutoLayout('LR')}
            disabled={!is2D}
          />
          {is2D && (
            <>
              <ToolButton
                label={sketchMode ? 'Sketch Mode: ON' : 'Excalidraw Sketch Mode'}
                description="Switch between hand-drawn whiteboard feel and crisp engineering cards."
                icon={PenTool}
                active={sketchMode}
                onClick={() => setSketchMode(!sketchMode)}
              />
              <ToolButton
                label={snapToGrid ? 'Grid Snap: ON' : 'Snap to 16px Grid'}
                description="Snap moved nodes to a 16px alignment grid, or turn off for freeform placement."
                icon={Grid3X3}
                active={snapToGrid}
                onClick={() => setSnapToGrid(!snapToGrid)}
              />
            </>
          )}
          <div className="my-1 h-px w-7 shrink-0 bg-border" />
        </>
      )}
      {is2D && <CanvasOptionsPopover readOnly={readOnly} />}
      <FilterPopover />
      <Tooltip
        content={showComments ? 'Hide Comments' : 'Show Comments'}
        description={`Toggle reviewer comment badges on nodes (${openCommentCount} open).`}
        side="right"
      >
        <Button
          variant={showComments ? 'secondary' : 'ghost'}
          size="icon"
          onClick={() => setShowComments(!showComments)}
          aria-label={showComments ? 'Hide all comments' : 'Show all comments'}
          aria-pressed={showComments}
          className={cn('relative size-10 shrink-0 sm:size-11', showComments && 'text-primary')}
        >
          {showComments ? <MessageSquare className="size-5" /> : <MessageSquareOff className="size-5" />}
          {openCommentCount > 0 && (
            <span className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
              {openCommentCount}
            </span>
          )}
        </Button>
      </Tooltip>
      <ToolButton
        label={showMinimap ? 'Hide MiniMap' : 'Show MiniMap'}
        description="Toggle the bird's-eye overview map in the bottom-right corner."
        icon={MapIcon}
        active={showMinimap}
        onClick={() => setShowMinimap(!showMinimap)}
      />
      <ToolButton
        label="Fit to View (F)"
        description="Center and zoom the camera so all elements fit on screen."
        icon={Maximize}
        onClick={() => getViewCommands().fitView()}
      />
      {!readOnly && (
        <>
          <div className="my-1 h-px w-7 shrink-0 bg-border" />
          <ToolButton
            label={`Undo (${modKeyLabel}+Z)`}
            description="Revert your last change on this sheet."
            icon={Undo2}
            onClick={() => useGraphStore.getState().undo()}
            disabled={!canUndo}
          />
          <ToolButton
            label={`Redo (${modKeyLabel}+Y)`}
            description="Re-apply a change you just undid."
            icon={Redo2}
            onClick={() => useGraphStore.getState().redo()}
            disabled={!canRedo}
          />
        </>
      )}
    </nav>
  );
}
