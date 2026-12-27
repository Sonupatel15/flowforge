import type { ConnectionEdge, EdgeType, NodeCategory, RoleNode, StoryStep } from '@flowforge/shared';

export type FocusMode = 'neighbors' | 'upstream';

export interface FocusState {
  mode: FocusMode;
  nodeId: string;
}

/** `null` sets mean "everything is highlighted" (nothing dimmed). */
export interface Highlight {
  nodeIds: Set<string> | null;
  edgeIds: Set<string> | null;
}

export const NO_HIGHLIGHT: Highlight = { nodeIds: null, edgeIds: null };

export interface VisibleGraph {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
}

/** Applies the legend filters: hidden categories remove nodes (and their edges), hidden types remove edges. */
export function filterGraph(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  hiddenCategories: NodeCategory[],
  hiddenEdgeTypes: EdgeType[],
  hiddenCustomTypes: string[] = [],
): VisibleGraph {
  if (hiddenCategories.length === 0 && hiddenEdgeTypes.length === 0 && hiddenCustomTypes.length === 0) {
    return { nodes, edges };
  }
  const hiddenCustom = new Set(hiddenCustomTypes);
  const visibleNodes = nodes.filter(
    (node) =>
      !hiddenCategories.includes(node.category) &&
      !(node.customType && hiddenCustom.has(`n:${node.customType}`)),
  );
  const visibleNodeIds = new Set(visibleNodes.map((node) => node.id));
  const visibleEdges = edges.filter(
    (edge) =>
      !hiddenEdgeTypes.includes(edge.type) &&
      !(edge.customType && hiddenCustom.has(`e:${edge.customType}`)) &&
      visibleNodeIds.has(edge.source) &&
      visibleNodeIds.has(edge.target),
  );
  return { nodes: visibleNodes, edges: visibleEdges };
}

function neighborhood(nodeId: string, edges: ConnectionEdge[]): Highlight {
  const nodeIds = new Set<string>([nodeId]);
  const edgeIds = new Set<string>();
  for (const edge of edges) {
    if (edge.source === nodeId || edge.target === nodeId) {
      edgeIds.add(edge.id);
      nodeIds.add(edge.source);
      nodeIds.add(edge.target);
    }
  }
  return { nodeIds, edgeIds };
}

/** Everything that eventually flows into `nodeId` (two-way edges count in both directions). */
function upstream(nodeId: string, edges: ConnectionEdge[]): Highlight {
  const nodeIds = new Set<string>([nodeId]);
  const edgeIds = new Set<string>();
  const queue: string[] = [nodeId];

  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const edge of edges) {
      let sourceOfCurrent: string | null = null;
      if (edge.target === current) {
        sourceOfCurrent = edge.source;
      } else if (edge.direction === 'two-way' && edge.source === current) {
        sourceOfCurrent = edge.target;
      }
      if (sourceOfCurrent === null) {
        continue;
      }
      edgeIds.add(edge.id);
      if (!nodeIds.has(sourceOfCurrent)) {
        nodeIds.add(sourceOfCurrent);
        queue.push(sourceOfCurrent);
      }
    }
  }
  return { nodeIds, edgeIds };
}

export function highlightForStep(step: StoryStep, edges: ConnectionEdge[]): Highlight {
  if (step.targetType === 'node') {
    return { nodeIds: new Set([step.targetId]), edgeIds: new Set() };
  }
  const edge = edges.find((candidate) => candidate.id === step.targetId);
  if (!edge) {
    return { nodeIds: new Set(), edgeIds: new Set() };
  }
  return { nodeIds: new Set([edge.source, edge.target]), edgeIds: new Set([edge.id]) };
}

export function computeHighlight(
  edges: ConnectionEdge[],
  focus: FocusState | null,
  activeStep: StoryStep | null,
): Highlight {
  if (activeStep) {
    return highlightForStep(activeStep, edges);
  }
  if (!focus) {
    return NO_HIGHLIGHT;
  }
  if (focus.mode === 'upstream') {
    return upstream(focus.nodeId, edges);
  }
  return neighborhood(focus.nodeId, edges);
}

export function isNodeDimmed(highlight: Highlight, nodeId: string): boolean {
  return highlight.nodeIds !== null && !highlight.nodeIds.has(nodeId);
}

export function isEdgeDimmed(highlight: Highlight, edgeId: string): boolean {
  return highlight.edgeIds !== null && !highlight.edgeIds.has(edgeId);
}

/** Node ids a step is about – used to move the camera. */
export function nodeIdsForStep(step: StoryStep, edges: ConnectionEdge[]): string[] {
  if (step.targetType === 'node') {
    return [step.targetId];
  }
  const edge = edges.find((candidate) => candidate.id === step.targetId);
  return edge ? [edge.source, edge.target] : [];
}
