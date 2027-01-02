import type { StoryStep } from '@flowforge/shared';
import {
  type InternalNode,
  Panel,
  useNodes,
  useReactFlow,
  useViewport,
  ViewportPortal,
} from '@xyflow/react';
import { Pencil, Route, X } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { storyPathColor, storyPathSegments } from '@/lib/storyPath';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

interface PathPoint {
  /** Where the path line passes (card centre or middle of the connection). */
  x: number;
  y: number;
  /** Where the number badge sits (a card's top-left corner keeps its title readable). */
  badgeX: number;
  badgeY: number;
}

interface Badge {
  key: string;
  x: number;
  y: number;
  label: string;
  color: string;
}

function centreOf(node: InternalNode): { x: number; y: number; left: number; top: number } {
  const width = node.measured.width ?? 0;
  const height = node.measured.height ?? 0;
  const { x, y } = node.internals.positionAbsolute;
  return { x: x + width / 2, y: y + height / 2, left: x, top: y };
}

/**
 * The story chosen with "Show on canvas" drawn over the sheet: each step numbered, lines joining
 * the steps in order, the main path in blue and each branch in its own colour. Never exported.
 */
export function StoryPathOverlay(): React.JSX.Element | null {
  const storyPath = useUiStore((state) => state.storyPath);
  if (!storyPath || storyPath.steps.length === 0) return null;
  return <StoryPathLayer name={storyPath.name} steps={storyPath.steps} />;
}

function StoryPathLayer({ name, steps }: { name: string; steps: StoryStep[] }): React.JSX.Element {
  const reactFlow = useReactFlow();
  // Re-draw when cards move or resize.
  const flowNodes = useNodes();
  const { zoom } = useViewport();
  const edges = useGraphStore((state) => state.edges);

  const { points, segments, badges, segmentCount } = useMemo(() => {
    const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
    const stepSegments = storyPathSegments(steps, edges);
    const stepPoints: Array<PathPoint | null> = steps.map((step) => {
      if (step.targetType === 'node') {
        const node = reactFlow.getInternalNode(step.targetId);
        if (!node || node.hidden || !node.measured.width) return null;
        const centre = centreOf(node);
        return { x: centre.x, y: centre.y, badgeX: centre.left, badgeY: centre.top };
      }
      const edge = edgeById.get(step.targetId);
      const source = edge ? reactFlow.getInternalNode(edge.source) : undefined;
      const target = edge ? reactFlow.getInternalNode(edge.target) : undefined;
      if (!source?.measured.width || !target?.measured.width) return null;
      const a = centreOf(source);
      const b = centreOf(target);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return { ...mid, badgeX: mid.x, badgeY: mid.y };
    });
    // Steps on the same card or connection share one badge ("2 · 7").
    const byPlace = new Map<string, Badge>();
    steps.forEach((step, index) => {
      const point = stepPoints[index];
      if (!point) return;
      const key = `${step.targetType}:${step.targetId}`;
      const existing = byPlace.get(key);
      if (existing) {
        existing.label += ` · ${index + 1}`;
      } else {
        byPlace.set(key, {
          key,
          x: point.badgeX,
          y: point.badgeY,
          label: String(index + 1),
          color: storyPathColor(stepSegments[index]),
        });
      }
    });
    return {
      points: stepPoints,
      segments: stepSegments,
      badges: [...byPlace.values()],
      segmentCount: (stepSegments[stepSegments.length - 1] ?? 0) + 1,
    };
    // flowNodes is read through reactFlow.getInternalNode; it is listed so moves re-draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, edges, flowNodes, reactFlow]);

  const scale = 1 / Math.max(zoom, 0.2);
  const lines: Array<{ key: string; d: string; color: string }> = [];
  for (let index = 1; index < steps.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    if (!from || !to || segments[index] !== segments[index - 1]) continue;
    lines.push({
      key: `line-${index}`,
      d: `M ${from.x} ${from.y} L ${to.x} ${to.y}`,
      color: storyPathColor(segments[index]),
    });
  }

  return (
    <>
      <ViewportPortal>
        <svg
          className="pointer-events-none absolute left-0 top-0 overflow-visible"
          width={1}
          height={1}
          style={{ zIndex: 1500 }}
          data-export-ignore="true"
          aria-hidden="true"
        >
          {lines.map((line) => (
            <path
              key={line.key}
              d={line.d}
              stroke={line.color}
              strokeWidth={3 * scale}
              strokeDasharray={`${8 * scale} ${6 * scale}`}
              strokeLinecap="round"
              strokeOpacity={0.85}
              fill="none"
            />
          ))}
          {badges.map((badge) => {
            const width = Math.max(22, 10 + badge.label.length * 7) * scale;
            const height = 22 * scale;
            return (
              <g key={badge.key} transform={`translate(${badge.x}, ${badge.y})`}>
                <rect
                  x={-width / 2}
                  y={-height / 2}
                  width={width}
                  height={height}
                  rx={height / 2}
                  fill={badge.color}
                  stroke="#ffffff"
                  strokeWidth={2 * scale}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#ffffff"
                  fontSize={12 * scale}
                  fontWeight={700}
                >
                  {badge.label}
                </text>
              </g>
            );
          })}
        </svg>
      </ViewportPortal>
      <Panel position="bottom-center" data-export-ignore="true">
        <div
          role="region"
          aria-label={`Story path: ${name}`}
          className="flex max-w-[min(90vw,40rem)] items-center gap-2 rounded-full border bg-card/95 px-3 py-1 text-xs shadow-md backdrop-blur"
        >
          <Route className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate font-medium">{name}</span>
          <span className="text-muted-foreground">· {steps.length} steps</span>
          <span className="flex items-center gap-1.5" aria-label="Colours">
            {Array.from({ length: Math.min(segmentCount, 6) }, (_, segment) => (
              <span key={segment} className="flex items-center gap-1 text-muted-foreground">
                <span
                  className="inline-block size-2.5 rounded-full"
                  style={{ backgroundColor: storyPathColor(segment) }}
                  aria-hidden="true"
                />
                {segment === 0 ? 'Main' : `Branch ${segment}`}
              </span>
            ))}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 text-xs"
            onClick={() => useUiStore.getState().setStoryEditorOpen(true)}
          >
            <Pencil className="size-3" aria-hidden="true" /> Edit story
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6 rounded-full"
            aria-label="Hide story path"
            onClick={() => useUiStore.getState().setStoryPath(null)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </Panel>
    </>
  );
}
