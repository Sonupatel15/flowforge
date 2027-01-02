import {
  CATEGORY_META,
  EDGE_ROUTINGS,
  EDGE_TYPE_META,
  EDGE_TYPES,
  NODE_CATEGORIES,
} from '@flowforge/shared';
import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRightLeft,
  Blocks,
  Boxes,
  Brush,
  Cloud,
  Code2,
  Container,
  Eraser,
  FileCode2,
  FileJson,
  Filter,
  Flame,
  Grid2x2Check,
  Hand,
  Heading1,
  Highlighter,
  History,
  LassoSelect,
  LayoutGrid,
  Link2,
  ListTree,
  type LucideIcon,
  Map as MapIcon,
  Maximize,
  MousePointer2,
  Network,
  PanelsTopLeft,
  PenTool,
  Plus,
  RectangleHorizontal,
  Redo2,
  RefreshCcwDot,
  Route,
  Rows3,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  SquareDashed,
  StickyNote,
  Type,
  Undo2,
  Workflow,
} from 'lucide-react';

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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import { handleRadioGroupKeyDown } from '@/lib/a11y';
import {
  addStencilNode,
  addSwimlane,
  rerouteAllConnections,
  runAutoLayout,
  runPackLayout,
  runTidyUp,
} from '@/lib/actions';
import { EDGE_ROUTING_DESCRIPTIONS, EDGE_ROUTING_LABELS } from '@/lib/edgeRouting';
import { LAYOUT_SPACINGS, type LayoutSpacing } from '@/lib/layout';
import { type StencilItem, SYSTEM_DESIGN_STENCILS } from '@/lib/systemDesignLibrary';
import { cn, modKeyLabel } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useCanvasPrefsStore, type WheelMode } from '@/store/canvasPrefsStore';
import { useGraphStore } from '@/store/graphStore';
import { usePlatformUiStore } from '@/store/platformUiStore';
import {
  type CanvasBackground,
  type EdgeRouting,
  type InfraImportFormat,
  type PageGuide,
  useUiStore,
} from '@/store/uiStore';
import { useEdgeColorResolver, useViewAidsStore } from '@/store/viewAidsStore';

import { CommentsPanel } from './CommentsPanel';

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

const INFRA_VARIANTS: Array<{
  id: string;
  format: InfraImportFormat;
  label: string;
  description: string;
  icon: LucideIcon;
}> = [
  { id: 'compose', format: 'compose', label: 'Docker Compose', description: 'Services & depends_on', icon: Container },
  { id: 'kubernetes', format: 'kubernetes', label: 'Kubernetes manifests', description: 'Ingress → Service → Deployment', icon: Boxes },
  { id: 'terraform', format: 'terraform', label: 'Terraform (HCL)', description: 'Resources & references', icon: Cloud },
  { id: 'cloudformation', format: 'cloudformation', label: 'AWS CloudFormation', description: 'Resources, Ref / GetAtt / DependsOn', icon: Cloud },
  { id: 'openapi', format: 'openapi', label: 'OpenAPI / Swagger', description: 'Endpoints grouped by tag', icon: Network },
  { id: 'structurizr', format: 'structurizr', label: 'Structurizr DSL (C4)', description: 'People, systems, containers', icon: Workflow },
  { id: 'plantuml', format: 'plantuml', label: 'PlantUML / C4-PlantUML', description: 'Component & C4 diagrams', icon: Workflow },
];

interface ToolVariant {
  id: string;
  label: string;
  description?: string;
  shortcut?: string;
  icon: LucideIcon;
  active?: boolean;
  onSelect: () => void;
}

interface ToolGroupButtonProps {
  label: string;
  description: string;
  /** Icon shown when no variant is active. */
  icon: LucideIcon;
  variants: ToolVariant[];
  disabled?: boolean;
  /** Extra controls under the options, e.g. a setting shared by all of them. */
  footer?: React.ReactNode;
  /** Show the active option's icon and highlight on the button (off for groups of toggles). */
  highlightActive?: boolean;
}

/**
 * One toolbar button for a tool with 3+ variants (pen/highlighter/eraser, element kinds,
 * import formats…). Clicking opens the list to the right; the button shows the active
 * variant's icon, and a corner mark signals that more options are inside.
 */
function ToolGroupButton({
  label,
  description,
  icon,
  variants,
  disabled,
  footer,
  highlightActive = true,
}: ToolGroupButtonProps): React.JSX.Element {
  const activeVariant = highlightActive ? variants.find((variant) => variant.active) : undefined;
  const Icon = activeVariant?.icon ?? icon;
  return (
    <DropdownMenu>
      <Tooltip content={label} description={description} side="right">
        <DropdownMenuTrigger asChild>
          <Button
            variant={activeVariant ? 'secondary' : 'ghost'}
            size="icon"
            aria-label={`${label} — ${variants.length} options`}
            aria-haspopup="menu"
            disabled={disabled}
            className={cn(
              'relative size-10 shrink-0 sm:size-11',
              activeVariant && 'bg-primary/15 text-primary ring-1 ring-primary/40',
            )}
          >
            <Icon className="size-5" />
            <span
              aria-hidden
              className="absolute bottom-1 right-1 size-1.5 bg-current opacity-60 [clip-path:polygon(100%_0,100%_100%,0_100%)]"
            />
          </Button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent side="right" align="start" className="w-72">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {variants.map((variant) => {
          const VariantIcon = variant.icon;
          return (
            <DropdownMenuItem
              key={variant.id}
              onSelect={variant.onSelect}
              className={cn('items-start gap-2 py-1.5', variant.active && 'bg-primary/10 text-primary')}
            >
              <VariantIcon className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm">
                  {variant.label}
                  {variant.active && <span className="sr-only"> (current)</span>}
                </span>
                {variant.description && (
                  <span className="block text-[11px] leading-snug text-muted-foreground">
                    {variant.description}
                  </span>
                )}
              </span>
              {variant.shortcut && <DropdownMenuShortcut>{variant.shortcut}</DropdownMenuShortcut>}
            </DropdownMenuItem>
          );
        })}
        {footer && (
          <>
            <DropdownMenuSeparator />
            {footer}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const SPACING_LABELS: Record<LayoutSpacing, string> = {
  tight: 'Tight',
  normal: 'Normal',
  airy: 'Airy',
};

/** Gap size used by every auto-layout and packing option (remembered per browser). */
function LayoutSpacingPicker(): React.JSX.Element {
  const layoutSpacing = useUiStore((state) => state.layoutSpacing);
  const setLayoutSpacing = useUiStore((state) => state.setLayoutSpacing);
  return (
    <div className="space-y-1.5 px-2 py-1.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Spacing
      </div>
      {/* Menu items (not plain buttons) so the menu's arrow keys reach them; picking keeps the menu open. */}
      <div className="flex rounded-md bg-muted p-0.5" role="group" aria-label="Layout spacing">
        {LAYOUT_SPACINGS.map((spacing) => (
          <DropdownMenuItem
            key={spacing}
            role="menuitemradio"
            aria-checked={layoutSpacing === spacing}
            onSelect={(event) => {
              event.preventDefault();
              setLayoutSpacing(spacing);
            }}
            className={cn(
              'flex-1 justify-center rounded px-2 py-1 text-xs font-medium text-muted-foreground transition-colors focus:bg-background/70',
              layoutSpacing === spacing && 'bg-background text-foreground shadow-sm',
            )}
          >
            {SPACING_LABELS[spacing]}
          </DropdownMenuItem>
        ))}
      </div>
    </div>
  );
}

function stencilById(id: string): StencilItem {
  const stencil = SYSTEM_DESIGN_STENCILS.find((candidate) => candidate.id === id);
  if (!stencil) {
    throw new Error(`Unknown stencil ${id}`);
  }
  return stencil;
}

function CanvasOptionsPopover({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const sketchMode = useUiStore((state) => state.sketchMode);
  const setSketchMode = useUiStore((state) => state.setSketchMode);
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
  const showLineBridges = useUiStore((state) => state.showLineBridges);
  const setShowLineBridges = useUiStore((state) => state.setShowLineBridges);
  const avoidCards = useUiStore((state) => state.avoidCards);
  const setAvoidCards = useUiStore((state) => state.setAvoidCards);
  const pageGuide = useUiStore((state) => state.pageGuide);
  const setPageGuide = useUiStore((state) => state.setPageGuide);
  const toolLock = useUiStore((state) => state.toolLock);
  const setToolLock = useUiStore((state) => state.setToolLock);
  const wheelMode = useCanvasPrefsStore((state) => state.wheelMode);
  const setWheelMode = useCanvasPrefsStore((state) => state.setWheelMode);
  const wheelModeOptions: Array<{ value: WheelMode; label: string; title: string }> = [
    { value: 'auto', label: 'Auto', title: 'Default: wheel zooms, drag pans' },
    { value: 'mouse', label: 'Mouse', title: 'Mouse wheel zooms, drag pans' },
    {
      value: 'trackpad',
      label: 'Trackpad',
      title: 'Two-finger scroll pans, pinch or Ctrl+scroll zooms',
    },
  ];

  const routingOptions: Array<{ value: EdgeRouting; label: string }> = EDGE_ROUTINGS.map(
    (value) => ({ value, label: EDGE_ROUTING_LABELS[value] }),
  );

  const pageGuideOptions: Array<{ value: PageGuide; label: string }> = [
    { value: 'none', label: 'Off' },
    { value: 'slide', label: '16:9' },
    { value: 'a4', label: 'A4' },
    { value: 'letter', label: 'Letter' },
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
        description="Connector routing (Curved, Elbow, Straight, L-shape, Z-shape, Smart), background, sketch mode, snap to grid and card I/O visibility."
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
          <div
            className="grid grid-cols-3 gap-0.5 rounded-md bg-muted p-0.5"
            role="radiogroup"
            aria-label="Connector style"
            onKeyDown={handleRadioGroupKeyDown}
          >
            {routingOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={edgeRouting === option.value}
                tabIndex={edgeRouting === option.value ? 0 : -1}
                title={EDGE_ROUTING_DESCRIPTIONS[option.value]}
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
          {!readOnly && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 w-full gap-1.5 text-xs"
              onClick={rerouteAllConnections}
              title="Switch every connection on this sheet to Smart routing (one undo step)"
            >
              <Route className="size-3.5" />
              Re-route all lines around cards
            </Button>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Canvas background
          </h3>
          <div
            className="flex rounded-md bg-muted p-0.5"
            role="radiogroup"
            aria-label="Canvas background"
            onKeyDown={handleRadioGroupKeyDown}
          >
            {backgroundOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={canvasBackground === option.value}
                tabIndex={canvasBackground === option.value ? 0 : -1}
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

        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Page guides
          </h3>
          <div
            className="flex rounded-md bg-muted p-0.5"
            role="radiogroup"
            aria-label="Page guides"
            onKeyDown={handleRadioGroupKeyDown}
          >
            {pageGuideOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={pageGuide === option.value}
                tabIndex={pageGuide === option.value ? 0 : -1}
                onClick={() => setPageGuide(option.value)}
                className={cn(
                  'flex-1 rounded px-2 py-1 text-xs font-medium text-muted-foreground transition-colors',
                  pageGuide === option.value && 'bg-background text-foreground shadow-sm',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Dashed page outlines for planning slides or print. Never exported.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Scroll &amp; zoom
          </h3>
          <div
            className="flex rounded-md bg-muted p-0.5"
            role="radiogroup"
            aria-label="Scroll and zoom input"
            onKeyDown={handleRadioGroupKeyDown}
          >
            {wheelModeOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={wheelMode === option.value}
                tabIndex={wheelMode === option.value ? 0 : -1}
                title={option.title}
                onClick={() => setWheelMode(option.value)}
                className={cn(
                  'flex-1 rounded px-2 py-1 text-xs font-medium text-muted-foreground transition-colors',
                  wheelMode === option.value && 'bg-background text-foreground shadow-sm',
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
          <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
            <div>
              <div>Line bridges at crossings</div>
              <div className="text-[11px] text-muted-foreground">
                Straight & right-angled lines hop where they cross
              </div>
            </div>
            <Switch
              checked={showLineBridges}
              onCheckedChange={setShowLineBridges}
              aria-label="Line bridges at crossings"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
            <div>
              <div>Route arrows around cards</div>
              <div className="text-[11px] text-muted-foreground">
                Curved & straight arrows that would cross a card bend around it (off by default)
              </div>
            </div>
            <Switch
              checked={avoidCards}
              onCheckedChange={setAvoidCards}
              aria-label="Route arrows around cards"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
            <div>
              <div>Sketch mode</div>
              <div className="text-[11px] text-muted-foreground">
                Hand-drawn whiteboard look instead of crisp cards
              </div>
            </div>
            <Switch
              checked={sketchMode}
              onCheckedChange={setSketchMode}
              aria-label="Sketch mode"
            />
          </label>
          {!readOnly && (
            <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
              <div>
                <div>Tool lock</div>
                <div className="text-[11px] text-muted-foreground">
                  Keep the connect tool active after each link
                </div>
              </div>
              <Switch checked={toolLock} onCheckedChange={setToolLock} aria-label="Tool lock" />
            </label>
          )}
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

        <ReviewAndAccessibilityOptions />
      </PopoverContent>
    </Popover>
  );
}

/** Lint badges, high contrast and colour-blind-safe colours (remembered per browser). */
function ReviewAndAccessibilityOptions(): React.JSX.Element {
  const showLintBadges = useViewAidsStore((state) => state.showLintBadges);
  const setShowLintBadges = useViewAidsStore((state) => state.setShowLintBadges);
  const highContrast = useViewAidsStore((state) => state.highContrast);
  const setHighContrast = useViewAidsStore((state) => state.setHighContrast);
  const colorBlindSafe = useViewAidsStore((state) => state.colorBlindSafe);
  const setColorBlindSafe = useViewAidsStore((state) => state.setColorBlindSafe);
  return (
    <section className="space-y-2.5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Review & accessibility
      </h3>
      <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
        <div>
          <div>Show health warnings on canvas</div>
          <div className="text-[11px] text-muted-foreground">
            Badges on cards and links that break a health rule
          </div>
        </div>
        <Switch
          checked={showLintBadges}
          onCheckedChange={setShowLintBadges}
          aria-label="Show architecture health warnings on the canvas"
        />
      </label>
      <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
        <div>
          <div>High contrast</div>
          <div className="text-[11px] text-muted-foreground">
            Stronger borders, text and focus rings
          </div>
        </div>
        <Switch
          checked={highContrast}
          onCheckedChange={setHighContrast}
          aria-label="High contrast mode"
        />
      </label>
      <label className="flex cursor-pointer items-center justify-between gap-2 text-sm">
        <div>
          <div>Colour-blind-safe link colours</div>
          <div className="text-[11px] text-muted-foreground">
            Okabe–Ito palette for connection types
          </div>
        </div>
        <Switch
          checked={colorBlindSafe}
          onCheckedChange={setColorBlindSafe}
          aria-label="Colour-blind-safe connection colours"
        />
      </label>
    </section>
  );
}

function FilterPopover({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const hiddenCategories = useUiStore((state) => state.hiddenCategories);
  const hiddenEdgeTypes = useUiStore((state) => state.hiddenEdgeTypes);
  const hiddenCustomTypes = useUiStore((state) => state.hiddenCustomTypes);
  const toggleCustomType = useUiStore((state) => state.toggleCustomType);
  const customNodeTypes = useGraphStore((state) => state.customNodeTypes);
  const customEdgeTypes = useGraphStore((state) => state.customEdgeTypes);
  const toggleCategory = useUiStore((state) => state.toggleCategory);
  const toggleEdgeType = useUiStore((state) => state.toggleEdgeType);
  const resetFilters = useUiStore((state) => state.resetFilters);
  const resolveEdgeColor = useEdgeColorResolver();
  const activeFilterCount =
    hiddenCategories.length + hiddenEdgeTypes.length + hiddenCustomTypes.length;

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
                style={{ backgroundColor: resolveEdgeColor(edgeType) }}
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
        {(customNodeTypes.length > 0 || customEdgeTypes.length > 0) && (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              This sheet&apos;s custom types
            </h3>
            {customNodeTypes.map((type) => (
              <label key={`n:${type.id}`} className="flex cursor-pointer items-center gap-2 text-sm">
                <span className="size-3 rounded-full" style={{ backgroundColor: type.color }} />
                <span className="flex-1">{type.label}</span>
                <Switch
                  checked={!hiddenCustomTypes.includes(`n:${type.id}`)}
                  onCheckedChange={() => toggleCustomType(`n:${type.id}`)}
                  aria-label={`Show ${type.label} nodes`}
                />
              </label>
            ))}
            {customEdgeTypes.map((type) => (
              <label key={`e:${type.id}`} className="flex cursor-pointer items-center gap-2 text-sm">
                <span className="h-1 w-4 rounded" style={{ backgroundColor: type.color }} />
                <span className="flex-1">{type.label}</span>
                <Switch
                  checked={!hiddenCustomTypes.includes(`e:${type.id}`)}
                  onCheckedChange={() => toggleCustomType(`e:${type.id}`)}
                  aria-label={`Show ${type.label} connections`}
                />
              </label>
            ))}
          </section>
        )}
        {!readOnly && (
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() => useUiStore.getState().setCustomTypesOpen(true)}
          >
            Manage custom types…
          </Button>
        )}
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
  const historyPanelOpen = usePlatformUiStore((state) => state.historyPanelOpen);
  const viewMode = useUiStore((state) => state.viewMode);
  const canvasTool = useUiStore((state) => state.canvasTool);
  const setCanvasTool = useUiStore((state) => state.setCanvasTool);
  const eraserMode = useUiStore((state) => state.eraserMode);
  const setEraserMode = useUiStore((state) => state.setEraserMode);
  const libraryOpen = useUiStore((state) => state.libraryOpen);
  const setLibraryOpen = useUiStore((state) => state.setLibraryOpen);
  const detectCycles = useViewAidsStore((state) => state.detectCycles);
  const setDetectCycles = useViewAidsStore((state) => state.setDetectCycles);
  const showMinimap = useUiStore((state) => state.showMinimap);
  const outlineOpen = useUiStore((state) => state.outlineOpen);
  const setShowMinimap = useUiStore((state) => state.setShowMinimap);
  const trafficSimulation = useUiStore((state) => state.trafficSimulation);
  const setTrafficSimulation = useUiStore((state) => state.setTrafficSimulation);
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
            label="Lasso select (Shift+V)"
            description="Draw any shape around cards to select them — handy for picking what belongs to a lane. Shift adds to the selection."
            icon={LassoSelect}
            active={canvasTool === 'lasso'}
            onClick={() => setCanvasTool(canvasTool === 'lasso' ? 'select' : 'lasso')}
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
              label="Swimlane"
              description="Add a lane per actor. Drag a lane to move everything in it; drag its corners to resize the whole stack; right-click for lane options."
              icon={Rows3}
              onClick={() => addSwimlane()}
            />
          )}
          {readOnly && (
            <ToolButton
              label="Glowing Laser Pointer (K)"
              description="Point & highlight areas live during walkthroughs with a smooth fading neon trail."
              icon={Flame}
              active={canvasTool === 'laser'}
              onClick={() => setCanvasTool(canvasTool === 'laser' ? 'select' : 'laser')}
            />
          )}
          {!readOnly && (
            <ToolGroupButton
              label="Draw & Point: Pen, Highlighter, Eraser, Laser"
              description="Freehand sketches, highlights, erasing, and a laser pointer for walkthroughs."
              icon={Brush}
              variants={[
                {
                  id: 'pen',
                  label: 'Pen',
                  description: 'Freehand lines · hold Shift for a straight line',
                  shortcut: 'D',
                  icon: PenTool,
                  active: canvasTool === 'pen',
                  onSelect: () => setCanvasTool('pen'),
                },
                {
                  id: 'highlighter',
                  label: 'Highlighter',
                  description: 'Translucent marker to emphasise flows',
                  icon: Highlighter,
                  active: canvasTool === 'highlighter',
                  onSelect: () => setCanvasTool('highlighter'),
                },
                {
                  id: 'eraser',
                  label: 'Eraser (whole stroke)',
                  description: 'Drag across strokes to remove them',
                  shortcut: 'E',
                  icon: Eraser,
                  active: canvasTool === 'eraser' && eraserMode === 'stroke',
                  onSelect: () => {
                    setEraserMode('stroke');
                    setCanvasTool('eraser');
                  },
                },
                {
                  id: 'eraser-partial',
                  label: 'Partial eraser',
                  description: 'Rub out only the part under the cursor, like Paint',
                  icon: Eraser,
                  active: canvasTool === 'eraser' && eraserMode === 'partial',
                  onSelect: () => {
                    setEraserMode('partial');
                    setCanvasTool('eraser');
                  },
                },
                {
                  id: 'laser',
                  label: 'Glowing laser pointer',
                  description: 'Point & highlight live with a fading neon trail',
                  shortcut: 'K',
                  icon: Flame,
                  active: canvasTool === 'laser',
                  onSelect: () => setCanvasTool('laser'),
                },
              ]}
            />
          )}
          <ToolGroupButton
            label="Analyze: Health, Traffic & Cycles"
            description="Architecture health & SPOF linter, live traffic simulation, and the circular-dependency check."
            icon={ShieldAlert}
            variants={[
              {
                id: 'health',
                label: 'Architecture Health & SPOF Linter',
                description: 'SPOFs, client→DB links, critical-path latency, sequence diagrams',
                icon: ShieldAlert,
                onSelect: () => useUiStore.getState().setArchitectureLintOpen(true),
              },
              {
                id: 'traffic',
                label: trafficSimulation ? 'Stop traffic simulation' : 'Simulate live traffic flow',
                description: 'Animated packets along every connection',
                icon: Activity,
                active: trafficSimulation,
                onSelect: () => setTrafficSimulation(!trafficSimulation),
              },
              {
                id: 'cycles',
                label: detectCycles
                  ? 'Circular-dependency check: ON'
                  : 'Circular-dependency check: OFF',
                description: 'System-design components only; org & workflow loops are ignored',
                icon: RefreshCcwDot,
                onSelect: () => setDetectCycles(!detectCycles),
              },
            ]}
          />
          <div className="my-1 h-px w-7 shrink-0 bg-border" />
        </>
      )}

      {!readOnly && (
        <>
          <ToolGroupButton
            label="Add Element"
            description="Role cards, connections, text labels, headings, sticky notes, code blocks and frames."
            icon={Plus}
            variants={[
              // Connecting is a 2D canvas tool.
              ...(is2D
                ? [
                    {
                      id: 'connect',
                      label: 'Connect nodes',
                      description: 'Click a source node, then a target node (or drag from a node handle)',
                      shortcut: 'C',
                      icon: Link2,
                      active: canvasTool === 'connect',
                      onSelect: () => setCanvasTool(canvasTool === 'connect' ? 'select' : 'connect'),
                    },
                  ]
                : []),
              {
                id: 'role',
                label: 'Role / Rich I/O Card',
                description: 'Logo, inputs, outputs & KPIs',
                shortcut: 'N',
                icon: Plus,
                onSelect: () => useUiStore.getState().setCreateRoleOpen(true),
              },
              {
                id: 'heading',
                label: 'Heading',
                description: 'Large section title',
                icon: Heading1,
                onSelect: () =>
                  addStencilNode({ ...stencilById('text-label'), label: 'Heading', subtitle: '' }),
              },
              {
                id: 'text',
                label: 'Text Label',
                description: 'Annotation or caption',
                icon: Type,
                onSelect: () => addStencilNode(stencilById('text-label')),
              },
              {
                id: 'sticky',
                label: 'Sticky Note',
                description: 'Notes, assumptions, open questions',
                icon: StickyNote,
                onSelect: () => addStencilNode(stencilById('sticky-yellow')),
              },
              {
                id: 'code',
                label: 'Code / SQL / JSON Block',
                description: 'Payloads, schemas and queries',
                icon: Code2,
                onSelect: () => addStencilNode(stencilById('shape-code-block')),
              },
              {
                id: 'frame',
                label: 'Group Frame',
                description: 'Container that moves its contents',
                icon: SquareDashed,
                onSelect: () => addStencilNode(stencilById('frame-vpc')),
              },
            ]}
          />
          <ToolGroupButton
            label="Import & Generate"
            description="Generate sheets from Mermaid, AI agent JSON, or infrastructure / architecture code."
            icon={FileCode2}
            variants={[
              {
                id: 'mermaid',
                label: 'Mermaid to Diagram',
                description: 'Flowchart / graph syntax',
                icon: FileCode2,
                onSelect: () => useUiStore.getState().setMermaidDialogOpen(true),
              },
              {
                id: 'json',
                label: 'Paste JSON / AI agent reply',
                description: 'FlowForge workbook or sheet JSON',
                icon: FileJson,
                onSelect: () => useUiStore.getState().setJsonImportOpen(true),
              },
              ...INFRA_VARIANTS.map((variant) => ({
                ...variant,
                onSelect: () => useUiStore.getState().openInfraImport(variant.format),
              })),
            ]}
          />
          <ToolGroupButton
            label="Arrange & Auto-Layout"
            description="Top-down, left-right, pack into a rectangle / square, or tidy up onto the grid. With 2+ roles selected, only the selection is arranged."
            icon={LayoutGrid}
            disabled={!is2D}
            footer={<LayoutSpacingPicker />}
            variants={[
              {
                id: 'layout-tb',
                label: 'Top-down (vertical)',
                description: 'Hierarchy flowing top → bottom',
                shortcut: 'L',
                icon: ArrowDownWideNarrow,
                onSelect: () => runAutoLayout('TB'),
              },
              {
                id: 'layout-lr',
                label: 'Left-right (horizontal)',
                description: 'Flow running left → right',
                shortcut: '⇧L',
                icon: ArrowRightLeft,
                onSelect: () => runAutoLayout('LR'),
              },
              {
                id: 'pack-screen',
                label: 'Fit into rectangle',
                description: 'Compact grid shaped like your screen, even spacing',
                shortcut: 'Alt+L',
                icon: RectangleHorizontal,
                onSelect: () => runPackLayout('screen'),
              },
              {
                id: 'pack-square',
                label: 'Fit into square',
                description: 'Compact square grid, even spacing',
                shortcut: 'Alt+⇧L',
                icon: Square,
                onSelect: () => runPackLayout('square'),
              },
              {
                id: 'tidy',
                label: 'Tidy up',
                description: 'Snap to the grid and line up near-aligned rows / columns, moving items only slightly',
                shortcut: 'Alt+T',
                icon: Grid2x2Check,
                onSelect: runTidyUp,
              },
            ]}
          />
          <div className="my-1 h-px w-7 shrink-0 bg-border" />
        </>
      )}
      {is2D && <CanvasOptionsPopover readOnly={readOnly} />}
      <FilterPopover readOnly={readOnly} />
      <CommentsPanel />
      <ToolGroupButton
        label="Panels: MiniMap, Outline & History"
        description="Show or hide the overview map, the outline tree and the undo history."
        icon={PanelsTopLeft}
        highlightActive={false}
        variants={[
          {
            id: 'minimap',
            label: showMinimap ? 'Hide MiniMap' : 'Show MiniMap',
            description: "Bird's-eye overview in the bottom-right corner",
            icon: MapIcon,
            active: showMinimap,
            onSelect: () => setShowMinimap(!showMinimap),
          },
          {
            id: 'outline',
            label: outlineOpen ? 'Hide Outline' : 'Show Outline',
            description: 'Keyboard & screen-reader friendly tree of the sheet',
            shortcut: 'Alt+O',
            icon: ListTree,
            active: outlineOpen,
            onSelect: () => useUiStore.getState().setOutlineOpen(!outlineOpen),
          },
          ...(readOnly
            ? []
            : [
                {
                  id: 'history',
                  label: historyPanelOpen ? 'Hide Undo History' : 'Show Undo History',
                  description: 'Recent changes; click one to jump back to it',
                  icon: History,
                  active: historyPanelOpen,
                  onSelect: () =>
                    usePlatformUiStore.getState().setHistoryPanelOpen(!historyPanelOpen),
                },
              ]),
        ]}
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
