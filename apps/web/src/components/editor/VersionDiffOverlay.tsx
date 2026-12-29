import { type BoardVersion, NODE_SHAPE_META, type RoleNode } from '@flowforge/shared';
import { type Rect, useNodes, useReactFlow, ViewportPortal } from '@xyflow/react';
import { GitCompare, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { edgeTitle } from '@/lib/boardSearch';
import {
  DIFF_KIND_COLORS,
  DIFF_KIND_LABELS,
  diffGraphs,
  type DiffKind,
  type EdgeDiff,
  type GraphDiff,
  type GraphSnapshot,
  type NodeDiff,
} from '@/lib/versionDiff';
import { useGraphStore } from '@/store/graphStore';
import { useViewAidsStore } from '@/store/viewAidsStore';

import type { RoleFlowNode } from './flowTypes';

const DIFF_KINDS: DiffKind[] = ['added', 'removed', 'moved', 'changed'];
const BOX_PADDING = 5;
const BACKDROP_EXTENT = 100_000;

const FIELD_LABELS: Record<string, string> = {
  title: 'title',
  oneLiner: 'summary',
  description: 'description',
  inputs: 'inputs',
  outputs: 'outputs',
  outcome: 'value',
  category: 'category',
  color: 'colour',
  shape: 'shape',
  width: 'size',
  height: 'size',
  tags: 'tags',
  label: 'label',
  whatFlows: 'what flows',
  source: 'source',
  target: 'target',
  controlPoint: 'bend',
  sourceAnchor: 'anchor',
  targetAnchor: 'anchor',
};

function describeFields(fields: string[]): string {
  const labels = [...new Set(fields.map((field) => FIELD_LABELS[field] ?? field))];
  return labels.slice(0, 4).join(', ') + (labels.length > 4 ? '…' : '');
}

interface ActiveDiff {
  base: BoardVersion;
  targetName: string;
  targetIsCurrent: boolean;
  before: GraphSnapshot;
  after: GraphSnapshot;
  diff: GraphDiff;
}

/** The comparison picked in Version History, or null when not comparing (or the versions are gone). */
function useActiveDiff(): ActiveDiff | null {
  const compare = useViewAidsStore((state) => state.compare);
  const boardId = useGraphStore((state) => state.boardId);
  const versions = useGraphStore((state) => state.versions);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);

  return useMemo(() => {
    if (!compare || compare.boardId !== boardId) {
      return null;
    }
    const base = versions.find((version) => version.id === compare.baseVersionId);
    if (!base) {
      return null;
    }
    const targetIsCurrent = compare.target === 'current';
    let after: GraphSnapshot = { nodes, edges };
    let targetName = 'Current sheet';
    if (!targetIsCurrent) {
      const target = versions.find((version) => version.id === compare.target);
      if (!target) {
        return null;
      }
      after = { nodes: target.nodes, edges: target.edges };
      targetName = target.name;
    }
    const before: GraphSnapshot = { nodes: base.nodes, edges: base.edges };
    return { base, targetName, targetIsCurrent, before, after, diff: diffGraphs(before, after) };
  }, [compare, boardId, versions, nodes, edges]);
}

function snapshotRect(node: RoleNode): Rect {
  const meta = NODE_SHAPE_META[node.shape ?? 'card'] ?? NODE_SHAPE_META.card;
  return {
    x: node.position.x,
    y: node.position.y,
    width: node.width ?? meta.defaultWidth,
    height: node.height ?? meta.defaultHeight,
  };
}

/** Node geometry: live measurements for the current sheet, stored sizes for saved versions. */
function useGeometry(active: ActiveDiff | null): {
  before: Map<string, Rect>;
  after: Map<string, Rect>;
} {
  const liveNodes = useNodes<RoleFlowNode>();
  return useMemo(() => {
    const before = new Map<string, Rect>();
    const after = new Map<string, Rect>();
    if (!active) {
      return { before, after };
    }
    for (const node of active.before.nodes) {
      before.set(node.id, snapshotRect(node));
    }
    for (const node of active.after.nodes) {
      after.set(node.id, snapshotRect(node));
    }
    if (active.targetIsCurrent) {
      for (const node of liveNodes) {
        const width = node.measured?.width;
        const height = node.measured?.height;
        if (width && height) {
          after.set(node.id, { x: node.position.x, y: node.position.y, width, height });
        }
      }
    }
    return { before, after };
  }, [active, liveNodes]);
}

function center(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

function endpointRect(
  nodeId: string,
  geometry: { before: Map<string, Rect>; after: Map<string, Rect> },
): Rect | undefined {
  return geometry.after.get(nodeId) ?? geometry.before.get(nodeId);
}

function nodeDiffRect(
  item: NodeDiff,
  geometry: { before: Map<string, Rect>; after: Map<string, Rect> },
): Rect | undefined {
  if (item.kind === 'removed') {
    return geometry.before.get(item.id);
  }
  return geometry.after.get(item.id);
}

function edgeDiffRect(
  item: EdgeDiff,
  geometry: { before: Map<string, Rect>; after: Map<string, Rect> },
): Rect | undefined {
  const edge = item.after ?? item.before;
  if (!edge) {
    return undefined;
  }
  const source = endpointRect(edge.source, geometry);
  const target = endpointRect(edge.target, geometry);
  if (!source || !target) {
    return undefined;
  }
  return unionRect(source, target);
}

function DiffBox({
  rect,
  kind,
  caption,
  title,
  ghost,
}: {
  rect: Rect;
  kind: DiffKind | 'unchanged';
  caption?: string;
  title?: string;
  /** Draw the card's title inside (for removed cards and saved-version targets). */
  ghost: boolean;
}): React.JSX.Element {
  const color = kind === 'unchanged' ? 'hsl(var(--muted-foreground))' : DIFF_KIND_COLORS[kind];
  const dashed = kind === 'removed' || kind === 'unchanged';
  return (
    <div
      className="absolute rounded-lg"
      style={{
        left: rect.x - BOX_PADDING,
        top: rect.y - BOX_PADDING,
        width: rect.width + BOX_PADDING * 2,
        height: rect.height + BOX_PADDING * 2,
        border: `2.5px ${dashed ? 'dashed' : 'solid'} ${color}`,
        backgroundColor: ghost ? `color-mix(in srgb, ${color} 10%, hsl(var(--card)))` : undefined,
        boxShadow:
          kind === 'unchanged'
            ? undefined
            : `0 0 0 4px color-mix(in srgb, ${color} 18%, transparent)`,
      }}
    >
      {ghost && title && (
        <div className="flex h-full items-center justify-center p-2 text-center text-xs font-semibold text-foreground/80">
          <span className="line-clamp-3">{title}</span>
        </div>
      )}
      {caption && (
        <span
          className="absolute -top-6 left-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold text-white shadow"
          style={{ backgroundColor: color }}
        >
          {caption}
        </span>
      )}
    </div>
  );
}

/** Canvas overlay: coloured outlines for added / removed / moved / changed cards and links. */
export function VersionDiffOverlay(): React.JSX.Element | null {
  const active = useActiveDiff();
  const geometry = useGeometry(active);
  if (!active) {
    return null;
  }
  const { diff, after, targetIsCurrent } = active;
  const changedNodeIds = new Set(diff.nodes.map((item) => item.id));
  const changedEdgeIds = new Set(diff.edges.map((item) => item.id));

  function line(
    key: string,
    sourceId: string,
    targetId: string,
    color: string,
    dashed: boolean,
    width: number,
  ): React.JSX.Element | null {
    const source = endpointRect(sourceId, geometry);
    const target = endpointRect(targetId, geometry);
    if (!source || !target) {
      return null;
    }
    const a = center(source);
    const b = center(target);
    return (
      <line
        key={key}
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dashed ? '10 6' : undefined}
        strokeLinecap="round"
        opacity={0.85}
      />
    );
  }

  return (
    <ViewportPortal>
      <div data-export-role="diff">
      <div
        className="pointer-events-none absolute left-0 top-0"
        style={{ zIndex: 2000 }}
        aria-hidden
      >
        {!targetIsCurrent && (
          // Comparing two saved versions: hide the live sheet so only the compared version shows.
          <div
            className="absolute"
            style={{
              left: -BACKDROP_EXTENT,
              top: -BACKDROP_EXTENT,
              width: BACKDROP_EXTENT * 2,
              height: BACKDROP_EXTENT * 2,
              backgroundColor: 'hsl(var(--canvas) / 0.94)',
            }}
          />
        )}
        <svg className="absolute left-0 top-0 overflow-visible" width={1} height={1}>
          <defs>
            <marker
              id="flowforge-diff-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" fill={DIFF_KIND_COLORS.moved} />
            </marker>
          </defs>
          {!targetIsCurrent &&
            after.edges
              .filter((edge) => !changedEdgeIds.has(edge.id))
              .map((edge) =>
                line(
                  `same-${edge.id}`,
                  edge.source,
                  edge.target,
                  'hsl(var(--muted-foreground))',
                  false,
                  1.5,
                ),
              )}
          {diff.edges.map((item) => {
            const edge = item.after ?? item.before;
            if (!edge) {
              return null;
            }
            return line(
              item.id,
              edge.source,
              edge.target,
              DIFF_KIND_COLORS[item.kind],
              item.kind === 'removed',
              4,
            );
          })}
          {diff.nodes
            .filter((item) => item.moved && item.before && item.after)
            .map((item) => {
              const from = geometry.before.get(item.id);
              const to = geometry.after.get(item.id);
              if (!from || !to) {
                return null;
              }
              const a = center(from);
              const b = center(to);
              return (
                <line
                  key={`move-${item.id}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={DIFF_KIND_COLORS.moved}
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  opacity={0.7}
                  markerEnd="url(#flowforge-diff-arrow)"
                />
              );
            })}
        </svg>
        {!targetIsCurrent &&
          after.nodes
            .filter((node) => !changedNodeIds.has(node.id))
            .map((node) => {
              const rect = geometry.after.get(node.id);
              return rect ? (
                <DiffBox
                  key={`same-${node.id}`}
                  rect={rect}
                  kind="unchanged"
                  title={node.title}
                  ghost
                />
              ) : null;
            })}
        {diff.nodes
          .filter((item) => item.moved)
          .map((item) => {
            const rect = geometry.before.get(item.id);
            // Faint outline where the card used to be.
            return rect ? (
              <div
                key={`old-${item.id}`}
                className="absolute rounded-lg"
                style={{
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                  border: `1.5px dashed ${DIFF_KIND_COLORS.moved}`,
                  opacity: 0.55,
                }}
              />
            ) : null;
          })}
        {diff.nodes.map((item) => {
          const rect = nodeDiffRect(item, geometry);
          if (!rect) {
            return null;
          }
          const caption =
            item.kind === 'changed'
              ? `Changed: ${describeFields(item.changedFields)}${item.moved ? ' · moved' : ''}`
              : DIFF_KIND_LABELS[item.kind];
          const node = item.after ?? item.before;
          return (
            <DiffBox
              key={item.id}
              rect={rect}
              kind={item.kind}
              caption={caption}
              title={node?.title}
              ghost={item.kind === 'removed' || !targetIsCurrent}
            />
          );
        })}
      </div>
      </div>
    </ViewportPortal>
  );
}

interface SummaryItem {
  key: string;
  kind: DiffKind;
  label: string;
  detail: string;
  rect: Rect | undefined;
  /** Present on the live sheet, so it can also be selected. */
  select?: () => void;
}

/** Floating summary of the comparison; click an item to bring it into view. */
export function VersionComparePanel(): React.JSX.Element | null {
  const active = useActiveDiff();
  const geometry = useGeometry(active);
  const compare = useViewAidsStore((state) => state.compare);
  const stopCompare = useViewAidsStore((state) => state.stopCompare);
  const boardId = useGraphStore((state) => state.boardId);
  const reactFlow = useReactFlow();

  // Leaving the sheet (or deleting a compared version) ends compare mode.
  useEffect(() => {
    if (compare && (compare.boardId !== boardId || !active)) {
      stopCompare();
    }
  }, [compare, boardId, active, stopCompare]);

  const items = useMemo((): SummaryItem[] => {
    if (!active) {
      return [];
    }
    const nodeById = new Map(
      [...active.before.nodes, ...active.after.nodes].map((node) => [node.id, node]),
    );
    const live = active.targetIsCurrent;
    const nodeItems = active.diff.nodes.map((item): SummaryItem => {
      let detail = '';
      if (item.kind === 'changed') {
        detail = describeFields(item.changedFields);
      } else if (item.kind === 'moved' && item.before && item.after) {
        const distance = Math.round(
          Math.hypot(
            item.after.position.x - item.before.position.x,
            item.after.position.y - item.before.position.y,
          ),
        );
        detail = `${distance}px`;
      }
      return {
        key: `n-${item.id}`,
        kind: item.kind,
        label: (item.after ?? item.before)?.title || 'Untitled',
        detail,
        rect: nodeDiffRect(item, geometry),
        select:
          live && item.kind !== 'removed'
            ? () => useGraphStore.getState().selectNode(item.id)
            : undefined,
      };
    });
    const edgeItems = active.diff.edges.map((item): SummaryItem => {
      const edge = item.after ?? item.before;
      return {
        key: `e-${item.id}`,
        kind: item.kind,
        label: edge ? edgeTitle(edge, nodeById) : 'Connection',
        detail: item.kind === 'changed' ? describeFields(item.changedFields) : 'link',
        rect: edgeDiffRect(item, geometry),
        select:
          live && item.kind !== 'removed'
            ? () => useGraphStore.getState().selectEdge(item.id)
            : undefined,
      };
    });
    return [...nodeItems, ...edgeItems];
  }, [active, geometry]);

  if (!active) {
    return null;
  }

  function focusItem(item: SummaryItem): void {
    item.select?.();
    if (item.rect) {
      void reactFlow.fitBounds(item.rect, { padding: 0.8, duration: 500 });
    }
  }

  return (
    <section
      aria-label="Version comparison"
      className="pointer-events-auto absolute right-3 top-14 z-30 flex max-h-[calc(100%-5rem)] w-72 flex-col rounded-xl border bg-card/95 text-card-foreground shadow-lg backdrop-blur"
    >
      <header className="flex items-start gap-2 border-b px-3 py-2">
        <GitCompare className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1 text-xs">
          <div className="font-semibold">Comparing versions</div>
          <div
            className="truncate text-muted-foreground"
            title={`${active.base.name} → ${active.targetName}`}
          >
            {active.base.name} → {active.targetName}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-6"
          onClick={stopCompare}
          aria-label="Exit compare mode"
        >
          <X className="size-3.5" />
        </Button>
      </header>
      <div className="flex flex-wrap gap-1.5 px-3 py-2 text-[11px]" role="status">
        {DIFF_KINDS.map((kind) => (
          <span key={kind} className="flex items-center gap-1">
            <span
              className="size-2.5 rounded-sm"
              style={{ backgroundColor: DIFF_KIND_COLORS[kind] }}
            />
            {DIFF_KIND_LABELS[kind]} {active.diff.counts[kind]}
          </span>
        ))}
      </div>
      {items.length === 0 ? (
        <p className="px-3 pb-3 text-xs text-muted-foreground">
          No differences: both versions have the same cards and connections.
        </p>
      ) : (
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2">
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                onClick={() => focusItem(item)}
                disabled={!item.rect}
                className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-accent disabled:opacity-60"
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: DIFF_KIND_COLORS[item.kind] }}
                  aria-hidden
                />
                <span className="sr-only">{DIFF_KIND_LABELS[item.kind]}:</span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.detail && (
                  <span className="shrink-0 text-[10px] text-muted-foreground">{item.detail}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
