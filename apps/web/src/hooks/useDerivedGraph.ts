import type { Story, StoryStep } from '@flowforge/shared';
import { useMemo } from 'react';

import { computeHighlight, filterGraph, type Highlight, type VisibleGraph } from '@/lib/highlight';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

export interface ActivePresentation {
  story: Story;
  steps: StoryStep[];
  stepIndex: number;
  step: StoryStep | null;
}

/** Nodes/edges after the legend filters are applied. */
export function useVisibleGraph(): VisibleGraph {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const hiddenCategories = useUiStore((state) => state.hiddenCategories);
  const hiddenEdgeTypes = useUiStore((state) => state.hiddenEdgeTypes);
  return useMemo(
    () => filterGraph(nodes, edges, hiddenCategories, hiddenEdgeTypes),
    [nodes, edges, hiddenCategories, hiddenEdgeTypes],
  );
}

/** The running presentation with steps whose targets still exist. */
export function useActivePresentation(): ActivePresentation | null {
  const presentation = useUiStore((state) => state.presentation);
  const stories = useGraphStore((state) => state.stories);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);

  return useMemo(() => {
    if (!presentation) {
      return null;
    }
    const story =
      presentation.customStory ??
      stories.find((candidate) => candidate.id === presentation.storyId);
    if (!story) {
      return null;
    }
    const nodeIds = new Set(nodes.map((node) => node.id));
    const edgeIds = new Set(edges.map((edge) => edge.id));
    const steps = story.steps.filter((step) =>
      step.targetType === 'node' ? nodeIds.has(step.targetId) : edgeIds.has(step.targetId),
    );
    const stepIndex = Math.min(presentation.stepIndex, Math.max(steps.length - 1, 0));
    return { story, steps, stepIndex, step: steps[stepIndex] ?? null };
  }, [presentation, stories, nodes, edges]);
}

export function useHighlight(): Highlight {
  const { edges } = useVisibleGraph();
  const focus = useUiStore((state) => state.focus);
  const presentation = useActivePresentation();
  const activeStep = presentation?.step ?? null;
  return useMemo(() => computeHighlight(edges, focus, activeStep), [edges, focus, activeStep]);
}
