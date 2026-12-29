import { ANCHOR_SIDES, type EdgeAnchor } from '@flowforge/shared';

import { cn } from '@/lib/utils';

import { anchorPoint, type NodeBox } from './floatingEdge';

interface ReconnectSnapIndicatorProps {
  box: NodeBox;
  anchor: EdgeAnchor;
  color: string;
}

/** Highlights the card a dragged connection end will attach to, with a dot on each side. */
export function ReconnectSnapIndicator({
  box,
  anchor,
  color,
}: ReconnectSnapIndicatorProps): React.JSX.Element {
  return (
    <div className="contents" data-export-ignore="true">
      <div
        className="pointer-events-none absolute rounded-lg border-2 border-dashed"
        style={{
          transform: `translate(${box.x - 4}px, ${box.y - 4}px)`,
          width: box.width + 8,
          height: box.height + 8,
          borderColor: color,
          backgroundColor: `${color}14`,
        }}
        aria-hidden
      />
      {ANCHOR_SIDES.map((side) => {
        const point = anchorPoint(box, { side, offset: 0.5 });
        const active = side === anchor.side;
        return (
          <div
            key={side}
            className={cn(
              'pointer-events-none absolute rounded-full border-2 bg-card shadow',
              active ? 'size-4' : 'size-2.5',
            )}
            style={{
              transform: `translate(-50%, -50%) translate(${point.x}px, ${point.y}px)`,
              borderColor: color,
              backgroundColor: active ? color : undefined,
            }}
            aria-hidden
          />
        );
      })}
    </div>
  );
}
