import { useViewport } from '@xyflow/react';

/** A measured gap between the dragged node and a neighbour, in flow coordinates. */
export interface GapMarker {
  axis: 'x' | 'y';
  /** Start and end of the gap along `axis`. */
  from: number;
  to: number;
  /** Where the marker sits on the other axis. */
  at: number;
  /** True when this gap matches another gap of the same row / column (equal spacing). */
  equal: boolean;
}

/** Flow-space x / y of the lines a dragged node currently aligns with, plus spacing markers. */
export interface GuideLines {
  x: number | null;
  y: number | null;
  gaps?: GapMarker[];
}

/** Thin guide lines and distance pills drawn while a node is dragged (Figma-style). */
export function AlignmentGuides({ guides }: { guides: GuideLines }): React.JSX.Element | null {
  const { x: vpX, y: vpY, zoom } = useViewport();
  const gaps = guides.gaps ?? [];
  if (guides.x === null && guides.y === null && gaps.length === 0) {
    return null;
  }
  return (
    <div
      className="pointer-events-none absolute inset-0 z-[4] overflow-hidden"
      aria-hidden
      data-export-ignore="true"
    >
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
      {gaps.map((gap, index) => {
        const start = gap.from * zoom + (gap.axis === 'x' ? vpX : vpY);
        const length = (gap.to - gap.from) * zoom;
        const at = gap.at * zoom + (gap.axis === 'x' ? vpY : vpX);
        const color = gap.equal ? 'bg-pink-500' : 'bg-sky-500';
        const lineStyle =
          gap.axis === 'x'
            ? { left: start, top: at, width: length, height: 1 }
            : { left: at, top: start, width: 1, height: length };
        const pillStyle =
          gap.axis === 'x'
            ? { left: start + length / 2, top: at }
            : { left: at, top: start + length / 2 };
        return (
          <div key={`${gap.axis}-${index}`}>
            <div className={`absolute ${color}`} style={lineStyle} />
            <span
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded px-1 py-px text-[10px] font-semibold tabular-nums text-white shadow ${color}`}
              style={pillStyle}
            >
              {Math.round(gap.to - gap.from)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
