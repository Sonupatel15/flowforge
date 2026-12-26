import { useViewport } from '@xyflow/react';

/** Flow-space x / y of the lines a dragged node currently aligns with. */
export interface GuideLines {
  x: number | null;
  y: number | null;
}

/** Thin guide lines drawn across the canvas while a dragged node lines up with another node. */
export function AlignmentGuides({ guides }: { guides: GuideLines }): React.JSX.Element | null {
  const { x: vpX, y: vpY, zoom } = useViewport();
  if (guides.x === null && guides.y === null) {
    return null;
  }
  return (
    <div className="pointer-events-none absolute inset-0 z-[4] overflow-hidden" aria-hidden>
      {guides.x !== null && (
        <div
          className="absolute inset-y-0 w-px bg-fuchsia-500"
          style={{ left: guides.x * zoom + vpX }}
        />
      )}
      {guides.y !== null && (
        <div
          className="absolute inset-x-0 h-px bg-fuchsia-500"
          style={{ top: guides.y * zoom + vpY }}
        />
      )}
    </div>
  );
}
