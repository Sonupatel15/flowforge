import type { ConnectionEdge, EdgeType, RoleNode, Story, StoryStep } from '@flowforge/shared';

import { edgePayloadText } from './flowAnalysis';
import { laneForNode } from './swimlanes';

/**
 * Stories for one flow at a time: a sheet often holds several unconnected flows, and a flow can
 * branch (decisions, alternative paths) or loop back. `detectFlows` finds the separate flows and
 * `buildFlowStory` walks one of them so the main path is told first, then each branch in turn.
 */

export interface FlowGroup {
  /** Stable for the same set of nodes: the id of the flow's first node. */
  id: string;
  name: string;
  nodeIds: string[];
  edgeIds: string[];
}

export interface FlowStoryOptions {
  /** Only these nodes (and connections between them) take part. Default: every node. */
  nodeIds?: Iterable<string>;
  /** Only connections of these types are followed. Default: every type. */
  edgeTypes?: EdgeType[] | null;
  /** Where the story starts; default: the flow's entry nodes, top-left first. */
  startNodeId?: string;
  name?: string;
}

/** Containers are backdrops, not steps of a flow. */
function isFlowNode(node: RoleNode): boolean {
  return node.shape !== 'lane' && node.shape !== 'frame';
}

function readingOrder(a: RoleNode, b: RoleNode): number {
  return a.position.y - b.position.y || a.position.x - b.position.x;
}

/**
 * The separate flows on the sheet: groups of at least two cards joined by connections (either
 * direction), in reading order of their top-left card.
 */
export function detectFlows(nodes: RoleNode[], edges: ConnectionEdge[]): FlowGroup[] {
  const cards = nodes.filter(isFlowNode);
  const byId = new Map(cards.map((node) => [node.id, node]));
  const neighbours = new Map<string, Set<string>>(cards.map((node) => [node.id, new Set()]));
  for (const edge of edges) {
    if (edge.source === edge.target || !byId.has(edge.source) || !byId.has(edge.target)) continue;
    neighbours.get(edge.source)?.add(edge.target);
    neighbours.get(edge.target)?.add(edge.source);
  }
  const seen = new Set<string>();
  const groups: FlowGroup[] = [];
  for (const start of [...cards].sort(readingOrder)) {
    if (seen.has(start.id)) continue;
    const members: string[] = [];
    const stack = [start.id];
    seen.add(start.id);
    while (stack.length > 0) {
      const id = stack.pop() as string;
      members.push(id);
      for (const next of neighbours.get(id) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    if (members.length < 2) continue;
    const memberSet = new Set(members);
    const groupEdges = edges.filter(
      (edge) => memberSet.has(edge.source) && memberSet.has(edge.target),
    );
    const hasIncoming = new Set(groupEdges.map((edge) => edge.target));
    const entries = members
      .map((id) => byId.get(id) as RoleNode)
      .filter((node) => !hasIncoming.has(node.id))
      .sort(readingOrder);
    const first = entries[0] ?? (byId.get(start.id) as RoleNode);
    groups.push({
      id: first.id,
      name: `Flow from ${first.title || 'untitled'}`,
      nodeIds: members,
      edgeIds: groupEdges.map((edge) => edge.id),
    });
  }
  return groups;
}

/** Cards reachable from `from` through connections not yet told (used to pick the main path). */
function reachableCount(
  from: string,
  outgoing: Map<string, ConnectionEdge[]>,
  visited: Set<string>,
): number {
  const seen = new Set<string>([from]);
  const stack = [from];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    for (const edge of outgoing.get(id) ?? []) {
      if (!seen.has(edge.target) && !visited.has(edge.target)) {
        seen.add(edge.target);
        stack.push(edge.target);
      }
    }
  }
  return seen.size;
}

/**
 * A story that walks a flow along its main path (the branch leading to the most cards, solid
 * lines before dashed ones), then tells every other branch from the point where it leaves the
 * main path. Connections that return to a card already shown are told as loops.
 */
export function buildFlowStory(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  options: FlowStoryOptions = {},
): Story {
  const scope = options.nodeIds ? new Set(options.nodeIds) : null;
  const cards = nodes.filter((node) => isFlowNode(node) && (!scope || scope.has(node.id)));
  const byId = new Map(cards.map((node) => [node.id, node]));
  const flowEdges = edges.filter(
    (edge) =>
      byId.has(edge.source) &&
      byId.has(edge.target) &&
      (!options.edgeTypes || options.edgeTypes.includes(edge.type)),
  );
  const outgoing = new Map<string, ConnectionEdge[]>(cards.map((node) => [node.id, []]));
  const incoming = new Set<string>();
  for (const edge of flowEdges) {
    outgoing.get(edge.source)?.push(edge);
    if (edge.source !== edge.target) incoming.add(edge.target);
  }

  const steps: StoryStep[] = [];
  const visited = new Set<string>();
  const toldEdges = new Set<string>();
  let counter = 1;

  function title(id: string): string {
    return byId.get(id)?.title || 'Untitled';
  }

  function nodeStep(node: RoleNode): void {
    const lane = laneForNode(node, nodes);
    steps.push({
      id: `flow-step-${counter++}`,
      targetType: 'node',
      targetId: node.id,
      title: node.title,
      caption: [
        lane ? `Lane: ${lane.title}` : '',
        node.oneLiner,
        node.outcome ? `Value: ${node.outcome}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }

  function edgeStep(edge: ConnectionEdge, kind: 'main' | 'branch' | 'loop'): void {
    toldEdges.add(edge.id);
    const payload = edgePayloadText(edge);
    const what = payload !== 'Unnamed flow' ? `: ${payload}` : '';
    let stepTitle = `${title(edge.source)} → ${title(edge.target)}${what}`;
    let lead = '';
    if (kind === 'branch') {
      stepTitle = `Branch from ${title(edge.source)}${what}`;
      lead = `Alternative path to ${title(edge.target)}`;
    } else if (kind === 'loop') {
      stepTitle = `↩ Back to ${title(edge.target)}${what}`;
      lead = `Loops back from ${title(edge.source)}`;
    }
    steps.push({
      id: `flow-step-${counter++}`,
      targetType: 'edge',
      targetId: edge.id,
      title: stepTitle,
      caption: [
        lead,
        edge.whatFlows ? `Passes: ${edge.whatFlows}` : '',
        edge.outcome ? `Value: ${edge.outcome}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }

  /** Walks from `startId` along the main path; returns the branches it passed by. */
  function walk(startId: string): ConnectionEdge[] {
    const branches: ConnectionEdge[] = [];
    let current: string | null = startId;
    while (current) {
      const node = byId.get(current);
      if (!node || visited.has(current)) break;
      visited.add(current);
      nodeStep(node);
      const exits: ConnectionEdge[] = (outgoing.get(current) ?? []).filter(
        (edge) => !toldEdges.has(edge.id),
      );
      const forward = exits.filter((edge) => !visited.has(edge.target));
      for (const edge of exits.filter((candidate) => visited.has(candidate.target))) {
        edgeStep(edge, 'loop');
      }
      if (forward.length === 0) break;
      const ranked = [...forward].sort(
        (a, b) =>
          Number(a.style === 'dashed') - Number(b.style === 'dashed') ||
          reachableCount(b.target, outgoing, visited) -
            reachableCount(a.target, outgoing, visited) ||
          readingOrder(byId.get(a.target) as RoleNode, byId.get(b.target) as RoleNode),
      );
      const [main, ...others] = ranked;
      edgeStep(main, 'main');
      branches.push(...others);
      current = main.target;
    }
    return branches;
  }

  function tell(startId: string): void {
    const pending = walk(startId);
    while (pending.length > 0) {
      const branch = pending.shift() as ConnectionEdge;
      if (toldEdges.has(branch.id)) continue;
      if (visited.has(branch.target)) {
        // Another branch already reached this card: the connection is told as a merge.
        edgeStep(branch, 'loop');
        continue;
      }
      edgeStep(branch, 'branch');
      pending.unshift(...walk(branch.target));
    }
  }

  const start = options.startNodeId && byId.has(options.startNodeId) ? options.startNodeId : null;
  if (start) tell(start);
  for (const entry of cards.filter((node) => !incoming.has(node.id)).sort(readingOrder)) {
    if (!visited.has(entry.id)) tell(entry.id);
  }
  // Cycles without an entry, and cards left over: nothing in scope is skipped.
  for (const node of [...cards].sort(readingOrder)) {
    if (!visited.has(node.id)) tell(node.id);
  }

  const name = options.name ?? (start ? `Flow from ${title(start)}` : 'Flow preview');
  return { id: `flow:${start ?? cards[0]?.id ?? 'empty'}`, name, steps };
}
