import { useReactFlow, type XYPosition } from '@xyflow/react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import { draggableSegments, moveSegment, segmentHandlePoint } from '@/lib/orthogonalSegments';

interface SegmentHandlesProps {
  /** The drawn right-angled route (both ends included). */
  route: XYPosition[];
  color: string;
  /** Where the line's label sits; a handle on that spot moves along its segment. */
  labelAt: XYPosition | null;
  /** Route while a segment is dragged; null when the drag ends or is cancelled. */
  onDragPreview: (points: XYPosition[] | null) => void;
  /** Called once when a drag ends with a real move. */
  onCommit: (points: XYPosition[], segmentIndex: number) => void;
}

/** Pointer travel (screen px) before a press on a handle counts as a drag. */
const DRAG_THRESHOLD = 3;

/**
 * Bar-shaped handles on the middle segments of a selected right-angled line: drag one to slide
 * that segment sideways (perpendicular to itself); the lines next to it stretch to follow.
 */
export function SegmentHandles({
  route,
  color,
  labelAt,
  onDragPreview,
  onCommit,
}: SegmentHandlesProps): React.JSX.Element | null {
  const reactFlow = useReactFlow();
  const segments = draggableSegments(route);
  if (segments.length === 0) {
    return null;
  }

  function handleDragStart(
    segment: (typeof segments)[number],
    event: ReactPointerEvent<HTMLElement>,
  ): void {
    event.stopPropagation();
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const base = route;
    let latest: XYPosition[] | null = null;

    function onMove(moveEvent: PointerEvent): void {
      if (
        !latest &&
        Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < DRAG_THRESHOLD
      ) {
        return;
      }
      const flowPos = reactFlow.screenToFlowPosition({
        x: moveEvent.clientX,
        y: moveEvent.clientY,
      });
      latest = moveSegment(base, segment.index, Math.round(flowPos[segment.axis]));
      onDragPreview(latest);
    }

    function onUp(): void {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      onDragPreview(null);
      if (latest) {
        onCommit(latest, segment.index);
      }
    }

    function onCancel(): void {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      onDragPreview(null);
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  return (
    <div className="contents" data-export-ignore="true">
      {segments.map((segment) => {
        const vertical = segment.axis === 'x';
        const at = segmentHandlePoint(route, segment, labelAt);
        return (
          <button
            // Segments have no ids; their order along the line is their identity.
            key={`segment-${segment.index}`}
            type="button"
            className="nodrag nopan pointer-events-auto absolute rounded-full border-2 bg-card shadow-sm"
            style={{
              transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)`,
              width: vertical ? 8 : 18,
              height: vertical ? 18 : 8,
              borderColor: color,
              cursor: vertical ? 'ew-resize' : 'ns-resize',
            }}
            title="Drag to move this part of the line"
            aria-label={`Move line segment ${segment.index}`}
            onPointerDown={(event) => handleDragStart(segment, event)}
          />
        );
      })}
    </div>
  );
}
