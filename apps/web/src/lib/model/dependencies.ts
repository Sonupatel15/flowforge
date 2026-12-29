import type { ConnectionEdge, RoleNode } from '@flowforge/shared';

/**
 * Upstream / downstream dependencies of one node, direct and transitive.
 *
 * A connection A → B means A depends on B: B is downstream of A and A is upstream of B.
 * Two-way connections count in both directions. A connection may pass via an intermediary node
 * (`edge.via`); it is listed as "A → B via C", and C lists it under "passes through".
 */

export const MIN_DEPENDENCY_DEPTH = 1;
export const MAX_DEPENDENCY_DEPTH = 3;

export interface DependencyItem {
  /** The dependency (the node reached). */
  nodeId: string;
  /** 1 for a direct dependency, 2+ for transitive ones. */
  depth: number;
  edgeId: string;
  /** Connection endpoints as drawn in the text "from → to". */
  fromId: string;
  toId: string;
  /** Intermediary node the connection passes through, if any. */
  viaId: string | null;
}

export interface PassThrough {
  edgeId: string;
  fromId: string;
  toId: string;
}

export interface DependencyReport {
  nodeId: string;
  depth: number;
  upstream: DependencyItem[];
  downstream: DependencyItem[];
  /** Connections between other nodes that pass via this node. */
  passesThrough: PassThrough[];
}

type Direction = 'upstream' | 'downstream';

function clampDepth(depth: number): number {
  if (!Number.isFinite(depth)) return MIN_DEPENDENCY_DEPTH;
  return Math.min(MAX_DEPENDENCY_DEPTH, Math.max(MIN_DEPENDENCY_DEPTH, Math.round(depth)));
}

/** Neighbours of `nodeId` one step in `direction`, with the connection that leads there. */
function neighbours(
  nodeId: string,
  direction: Direction,
  edges: ConnectionEdge[],
): Array<{ nextId: string; edge: ConnectionEdge; fromId: string; toId: string }> {
  const result: Array<{ nextId: string; edge: ConnectionEdge; fromId: string; toId: string }> = [];
  for (const edge of edges) {
    const twoWay = edge.direction === 'two-way';
    const forward = direction === 'downstream' ? edge.source : edge.target;
    const backward = direction === 'downstream' ? edge.target : edge.source;
    if (forward === nodeId) {
      result.push({ nextId: backward, edge, fromId: edge.source, toId: edge.target });
    } else if (twoWay && backward === nodeId) {
      // A two-way connection read against its drawn direction.
      result.push({ nextId: forward, edge, fromId: edge.target, toId: edge.source });
    }
  }
  return result;
}

/** Breadth-first walk; each node is listed once, at its shortest distance. Cycles terminate. */
function walk(
  rootId: string,
  direction: Direction,
  maxDepth: number,
  edges: ConnectionEdge[],
): DependencyItem[] {
  const visited = new Set<string>([rootId]);
  const items: DependencyItem[] = [];
  let frontier = [rootId];
  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    for (const currentId of frontier) {
      for (const { nextId, edge, fromId, toId } of neighbours(currentId, direction, edges)) {
        if (visited.has(nextId)) continue;
        visited.add(nextId);
        next.push(nextId);
        items.push({
          nodeId: nextId,
          depth,
          edgeId: edge.id,
          fromId,
          toId,
          viaId: edge.via ?? null,
        });
      }
    }
    frontier = next;
  }
  return items;
}

export function computeDependencies(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  nodeId: string,
  depth: number,
): DependencyReport {
  const maxDepth = clampDepth(depth);
  const nodeIds = new Set(nodes.map((node) => node.id));
  // Connections to missing nodes (or self-loops) are not dependencies.
  const validEdges = edges.filter(
    (edge) => edge.source !== edge.target && nodeIds.has(edge.source) && nodeIds.has(edge.target),
  );
  const passesThrough = validEdges
    .filter((edge) => edge.via === nodeId && edge.source !== nodeId && edge.target !== nodeId)
    .map((edge) => ({ edgeId: edge.id, fromId: edge.source, toId: edge.target }));
  return {
    nodeId,
    depth: maxDepth,
    upstream: nodeIds.has(nodeId) ? walk(nodeId, 'upstream', maxDepth, validEdges) : [],
    downstream: nodeIds.has(nodeId) ? walk(nodeId, 'downstream', maxDepth, validEdges) : [],
    passesThrough,
  };
}

/** "A → B" or "A → B via C", using node titles. */
export function describeConnection(
  fromId: string,
  toId: string,
  viaId: string | null,
  titleOf: (nodeId: string) => string,
): string {
  const base = `${titleOf(fromId)} → ${titleOf(toId)}`;
  return viaId ? `${base} via ${titleOf(viaId)}` : base;
}

function depthLabel(depth: number): string {
  return depth === 1 ? 'direct' : `depth ${depth}`;
}

export function dependenciesToMarkdown(
  report: DependencyReport,
  titleOf: (nodeId: string) => string,
): string {
  const lines = [`# Dependencies of ${titleOf(report.nodeId)}`, '', `Depth: ${report.depth}`, ''];
  const section = (heading: string, items: DependencyItem[]): void => {
    lines.push(`## ${heading} (${items.length})`, '');
    if (items.length === 0) lines.push('_None_');
    for (const item of items) {
      const connection = describeConnection(item.fromId, item.toId, item.viaId, titleOf);
      lines.push(`- **${titleOf(item.nodeId)}** (${depthLabel(item.depth)}): ${connection}`);
    }
    lines.push('');
  };
  section('Upstream (depends on it)', report.upstream);
  section('Downstream (it depends on)', report.downstream);
  lines.push(`## Passes through ${titleOf(report.nodeId)} (${report.passesThrough.length})`, '');
  if (report.passesThrough.length === 0) lines.push('_None_');
  for (const item of report.passesThrough) {
    lines.push(`- ${describeConnection(item.fromId, item.toId, null, titleOf)}`);
  }
  lines.push('');
  return lines.join('\n');
}
