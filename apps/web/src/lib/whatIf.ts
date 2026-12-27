import type { ConnectionEdge, RoleNode } from '@flowforge/shared';

/**
 * Failure what-if: mark components as down and see what can no longer be reached from the entry
 * points, and how the best-case latency to every remaining component changes when traffic has to
 * route around the failure.
 *
 * Entry points are components no connection points at (a two-way connection counts as pointing
 * from its declared source to its target). Two-way connections can be travelled both ways.
 * Latency of a path is the sum of `sysMeta.latencyMs` of the components on it (missing = 0).
 */

const NON_COMPONENT_SHAPES = new Set(['frame', 'lane', 'sticky', 'text', 'image']);

export type FailureState = 'down' | 'unreachable' | 'slower';

export interface LatencyChange {
  nodeId: string;
  beforeMs: number;
  afterMs: number;
}

export interface FailureImpact {
  failedIds: string[];
  entryIds: string[];
  /** Components that were reachable before and are cut off now (failed ones excluded). */
  unreachableIds: string[];
  /** Still reachable, but only through a slower route. */
  slower: LatencyChange[];
  /** Worst best-case latency over all reachable components, before and after. */
  worstLatencyBeforeMs: number;
  worstLatencyAfterMs: number;
  /** Connections that start or end at a failed component. */
  brokenEdgeIds: string[];
  states: Map<string, FailureState>;
}

export function isComponentNode(node: Pick<RoleNode, 'shape'>): boolean {
  return !NON_COMPONENT_SHAPES.has(node.shape ?? 'card');
}

function latencyOf(node: RoleNode | undefined): number {
  return node?.sysMeta?.latencyMs ?? 0;
}

/** Best-case latency from any entry to each reachable component (Dijkstra on node weights). */
function bestLatencies(
  entryIds: string[],
  neighbours: Map<string, string[]>,
  byId: Map<string, RoleNode>,
  blocked: Set<string>,
): Map<string, number> {
  const best = new Map<string, number>();
  const done = new Set<string>();
  for (const id of entryIds) {
    if (!blocked.has(id)) best.set(id, latencyOf(byId.get(id)));
  }
  for (;;) {
    let current: string | null = null;
    let currentCost = Infinity;
    for (const [id, cost] of best) {
      if (!done.has(id) && cost < currentCost) {
        current = id;
        currentCost = cost;
      }
    }
    if (current === null) break;
    done.add(current);
    for (const next of neighbours.get(current) ?? []) {
      if (blocked.has(next) || done.has(next)) continue;
      const cost = currentCost + latencyOf(byId.get(next));
      if (cost < (best.get(next) ?? Infinity)) best.set(next, cost);
    }
  }
  return best;
}

function maxValue(values: Iterable<number>): number {
  let max = 0;
  for (const value of values) max = Math.max(max, value);
  return max;
}

export function analyzeFailure(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  failedIds: string[],
): FailureImpact {
  const components = nodes.filter(isComponentNode);
  const byId = new Map(components.map((node) => [node.id, node]));
  const failed = new Set(failedIds.filter((id) => byId.has(id)));

  const neighbours = new Map<string, string[]>(components.map((node) => [node.id, []]));
  const incoming = new Map<string, number>(components.map((node) => [node.id, 0]));
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    neighbours.get(edge.source)?.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    if (edge.direction === 'two-way') {
      neighbours.get(edge.target)?.push(edge.source);
    }
  }

  let entryIds = components
    .filter((node) => (incoming.get(node.id) ?? 0) === 0)
    .map((node) => node.id);
  // A graph made only of cycles has no natural entry: treat every component as one.
  if (entryIds.length === 0) entryIds = components.map((node) => node.id);

  const before = bestLatencies(entryIds, neighbours, byId, new Set());
  const after = bestLatencies(entryIds, neighbours, byId, failed);

  const states = new Map<string, FailureState>();
  const unreachableIds: string[] = [];
  const slower: LatencyChange[] = [];
  for (const node of components) {
    if (failed.has(node.id)) {
      states.set(node.id, 'down');
      continue;
    }
    const beforeMs = before.get(node.id);
    const afterMs = after.get(node.id);
    if (beforeMs === undefined) continue;
    if (afterMs === undefined) {
      unreachableIds.push(node.id);
      states.set(node.id, 'unreachable');
    } else if (afterMs > beforeMs) {
      slower.push({ nodeId: node.id, beforeMs, afterMs });
      states.set(node.id, 'slower');
    }
  }
  slower.sort((a, b) => b.afterMs - b.beforeMs - (a.afterMs - a.beforeMs));

  return {
    failedIds: [...failed],
    entryIds,
    unreachableIds,
    slower,
    worstLatencyBeforeMs: maxValue(before.values()),
    worstLatencyAfterMs: maxValue(after.values()),
    brokenEdgeIds: edges
      .filter((edge) => failed.has(edge.source) || failed.has(edge.target))
      .map((edge) => edge.id),
    states,
  };
}
