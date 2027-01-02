import { Panel, ViewportPortal } from '@xyflow/react';
import { Flame, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { formatRemaining } from '@/lib/laserMarks';
import { type LaserTarget, useLaserStore } from '@/store/laserStore';
import { useUiStore } from '@/store/uiStore';

function selectorFor(target: LaserTarget): string {
  const escaped = CSS.escape(target.id);
  return target.kind === 'node'
    ? `.react-flow__node[data-id="${escaped}"]:not(.flowforge-exporting *)`
    : `.react-flow__edge[data-id="${escaped}"]:not(.flowforge-exporting *) path.react-flow__edge-path`;
}

function glowRule(target: LaserTarget, color: string, strong: boolean): string {
  if (target.kind === 'node') {
    const blur = strong ? 10 : 6;
    return `${selectorFor(target)} { filter: drop-shadow(0 0 ${blur}px ${color}) drop-shadow(0 0 2px ${color}); }`;
  }
  return `${selectorFor(target)} { stroke: ${color} !important; stroke-width: ${strong ? 4 : 3}px !important; filter: drop-shadow(0 0 4px ${color}); }`;
}

/**
 * Shows what the laser left on the sheet: solid lines (pinned to the diagram) and glowing marks on
 * cards and arrows, plus the hover glow. Expired items are dropped every second. When the laser is
 * off but marks remain, a small chip offers to clear them. Nothing here is exported.
 */
export function LaserMarksLayer(): React.JSX.Element | null {
  const marks = useLaserStore((state) => state.marks);
  const strokes = useLaserStore((state) => state.strokes);
  const hover = useLaserStore((state) => state.hover);
  const laserColor = useLaserStore((state) => state.color);
  const laserActive = useUiStore((state) => state.canvasTool === 'laser');
  const [now, setNow] = useState(() => Date.now());

  const expiring =
    marks.some((mark) => mark.expiresAt !== null) ||
    strokes.some((stroke) => stroke.expiresAt !== null);
  useEffect(() => {
    if (!expiring) return;
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      useLaserStore.getState().prune(time);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiring]);

  // The hover glow only shows while the laser is in use.
  useEffect(() => {
    if (!laserActive) useLaserStore.getState().setHover(null);
  }, [laserActive]);

  const css = useMemo(() => {
    const rules = marks.map((mark) => glowRule(mark, mark.color, true));
    if (hover && !marks.some((mark) => mark.kind === hover.kind && mark.id === hover.id)) {
      rules.push(glowRule(hover, laserColor, false));
    }
    return rules.join('\n');
  }, [marks, hover, laserColor]);

  if (marks.length === 0 && strokes.length === 0 && !hover) return null;

  const nextExpiry = [...marks, ...strokes]
    .map((item) => item.expiresAt)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b)[0];

  return (
    <>
      {css && <style data-flowforge-laser-marks="true">{css}</style>}
      {strokes.length > 0 && (
        <ViewportPortal>
          <svg
            className="pointer-events-none absolute left-0 top-0 overflow-visible"
            width={1}
            height={1}
            style={{ zIndex: 1550 }}
            data-export-ignore="true"
            aria-hidden="true"
          >
            {strokes.map((stroke) => {
              const d = `M ${stroke.points.map((point) => `${point.x} ${point.y}`).join(' L ')}`;
              return (
                <g key={stroke.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke.color}
                    strokeOpacity={0.35}
                    strokeWidth={10}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke.color}
                    strokeWidth={3.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </svg>
        </ViewportPortal>
      )}
      {!laserActive && (marks.length > 0 || strokes.length > 0) && (
        <Panel position="top-center" data-export-ignore="true">
          <div
            role="status"
            className="flex items-center gap-2 rounded-full border bg-card/95 px-3 py-1 text-xs shadow-md backdrop-blur"
          >
            <Flame className="size-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span>
              Laser marks: {marks.length} item{marks.length === 1 ? '' : 's'}
              {strokes.length > 0
                ? `, ${strokes.length} line${strokes.length === 1 ? '' : 's'}`
                : ''}
              {nextExpiry !== undefined ? ` · clears in ${formatRemaining(nextExpiry, now)}` : ''}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-2 text-xs"
              onClick={() => useLaserStore.getState().clearAll()}
            >
              <X className="size-3" aria-hidden="true" /> Clear all
            </Button>
          </div>
        </Panel>
      )}
    </>
  );
}
