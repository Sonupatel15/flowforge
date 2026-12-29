import { type Rect, useNodes, ViewportPortal } from '@xyflow/react';
import { useMemo } from 'react';

import type { RoleFlowNode } from '@/components/editor/flowTypes';
import { impliedConnections } from '@/lib/model/impliedConnections';
import { defaultSizeOf } from '@/lib/swimlanes';
import { useGraphStore } from '@/store/graphStore';
import { useModelViewStore } from '@/store/modelViewStore';

import { useWorkbook } from './useWorkbook';

/** How far the curve bows out, as a share of its length (keeps it off a straight real edge). */
const BOW = 0.18;
const MAX_REASONS_IN_TOOLTIP = 8;

interface Point {
  x: number;
  y: number;
}

function centerOf(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** Where the ray from the rectangle's centre towards `toward` leaves the rectangle. */
function borderPoint(rect: Rect, toward: Point): Point {
  const center = centerOf(rect);
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  if (dx === 0 && dy === 0) return center;
  const scale = Math.min(
    dx === 0 ? Infinity : rect.width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : rect.height / 2 / Math.abs(dy),
  );
  return { x: center.x + dx * Math.min(scale, 1), y: center.y + dy * Math.min(scale, 1) };
}

interface Curve {
  key: string;
  path: string;
  badge: Point;
  count: number;
  tooltip: string;
}

function curveBetween(source: Rect, target: Rect): { path: string; badge: Point } {
  const a = centerOf(source);
  const b = centerOf(target);
  const control = {
    x: (a.x + b.x) / 2 - (b.y - a.y) * BOW,
    y: (a.y + b.y) / 2 + (b.x - a.x) * BOW,
  };
  const start = borderPoint(source, control);
  const end = borderPoint(target, control);
  const badge = {
    x: 0.25 * start.x + 0.5 * control.x + 0.25 * end.x,
    y: 0.25 * start.y + 0.5 * control.y + 0.25 * end.y,
  };
  return {
    path: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`,
    badge,
  };
}

/**
 * Dashed, muted curves for implied (roll-up) connections on the open sheet, with a count badge.
 * Only drawn while the "implied connections" view option is on; never part of exports.
 */
export function ImpliedConnectionsOverlay(): React.JSX.Element | null {
  const showImplied = useModelViewStore((state) => state.showImplied);
  const boardId = useGraphStore((state) => state.boardId);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const liveNodes = useNodes<RoleFlowNode>();
  const { boards } = useWorkbook(showImplied);

  // Rendered cards only: items hidden by filters or perspectives get no implied curve.
  const rects = useMemo(() => {
    const result = new Map<string, Rect>();
    for (const node of liveNodes) {
      const width = node.measured?.width;
      const height = node.measured?.height;
      if (width && height) {
        result.set(node.id, { x: node.position.x, y: node.position.y, width, height });
      }
    }
    return result;
  }, [liveNodes]);

  const curves = useMemo((): Curve[] => {
    if (!showImplied) return [];
    const otherBoards = boards.filter((board) => board.id !== boardId);
    const sizeOf = (node: (typeof nodes)[number]): { width: number; height: number } =>
      rects.get(node.id) ?? defaultSizeOf(node);
    const result: Curve[] = [];
    for (const item of impliedConnections(nodes, edges, otherBoards, sizeOf)) {
      const source = rects.get(item.source);
      const target = rects.get(item.target);
      if (!source || !target) continue;
      const { path, badge } = curveBetween(source, target);
      const shown = item.reasons.slice(0, MAX_REASONS_IN_TOOLTIP);
      const more = item.reasons.length - shown.length;
      result.push({
        key: `${item.source}->${item.target}`,
        path,
        badge,
        count: item.count,
        tooltip: [
          `Implied by ${item.count} connection${item.count === 1 ? '' : 's'}:`,
          ...shown,
          ...(more > 0 ? [`…and ${more} more`] : []),
        ].join('\n'),
      });
    }
    return result;
  }, [showImplied, boards, boardId, nodes, edges, rects]);

  if (curves.length === 0) return null;

  return (
    <ViewportPortal>
      <div
        className="pointer-events-none absolute left-0 top-0"
        style={{ zIndex: 1000 }}
        data-export-ignore="true"
      >
        <svg className="absolute left-0 top-0 overflow-visible" width={1} height={1} aria-hidden>
          <defs>
            <marker
              id="flowforge-implied-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" fill="hsl(var(--muted-foreground))" />
            </marker>
          </defs>
          {curves.map((curve) => (
            <path
              key={curve.key}
              d={curve.path}
              fill="none"
              stroke="hsl(var(--muted-foreground))"
              strokeWidth={1.75}
              strokeDasharray="6 5"
              strokeLinecap="round"
              opacity={0.65}
              markerEnd="url(#flowforge-implied-arrow)"
            />
          ))}
        </svg>
        {curves.map((curve) => (
          <span
            key={curve.key}
            className="pointer-events-auto absolute flex min-w-5 -translate-x-1/2 -translate-y-1/2 cursor-help items-center justify-center rounded-full border bg-card px-1.5 text-[10px] font-semibold text-muted-foreground shadow-sm"
            style={{ left: curve.badge.x, top: curve.badge.y }}
            title={curve.tooltip}
            role="img"
            aria-label={curve.tooltip}
          >
            {curve.count}
          </span>
        ))}
      </div>
    </ViewportPortal>
  );
}
