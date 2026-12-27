import { type EdgeAnchor, resolveEdgeColor } from '@flowforge/shared';
import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  useInternalNode,
  useReactFlow,
} from '@xyflow/react';
import { Move } from 'lucide-react';
import { memo, type PointerEvent as ReactPointerEvent, useState } from 'react';

import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { type EdgeRouting, useUiStore } from '@/store/uiStore';

import { getFloatingEdgeParams, nearestAnchor, nodeBox } from './floatingEdge';
import type { ConnectionFlowEdge } from './flowTypes';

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
  routing: EdgeRouting,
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
  const edgeRouting = useUiStore((state) => state.edgeRouting);
  const showEdgeFlow = useUiStore((state) => state.showEdgeFlow);
  const [draggingPoint, setDraggingPoint] = useState<{ x: number; y: number } | null>(null);
  const [draggingAnchor, setDraggingAnchor] = useState<{
    end: 'source' | 'target';
    anchor: EdgeAnchor;
  } | null>(null);

  if (
    !data ||
    !sourceNode ||
    !targetNode ||
    !sourceNode.measured.width ||
    !targetNode.measured.width
  ) {
    return null;
  }

  const { connection, dimmed, readOnly, broken } = data;
  const color = resolveEdgeColor(connection.type, connection.color);
  const sourceAnchor =
    draggingAnchor?.end === 'source' ? draggingAnchor.anchor : (connection.sourceAnchor ?? null);
  const targetAnchor =
    draggingAnchor?.end === 'target' ? draggingAnchor.anchor : (connection.targetAnchor ?? null);
  const params = getFloatingEdgeParams(sourceNode, targetNode, sourceAnchor, targetAnchor);
  const activeControl = draggingPoint ?? connection.controlPoint ?? null;
  const [path, labelX, labelY] = buildEdgePath(edgeRouting, params, activeControl);

  const hasLabel = connection.label.trim().length > 0;
  const hasFlow = showEdgeFlow && connection.whatFlows.trim().length > 0;
  const hasOutcome = showEdgeFlow && connection.outcome.trim().length > 0;
  const showBadge = hasLabel || hasFlow || hasOutcome;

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
      if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > 3) {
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

  /** Drag an endpoint along its node's border to pin where the arrow attaches; double-click unpins it. */
  function handleAnchorDragStart(
    end: 'source' | 'target',
    event: ReactPointerEvent<HTMLElement>,
  ): void {
    if (readOnly || !sourceNode || !targetNode) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    const box = nodeBox(end === 'source' ? sourceNode : targetNode);
    let latest: EdgeAnchor | null = null;

    function onMove(moveEvent: PointerEvent): void {
      const flowPos = reactFlow.screenToFlowPosition({
        x: moveEvent.clientX,
        y: moveEvent.clientY,
      });
      latest = nearestAnchor(box, flowPos);
      setDraggingAnchor({ end, anchor: latest });
    }

    function onUp(): void {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (latest) {
        useGraphStore
          .getState()
          .updateEdge(id, end === 'source' ? { sourceAnchor: latest } : { targetAnchor: latest });
      }
      setDraggingAnchor(null);
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function renderAnchorHandle(end: 'source' | 'target'): React.JSX.Element {
    const pinned = end === 'source' ? sourceAnchor : targetAnchor;
    const x = end === 'source' ? params.sourceX : params.targetX;
    const y = end === 'source' ? params.sourceY : params.targetY;
    const label = end === 'source' ? 'start' : 'arrow end';
    return (
      <button
        key={end}
        type="button"
        className={cn(
          'nodrag nopan pointer-events-auto absolute size-3.5 cursor-move rounded-full border-2 bg-card shadow',
          pinned && 'bg-primary',
        )}
        style={{
          transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
          borderColor: color,
        }}
        title={`Drag to place the ${label} anywhere on the border · Double-click for automatic`}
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
        markerEnd={markerEnd}
        markerStart={markerStart}
        interactionWidth={22}
        className={cn(connection.style === 'animated' && 'flowforge-edge-animated')}
        style={{
          stroke: broken ? '#dc2626' : color,
          strokeWidth: selected ? 3 : 2,
          strokeDasharray: broken ? '3 6' : strokeDashFor(connection.style),
          opacity: dimmed ? 0.12 : 1,
          transition:
            draggingPoint || draggingAnchor
              ? 'none'
              : 'opacity 200ms ease, stroke-width 150ms ease',
        }}
      />
      <EdgeLabelRenderer>
        <div
          className={cn(
            'nodrag nopan pointer-events-auto absolute flex flex-col items-center gap-1',
            dimmed && 'opacity-15',
          )}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          {showBadge ? (
            <div
              onPointerDown={handleDragStart}
              onDoubleClick={(event) => {
                if (!readOnly && connection.controlPoint) {
                  event.stopPropagation();
                  useGraphStore.getState().updateEdge(id, { controlPoint: null });
                }
              }}
              className={cn(
                'max-w-[240px] space-y-0.5 rounded-lg border bg-card/95 px-2.5 py-1 text-center shadow-sm backdrop-blur-sm transition-shadow',
                !readOnly && 'cursor-grab active:cursor-grabbing',
                selected && 'ring-2 ring-primary',
              )}
              style={{ borderColor: color }}
              title={
                readOnly
                  ? [connection.label, connection.whatFlows, connection.outcome]
                      .filter(Boolean)
                      .join(' — ')
                  : 'Drag to move/bend this line · Double-click to reset curve'
              }
            >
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
            </div>
          ) : (
            !readOnly &&
            selected && (
              <button
                type="button"
                onPointerDown={handleDragStart}
                onDoubleClick={(event) => {
                  if (connection.controlPoint) {
                    event.stopPropagation();
                    useGraphStore.getState().updateEdge(id, { controlPoint: null });
                  }
                }}
                className="flex size-6 cursor-grab items-center justify-center rounded-full border bg-card shadow active:cursor-grabbing"
                style={{ borderColor: color, color }}
                title="Drag to move/bend this line · Double-click to reset"
                aria-label="Drag to bend connection line"
              >
                <Move className="size-3" />
              </button>
            )
          )}
        </div>
        {!readOnly && selected && renderAnchorHandle('source')}
        {!readOnly && selected && renderAnchorHandle('target')}
      </EdgeLabelRenderer>
    </>
  );
}

export const ConnectionEdgeLine = memo(ConnectionEdgeLineComponent);
