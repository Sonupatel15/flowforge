import {
  type ConnectionEdge,
  type CustomEdgeType,
  resolveNodeColor,
} from '@flowforge/shared';
import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  type Connection,
  ConnectionMode,
  Controls,
  type EdgeChange,
  type EdgeTypes,
  getViewportForBounds,
  MarkerType,
  MiniMap,
  type NodeChange,
  type NodeTypes,
  type OnConnectEnd,
  type OnNodeDrag,
  ReactFlow,
  useReactFlow,
  useViewport,
} from '@xyflow/react';
import type { toPng } from 'html-to-image';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDownWideNarrow,
  ArrowRightLeft,
  BringToFront,
  ClipboardPaste,
  Copy,
  Crosshair,
  Grid2x2Check,
  Link2,
  ListChecks,
  Lock,
  Maximize,
  Plus,
  Radar,
  RectangleHorizontal,
  Scaling,
  Scissors,
  SendToBack,
  ServerCrash,
  SlidersHorizontal,
  Spline,
  Square as SquareIcon,
  StretchHorizontal,
  StretchVertical,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import { STENCIL_DRAG_MIME } from '@/components/layout/ComponentLibraryPanel';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { useFailureImpact, useHighlight, useVisibleGraph } from '@/hooks/useDerivedGraph';
import type { ResolvedTheme } from '@/hooks/useTheme';
import { handleToolbarKeyDown } from '@/lib/a11y';
import {
  addImageNodeFromFile,
  addNode,
  addStencilNode,
  alignSelection,
  copySelection,
  cutSelection,
  deleteSelection,
  distributeSelection,
  duplicateSelection,
  fitSwimlanes,
  makeSameSize,
  pasteSelection,
  renderedSizeOf,
  runAutoLayout,
  runPackLayout,
  runTidyUp,
} from '@/lib/actions';
import { carriedNodeIds } from '@/lib/containers';
import { edgeTypeLabel } from '@/lib/customTypes';
import { downloadDataUrl } from '@/lib/download';
import { isEdgeDimmed, isNodeDimmed } from '@/lib/highlight';
import { DEFAULT_NODE_SIZE, type NodeSize } from '@/lib/layout';
import { SYSTEM_DESIGN_STENCILS } from '@/lib/systemDesignLibrary';
import { cn, defaultZIndexForShape, modKeyLabel, slugify } from '@/lib/utils';
import { type PngExportOptions, registerViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { isDrawingCanvasTool, useUiStore } from '@/store/uiStore';
import { useEdgeColorResolver } from '@/store/viewAidsStore';

import { AlignmentGuides, type GuideLines } from './AlignmentGuides';
import { CanvasContextMenu, type ContextMenuItem } from './CanvasContextMenu';
import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM } from './canvasZoom';
import { CollaborationLayer } from './CollaborationLayer';
import { ConnectionEdgeLine } from './ConnectionEdgeLine';
import { FloatingConnectionToolbar } from './FloatingConnectionToolbar';
import { FloatingSelectionToolbar } from './FloatingSelectionToolbar';
import type { ConnectionFlowEdge, RoleFlowNode } from './flowTypes';
import { FreehandCanvasOverlay } from './FreehandCanvasOverlay';
import { LaserPointerOverlay } from './LaserPointerOverlay';
import { LintBadgesOverlay } from './LintBadgesOverlay';
import { RoleNodeCard } from './RoleNodeCard';
import { VersionComparePanel, VersionDiffOverlay } from './VersionDiffOverlay';

const nodeTypes: NodeTypes = { role: RoleNodeCard };
const edgeTypes: EdgeTypes = { connection: ConnectionEdgeLine };

const SNAP_GRID: [number, number] = [16, 16];
const NEW_NODE_JITTER = 60;
const PRESENTATION_CAPTION_HEIGHT = 260;
const FOCUS_MIN_ZOOM = 0.3;
const FOCUS_MAX_ZOOM = 1.3;
/** Distance (screen px) within which a dragged node's edge or centre lines up with another node. */
const ALIGN_THRESHOLD_PX = 6;
const NO_GUIDES: GuideLines = { x: null, y: null };

type ContextMenuTarget =
  | { kind: 'pane'; x: number; y: number }
  | { kind: 'node'; x: number; y: number; id: string }
  | { kind: 'edge'; x: number; y: number; id: string };

interface GraphEditor2DProps {
  readOnly: boolean;
  theme: ResolvedTheme;
}

function updateSelectedIds(
  current: string[],
  changes: Array<{ id: string; selected: boolean }>,
): string[] {
  const selected = new Set(current);
  for (const change of changes) {
    if (change.selected) {
      selected.add(change.id);
    } else {
      selected.delete(change.id);
    }
  }
  return [...selected];
}

function connectionAriaLabel(
  connection: ConnectionEdge,
  titleById: Map<string, string>,
  customEdgeTypes: CustomEdgeType[],
): string {
  const label = connection.label ? ` “${connection.label}”` : '';
  const source = titleById.get(connection.source) ?? 'Untitled';
  const target = titleById.get(connection.target) ?? 'Untitled';
  return `${edgeTypeLabel(connection, customEdgeTypes)} connection${label} from ${source} to ${target}`;
}

function isExportableElement(element: HTMLElement): boolean {
  const excluded = ['react-flow__minimap', 'react-flow__controls', 'react-flow__panel'];
  return !excluded.some((className) => element.classList?.contains(className));
}

function ZoomPill(): React.JSX.Element {
  const { zoom } = useViewport();
  const reactFlow = useReactFlow();
  const selection = useGraphStore((state) => state.selection);
  const [open, setOpen] = useState(false);

  return (
    <div className="pointer-events-auto relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="rounded-md border bg-card px-2 py-1 text-xs font-semibold tabular-nums shadow-sm hover:bg-accent"
        title="Zoom level (click for presets)"
      >
        {Math.round(zoom * 100)}%
      </button>
      {open && (
        <div className="absolute bottom-9 left-0 z-50 w-36 rounded-lg border bg-popover p-1 text-xs shadow-lg">
          {[0.5, 0.75, 1, 1.5, 2].map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => {
                void reactFlow.zoomTo(lvl, { duration: 250 });
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1 hover:bg-accent"
            >
              <span>{Math.round(lvl * 100)}%</span>
            </button>
          ))}
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            onClick={() => {
              void reactFlow.fitView({ padding: 0.2, duration: 350 });
              setOpen(false);
            }}
            className="flex w-full items-center rounded px-2 py-1 hover:bg-accent"
          >
            Fit to view (F)
          </button>
          {selection.nodeIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void reactFlow.fitView({
                  nodes: selection.nodeIds.map((id) => ({ id })),
                  padding: 0.35,
                  duration: 350,
                });
                setOpen(false);
              }}
              className="flex w-full items-center rounded px-2 py-1 hover:bg-accent"
            >
              Zoom to selection
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function isInteractiveElement(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('input, textarea, select, button, a, [contenteditable="true"], [role="menuitem"]') !==
      null
  );
}

/** Left / centre / right (or top / middle / bottom) lines of a node, in flow coordinates. */
function alignmentLines(start: number, size: number): number[] {
  return [start, start + size / 2, start + size];
}

/** Finds the line of `candidates` closest to one of `own`, within `threshold`. */
function closestAlignment(own: number[], candidates: number[], threshold: number): number | null {
  let best: number | null = null;
  let bestDistance = threshold;
  for (const line of own) {
    for (const candidate of candidates) {
      const distance = Math.abs(candidate - line);
      if (distance <= bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }
  return best;
}

export function GraphEditor2D({ readOnly, theme }: GraphEditor2DProps): React.JSX.Element {
  const reactFlow = useReactFlow<RoleFlowNode, ConnectionFlowEdge>();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { nodes: visibleNodes, edges: visibleEdges } = useVisibleGraph();
  const boardName = useGraphStore((state) => state.boardName);
  const selection = useGraphStore((state) => state.selection);
  const highlight = useHighlight();
  const failureImpact = useFailureImpact();
  const isPresenting = useUiStore((state) => state.presentation !== null);
  const canvasTool = useUiStore((state) => state.canvasTool);
  const connectSourceId = useUiStore((state) => state.connectSourceId);
  const snapToGrid = useUiStore((state) => state.snapToGrid);
  const canvasBackground = useUiStore((state) => state.canvasBackground);
  const sketchMode = useUiStore((state) => state.sketchMode);
  const showMinimap = useUiStore((state) => state.showMinimap);
  const trafficSimulation = useUiStore((state) => state.trafficSimulation);
  const resolveEdgeColor = useEdgeColorResolver();
  const customEdgeTypes = useGraphStore((state) => state.customEdgeTypes);
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [spacePan, setSpacePan] = useState(false);
  const [alignGuides, setAlignGuides] = useState<GuideLines>(NO_GUIDES);
  const frameDragStartRef = useRef<{
    frameId: string;
    startPos: { x: number; y: number };
    childOrigins: Array<{ id: string; x: number; y: number }>;
  } | null>(null);

  const isPanTool = canvasTool === 'pan' || spacePan;
  const isConnectTool = !readOnly && canvasTool === 'connect';
  const isLaserTool = canvasTool === 'laser';
  const isDrawingTool = !readOnly && isDrawingCanvasTool(canvasTool);
  const connectSourceNode = connectSourceId
    ? visibleNodes.find((node) => node.id === connectSourceId)
    : undefined;

  // Hold Space to pan temporarily with any tool.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      // Space activates focused buttons and types in fields: leave those alone.
      if (isInteractiveElement(e.target)) return;
      e.preventDefault();
      setSpacePan(true);
    }
    function onKeyUp(e: KeyboardEvent): void {
      if (e.code === 'Space') setSpacePan(false);
    }
    // Releasing Space in another window would otherwise leave pan mode stuck on.
    function onBlur(): void {
      setSpacePan(false);
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const buildFlowNodes = useCallback(
    (previous: RoleFlowNode[]): RoleFlowNode[] => {
      const previousById = new Map(previous.map((node) => [node.id, node]));
      const selectedIds = new Set(selection.nodeIds);
      return visibleNodes.map((role) => ({
        id: role.id,
        type: 'role',
        position: role.position,
        zIndex: role.zIndex ?? defaultZIndexForShape(role.shape),
        // Keep React Flow's measurements so nodes stay visible between rebuilds.
        measured: previousById.get(role.id)?.measured,
        selected: selectedIds.has(role.id),
        draggable: !readOnly && !role.locked && !isPanTool && !isConnectTool && !isLaserTool,
        data: {
          role,
          dimmed: isNodeDimmed(highlight, role.id),
          readOnly,
          isConnectSource: isConnectTool && connectSourceId === role.id,
          failureState: failureImpact?.states.get(role.id) ?? null,
        },
      }));
    },
    [
      visibleNodes,
      selection.nodeIds,
      highlight,
      readOnly,
      isPanTool,
      isConnectTool,
      isLaserTool,
      connectSourceId,
      failureImpact,
    ],
  );

  const [flowNodes, setFlowNodes] = useState<RoleFlowNode[]>(() => buildFlowNodes([]));

  useEffect(() => {
    setFlowNodes((previous) => buildFlowNodes(previous));
  }, [buildFlowNodes]);

  // Keyed on the titles only, so moving cards does not rebuild every edge.
  const nodeTitlesJson = useMemo(
    () => JSON.stringify(visibleNodes.map((node) => [node.id, node.title || 'Untitled'])),
    [visibleNodes],
  );
  const titleById = useMemo(
    () => new Map<string, string>(JSON.parse(nodeTitlesJson) as Array<[string, string]>),
    [nodeTitlesJson],
  );

  const flowEdges = useMemo((): ConnectionFlowEdge[] => {
    const selectedEdgeIds = new Set(selection.edgeIds);
    return visibleEdges.map((connection) => {
    const effectiveConnection =
      trafficSimulation && connection.style !== 'animated'
        ? { ...connection, style: 'animated' as const }
        : connection;
    const color = resolveEdgeColor(connection.type, connection.color);
    const marker = { type: MarkerType.ArrowClosed, color, width: 18, height: 18 };
    return {
      id: connection.id,
      type: 'connection',
      source: connection.source,
      target: connection.target,
      selected: selectedEdgeIds.has(connection.id),
      reconnectable: !readOnly,
      markerEnd: marker,
      markerStart: connection.direction === 'two-way' ? marker : undefined,
      // Screen readers get the connection type in words, not only as a colour.
      ariaLabel: connectionAriaLabel(connection, titleById, customEdgeTypes),
      data: {
        connection: effectiveConnection,
        dimmed: isEdgeDimmed(highlight, connection.id),
        readOnly,
        broken: failureImpact?.brokenEdgeIds.includes(connection.id) ?? false,
      },
    };
    });
  }, [
    visibleEdges,
    titleById,
    selection.edgeIds,
    highlight,
    readOnly,
    trafficSimulation,
    failureImpact,
    resolveEdgeColor,
    customEdgeTypes,
  ]);

  /* ---------- View commands for toolbar, search, presentation and export ---------- */

  useEffect(() => {
    function exportFilename(extension: string): string {
      return `${slugify(useGraphStore.getState().boardName)}-2d.${extension}`;
    }
    function exportOptions(opts?: PngExportOptions): Parameters<typeof toPng>[1] {
      const background = getComputedStyle(document.documentElement).getPropertyValue('--canvas');
      return {
        backgroundColor: opts?.transparent ? undefined : `hsl(${background.trim()})`,
        pixelRatio: opts?.scale ?? 3,
        filter: (element: HTMLElement) => isExportableElement(element),
      };
    }
    function flowElement(): HTMLElement {
      const element = wrapperRef.current?.querySelector<HTMLElement>('.react-flow');
      if (!element) {
        throw new Error('The canvas is not ready yet.');
      }
      return element;
    }

    return registerViewCommands({
      fitView: () => {
        void reactFlow.fitView({ padding: 0.2, duration: 500 });
      },
      focusNodes: (nodeIds) => {
        const bounds = wrapperRef.current?.getBoundingClientRect();
        if (nodeIds.length === 0 || !bounds) {
          return;
        }
        // While presenting, keep the focused roles above the caption card.
        const reservedBottom = useUiStore.getState().presentation ? PRESENTATION_CAPTION_HEIGHT : 0;
        const viewport = getViewportForBounds(
          reactFlow.getNodesBounds(nodeIds),
          bounds.width,
          Math.max(bounds.height - reservedBottom, 200),
          FOCUS_MIN_ZOOM,
          FOCUS_MAX_ZOOM,
          nodeIds.length === 1 ? 0.6 : 0.3,
        );
        void reactFlow.setViewport(viewport, { duration: 700 });
      },
      getNewNodePosition: () => {
        const bounds = wrapperRef.current?.getBoundingClientRect();
        if (!bounds) {
          return { x: 0, y: 0 };
        }
        const center = reactFlow.screenToFlowPosition({
          x: bounds.left + bounds.width / 2,
          y: bounds.top + bounds.height / 2,
        });
        const jitter = (): number => Math.round((Math.random() - 0.5) * NEW_NODE_JITTER);
        return {
          x: Math.round(center.x - DEFAULT_NODE_SIZE.width / 2 + jitter()),
          y: Math.round(center.y - DEFAULT_NODE_SIZE.height / 2 + jitter()),
        };
      },
      getNodeSizes: () => {
        const sizes = new Map<string, NodeSize>();
        for (const node of reactFlow.getNodes()) {
          if (node.measured?.width && node.measured.height) {
            sizes.set(node.id, { width: node.measured.width, height: node.measured.height });
          }
        }
        return sizes;
      },
      exportPng: async (opts) => {
        const scale = opts?.scale ?? 3;
        // html-to-image is only needed for exports, so it is loaded on first use.
        const { toPng: renderPng } = await import('html-to-image');
        downloadDataUrl(await renderPng(flowElement(), exportOptions(opts)), exportFilename('png'));
        toast.success(
          `Exported high-resolution PNG (${scale}×${opts?.transparent ? ', transparent' : ''})`,
        );
      },
      capturePngDataUrl: async () => {
        try {
          const { toPng: renderPng } = await import('html-to-image');
          return await renderPng(flowElement(), exportOptions());
        } catch {
          return null;
        }
      },
      getViewport: () => reactFlow.getViewport(),
      setViewport: (viewport) => {
        void reactFlow.setViewport(viewport, { duration: 300 });
      },
      exportSvg: async (opts) => {
        const { toSvg: renderSvg } = await import('html-to-image');
        downloadDataUrl(await renderSvg(flowElement(), exportOptions(opts)), exportFilename('svg'));
        toast.success('Exported vector SVG');
      },
    });
  }, [reactFlow]);

  /* ---------- React Flow event handlers ---------- */

  const handleNodesChange = useCallback((changes: NodeChange<RoleFlowNode>[]): void => {
    setFlowNodes((current) => applyNodeChanges(changes, current));
    const selectChanges = changes.filter((change) => change.type === 'select');
    if (selectChanges.length > 0) {
      const { selection: current, setSelection } = useGraphStore.getState();
      setSelection({ ...current, nodeIds: updateSelectedIds(current.nodeIds, selectChanges) });
    }
  }, []);

  const handleEdgesChange = useCallback((changes: EdgeChange<ConnectionFlowEdge>[]): void => {
    const selectChanges = changes.filter((change) => change.type === 'select');
    if (selectChanges.length > 0) {
      const { selection: current, setSelection } = useGraphStore.getState();
      setSelection({ ...current, edgeIds: updateSelectedIds(current.edgeIds, selectChanges) });
    }
  }, []);

  const handleNodeDragStart: OnNodeDrag<RoleFlowNode> = useCallback(
    (_event, node, draggedNodes): void => {
      const allNodes = useGraphStore.getState().nodes;
      const movingIds = new Set(draggedNodes.map((dragged) => dragged.id));
      movingIds.add(node.id);

      // Grouped siblings (Ctrl+G) travel with any dragged member of their group.
      const groupIds = new Set(
        allNodes
          .filter((n) => movingIds.has(n.id) && n.groupId)
          .map((n) => n.groupId as string),
      );
      const followerIds = new Set<string>();
      for (const n of allNodes) {
        if (!movingIds.has(n.id) && !n.locked && n.groupId && groupIds.has(n.groupId)) {
          followerIds.add(n.id);
        }
      }
      // Frames and swimlanes (also nested ones) carry the unlocked items inside them.
      const carried = carriedNodeIds([...movingIds, ...followerIds], allNodes, renderedSizeOf());
      for (const id of carried) {
        followerIds.add(id);
      }

      if (followerIds.size > 0) {
        frameDragStartRef.current = {
          frameId: node.id,
          startPos: { x: node.position.x, y: node.position.y },
          childOrigins: allNodes
            .filter((n) => followerIds.has(n.id))
            .map((n) => ({ id: n.id, x: n.position.x, y: n.position.y })),
        };
      } else {
        frameDragStartRef.current = null;
      }
    },
    [],
  );

  const handleNodeDrag: OnNodeDrag<RoleFlowNode> = useCallback(
    (_event, dragged, draggedNodes): void => {
      const draggedIds = new Set(draggedNodes.map((node) => node.id));

      // Nodes inside a dragged frame follow it live, not only when the drag ends.
      const frameDrag = frameDragStartRef.current;
      if (frameDrag && frameDrag.frameId === dragged.id && frameDrag.childOrigins.length > 0) {
        const dx = dragged.position.x - frameDrag.startPos.x;
        const dy = dragged.position.y - frameDrag.startPos.y;
        const origins = new Map(frameDrag.childOrigins.map((child) => [child.id, child]));
        setFlowNodes((current) =>
          current.map((node) => {
            const origin = origins.get(node.id);
            if (!origin || draggedIds.has(node.id)) {
              return node;
            }
            return { ...node, position: { x: origin.x + dx, y: origin.y + dy } };
          }),
        );
      }

      // Alignment guides only make sense when a single node is dragged.
      if (draggedNodes.length !== 1) {
        setAlignGuides((current) => (current === NO_GUIDES ? current : NO_GUIDES));
        return;
      }
      const threshold = ALIGN_THRESHOLD_PX / reactFlow.getViewport().zoom;
      const width = dragged.measured?.width ?? 0;
      const height = dragged.measured?.height ?? 0;
      const ownX = alignmentLines(dragged.position.x, width);
      const ownY = alignmentLines(dragged.position.y, height);
      const candidatesX: number[] = [];
      const candidatesY: number[] = [];
      for (const other of reactFlow.getNodes()) {
        if (draggedIds.has(other.id) || frameDrag?.childOrigins.some((c) => c.id === other.id)) {
          continue;
        }
        candidatesX.push(...alignmentLines(other.position.x, other.measured?.width ?? 0));
        candidatesY.push(...alignmentLines(other.position.y, other.measured?.height ?? 0));
      }
      const x = closestAlignment(ownX, candidatesX, threshold);
      const y = closestAlignment(ownY, candidatesY, threshold);
      setAlignGuides((current) => {
        if (current.x === x && current.y === y) {
          return current;
        }
        return x === null && y === null ? NO_GUIDES : { x, y };
      });
    },
    [reactFlow],
  );

  const handleNodeDragStop: OnNodeDrag<RoleFlowNode> = useCallback(
    (_event, draggedNode, draggedNodes): void => {
      setAlignGuides(NO_GUIDES);
      const positions: Record<string, { x: number; y: number }> = Object.fromEntries(
        draggedNodes.map((node) => [
          node.id,
          { x: Math.round(node.position.x), y: Math.round(node.position.y) },
        ]),
      );

      // Move child nodes inside a dragged Frame together
      const frameDrag = frameDragStartRef.current;
      if (frameDrag && frameDrag.frameId === draggedNode.id && frameDrag.childOrigins.length > 0) {
        const dx = Math.round(draggedNode.position.x - frameDrag.startPos.x);
        const dy = Math.round(draggedNode.position.y - frameDrag.startPos.y);
        for (const child of frameDrag.childOrigins) {
          if (!positions[child.id]) {
            positions[child.id] = { x: child.x + dx, y: child.y + dy };
          }
        }
      }
      frameDragStartRef.current = null;

      useGraphStore.getState().moveNodes(positions);
      // A node dropped into a lane makes the lane grow; stacked lanes realign.
      fitSwimlanes();
    },
    [],
  );

  const handleConnect = useCallback((connection: Connection): void => {
    const edge = useGraphStore.getState().addEdge({
      source: connection.source,
      target: connection.target,
      createdBy: useUiStore.getState().userName,
    });
    if (edge) {
      useUiStore.getState().setDetailsOpen(true);
      toast.success('Roles connected — describe what flows & value enhanced in Details.');
      return;
    }
    if (connection.source !== connection.target) {
      toast.info('These roles are already connected in this direction.');
    }
  }, []);

  const handleReconnect = useCallback(
    (oldEdge: ConnectionFlowEdge, newConnection: Connection): void => {
      if (readOnly || !newConnection.source || !newConnection.target) {
        return;
      }
      if (newConnection.source === newConnection.target) {
        return;
      }
      useGraphStore.getState().updateEdge(oldEdge.id, {
        source: newConnection.source,
        target: newConnection.target,
        controlPoint: null,
      });
      toast.success('Connection moved to new role');
    },
    [readOnly],
  );

  const handleConnectEnd: OnConnectEnd = useCallback(
    (event, connectionState) => {
      if (readOnly || connectionState.isValid || !connectionState.fromNode) {
        return;
      }
      const targetElement = event.target as HTMLElement | null;
      if (!targetElement?.classList.contains('react-flow__pane')) {
        return;
      }
      const pointer = 'changedTouches' in event ? event.changedTouches[0] : event;
      if (!pointer) {
        return;
      }
      const flowPos = reactFlow.screenToFlowPosition({
        x: pointer.clientX,
        y: pointer.clientY,
      });
      const graph = useGraphStore.getState();
      const userName = useUiStore.getState().userName;
      const newNode = graph.addNode({
        position: {
          x: Math.round(flowPos.x - DEFAULT_NODE_SIZE.width / 2),
          y: Math.round(flowPos.y - DEFAULT_NODE_SIZE.height / 2),
        },
        createdBy: userName,
      });
      if (!newNode) {
        return;
      }
      graph.addEdge({
        source: connectionState.fromNode.id,
        target: newNode.id,
        createdBy: userName,
      });
      graph.selectNode(newNode.id);
      useUiStore.getState().setDetailsOpen(true);
      toast.success('Created & connected new role — name it and define its inputs/outputs.');
    },
    [reactFlow, readOnly],
  );

  const handleNodeClick = useCallback(
    (_event: ReactMouseEvent, node: RoleFlowNode): void => {
      if (!isConnectTool) {
        return;
      }
      const ui = useUiStore.getState();
      if (!ui.connectSourceId) {
        ui.setConnectSourceId(node.id);
        return;
      }
      if (ui.connectSourceId === node.id) {
        ui.setConnectSourceId(null);
        return;
      }
      const edge = useGraphStore.getState().addEdge({
        source: ui.connectSourceId,
        target: node.id,
        createdBy: ui.userName,
      });
      ui.setCanvasTool('select');
      if (edge) {
        ui.setDetailsOpen(true);
        toast.success('Link created — add what flows between these roles in Details.');
      } else {
        toast.info('These roles are already connected in this direction.');
      }
    },
    [isConnectTool],
  );

  function handleDragOver(event: ReactDragEvent<HTMLDivElement>): void {
    if (readOnly) return;
    if (
      event.dataTransfer.types.includes(STENCIL_DRAG_MIME) ||
      event.dataTransfer.types.includes('Files')
    ) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }

  function handleDrop(event: ReactDragEvent<HTMLDivElement>): void {
    if (readOnly) return;
    const stencilId = event.dataTransfer.getData(STENCIL_DRAG_MIME);
    if (stencilId) {
      event.preventDefault();
      const stencil = SYSTEM_DESIGN_STENCILS.find((item) => item.id === stencilId);
      if (!stencil) return;
      const position = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addStencilNode(stencil, {
        x: Math.round(position.x - (stencil.width ?? DEFAULT_NODE_SIZE.width) / 2),
        y: Math.round(position.y - (stencil.height ?? DEFAULT_NODE_SIZE.height) / 2),
      });
      return;
    }

    // Desktop image file drop
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) {
      return;
    }
    event.preventDefault();
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (images.length === 0) {
      toast.info('Only image files can be dropped onto the canvas.');
      return;
    }
    const position = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    images.forEach((file, index) => {
      void addImageNodeFromFile(file, { x: position.x + index * 40, y: position.y + index * 40 });
    });
  }

  function handleDoubleClick(event: ReactMouseEvent<HTMLDivElement>): void {
    if (readOnly) {
      return;
    }
    const target = event.target as HTMLElement;
    if (!target.classList.contains('react-flow__pane')) {
      return;
    }
    const position = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    addNode({
      x: Math.round(position.x - DEFAULT_NODE_SIZE.width / 2),
      y: Math.round(position.y - DEFAULT_NODE_SIZE.height / 2),
    });
  }

  /* ---------- Context menu ---------- */

  const closeContextMenu = useCallback((): void => setContextMenu(null), []);

  function contextMenuItems(target: ContextMenuTarget): ContextMenuItem[] {
    const ui = useUiStore.getState();
    const graph = useGraphStore.getState();
    switch (target.kind) {
      case 'pane': {
        const fitItem: ContextMenuItem = {
          label: 'Fit to view',
          icon: Maximize,
          shortcut: 'F',
          onSelect: () => void reactFlow.fitView({ padding: 0.2, duration: 500 }),
        };
        if (readOnly) {
          return [fitItem];
        }
        return [
          {
            label: 'Add node here',
            icon: Plus,
            shortcut: 'N',
            onSelect: () => {
              const position = reactFlow.screenToFlowPosition({ x: target.x, y: target.y });
              addNode({
                x: Math.round(position.x - DEFAULT_NODE_SIZE.width / 2),
                y: Math.round(position.y - DEFAULT_NODE_SIZE.height / 2),
              });
            },
          },
          ...(graph.clipboard
            ? [
                {
                  label: 'Paste',
                  icon: ClipboardPaste,
                  shortcut: `${modKeyLabel}+V`,
                  onSelect: () => pasteSelection(),
                },
              ]
            : []),
          ...(graph.nodes.length > 0
            ? [
                {
                  label: 'Select all',
                  icon: ListChecks,
                  shortcut: `${modKeyLabel}+A`,
                  onSelect: () => graph.selectAll(),
                },
              ]
            : []),
          {
            label: 'Auto-layout top-down',
            icon: ArrowDownWideNarrow,
            shortcut: 'L',
            onSelect: () => runAutoLayout('TB'),
          },
          {
            label: 'Auto-layout left-right',
            icon: ArrowRightLeft,
            shortcut: '⇧L',
            onSelect: () => runAutoLayout('LR'),
          },
          {
            label: 'Fit into rectangle (compact grid)',
            icon: RectangleHorizontal,
            shortcut: 'Alt+L',
            onSelect: () => runPackLayout('screen'),
          },
          {
            label: 'Fit into square (compact grid)',
            icon: SquareIcon,
            shortcut: 'Alt+⇧L',
            onSelect: () => runPackLayout('square'),
          },
          {
            label: 'Tidy up (snap to grid)',
            icon: Grid2x2Check,
            shortcut: 'Alt+T',
            onSelect: runTidyUp,
          },
          fitItem,
        ];
      }
      case 'node': {
        const nodeObj = graph.nodes.find((n) => n.id === target.id);
        const focusItems: ContextMenuItem[] = [
          {
            label: 'Focus on this node',
            icon: Crosshair,
            onSelect: () => ui.setFocus({ mode: 'neighbors', nodeId: target.id }),
          },
          {
            label: 'What reaches this node?',
            icon: Radar,
            onSelect: () => ui.setFocus({ mode: 'upstream', nodeId: target.id }),
          },
          {
            label: ui.failedNodeIds.includes(target.id)
              ? 'Bring back up (what-if)'
              : 'Simulate failure (what-if)',
            icon: ServerCrash,
            onSelect: () => ui.toggleFailedNode(target.id),
          },
        ];
        if (readOnly) {
          return focusItems;
        }
        const selectTarget = (): void => {
          if (!graph.selection.nodeIds.includes(target.id)) {
            graph.selectNode(target.id);
          }
        };
        return [
          {
            label: 'Edit details',
            icon: SlidersHorizontal,
            onSelect: () => {
              graph.selectNode(target.id);
              ui.setDetailsOpen(true);
            },
          },
          {
            label: 'Connect to another node…',
            icon: Link2,
            shortcut: 'C',
            onSelect: () => ui.startConnectFrom(target.id),
          },
          ...focusItems,
          {
            label: 'Copy',
            icon: Copy,
            shortcut: `${modKeyLabel}+C`,
            onSelect: () => {
              selectTarget();
              copySelection();
            },
          },
          {
            label: 'Cut',
            icon: Scissors,
            shortcut: `${modKeyLabel}+X`,
            onSelect: () => {
              selectTarget();
              cutSelection();
            },
          },
          {
            label: 'Duplicate',
            icon: Copy,
            shortcut: `${modKeyLabel}+D`,
            onSelect: () => {
              selectTarget();
              duplicateSelection();
            },
          },
          ...(graph.selection.nodeIds.length >= 2 && graph.selection.nodeIds.includes(target.id)
            ? [
                {
                  label: 'Make same size',
                  icon: Scaling,
                  onSelect: () => makeSameSize('both'),
                },
              ]
            : []),
          {
            label: 'Bring to front',
            icon: BringToFront,
            onSelect: () => graph.bringToFront([target.id]),
          },
          {
            label: 'Send to back',
            icon: SendToBack,
            onSelect: () => graph.sendToBack([target.id]),
          },
          {
            label: nodeObj?.locked ? 'Unlock' : 'Lock position',
            icon: nodeObj?.locked ? Unlock : Lock,
            onSelect: () => graph.toggleLockNodes([target.id]),
          },
          {
            label: 'Delete',
            icon: Trash2,
            shortcut: 'Del',
            destructive: true,
            onSelect: () => {
              selectTarget();
              deleteSelection();
            },
          },
        ];
      }
      case 'edge': {
        const edgeObj = graph.edges.find((e) => e.id === target.id);
        return [
          {
            label: 'Edit connection',
            icon: SlidersHorizontal,
            onSelect: () => {
              graph.selectEdge(target.id);
              ui.setDetailsOpen(true);
            },
          },
          ...(edgeObj?.controlPoint
            ? [
                {
                  label: 'Reset curve',
                  icon: Spline,
                  onSelect: () => graph.updateEdge(target.id, { controlPoint: null }),
                },
              ]
            : []),
          {
            label: 'Delete connection',
            icon: Trash2,
            shortcut: 'Del',
            destructive: true,
            onSelect: () => {
              graph.selectEdge(target.id);
              deleteSelection();
            },
          },
        ];
      }
    }
  }

  const selectedNodeCount = selection.nodeIds.length;

  return (
    <div
      ref={wrapperRef}
      className={cn(
        'relative h-full w-full',
        readOnly && 'flowforge-readonly',
        isConnectTool && 'flowforge-connect-mode',
        sketchMode && 'flowforge-sketch-mode',
        isLaserTool && 'cursor-crosshair',
      )}
      onDoubleClick={handleDoubleClick}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <LaserPointerOverlay
        active={isLaserTool}
        onExit={() => useUiStore.getState().setCanvasTool('select')}
      />
      {!isPresenting && !isLaserTool && !isDrawingTool && !isConnectTool && (
        <>
          <FloatingSelectionToolbar readOnly={readOnly} />
          <FloatingConnectionToolbar readOnly={readOnly} />
        </>
      )}
      <ReactFlow<RoleFlowNode, ConnectionFlowEdge>
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onNodeDragStart={handleNodeDragStart}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={handleNodeClick}
        onConnect={handleConnect}
        onReconnect={handleReconnect}
        edgesReconnectable={!readOnly}
        onConnectEnd={handleConnectEnd}
        isValidConnection={(connection) => connection.source !== connection.target}
        connectionMode={ConnectionMode.Loose}
        onPaneClick={() => {
          if (isConnectTool) {
            useUiStore.getState().setConnectSourceId(null);
          } else {
            useGraphStore.getState().clearSelection();
          }
          closeContextMenu();
        }}
        onPaneContextMenu={(event) => {
          event.preventDefault();
          setContextMenu({ kind: 'pane', x: event.clientX, y: event.clientY });
        }}
        onNodeContextMenu={(event, node) => {
          event.preventDefault();
          setContextMenu({ kind: 'node', x: event.clientX, y: event.clientY, id: node.id });
        }}
        onEdgeContextMenu={(event, edge) => {
          event.preventDefault();
          if (!readOnly) {
            setContextMenu({ kind: 'edge', x: event.clientX, y: event.clientY, id: edge.id });
          }
        }}
        nodesDraggable={!readOnly && !isPanTool && !isConnectTool}
        nodesConnectable={!readOnly}
        panOnDrag
        elementsSelectable={!isPanTool}
        deleteKeyCode={null}
        selectionKeyCode="Shift"
        multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        zoomOnDoubleClick={false}
        snapToGrid={snapToGrid}
        snapGrid={SNAP_GRID}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={CANVAS_MIN_ZOOM}
        maxZoom={CANVAS_MAX_ZOOM}
        colorMode={theme}
        aria-label={`${boardName} graph editor`}
      >
        {canvasBackground !== 'none' && (
          <Background
            variant={
              canvasBackground === 'lines' ? BackgroundVariant.Lines : BackgroundVariant.Dots
            }
            gap={SNAP_GRID[0]}
            size={canvasBackground === 'lines' ? 1 : 1.2}
          />
        )}
        <CollaborationLayer readOnly={readOnly} />
        {!isPresenting && (
          <>
            <FreehandCanvasOverlay readOnly={readOnly} suspended={spacePan} />
            <AlignmentGuides guides={alignGuides} />
            <LintBadgesOverlay />
            <VersionDiffOverlay />
            <div className="pointer-events-none absolute bottom-3 left-14 z-30 flex items-center gap-1.5">
              <ZoomPill />
            </div>
            {showMinimap && (
              <MiniMap
                pannable
                zoomable
                ariaLabel="Mini map"
                nodeBorderRadius={8}
                nodeColor={(node) => {
                  const role = (node as RoleFlowNode).data.role;
                  return resolveNodeColor(role.category, role.color);
                }}
                style={{ width: 168, height: 112 }}
                className="!rounded-lg !border !shadow-sm"
              />
            )}
            <Controls showInteractive={false} className="!rounded-lg !shadow-sm" />
          </>
        )}
      </ReactFlow>

      {isConnectTool && !isPresenting && (
        <div
          role="status"
          className="pointer-events-auto absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-emerald-500/40 bg-card/95 px-4 py-1.5 text-xs font-medium text-card-foreground shadow-md backdrop-blur"
        >
          <Link2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>
            {connectSourceNode
              ? `Connecting from “${connectSourceNode.title}” — click a target role`
              : 'Connect mode — click the source role, then click the target role'}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-5 rounded-full"
            aria-label="Exit connect mode"
            onClick={() => useUiStore.getState().setCanvasTool('select')}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}

      {!readOnly && !isPresenting && selectedNodeCount >= 2 && (
        <div
          role="toolbar"
          aria-label="Align and distribute selected roles"
          onKeyDown={handleToolbarKeyDown}
          className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border bg-card/95 p-1 shadow-md backdrop-blur"
        >
          <span className="px-2 text-[11px] font-semibold text-muted-foreground">
            {selectedNodeCount} selected
          </span>
          <div className="mx-0.5 h-5 w-px bg-border" />
          <Tooltip content="Align left">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Align left"
              onClick={() => alignSelection('left')}
            >
              <AlignStartVertical className="size-4" />
            </Button>
          </Tooltip>
          <Tooltip content="Align horizontal center">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Align horizontal center"
              onClick={() => alignSelection('center')}
            >
              <AlignCenterVertical className="size-4" />
            </Button>
          </Tooltip>
          <Tooltip content="Align right">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Align right"
              onClick={() => alignSelection('right')}
            >
              <AlignEndVertical className="size-4" />
            </Button>
          </Tooltip>
          <div className="mx-0.5 h-5 w-px bg-border" />
          <Tooltip content="Align top">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Align top"
              onClick={() => alignSelection('top')}
            >
              <AlignStartHorizontal className="size-4" />
            </Button>
          </Tooltip>
          <Tooltip content="Align vertical middle">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Align vertical middle"
              onClick={() => alignSelection('middle')}
            >
              <AlignCenterHorizontal className="size-4" />
            </Button>
          </Tooltip>
          <Tooltip content="Align bottom">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Align bottom"
              onClick={() => alignSelection('bottom')}
            >
              <AlignEndHorizontal className="size-4" />
            </Button>
          </Tooltip>
          {selectedNodeCount >= 3 && (
            <>
              <div className="mx-0.5 h-5 w-px bg-border" />
              <Tooltip content="Distribute horizontally">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Distribute horizontally"
                  onClick={() => distributeSelection('horizontal')}
                >
                  <AlignHorizontalSpaceAround className="size-4" />
                </Button>
              </Tooltip>
              <Tooltip content="Distribute vertically">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Distribute vertically"
                  onClick={() => distributeSelection('vertical')}
                >
                  <AlignVerticalSpaceAround className="size-4" />
                </Button>
              </Tooltip>
            </>
          )}
          <div className="mx-0.5 h-5 w-px bg-border" />
          <Tooltip content="Same width (match the widest)">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Make same width"
              onClick={() => makeSameSize('width')}
            >
              <StretchHorizontal className="size-4" />
            </Button>
          </Tooltip>
          <Tooltip content="Same height (match the tallest)">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Make same height"
              onClick={() => makeSameSize('height')}
            >
              <StretchVertical className="size-4" />
            </Button>
          </Tooltip>
          <Tooltip content="Same size (match the largest)">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Make same size"
              onClick={() => makeSameSize('both')}
            >
              <Scaling className="size-4" />
            </Button>
          </Tooltip>
        </div>
      )}

      {!isPresenting && <VersionComparePanel />}

      {contextMenu && (
        <CanvasContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems(contextMenu)}
          onClose={closeContextMenu}
        />
      )}
    </div>
  );
}
