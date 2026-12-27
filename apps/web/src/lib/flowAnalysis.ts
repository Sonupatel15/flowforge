import type { ConnectionEdge, EdgeType, RoleNode, Story, StoryStep } from '@flowforge/shared';

import { isLane, laneForNode } from './swimlanes';

export type PreviewCyclePreset = 'complete' | 'bug' | 'feature' | 'revenue';

export const PREVIEW_CYCLE_META: Record<
  PreviewCyclePreset,
  { label: string; edgeTypes: EdgeType[] | null; description: string }
> = {
  complete: {
    label: 'Complete Preview (All roles & flows)',
    edgeTypes: null,
    description: 'Walk through every role and connection in topological order.',
  },
  bug: {
    label: 'Bug & Escalation Cycle',
    edgeTypes: ['bug', 'escalation'],
    description: 'Focus on bug reports, escalations, and the roles involved in resolving them.',
  },
  feature: {
    label: 'New Feature Development Cycle',
    edgeTypes: ['planned-work', 'feedback'],
    description: 'Follow how ideas, feedback, and planned work flow into shipped features.',
  },
  revenue: {
    label: 'Revenue & Customer Cycle',
    edgeTypes: ['revenue', 'feedback'],
    description: 'Trace customer value, feedback loops, and revenue flows.',
  },
};

/**
 * Generates an ordered Story for a chosen preview cycle and optional starting role,
 * walking breadth-first from the starting role(s) so roles and hand-offs appear in
 * natural flow order without modifying canvas coordinates.
 */
export function buildCyclePreviewStory(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  preset: PreviewCyclePreset,
  startNodeId?: string,
): Story {
  const meta = PREVIEW_CYCLE_META[preset];
  const filteredEdges = meta.edgeTypes
    ? edges.filter((edge) => meta.edgeTypes?.includes(edge.type))
    : edges;

  // Swimlanes are backgrounds, not steps; they label their members' captions instead.
  const allNodes = nodes;
  nodes = nodes.filter((node) => !isLane(node));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const involvedNodeIds = new Set<string>();
  if (meta.edgeTypes) {
    for (const edge of filteredEdges) {
      if (byId.has(edge.source)) {
        involvedNodeIds.add(edge.source);
      }
      if (byId.has(edge.target)) {
        involvedNodeIds.add(edge.target);
      }
    }
    if (startNodeId && byId.has(startNodeId)) {
      involvedNodeIds.add(startNodeId);
    }
  } else {
    for (const node of nodes) {
      involvedNodeIds.add(node.id);
    }
  }

  const activeNodes = nodes.filter((node) => involvedNodeIds.has(node.id));
  const outgoing = new Map<string, ConnectionEdge[]>();
  const incomingCount = new Map<string, number>();
  for (const node of activeNodes) {
    outgoing.set(node.id, []);
    incomingCount.set(node.id, 0);
  }
  for (const edge of filteredEdges) {
    if (involvedNodeIds.has(edge.source) && involvedNodeIds.has(edge.target)) {
      outgoing.get(edge.source)?.push(edge);
      incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  const visitedNodes = new Set<string>();
  const visitedEdges = new Set<string>();

  if (startNodeId && involvedNodeIds.has(startNodeId)) {
    queue.push(startNodeId);
    visitedNodes.add(startNodeId);
  } else {
    const roots = activeNodes.filter((node) => (incomingCount.get(node.id) ?? 0) === 0);
    for (const root of roots) {
      queue.push(root.id);
      visitedNodes.add(root.id);
    }
  }

  const steps: StoryStep[] = [];
  let stepCounter = 1;

  function addNodeStep(node: RoleNode): void {
    const lane = laneForNode(node, allNodes);
    const captionParts = [
      lane ? `Lane: ${lane.title}` : '',
      node.oneLiner,
      node.outcome ? `Value: ${node.outcome}` : '',
    ].filter(Boolean);
    steps.push({
      id: `preview-step-${stepCounter++}`,
      targetType: 'node',
      targetId: node.id,
      title: node.title,
      caption: captionParts.join(' · '),
    });
  }

  function addEdgeStep(edge: ConnectionEdge): void {
    const from = byId.get(edge.source)?.title ?? 'Source';
    const to = byId.get(edge.target)?.title ?? 'Target';
    const payload = edgePayloadText(edge);
    const captionParts = [
      edge.whatFlows ? `Passes: ${edge.whatFlows}` : '',
      edge.outcome ? `Enhances value: ${edge.outcome}` : '',
    ].filter(Boolean);
    steps.push({
      id: `preview-step-${stepCounter++}`,
      targetType: 'edge',
      targetId: edge.id,
      title: `${from} → ${to}${payload !== 'Unnamed flow' ? `: ${payload}` : ''}`,
      caption: captionParts.join(' · '),
    });
  }

  function drainQueue(): void {
    while (queue.length > 0) {
      const currentId = queue.shift() as string;
      const node = byId.get(currentId);
      if (node) {
        addNodeStep(node);
      }
      for (const edge of outgoing.get(currentId) ?? []) {
        if (!visitedEdges.has(edge.id)) {
          visitedEdges.add(edge.id);
          addEdgeStep(edge);
        }
        if (!visitedNodes.has(edge.target)) {
          visitedNodes.add(edge.target);
          queue.push(edge.target);
        }
      }
    }
  }

  drainQueue();

  // Include any disconnected or cyclic components so nothing in the selected cycle is skipped.
  for (const node of activeNodes) {
    if (!visitedNodes.has(node.id)) {
      visitedNodes.add(node.id);
      queue.push(node.id);
      drainQueue();
    }
  }

  return {
    id: `cycle:${preset}${startNodeId ? `:${startNodeId}` : ''}`,
    name: startNodeId
      ? `${meta.label} (from ${byId.get(startNodeId)?.title ?? 'Role'})`
      : meta.label,
    steps,
  };
}

export interface RoleFlowEntry {
  edge: ConnectionEdge;
  otherRole: RoleNode;
  payload: string;
}

export interface RoleIORow {
  role: RoleNode;
  receivedFrom: RoleFlowEntry[];
  sentTo: RoleFlowEntry[];
}

export interface FlowHop {
  from: RoleNode;
  edge: ConnectionEdge;
  to: RoleNode;
  payload: string;
}

export interface FlowChain {
  hops: FlowHop[];
}

export function edgePayloadText(edge: ConnectionEdge): string {
  return edge.whatFlows.trim() || edge.label.trim() || 'Unnamed flow';
}

export function buildRoleIOMatrix(nodes: RoleNode[], edges: ConnectionEdge[]): RoleIORow[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes.map((role) => {
    const receivedFrom: RoleFlowEntry[] = [];
    const sentTo: RoleFlowEntry[] = [];

    for (const edge of edges) {
      if (edge.target === role.id) {
        const source = byId.get(edge.source);
        if (source) {
          receivedFrom.push({ edge, otherRole: source, payload: edgePayloadText(edge) });
        }
      }
      if (edge.source === role.id) {
        const target = byId.get(edge.target);
        if (target) {
          sentTo.push({ edge, otherRole: target, payload: edgePayloadText(edge) });
        }
      }
    }

    return { role, receivedFrom, sentTo };
  });
}

/**
 * Traces simple directed paths (no repeated nodes) of length >= 1 starting from
 * either a chosen role or all root/source roles so analysts can inspect multi-hop
 * hand-offs like Customer -> Technical Team -> Product Management.
 */
export function buildFlowChains(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  options: { startNodeId?: string; maxDepth?: number; limit?: number } = {},
): FlowChain[] {
  const { startNodeId, maxDepth = 5, limit = 40 } = options;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, ConnectionEdge[]>();
  const incomingCount = new Map<string, number>();

  for (const node of nodes) {
    outgoing.set(node.id, []);
    incomingCount.set(node.id, 0);
  }
  for (const edge of edges) {
    if (byId.has(edge.source) && byId.has(edge.target)) {
      outgoing.get(edge.source)?.push(edge);
      incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
    }
  }

  let starts: RoleNode[];
  if (startNodeId) {
    const chosen = byId.get(startNodeId);
    starts = chosen ? [chosen] : [];
  } else {
    const roots = nodes.filter(
      (node) => (incomingCount.get(node.id) ?? 0) === 0 && (outgoing.get(node.id)?.length ?? 0) > 0,
    );
    starts =
      roots.length > 0
        ? roots
        : nodes.filter((node) => (outgoing.get(node.id)?.length ?? 0) > 0);
  }

  const chains: FlowChain[] = [];

  function dfs(currentId: string, visited: Set<string>, hops: FlowHop[]): void {
    if (chains.length >= limit) {
      return;
    }
    const nextEdges = (outgoing.get(currentId) ?? []).filter((edge) => !visited.has(edge.target));
    if (nextEdges.length === 0 || hops.length >= maxDepth) {
      if (hops.length > 0) {
        chains.push({ hops: [...hops] });
      }
      return;
    }
    for (const edge of nextEdges) {
      const from = byId.get(edge.source);
      const to = byId.get(edge.target);
      if (!from || !to) {
        continue;
      }
      visited.add(to.id);
      hops.push({ from, edge, to, payload: edgePayloadText(edge) });
      dfs(to.id, visited, hops);
      hops.pop();
      visited.delete(to.id);
    }
  }

  for (const start of starts) {
    if (chains.length >= limit) {
      break;
    }
    dfs(start.id, new Set([start.id]), []);
  }

  return chains;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function formatAnalysisMarkdown(
  boardName: string,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): string {
  const rows = buildRoleIOMatrix(nodes, edges);
  const chains = buildFlowChains(nodes, edges);
  const lines: string[] = [
    `# ${boardName} — Role Input / Output Flow Analysis`,
    '',
    '## Role I/O Matrix',
    '',
    '| Role | KPIs / Metrics | Inputs (Defined + Received) | Outputs (Defined + Sent) | Value Brought (Outcome) |',
    '| --- | --- | --- | --- | --- |',
  ];

  for (const row of rows) {
    const inputParts = [
      ...row.role.inputs,
      ...row.receivedFrom.map(
        (entry) =>
          `From ${entry.otherRole.title}: ${entry.payload}${entry.edge.outcome ? ` (enhances: ${entry.edge.outcome})` : ''}`,
      ),
    ];
    const outputParts = [
      ...row.role.outputs,
      ...row.sentTo.map(
        (entry) =>
          `To ${entry.otherRole.title}: ${entry.payload}${entry.edge.outcome ? ` (enhances: ${entry.edge.outcome})` : ''}`,
      ),
    ];
    const metricsText = (row.role.metrics ?? []).join('; ') || '—';
    lines.push(
      `| ${escapeCell(row.role.title)} | ${escapeCell(metricsText)} | ${escapeCell(inputParts.join('; ') || '—')} | ${escapeCell(outputParts.join('; ') || '—')} | ${escapeCell(row.role.outcome || '—')} |`,
    );
  }

  if (chains.length > 0) {
    lines.push('', '## End-to-End Flow Chains', '');
    for (const chain of chains) {
      const segments = chain.hops.map(
        (hop, index) =>
          `${index === 0 ? `**${hop.from.title}**` : ''} --[${hop.payload}${hop.edge.outcome ? ` · ✦ ${hop.edge.outcome}` : ''}]--> **${hop.to.title}**`,
      );
      lines.push(`- ${segments.join('')}`);
    }
  }

  return lines.join('\n');
}
