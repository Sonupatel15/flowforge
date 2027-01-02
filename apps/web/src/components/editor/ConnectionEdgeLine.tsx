import type { EdgeAnchor } from '@flowforge/shared';
import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  type ReactFlowState,
  useInternalNode,
  useReactFlow,
  useStoreApi,
  type XYPosition,
} from '@xyflow/react';
import { Lock, Move } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  memo,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import { reconnectEdgeEnd } from '@/lib/actions';
import { edgeTypeLabel } from '@/lib/customTypes';
import { pathCornerPoints, pinRouteEnds, routeWaypoints } from '@/lib/orthogonalSegments';
import { computeSelfLoop, type SelfLoopGeometry, selfLoopSide } from '@/lib/selfLoop';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { type EdgeRouting, useUiStore } from '@/store/uiStore';
import { useEdgeColorResolver } from '@/store/viewAidsStore';

import {
  type CardBox,
  edgeLabelLines,
  estimateLabelSize,
  keepArrowVisibleBesideLabel,
  pickCardAt,
  placeLabelClear,
} from './edgeGeometry';
import {
  anchorPoint,
  computeLShapeRoute,
  getFloatingEdgeParams,
  nearestAnchor,
  type NodeBox,
  nodeBox,
} from './floatingEdge';
import type { ConnectionFlowEdge, RoleNodeData } from './flowTypes';
import {
  buildRoundedPolylinePath,
  computeSmartRoute,
  computeZShapeRoute,
  lineCrossesBoxes,
  polylineCrossesBoxes,
} from './orthogonalRoutes';
import { ReconnectSnapIndicator } from './ReconnectSnapIndicator';
import { SegmentHandles } from './SegmentHandles';
import { useEdgeBridges } from './useEdgeBridges';
import { useEdgeObstacles } from './useEdgeObstacles';
import { useLabelObstacles } from './useLabelObstacles';
import { WaypointHandles } from './WaypointHandles';

/** Shapes drawn as right-angled polylines that steer around nearby cards. */
const ROUTED_SHAPES: ReadonlySet<EdgeRouting> = new Set(['l-shape', 'z-shape', 'smart']);

type CurveRouting = Exclude<EdgeRouting, 'l-shape' | 'z-shape' | 'smart'>;

/** Lanes and frames hold cards; a dragged end never reconnects onto them. */
const CONTAINER_SHAPES = new Set(['lane', 'frame']);
/** How far outside its own card a dragged end still slides along that card's border. */
const OWN_CARD_REACH = 24;

interface ReconnectPreview {
  end: 'source' | 'target';
  nodeId: string;
  box: NodeBox;
  anchor: EdgeAnchor;
}

function nearBox(box: NodeBox, point: XYPosition, reach: number): boolean {
  return (
    point.x >= box.x - reach &&
    point.x <= box.x + box.width + reach &&
    point.y >= box.y - reach &&
    point.y <= box.y + box.height + reach
  );
}

/** Visible, measured cards (not lanes or frames) a dragged end can be dropped on. */
function reconnectCandidates(nodeLookup: ReactFlowState['nodeLookup']): CardBox[] {
  const cards: CardBox[] = [];
  for (const node of nodeLookup.values()) {
    if (node.hidden || !node.measured.width || !node.measured.height) continue;
    const shape = (node.data as RoleNodeData | undefined)?.role?.shape;
    if (shape && CONTAINER_SHAPES.has(shape)) continue;
    cards.push({ id: node.id, box: nodeBox(node) });
  }
  return cards;
}

interface RouteInput {
  routing: EdgeRouting;
  sourceBox: NodeBox;
  targetBox: NodeBox;
  sourceAnchor: EdgeAnchor | null;
  targetAnchor: EdgeAnchor | null;
  activeControl: XYPosition | null;
  obstacles: NodeBox[];
  waypoints: XYPosition[];
}

/** Centre of a measured node (callers check that it is measured). */
function boxCenter(node: Parameters<typeof nodeBox>[0] | undefined): XYPosition {
  if (!node) return { x: 0, y: 0 };
  const box = nodeBox(node);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Right-angled shapes become a list of points; the dragged point means something per shape. */
function computeRoutePoints({
  routing,
  sourceBox,
  targetBox,
  sourceAnchor,
  targetAnchor,
  activeControl,
  obstacles,
  waypoints,
}: RouteInput): { points: XYPosition[] | null; labelSegment?: number } {
  if (routing === 'l-shape') {
    // The dragged point only chooses which corner the single bend uses.
    const lRoute = computeLShapeRoute(
      sourceBox,
      targetBox,
      sourceAnchor,
      targetAnchor,
      activeControl,
      (route) =>
        polylineCrossesBoxes(
          [
            { x: route.sourceX, y: route.sourceY },
            { x: route.cornerX, y: route.cornerY },
            { x: route.targetX, y: route.targetY },
          ],
          obstacles,
        ),
    );
    if (!lRoute) {
      return { points: null };
    }
    return {
      points: [
        { x: lRoute.sourceX, y: lRoute.sourceY },
        { x: lRoute.cornerX, y: lRoute.cornerY },
        { x: lRoute.targetX, y: lRoute.targetY },
      ],
    };
  }
  if (routing === 'z-shape') {
    // The dragged point moves the middle segment.
    const zRoute = computeZShapeRoute(
      sourceBox,
      targetBox,
      sourceAnchor,
      targetAnchor,
      activeControl,
      obstacles,
    );
    return { points: zRoute?.points ?? null, labelSegment: 1 };
  }
  if (routing === 'smart') {
    return {
      points: computeSmartRoute(
        sourceBox,
        targetBox,
        sourceAnchor,
        targetAnchor,
        obstacles,
        waypoints,
      ),
    };
  }
  return { points: null };
}

function strokeDashFor(style: string): string | undefined {
  if (style === 'dashed') {
    return '7 5';
  }
  if (style === 'dotted') {
    return '2 5';
  }
  return undefined;
}

function buildEdgePath(
  routing: CurveRouting,
  params: ReturnType<typeof getFloatingEdgeParams>,
  controlPoint: { x: number; y: number } | null | undefined,
): [string, number, number] {
  if (controlPoint) {
    // Quadratic Bezier passing directly through `controlPoint` at t = 0.5:
    // B(0.5) = 0.25*S + 0.5*Q + 0.25*T = M  =>  Q = 2*M - 0.5*(S + T)
    const qx = 2 * controlPoint.x - 0.5 * (params.sourceX + params.targetX);
    const qy = 2 * controlPoint.y - 0.5 * (params.sourceY + params.targetY);
    const path = `M ${params.sourceX},${params.sourceY} Q ${qx},${qy} ${params.targetX},${params.targetY}`;
    return [path, controlPoint.x, controlPoint.y];
  }
  switch (routing) {
    case 'straight': {
      const [path, labelX, labelY] = getStraightPath(params);
      return [path, labelX, labelY];
    }
    case 'smoothstep': {
      const [path, labelX, labelY] = getSmoothStepPath({ ...params, borderRadius: 12 });
      return [path, labelX, labelY];
    }
    case 'bezier':
    default: {
      const [path, labelX, labelY] = getBezierPath(params);
      return [path, labelX, labelY];
    }
  }
}

/** How far (flow px) a connection bows out when another one runs the opposite way between the same cards. */
const PARALLEL_OFFSET = 36;

/** Bend point that pushes a curve sideways, so A→B and B→A are not drawn on top of each other. */
function parallelControlPoint(
  params: { sourceX: number; sourceY: number; targetX: number; targetY: number },
  side: number,
): XYPosition {
  const dx = params.targetX - params.sourceX;
  const dy = params.targetY - params.sourceY;
  const length = Math.hypot(dx, dy) || 1;
  // The perpendicular flips with the direction, so the two opposite lines bow to opposite sides.
  return {
    x: (params.sourceX + params.targetX) / 2 + (-dy / length) * PARALLEL_OFFSET * side,
    y: (params.sourceY + params.targetY) / 2 + (dx / length) * PARALLEL_OFFSET * side,
  };
}

interface InlineLabelEditorProps {
  edgeId: string;
  initial: string;
  x: number;
  y: number;
  color: string;
}

/** Text box typed straight onto the line (Enter saves, Esc cancels). */
function InlineLabelEditor({ edgeId, initial, x, y, color }: InlineLabelEditorProps): React.JSX.Element {
  const [draft, setDraft] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    inputRef.current?.select();
  }, []);

  function finish(save: boolean): void {
    if (done.current) return;
    done.current = true;
    const next = draft.trim().slice(0, 200);
    if (save && next !== initial) {
      useGraphStore.getState().updateEdge(edgeId, { label: next });
    }
    useUiStore.getState().setEditingEdgeId(null);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    event.stopPropagation();
    if (event.key === 'Enter') finish(true);
    if (event.key === 'Escape') finish(false);
  }

  return (
    <input
      ref={inputRef}
      aria-label="Connection label"
      data-export-ignore="true"
      className="nodrag nopan pointer-events-auto absolute w-44 rounded-md border-2 bg-card px-2 py-1 text-center text-xs font-semibold text-card-foreground shadow-md outline-none"
      style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`, borderColor: color }}
      value={draft}
      maxLength={200}
      placeholder="Label…"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={handleKeyDown}
    />
  );
}

function ConnectionEdgeLineComponent({
  id,
  source,
  target,
  data,
  selected,
  markerEnd,
  markerStart,
}: EdgeProps<ConnectionFlowEdge>): React.JSX.Element | null {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const reactFlow = useReactFlow();
  const flowStore = useStoreApi();
  const edgeRouting = useUiStore((state) => state.edgeRouting);
  const showEdgeFlow = useUiStore((state) => state.showEdgeFlow);
  const showLineBridges = useUiStore((state) => state.showLineBridges);
  const resolveEdgeColor = useEdgeColorResolver();
  const customEdgeTypes = useGraphStore((state) => state.customEdgeTypes);
  const isEditingLabel = useUiStore((state) => state.editingEdgeId === id);
  const avoidCards = useUiStore((state) => state.avoidCards);
  const chosenRouting = data?.connection.routing ?? edgeRouting;
  const isSelfLoop = source === target;
  const hasHandBend = Boolean(data?.connection.controlPoint);
  // "Route around cards": curves and straight lines without a hand-placed bend may be re-routed.
  const mayAvoid = avoidCards && !ROUTED_SHAPES.has(chosenRouting) && !hasHandBend;
  const obstacles = useEdgeObstacles(
    source,
    target,
    (ROUTED_SHAPES.has(chosenRouting) || mayAvoid) && !isSelfLoop,
  );
  const crossesCard =
    mayAvoid &&
    !isSelfLoop &&
    obstacles.length > 0 &&
    Boolean(sourceNode?.measured.width && targetNode?.measured.width) &&
    lineCrossesBoxes(boxCenter(sourceNode), boxCenter(targetNode), obstacles);
  const routing: EdgeRouting = crossesCard ? 'smart' : chosenRouting;
  const [draggingPoint, setDraggingPoint] = useState<{ x: number; y: number } | null>(null);
  const [draggingAnchor, setDraggingAnchor] = useState<{
    end: 'source' | 'target';
    anchor: EdgeAnchor;
  } | null>(null);
  const [reconnectPreview, setReconnectPreview] = useState<ReconnectPreview | null>(null);
  const [draggingWaypoint, setDraggingWaypoint] = useState<{
    index: number;
    point: XYPosition;
  } | null>(null);
  const [draggingSegment, setDraggingSegment] = useState<XYPosition[] | null>(null);

  const connection = data?.connection;
  const locked = Boolean(connection?.locked);
  const viaId = connection?.via ?? null;
  // Undefined when there is no via node or it no longer exists on the sheet.
  const viaTitle = useGraphStore((state) =>
    viaId ? state.nodes.find((node) => node.id === viaId)?.title : undefined,
  );
  const viaLine = viaTitle === undefined ? null : `via ${viaTitle.trim() || 'Untitled'}`;
  const textLines = connection ? edgeLabelLines(connection, showEdgeFlow) : [];
  const labelLines = viaLine ? [...textLines, viaLine] : textLines;
  const showBadge = labelLines.length > 0;
  const labelObstacles = useLabelObstacles(source, target, showBadge && !isSelfLoop);

  const ready = Boolean(
    connection && sourceNode?.measured.width && targetNode?.measured.width,
  );
  const sourceAnchor =
    draggingAnchor?.end === 'source' ? draggingAnchor.anchor : (connection?.sourceAnchor ?? null);
  const targetAnchor =
    draggingAnchor?.end === 'target' ? draggingAnchor.anchor : (connection?.targetAnchor ?? null);
  const activeControl = draggingPoint ?? connection?.controlPoint ?? null;
  const savedWaypoints = routing === 'smart' ? (connection?.waypoints ?? []) : [];
  const waypoints = draggingWaypoint
    ? savedWaypoints.map((waypoint, index) =>
        index === draggingWaypoint.index ? draggingWaypoint.point : waypoint,
      )
    : savedWaypoints;

  let floatingParams: ReturnType<typeof getFloatingEdgeParams> | null = null;
  let route: { points: XYPosition[] | null; labelSegment?: number } = { points: null };
  let selfLoop: SelfLoopGeometry | null = null;
  if (ready && sourceNode && targetNode && isSelfLoop) {
    floatingParams = getFloatingEdgeParams(sourceNode, targetNode, sourceAnchor, targetAnchor);
    selfLoop = computeSelfLoop(nodeBox(sourceNode), selfLoopSide(sourceAnchor, targetAnchor));
  } else if (ready && sourceNode && targetNode) {
    floatingParams = getFloatingEdgeParams(sourceNode, targetNode, sourceAnchor, targetAnchor);
    route = computeRoutePoints({
      routing,
      sourceBox: nodeBox(sourceNode),
      targetBox: nodeBox(targetNode),
      sourceAnchor,
      targetAnchor,
      activeControl,
      obstacles,
      waypoints,
    });
  }
  const computedRoute = route.points && route.points.length >= 2 ? route.points : null;
  const routePoints = draggingSegment ?? computedRoute;
  // Straight and right-angled lines take part in bridges; curves (and self-loops) are skipped.
  let bridgeLine: XYPosition[] | null = routePoints;
  if (!bridgeLine && floatingParams && routing === 'straight' && !activeControl && !isSelfLoop) {
    bridgeLine = [
      { x: floatingParams.sourceX, y: floatingParams.sourceY },
      { x: floatingParams.targetX, y: floatingParams.targetY },
    ];
  }
  const bridges = useEdgeBridges(id, bridgeLine, showLineBridges);

  if (!data || !connection || !sourceNode || !targetNode || !floatingParams) {
    return null;
  }

  const { dimmed, readOnly, broken } = data;
  const color = resolveEdgeColor(connection.type, connection.color);

  let params = floatingParams;
  let path: string;
  let labelX: number;
  let labelY: number;
  if (selfLoop) {
    params = {
      ...floatingParams,
      sourceX: selfLoop.start.x,
      sourceY: selfLoop.start.y,
      targetX: selfLoop.end.x,
      targetY: selfLoop.end.y,
    };
    path = selfLoop.path;
    labelX = selfLoop.apex.x;
    labelY = selfLoop.apex.y;
  } else if (routePoints) {
    const first = routePoints[0];
    const last = routePoints[routePoints.length - 1];
    params = {
      ...floatingParams,
      sourceX: first.x,
      sourceY: first.y,
      targetX: last.x,
      targetY: last.y,
    };
    [path, labelX, labelY] = buildRoundedPolylinePath(
      routePoints,
      10,
      route.labelSegment,
      bridges,
    );
  } else if (ROUTED_SHAPES.has(routing)) {
    // No clean right-angled route (boxes overlap or are boxed in): use an elbow route instead.
    [path, labelX, labelY] = buildEdgePath('smoothstep', params, null);
  } else if (bridgeLine && bridges.length > 0) {
    [path, labelX, labelY] = buildRoundedPolylinePath(bridgeLine, 10, undefined, bridges);
  } else {
    // A second connection the other way between the same cards bows out instead of overlapping.
    const parallelSide = data?.parallelSide ?? 0;
    const control =
      activeControl ??
      (parallelSide !== 0 && routing !== 'smoothstep' ? parallelControlPoint(params, parallelSide) : null);
    [path, labelX, labelY] = buildEdgePath(routing as CurveRouting, params, control);
  }
  // Keep the label off cards, unless the person is placing it by hand (a loop's label sits at its apex).
  const labelPlacedByHand = !ROUTED_SHAPES.has(routing) && Boolean(activeControl);
  if (showBadge && !draggingPoint && !labelPlacedByHand && !selfLoop) {
    const placed = placeLabelClear({
      anchor: { x: labelX, y: labelY },
      size: estimateLabelSize(labelLines),
      boxes: labelObstacles,
      polyline: routePoints ?? bridgeLine,
      direction: { x: params.targetX - params.sourceX, y: params.targetY - params.sourceY },
    });
    const visible = keepArrowVisibleBesideLabel(
      placed,
      estimateLabelSize(labelLines),
      { x: params.sourceX, y: params.sourceY },
      { x: params.targetX, y: params.targetY },
    );
    labelX = visible.x;
    labelY = visible.y;
  }
  const isAnimated = connection.style === 'animated';
  const strokeWidth = selected ? 3 : 2;
  // Locked lines keep their shape; anything that edits them is hidden or ignored.
  const canEdit = !readOnly && !locked;
  const canDragBend = routing !== 'smart' && !locked && !isSelfLoop;
  let bendHint = 'Drag to move/bend this line';
  if (locked) {
    bendHint = 'Locked';
  } else if (isSelfLoop) {
    bendHint = 'Loops back to the same card · Drag an end along the card to move the loop';
  } else if (routing === 'l-shape') {
    bendHint = 'Drag to flip the bend corner';
  } else if (routing === 'z-shape') {
    bendHint = 'Drag to move the middle segment';
  } else if (routing === 'smart') {
    bendHint = 'Routed automatically around cards · Click to select';
  }

  // Right-angled lines show handles on their middle segments while selected.
  let segmentRoute: XYPosition[] | null = null;
  if (draggingSegment) {
    segmentRoute = draggingSegment;
  } else if (selected && canEdit && !selfLoop) {
    if (computedRoute && ROUTED_SHAPES.has(routing)) {
      segmentRoute = computedRoute;
    } else if (routing === 'smoothstep' && !activeControl) {
      // With no corner rounding, every number in the smooth-step path is a corner of the line.
      segmentRoute = pathCornerPoints(getSmoothStepPath({ ...params, borderRadius: 0 })[0]);
    }
  }

  /**
   * Saves a dragged segment as one undo step: Z-shapes move their middle segment, Smart lines get
   * the new corners as bend points, and other right-angled lines become Smart lines through their
   * corners with both ends pinned where they are.
   */
  function commitSegmentDrag(points: XYPosition[], segmentIndex: number): void {
    if (!sourceNode || !targetNode) {
      return;
    }
    const historyKey = `edge:${id}:segment`;
    const graph = useGraphStore.getState();
    if (routing === 'z-shape') {
      const a = points[segmentIndex];
      const b = points[segmentIndex + 1];
      graph.updateEdge(
        id,
        { controlPoint: { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) } },
        historyKey,
      );
      return;
    }
    if (routing === 'smart') {
      const nextWaypoints = routeWaypoints(points);
      if (!nextWaypoints) {
        toast.info('This line has too many bends to keep — clear its bend points first.');
        return;
      }
      graph.updateEdge(
        id,
        { waypoints: nextWaypoints.length > 0 ? nextWaypoints : null },
        historyKey,
      );
      return;
    }
    const pinned = pinRouteEnds(points, nodeBox(sourceNode), nodeBox(targetNode));
    const nextWaypoints = pinned ? routeWaypoints(pinned.points) : null;
    if (!pinned || !nextWaypoints) {
      console.warn('Could not keep the dragged line segment', { edgeId: id, routing });
      toast.info('This line could not keep that shape.');
      return;
    }
    graph.updateEdge(
      id,
      {
        routing: 'smart',
        waypoints: nextWaypoints,
        sourceAnchor: pinned.sourceAnchor,
        targetAnchor: pinned.targetAnchor,
        controlPoint: null,
      },
      historyKey,
    );
  }

  const hasLabel = connection.label.trim().length > 0;
  const hasFlow = showEdgeFlow && connection.whatFlows.trim().length > 0;
  const hasOutcome = showEdgeFlow && connection.outcome.trim().length > 0;

  function handleDragStart(event: ReactPointerEvent<HTMLElement>): void {
    if (readOnly) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    let moved = false;

    function onMove(moveEvent: PointerEvent): void {
      if (canDragBend && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > 3) {
        moved = true;
      }
      if (!moved) {
        return;
      }
      const flowPos = reactFlow.screenToFlowPosition({
        x: moveEvent.clientX,
        y: moveEvent.clientY,
      });
      setDraggingPoint({ x: Math.round(flowPos.x), y: Math.round(flowPos.y) });
    }

    function onUp(upEvent: PointerEvent): void {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved) {
        const flowPos = reactFlow.screenToFlowPosition({
          x: upEvent.clientX,
          y: upEvent.clientY,
        });
        useGraphStore
          .getState()
          .updateEdge(id, { controlPoint: { x: Math.round(flowPos.x), y: Math.round(flowPos.y) } });
      } else {
        useGraphStore.getState().selectEdge(id);
        useUiStore.getState().setDetailsOpen(true);
      }
      setDraggingPoint(null);
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  /**
   * Drag an endpoint along its node's border to pin where the arrow attaches, or onto another card
   * to reconnect that end (snapping to the nearest side). Dropping on empty canvas cancels;
   * double-click unpins.
   */
  function handleAnchorDragStart(
    end: 'source' | 'target',
    event: ReactPointerEvent<HTMLElement>,
  ): void {
    if (!canEdit || !sourceNode || !targetNode) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    const ownId = end === 'source' ? source : target;
    const box = nodeBox(end === 'source' ? sourceNode : targetNode);
    const cards = reconnectCandidates(flowStore.getState().nodeLookup);
    let latest: EdgeAnchor | null = null;
    let latestReconnect: ReconnectPreview | null = null;

    function onMove(moveEvent: PointerEvent): void {
      const flowPos = reactFlow.screenToFlowPosition({
        x: moveEvent.clientX,
        y: moveEvent.clientY,
      });
      const hit = pickCardAt(cards, flowPos);
      latest = null;
      latestReconnect = null;
      if (nearBox(box, flowPos, OWN_CARD_REACH)) {
        latest = nearestAnchor(box, flowPos);
      } else if (hit && hit.id !== ownId) {
        latestReconnect = {
          end,
          nodeId: hit.id,
          box: hit.box,
          anchor: { side: nearestAnchor(hit.box, flowPos).side, offset: 0.5 },
        };
      }
      setDraggingAnchor(latest ? { end, anchor: latest } : null);
      setReconnectPreview(latestReconnect);
    }

    function onUp(): void {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (latestReconnect) {
        reconnectEdgeEnd(id, end, latestReconnect.nodeId, latestReconnect.anchor);
      } else if (latest) {
        useGraphStore
          .getState()
          .updateEdge(id, end === 'source' ? { sourceAnchor: latest } : { targetAnchor: latest });
      }
      setDraggingAnchor(null);
      setReconnectPreview(null);
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  /** Dashed preview from the fixed end to where the dragged end will attach. */
  function renderReconnectPreviewLine(preview: ReconnectPreview): React.JSX.Element {
    const fixed =
      preview.end === 'source'
        ? { x: params.targetX, y: params.targetY }
        : { x: params.sourceX, y: params.sourceY };
    const moving = anchorPoint(preview.box, preview.anchor);
    return (
      <path
        d={`M ${fixed.x},${fixed.y} L ${moving.x},${moving.y}`}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeDasharray="6 4"
        pointerEvents="none"
        aria-hidden
      />
    );
  }

  function renderAnchorHandle(end: 'source' | 'target'): React.JSX.Element {
    const pinned = end === 'source' ? sourceAnchor : targetAnchor;
    let x = end === 'source' ? params.sourceX : params.targetX;
    let y = end === 'source' ? params.sourceY : params.targetY;
    if (reconnectPreview?.end === end) {
      ({ x, y } = anchorPoint(reconnectPreview.box, reconnectPreview.anchor));
    }
    const label = end === 'source' ? 'start' : 'arrow end';
    return (
      <button
        key={end}
        type="button"
        data-export-ignore="true"
        className={cn(
          'nodrag nopan pointer-events-auto absolute size-3.5 cursor-move rounded-full border-2 bg-card shadow',
          pinned && 'bg-primary',
        )}
        style={{
          transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
          borderColor: color,
        }}
        title={`Drag along the border to place the ${label}, or onto another card to reconnect · Double-click for automatic`}
        aria-label={`Move connection ${label}`}
        onPointerDown={(event) => handleAnchorDragStart(end, event)}
        onDoubleClick={(event) => {
          event.stopPropagation();
          useGraphStore
            .getState()
            .updateEdge(id, end === 'source' ? { sourceAnchor: null } : { targetAnchor: null });
        }}
      />
    );
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        // Animated lines carry their arrowheads on a separate static path so only the dashes move.
        markerEnd={isAnimated ? undefined : markerEnd}
        markerStart={isAnimated ? undefined : markerStart}
        interactionWidth={22}
        className={cn(isAnimated && 'flowforge-edge-animated')}
        style={{
          stroke: broken ? '#dc2626' : color,
          strokeWidth,
          strokeDasharray: broken ? '3 6' : strokeDashFor(connection.style),
          opacity: dimmed ? 0.12 : 1,
          transition:
            draggingPoint || draggingAnchor || draggingWaypoint || draggingSegment
              ? 'none'
              : 'opacity 200ms ease, stroke-width 150ms ease',
        }}
      />
      {isAnimated && (markerEnd || markerStart) && (
        <path
          d={path}
          fill="none"
          stroke="transparent"
          strokeWidth={strokeWidth}
          markerEnd={markerEnd}
          markerStart={markerStart}
          pointerEvents="none"
          style={{ opacity: dimmed ? 0.12 : 1 }}
          aria-hidden
        />
      )}
      {reconnectPreview && renderReconnectPreviewLine(reconnectPreview)}
      <EdgeLabelRenderer>
        {reconnectPreview && (
          <ReconnectSnapIndicator
            box={reconnectPreview.box}
            anchor={reconnectPreview.anchor}
            color={color}
          />
        )}
        {isEditingLabel && canEdit && (
          <InlineLabelEditor
            edgeId={id}
            initial={connection.label}
            x={labelX}
            y={labelY}
            color={color}
          />
        )}
        <div
          data-edge-label={id}
          className={cn(
            'nodrag nopan pointer-events-auto absolute flex flex-col items-center gap-1',
            dimmed && 'opacity-15',
            isEditingLabel && canEdit && 'invisible',
          )}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          {showBadge ? (
            <div
              onPointerDown={handleDragStart}
              onDoubleClick={(event) => {
                if (!canEdit) return;
                event.stopPropagation();
                // Alt+double-click resets a hand-bent curve; a plain double-click edits the label.
                if (event.altKey && connection.controlPoint) {
                  useGraphStore.getState().updateEdge(id, { controlPoint: null });
                  return;
                }
                useUiStore.getState().setEditingEdgeId(id);
              }}
              className={cn(
                'flowforge-edge-label relative max-w-[240px] space-y-0.5 rounded-lg border bg-card/95 px-2.5 py-1 text-center shadow-sm backdrop-blur-sm transition-shadow',
                canEdit && 'cursor-grab active:cursor-grabbing',
                selected && 'ring-2 ring-primary',
              )}
              style={{ borderColor: color }}
              title={
                readOnly
                  ? [edgeTypeLabel(connection, customEdgeTypes), connection.label, connection.whatFlows, connection.outcome]
                      .filter(Boolean)
                      .join(' — ')
                  : `${edgeTypeLabel(connection, customEdgeTypes)} · ${bendHint}${locked ? '' : ' · Double-click to edit the label · Alt+double-click to reset the curve'}`
              }
            >
              {locked && (
                <span
                  className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full border bg-card shadow-sm"
                  style={{ borderColor: color, color }}
                  aria-label="Locked connection"
                  data-export-ignore="true"
                >
                  <Lock className="size-2.5" aria-hidden />
                </span>
              )}
              {hasLabel && (
                <div className="truncate text-xs font-semibold leading-tight" style={{ color }}>
                  {connection.label}
                </div>
              )}
              {hasFlow && (
                <div className="line-clamp-2 text-[11px] font-medium leading-snug text-card-foreground">
                  {connection.whatFlows}
                </div>
              )}
              {hasOutcome && (
                <div className="line-clamp-1 text-[10px] font-medium leading-tight text-amber-700 dark:text-amber-300">
                  ✦ {connection.outcome}
                </div>
              )}
              {viaLine && (
                <div className="truncate text-[10px] italic leading-tight text-muted-foreground">
                  {viaLine}
                </div>
              )}
            </div>
          ) : (
            <>
              {locked && (
                <span
                  className="flex size-5 items-center justify-center rounded-full border bg-card shadow-sm"
                  style={{ borderColor: color, color }}
                  title="Locked"
                  aria-label="Locked connection"
                  data-export-ignore="true"
                >
                  <Lock className="size-3" aria-hidden />
                </span>
              )}
              {canEdit && selected && !isSelfLoop && (
                <button
                  type="button"
                  data-export-ignore="true"
                  onPointerDown={handleDragStart}
                  onDoubleClick={(event) => {
                    if (connection.controlPoint) {
                      event.stopPropagation();
                      useGraphStore.getState().updateEdge(id, { controlPoint: null });
                    }
                  }}
                  className="flex size-6 cursor-grab items-center justify-center rounded-full border bg-card shadow active:cursor-grabbing"
                  style={{ borderColor: color, color }}
                  title={`${bendHint} · Double-click to reset`}
                  aria-label={bendHint}
                >
                  <Move className="size-3" />
                </button>
              )}
            </>
          )}
        </div>
        {segmentRoute && (
          <SegmentHandles
            route={segmentRoute}
            color={color}
            labelAt={{ x: labelX, y: labelY }}
            onDragPreview={setDraggingSegment}
            onCommit={commitSegmentDrag}
          />
        )}
        {canEdit && selected && routing === 'smart' && routePoints && !draggingSegment && (
          <WaypointHandles
            edgeId={id}
            waypoints={savedWaypoints}
            displayed={waypoints}
            route={routePoints}
            color={color}
            onDragPreview={setDraggingWaypoint}
          />
        )}
        {canEdit && selected && renderAnchorHandle('source')}
        {canEdit && selected && renderAnchorHandle('target')}
      </EdgeLabelRenderer>
    </>
  );
}

export const ConnectionEdgeLine = memo(ConnectionEdgeLineComponent);
