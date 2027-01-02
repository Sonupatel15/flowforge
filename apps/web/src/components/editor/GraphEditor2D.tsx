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
  MarkerType,
  MiniMap,
  type NodeChange,
  type NodeTypes,
  type OnConnectEnd,
  ReactFlow,
  useReactFlow,
  type XYPosition,
} from '@xyflow/react';
import { LassoSelect, Link2, X } from 'lucide-react';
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
import { ImpliedConnectionsOverlay } from '@/components/model/ImpliedConnectionsOverlay';
import { Button } from '@/components/ui/button';
import { useFailureImpact, useHighlight, useVisibleGraph } from '@/hooks/useDerivedGraph';
import { useSheetAccess } from '@/hooks/useSheetAccess';
import type { ResolvedTheme } from '@/hooks/useTheme';
import {
  addImageNodeFromFile,
  addNode,
  addStencilNode,
  DIAGRAM_FILE_PATTERN,
  importBoardFile,
  importSceneFromImage,
  mayContainScene,
} from '@/lib/actions';
import { edgeTypeLabel } from '@/lib/customTypes';
import { isEdgeDimmed, isNodeDimmed } from '@/lib/highlight';
import { DEFAULT_NODE_SIZE } from '@/lib/layout';
import { applyPerspectiveFilter } from '@/lib/model/perspectives';
import { SYSTEM_DESIGN_STENCILS } from '@/lib/systemDesignLibrary';
import { cn, defaultZIndexForShape } from '@/lib/utils';
import { useCanvasPrefsStore, wheelModeFlowProps } from '@/store/canvasPrefsStore';
import { useGraphStore } from '@/store/graphStore';
import { usePerspectiveVisibility } from '@/store/modelViewStore';
import { isDrawingCanvasTool, useUiStore } from '@/store/uiStore';
import { useEdgeColorResolver } from '@/store/viewAidsStore';

import { AlignmentGuides } from './AlignmentGuides';
import { CanvasCommentPins } from './CanvasCommentPins';
import { CanvasContextMenu } from './CanvasContextMenu';
import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM } from './canvasZoom';
import { CollaborationLayer } from './CollaborationLayer';
import { ConnectionEdgeLine } from './ConnectionEdgeLine';
import { buildContextMenuItems, type ContextMenuTarget } from './editorContextMenus';
import { FloatingConnectionToolbar } from './FloatingConnectionToolbar';
import { FloatingSelectionToolbar } from './FloatingSelectionToolbar';
import type { ConnectionFlowEdge, RoleFlowNode } from './flowTypes';
import { FreehandCanvasOverlay } from './FreehandCanvasOverlay';
import { LaserMarksLayer } from './LaserMarksLayer';
import { LaserPointerOverlay } from './LaserPointerOverlay';
import { LassoSelectOverlay } from './LassoSelectOverlay';
import { LintBadgesOverlay } from './LintBadgesOverlay';
import { NodeQuickPreview } from './NodeQuickPreview';
import { PageGuidesOverlay } from './PageGuidesOverlay';
import { RoleNodeCard } from './RoleNodeCard';
import { SelectionAlignToolbar } from './SelectionAlignToolbar';
import { SpacingHandles } from './SpacingHandles';
import { StoryPathOverlay } from './StoryPathOverlay';
import { SNAP_GRID, useCanvasViewCommands, useRememberedViewport } from './useCanvasViewCommands';
import { useNodeDragHandlers } from './useNodeDragHandlers';
import { VersionComparePanel, VersionDiffOverlay } from './VersionDiffOverlay';
import { ZoomPill } from './ZoomPill';

const nodeTypes: NodeTypes = { role: RoleNodeCard };
const edgeTypes: EdgeTypes = { connection: ConnectionEdgeLine };

/** A Space press shorter than this (without panning) toggles the quick preview. */
const SPACE_TAP_MS = 300;

interface GraphEditor2DProps {
  readOnly: boolean;
  theme: ResolvedTheme;
  /** The sheet is locked by its owner (editing is off, but the lock can be lifted here). */
  sheetLocked?: boolean;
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

function isInteractiveElement(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('input, textarea, select, button, a, [contenteditable="true"], [role="menuitem"]') !==
      null
  );
}

/** After a link made with the connect tool: tool lock keeps the tool on, otherwise back to select. */
function finishConnectTool(): void {
  const ui = useUiStore.getState();
  if (ui.canvasTool !== 'connect') {
    return;
  }
  if (ui.toolLock) {
    ui.setConnectSourceId(null);
  } else {
    ui.setCanvasTool('select');
  }
}

export function GraphEditor2D({ readOnly, theme, sheetLocked = false }: GraphEditor2DProps): React.JSX.Element {
  const reactFlow = useReactFlow<RoleFlowNode, ConnectionFlowEdge>();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { nodes: visibleGraphNodes, edges: visibleGraphEdges } = useVisibleGraph();
  const perspective = usePerspectiveVisibility();
  const { nodes: filteredNodes, edges: filteredEdges } = useMemo(
    () => applyPerspectiveFilter(visibleGraphNodes, visibleGraphEdges, perspective),
    [visibleGraphNodes, visibleGraphEdges, perspective],
  );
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
  const wheelMode = useCanvasPrefsStore((state) => state.wheelMode);
  const resolveEdgeColor = useEdgeColorResolver();
  const customEdgeTypes = useGraphStore((state) => state.customEdgeTypes);
  const { canComment } = useSheetAccess();
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [spacePan, setSpacePan] = useState(false);
  const [previewNodeId, setPreviewNodeId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState<XYPosition | null>(null);
  /** The Space press in progress: when it started and whether the pointer was used (panning). */
  const spacePressRef = useRef<{ at: number; pointerUsed: boolean } | null>(null);

  // Hidden nodes stay in the sheet's data but are not drawn, nor are connections touching them.
  const visibleNodes = useMemo(() => {
    if (!filteredNodes.some((node) => node.hidden)) {
      return filteredNodes;
    }
    return filteredNodes.filter((node) => !node.hidden);
  }, [filteredNodes]);
  const visibleEdges = useMemo(() => {
    const hiddenIds = new Set(filteredNodes.filter((node) => node.hidden).map((node) => node.id));
    if (hiddenIds.size === 0) {
      return filteredEdges;
    }
    return filteredEdges.filter(
      (edge) => !hiddenIds.has(edge.source) && !hiddenIds.has(edge.target),
    );
  }, [filteredNodes, filteredEdges]);

  const isPanTool = canvasTool === 'pan' || spacePan;
  const isConnectTool = !readOnly && canvasTool === 'connect';
  const isLaserTool = canvasTool === 'laser';
  const isLassoTool = canvasTool === 'lasso';
  const isDrawingTool = !readOnly && isDrawingCanvasTool(canvasTool);
  const connectSourceNode = connectSourceId
    ? visibleNodes.find((node) => node.id === connectSourceId)
    : undefined;

  // Hold Space to pan temporarily with any tool; a quick tap toggles the selected node's preview.
  useEffect(() => {
    function toggleQuickPreview(): void {
      if (useUiStore.getState().presentation) return;
      setPreviewNodeId((current) => {
        if (current) return null;
        const { nodeIds } = useGraphStore.getState().selection;
        return nodeIds.length === 1 ? nodeIds[0] : null;
      });
    }
    function onKeyDown(e: KeyboardEvent): void {
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      // Space activates focused buttons and types in fields: leave those alone.
      if (isInteractiveElement(e.target)) return;
      e.preventDefault();
      setSpacePan(true);
      spacePressRef.current = { at: performance.now(), pointerUsed: false };
    }
    function onKeyUp(e: KeyboardEvent): void {
      if (e.code !== 'Space') return;
      setSpacePan(false);
      const press = spacePressRef.current;
      spacePressRef.current = null;
      if (press && !press.pointerUsed && performance.now() - press.at < SPACE_TAP_MS) {
        toggleQuickPreview();
      }
    }
    function onPointerDown(): void {
      if (spacePressRef.current) spacePressRef.current.pointerUsed = true;
    }
    // Releasing Space in another window would otherwise leave pan mode stuck on.
    function onBlur(): void {
      setSpacePan(false);
      spacePressRef.current = null;
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // An open preview follows the selection (e.g. Tab to the next node) and closes without one.
  useEffect(() => {
    setPreviewNodeId((current) => {
      if (!current) return current;
      return selection.nodeIds.length === 1 ? selection.nodeIds[0] : null;
    });
  }, [selection.nodeIds]);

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
        connectable: !readOnly && !role.locked,
        data: {
          role,
          dimmed: isNodeDimmed(highlight, role.id) || perspective?.nodeState.get(role.id) === 'dim',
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
      perspective,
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
    const pairKeys = new Set(visibleEdges.map((edge) => `${edge.source}->${edge.target}`));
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
      reconnectable: !readOnly && !connection.locked,
      markerEnd: marker,
      markerStart: connection.direction === 'two-way' ? marker : undefined,
      // Screen readers get the connection type in words, not only as a colour.
      ariaLabel: connectionAriaLabel(connection, titleById, customEdgeTypes),
      data: {
        connection: effectiveConnection,
        dimmed:
          isEdgeDimmed(highlight, connection.id) ||
          perspective?.edgeState.get(connection.id) === 'dim',
        readOnly,
        broken: failureImpact?.brokenEdgeIds.includes(connection.id) ?? false,
        parallelSide: pairKeys.has(`${connection.target}->${connection.source}`) ? 1 : 0,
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
    perspective,
  ]);

  /* ---------- View commands for toolbar, search, presentation and export ---------- */

  const { exportingStrokes, pointerRef } = useCanvasViewCommands(wrapperRef, canvasBackground);
  // Remember this sheet's camera so returning to the tab restores it (F still fits the view).
  const savedViewport = useRememberedViewport();

  /* ---------- React Flow event handlers ---------- */

  const { alignGuides, handleNodeDragStart, handleNodeDrag, handleNodeDragStop } =
    useNodeDragHandlers(readOnly, setFlowNodes);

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

  const handleConnect = useCallback((connection: Connection): void => {
    const edge = useGraphStore.getState().addEdge({
      source: connection.source,
      target: connection.target,
      createdBy: useUiStore.getState().userName,
    });
    if (edge) {
      finishConnectTool();
      useUiStore.getState().setDetailsOpen(true);
      toast.success('Roles connected — describe what flows & value enhanced in Details.');
      return;
    }
    toast.info('These roles are already connected in this direction.');
  }, []);

  const handleReconnect = useCallback(
    (oldEdge: ConnectionFlowEdge, newConnection: Connection): void => {
      if (readOnly || !newConnection.source || !newConnection.target) {
        return;
      }
      if (oldEdge.data?.connection.locked) {
        toast.info('This connection is locked — unlock it first.');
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
      finishConnectTool();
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
      finishConnectTool();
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

    // Desktop file drop: diagram files open the Import Preview, images become image nodes
    // (unless they carry an embedded FlowForge diagram, which is imported instead).
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) {
      return;
    }
    event.preventDefault();
    const diagrams = files.filter((file) => DIAGRAM_FILE_PATTERN.test(file.name));
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (diagrams.length === 0 && images.length === 0) {
      toast.info('Drop images or diagram files (.json, .drawio, .excalidraw, .mmd, …) onto the canvas.');
      return;
    }
    if (diagrams.length > 1) {
      toast.info(`Importing ${diagrams[0].name} — drop one diagram file at a time.`);
    }
    if (diagrams.length > 0) {
      void importBoardFile(diagrams[0]);
    }
    const position = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    images.forEach((file, index) => {
      const at = { x: position.x + index * 40, y: position.y + index * 40 };
      if (!mayContainScene(file)) {
        void addImageNodeFromFile(file, at);
        return;
      }
      void importSceneFromImage(file).then((imported) => {
        if (!imported) {
          void addImageNodeFromFile(file, at);
        }
      });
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
  const closePreview = useCallback((): void => setPreviewNodeId(null), []);
  const closeCommentDraft = useCallback((): void => setCommentDraft(null), []);

  const selectedNodeCount = selection.nodeIds.length;
  const showPreview =
    previewNodeId !== null && !isPresenting && visibleNodes.some((node) => node.id === previewNodeId);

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
      onPointerMove={(event) => {
        pointerRef.current = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      }}
      onPointerLeave={() => {
        pointerRef.current = null;
      }}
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
        onEdgeDoubleClick={(_event, edge) => {
          if (!readOnly) {
            useGraphStore.getState().selectEdge(edge.id);
            useUiStore.getState().setEditingEdgeId(edge.id);
          }
        }}
        onConnect={handleConnect}
        onReconnect={handleReconnect}
        edgesReconnectable={!readOnly}
        onConnectEnd={handleConnectEnd}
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
        {...wheelModeFlowProps(wheelMode)}
        elementsSelectable={!isPanTool}
        deleteKeyCode={null}
        selectionKeyCode="Shift"
        multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        zoomOnDoubleClick={false}
        snapToGrid={snapToGrid}
        snapGrid={SNAP_GRID}
        fitView={!savedViewport}
        defaultViewport={savedViewport ?? undefined}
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
        <LaserMarksLayer />
        {!isPresenting && (
          <>
            <FreehandCanvasOverlay
              readOnly={readOnly}
              suspended={spacePan}
              exporting={exportingStrokes}
            />
            <LassoSelectOverlay suspended={spacePan} />
            <StoryPathOverlay />
            <AlignmentGuides guides={alignGuides} />
            <SpacingHandles readOnly={readOnly} />
            <PageGuidesOverlay />
            <LintBadgesOverlay />
            <VersionDiffOverlay />
            <ImpliedConnectionsOverlay />
            <CanvasCommentPins draft={commentDraft} onDraftDone={closeCommentDraft} />
            <div
              className="pointer-events-none absolute bottom-3 left-14 z-30 flex items-center gap-1.5"
              data-export-ignore="true"
            >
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

      {isLassoTool && !isPresenting && (
        <div
          role="status"
          className="pointer-events-auto absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-primary/40 bg-card/95 px-4 py-1.5 text-xs font-medium text-card-foreground shadow-md backdrop-blur"
        >
          <LassoSelect className="size-3.5 text-primary" aria-hidden="true" />
          <span>Lasso — draw around the items to select them (Shift adds to the selection)</span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-5 rounded-full"
            aria-label="Exit lasso selection"
            onClick={() => useUiStore.getState().setCanvasTool('select')}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}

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
        <SelectionAlignToolbar selectedNodeCount={selectedNodeCount} />
      )}

      {!isPresenting && <VersionComparePanel />}

      {showPreview && previewNodeId && (
        <NodeQuickPreview nodeId={previewNodeId} onClose={closePreview} />
      )}

      {contextMenu && (
        <CanvasContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={buildContextMenuItems(contextMenu, {
            readOnly,
            sheetLocked,
            canComment,
            fitView: () => void reactFlow.fitView({ padding: 0.2, duration: 500 }),
            screenToFlowPosition: reactFlow.screenToFlowPosition,
            onCommentHere: setCommentDraft,
          })}
          onClose={closeContextMenu}
        />
      )}
    </div>
  );
}
