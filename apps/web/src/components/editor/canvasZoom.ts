import type { ReactFlowInstance } from '@xyflow/react';
import { type RefObject, useEffect } from 'react';

export const CANVAS_MIN_ZOOM = 0.15;
export const CANVAS_MAX_ZOOM = 2.5;

/**
 * Zooms the canvas around the pointer, matching React Flow's own wheel zoom.
 * Used by overlays (pen, laser) that sit above the canvas and would otherwise swallow wheel events.
 */
function zoomAtPointer(reactFlow: ReactFlowInstance, event: WheelEvent, bounds: DOMRect): void {
  const { x, y, zoom } = reactFlow.getViewport();
  const lineFactor = event.deltaMode === 1 ? 0.05 : 0.002;
  const pinchFactor = event.ctrlKey ? 10 : 1;
  const nextZoom = Math.min(
    CANVAS_MAX_ZOOM,
    Math.max(CANVAS_MIN_ZOOM, zoom * 2 ** (-event.deltaY * lineFactor * pinchFactor)),
  );
  if (nextZoom === zoom) {
    return;
  }
  const pointerX = event.clientX - bounds.left;
  const pointerY = event.clientY - bounds.top;
  const scale = nextZoom / zoom;
  void reactFlow.setViewport({
    x: pointerX - (pointerX - x) * scale,
    y: pointerY - (pointerY - y) * scale,
    zoom: nextZoom,
  });
}

/** Keeps wheel / pinch zoom working while an overlay element captures the pointer. */
export function useOverlayWheelZoom(
  elementRef: RefObject<Element | null>,
  reactFlow: ReactFlowInstance,
  enabled: boolean,
): void {
  useEffect(() => {
    const element = elementRef.current;
    if (!element || !enabled) {
      return;
    }
    function handleWheel(event: Event): void {
      const wheel = event as WheelEvent;
      // Stop the browser from zooming the whole page on pinch / Ctrl+wheel.
      wheel.preventDefault();
      zoomAtPointer(reactFlow, wheel, (wheel.currentTarget as Element).getBoundingClientRect());
    }
    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, [elementRef, reactFlow, enabled]);
}
