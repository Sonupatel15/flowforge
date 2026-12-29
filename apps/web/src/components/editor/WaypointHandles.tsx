import { MAX_EDGE_WAYPOINTS } from '@flowforge/shared';
import { useReactFlow, type XYPosition } from '@xyflow/react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import { useGraphStore } from '@/store/graphStore';

import { waypointInsertIndex } from './edgeGeometry';

/** Segments shorter than this get no "+" handle (it would cover the waypoint dots). */
const MIN_SEGMENT_FOR_ADD = 48;
/** Middle segments carry a drag handle at their centre, so their "+" sits a quarter of the way in. */
const MIDDLE_SEGMENT_ADD_FRACTION = 0.25;
const MIN_MIDDLE_SEGMENT_FOR_ADD = 72;

interface WaypointHandlesProps {
  edgeId: string;
  /** Waypoints as saved on the connection. */
  waypoints: XYPosition[];
  /** Waypoints as drawn right now (includes one being dragged). */
  displayed: XYPosition[];
  /** The drawn route, used to place "+" handles and keep new waypoints in order. */
  route: XYPosition[];
  color: string;
  onDragPreview: (preview: { index: number; point: XYPosition } | null) => void;
}

/**
 * Bend points of a selected Smart line: drag a dot to move it, double-click it to remove it, and
 * click a "+" at the middle of a stretch to add one there.
 */
export function WaypointHandles({
  edgeId,
  waypoints,
  displayed,
  route,
  color,
  onDragPreview,
}: WaypointHandlesProps): React.JSX.Element {
  const reactFlow = useReactFlow();
  const canAdd = waypoints.length < MAX_EDGE_WAYPOINTS;

  function save(next: XYPosition[]): void {
    useGraphStore.getState().updateEdge(edgeId, { waypoints: next.length > 0 ? next : null });
  }

  function toFlow(event: PointerEvent): XYPosition {
    const flowPos = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    return { x: Math.round(flowPos.x), y: Math.round(flowPos.y) };
  }

  function handleDragStart(index: number, event: ReactPointerEvent<HTMLElement>): void {
    event.stopPropagation();
    event.preventDefault();
    let latest: XYPosition | null = null;

    function onMove(moveEvent: PointerEvent): void {
      latest = toFlow(moveEvent);
      onDragPreview({ index, point: latest });
    }

    function onUp(): void {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (latest) {
        const moved = latest;
        save(waypoints.map((waypoint, position) => (position === index ? moved : waypoint)));
      }
      onDragPreview(null);
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function addAt(point: XYPosition): void {
    const rounded = { x: Math.round(point.x), y: Math.round(point.y) };
    const index = waypointInsertIndex(route, waypoints, rounded);
    save([...waypoints.slice(0, index), rounded, ...waypoints.slice(index)]);
  }

  const addSpots = canAdd
    ? route.slice(1).flatMap((point, index) => {
        const previous = route[index];
        const middle = index >= 1 && index <= route.length - 3;
        const length = Math.hypot(point.x - previous.x, point.y - previous.y);
        if (length < (middle ? MIN_MIDDLE_SEGMENT_FOR_ADD : MIN_SEGMENT_FOR_ADD)) {
          return [];
        }
        const fraction = middle ? MIDDLE_SEGMENT_ADD_FRACTION : 0.5;
        return [
          {
            x: previous.x + (point.x - previous.x) * fraction,
            y: previous.y + (point.y - previous.y) * fraction,
          },
        ];
      })
    : [];

  return (
    <div className="contents" data-export-ignore="true">
      {addSpots.map((spot) => (
        <button
          key={`add-${spot.x}-${spot.y}`}
          type="button"
          className="nodrag nopan pointer-events-auto absolute flex size-4 items-center justify-center rounded-full border bg-card text-[11px] font-bold leading-none opacity-60 shadow-sm transition-opacity hover:opacity-100"
          style={{
            transform: `translate(-50%, -50%) translate(${spot.x}px, ${spot.y}px)`,
            borderColor: color,
            color,
          }}
          title="Add a bend point here"
          aria-label="Add a bend point"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            addAt(spot);
          }}
        >
          +
        </button>
      ))}
      {displayed.map((waypoint, index) => (
        <button
          // Waypoints have no ids; their order is their identity.
          key={`waypoint-${index}`}
          type="button"
          className="nodrag nopan pointer-events-auto absolute size-3 cursor-move rounded-sm border-2 bg-card shadow"
          style={{
            transform: `translate(-50%, -50%) translate(${waypoint.x}px, ${waypoint.y}px) rotate(45deg)`,
            borderColor: color,
          }}
          title="Drag to move this bend point · Double-click to remove it"
          aria-label={`Bend point ${index + 1}`}
          onPointerDown={(event) => handleDragStart(index, event)}
          onDoubleClick={(event) => {
            event.stopPropagation();
            save(waypoints.filter((_, position) => position !== index));
          }}
        />
      ))}
    </div>
  );
}
