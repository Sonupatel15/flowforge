import type { Position } from '@flowforge/shared';
import { useReactFlow } from '@xyflow/react';
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';

import { type LassoItem, lassoSelection } from '@/lib/lasso';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { useOverlayWheelZoom } from './canvasZoom';
import type { RoleNodeData } from './flowTypes';

const CONTAINER_SHAPES = new Set(['lane', 'frame']);
/** Screen pixels between recorded lasso points; keeps long drags light. */
const MIN_POINT_GAP = 4;

interface LassoSelectOverlayProps {
  /** Space-to-pan takes over while held. */
  suspended: boolean;
}

/**
 * The lasso tool: drag any shape around cards (like drawing with a pen) to select them. Shift
 * (or Ctrl / Cmd) adds to the current selection. After one lasso the tool returns to Select,
 * unless the tool lock is on.
 */
export function LassoSelectOverlay({
  suspended,
}: LassoSelectOverlayProps): React.JSX.Element | null {
  const reactFlow = useReactFlow();
  const active = useUiStore((state) => state.canvasTool === 'lasso') && !suspended;
  const svgRef = useRef<SVGSVGElement>(null);
  const pointerRef = useRef<number | null>(null);
  /** Points in screen (client) coordinates, converted to canvas coordinates when released. */
  const clientPointsRef = useRef<Position[]>([]);
  const [localPoints, setLocalPoints] = useState<Position[]>([]);

  useOverlayWheelZoom(svgRef, reactFlow, active);

  useEffect(() => {
    if (!active) {
      pointerRef.current = null;
      clientPointsRef.current = [];
      setLocalPoints([]);
    }
  }, [active]);

  if (!active) return null;

  function localPoint(event: ReactPointerEvent<SVGSVGElement>): Position {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerRef.current = event.pointerId;
    clientPointsRef.current = [{ x: event.clientX, y: event.clientY }];
    setLocalPoints([localPoint(event)]);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>): void {
    if (pointerRef.current !== event.pointerId) return;
    const points = clientPointsRef.current;
    const last = points[points.length - 1];
    if (last && Math.hypot(event.clientX - last.x, event.clientY - last.y) < MIN_POINT_GAP) return;
    points.push({ x: event.clientX, y: event.clientY });
    const next = localPoint(event);
    setLocalPoints((current) => [...current, next]);
  }

  function handlePointerEnd(event: ReactPointerEvent<SVGSVGElement>): void {
    if (pointerRef.current !== event.pointerId) return;
    pointerRef.current = null;
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const polygon = clientPointsRef.current.map((point) => reactFlow.screenToFlowPosition(point));
    clientPointsRef.current = [];
    setLocalPoints([]);
    applyLasso(polygon, additive);
  }

  function applyLasso(polygon: Position[], additive: boolean): void {
    const items: LassoItem[] = [];
    for (const node of reactFlow.getNodes()) {
      if (node.hidden) continue;
      const internal = reactFlow.getInternalNode(node.id);
      const width = node.measured?.width ?? node.width ?? 0;
      const height = node.measured?.height ?? node.height ?? 0;
      if (!internal || width === 0 || height === 0) continue;
      items.push({
        id: node.id,
        x: internal.internals.positionAbsolute.x,
        y: internal.internals.positionAbsolute.y,
        width,
        height,
        container: CONTAINER_SHAPES.has((node.data as RoleNodeData | undefined)?.role?.shape ?? ''),
      });
    }
    const graph = useGraphStore.getState();
    const picked = lassoSelection(items, reactFlow.getEdges(), polygon);
    const selection = additive
      ? {
          nodeIds: [...new Set([...graph.selection.nodeIds, ...picked.nodeIds])],
          edgeIds: [...new Set([...graph.selection.edgeIds, ...picked.edgeIds])],
        }
      : picked;
    graph.setSelection(selection);
    const ui = useUiStore.getState();
    if (!ui.toolLock && picked.nodeIds.length > 0) {
      ui.setCanvasTool('select');
    }
  }

  const path =
    localPoints.length > 1
      ? `M ${localPoints.map((point) => `${point.x} ${point.y}`).join(' L ')} Z`
      : '';

  return (
    <svg
      ref={svgRef}
      role="application"
      aria-label="Lasso selection: drag around the items to select"
      data-export-ignore="true"
      className={cn('absolute inset-0 z-[5] size-full touch-none', 'cursor-crosshair')}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      {path && (
        <path
          d={path}
          className="fill-primary/10 stroke-primary"
          strokeWidth={1.5}
          strokeDasharray="6 4"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
