import type { ConnectionEdge, StoryStep } from '@flowforge/shared';

/**
 * A story drawn on the canvas: its steps numbered in order, split into segments so branches can
 * be coloured differently. A new segment starts wherever a step does not follow on from the one
 * before (e.g. a branch told after the main path ended).
 */

/** Main path first, then one colour per branch (cycled). Readable on light and dark canvases. */
export const STORY_PATH_COLORS = ['#2563eb', '#d97706', '#059669', '#db2777', '#7c3aed', '#0891b2'];

type EdgeEnds = Pick<ConnectionEdge, 'id' | 'source' | 'target' | 'direction'>;

function touches(edge: EdgeEnds, nodeId: string, end: 'source' | 'target'): boolean {
  if (edge[end] === nodeId) return true;
  // A two-way connection can be walked either way.
  return edge.direction === 'two-way' && edge[end === 'source' ? 'target' : 'source'] === nodeId;
}

function followsOn(
  previous: StoryStep,
  current: StoryStep,
  edgeById: Map<string, EdgeEnds>,
  edges: EdgeEnds[],
): boolean {
  const prevEdge = previous.targetType === 'edge' ? edgeById.get(previous.targetId) : undefined;
  const curEdge = current.targetType === 'edge' ? edgeById.get(current.targetId) : undefined;
  if (previous.targetType === 'node' && current.targetType === 'edge') {
    return Boolean(curEdge && touches(curEdge, previous.targetId, 'source'));
  }
  if (previous.targetType === 'edge' && current.targetType === 'node') {
    return Boolean(prevEdge && touches(prevEdge, current.targetId, 'target'));
  }
  if (previous.targetType === 'node' && current.targetType === 'node') {
    return edges.some(
      (edge) =>
        (edge.source === previous.targetId && edge.target === current.targetId) ||
        (edge.target === previous.targetId && edge.source === current.targetId),
    );
  }
  return Boolean(prevEdge && curEdge && prevEdge.target === curEdge.source);
}

/** Segment number of each step (0 = the main path, then 1, 2, … for each branch). */
export function storyPathSegments(steps: StoryStep[], edges: EdgeEnds[]): number[] {
  const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  const segments: number[] = [];
  let segment = 0;
  steps.forEach((step, index) => {
    if (index > 0 && !followsOn(steps[index - 1], step, edgeById, edges)) {
      segment += 1;
    }
    segments.push(segment);
  });
  return segments;
}

export function storyPathColor(segment: number): string {
  return STORY_PATH_COLORS[segment % STORY_PATH_COLORS.length];
}
