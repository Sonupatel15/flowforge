/** Presenting stories, frames as slides and cycle previews. */
import type { Story } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';
import { useWalkthroughStore } from '@/store/walkthroughStore';

import { downloadDataUrl, downloadText } from '../download';
import { frameCaption, framesInReadingOrder } from '../export/deckCapture';
import { buildCyclePreviewStory, type PreviewCyclePreset } from '../flowAnalysis';
import { buildFlowStory } from '../flowStories';
import { createId, slugify } from '../utils';
import { fileExtensionForMimeType, serializeTimeline } from '../walkthrough/timeline';
import type { WalkthroughRecord } from '../walkthrough/walkthroughStorage';
import { saveStories } from './boards';

/* ---------- Frames as slides ---------- */

/** Presents every frame on the sheet in reading order (top-to-bottom, then left-to-right). */
export function startFramePresentation(): void {
  const { nodes } = useGraphStore.getState();
  const frames = framesInReadingOrder(nodes);
  if (frames.length === 0) {
    toast.info('Add frames to present them as slides.');
    return;
  }
  const story: Story = {
    id: `frames-${createId()}`,
    name: 'Frames as slides',
    steps: frames.map((frame) => ({
      id: createId(),
      targetType: 'node' as const,
      targetId: frame.id,
      title: frame.title,
      caption: frameCaption(frame),
    })),
  };
  useGraphStore.getState().clearSelection();
  useUiStore.getState().startPresentation(story.id, story);
  document.documentElement.requestFullscreen?.().catch(() => {
    // Fullscreen can be refused; presenting still works.
  });
}

/** Imports an AI agent's reply (or any pasted text) that contains a FlowForge JSON document. */

/* ---------- Presentation ---------- */

export function startPresentation(storyId?: string): void {
  const { stories } = useGraphStore.getState();
  const story = storyId ? stories.find((candidate) => candidate.id === storyId) : stories[0];
  if (!story || story.steps.length === 0) {
    useUiStore.getState().setStoryEditorOpen(true);
    toast.info('Add a story with at least one step to start presenting.');
    return;
  }
  useGraphStore.getState().clearSelection();
  useUiStore.getState().startPresentation(story.id);
  document.documentElement.requestFullscreen?.().catch(() => {
    // Fullscreen can be refused (e.g. inside an iframe); presenting still works.
  });
}

export function startCyclePreview(preset: PreviewCyclePreset, startNodeId?: string): void {
  const { nodes, edges } = useGraphStore.getState();
  const story = buildCyclePreviewStory(nodes, edges, preset, startNodeId);
  if (story.steps.length === 0) {
    toast.info('No matching roles or connections found for this cycle yet.');
    return;
  }
  useGraphStore.getState().clearSelection();
  useUiStore.getState().startPresentation(story.id, story);
  document.documentElement.requestFullscreen?.().catch(() => {
    // Fullscreen can be refused; presenting still works.
  });
}

/**
 * Previews one flow: the given cards (e.g. a flow found by `detectFlows`, or the selection),
 * main path first and then each branch.
 */
export function startFlowPreview(nodeIds: string[], name: string): void {
  const { nodes, edges } = useGraphStore.getState();
  const story = buildFlowStory(nodes, edges, { nodeIds, name });
  if (story.steps.length === 0) {
    toast.info('Nothing to preview here yet — add cards and connect them.');
    return;
  }
  useGraphStore.getState().clearSelection();
  useUiStore.getState().startPresentation(story.id, story);
  document.documentElement.requestFullscreen?.().catch(() => {
    // Fullscreen can be refused; presenting still works.
  });
}

/** Previews only the selected cards and the connections between them. */
export function startSelectionPreview(): void {
  const { nodeIds } = useGraphStore.getState().selection;
  if (nodeIds.length === 0) {
    toast.info('Select the cards of the flow you want to preview first.');
    return;
  }
  startFlowPreview(nodeIds, 'Selected flow');
}

export function stopPresentation(): void {
  useUiStore.getState().stopPresentation();
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => undefined);
  }
}

/** Saves the generated cycle preview being presented as a new, editable story and opens the editor. */
export async function savePreviewAsStory(): Promise<boolean> {
  const customStory = useUiStore.getState().presentation?.customStory;
  if (!customStory) {
    return false;
  }
  const { stories } = useGraphStore.getState();
  const story: Story = {
    id: createId(),
    name: customStory.name.slice(0, 200),
    steps: customStory.steps.map((step) => ({ ...step, id: createId() })),
  };
  const saved = await saveStories([...stories, story]);
  if (saved) {
    stopPresentation();
    useUiStore.getState().setStoryEditorOpen(true);
  }
  return saved;
}

/* ---------- Recorded walkthroughs ---------- */

/**
 * Opens the walkthrough recorder. With a story, the story is presented and its step changes are
 * recorded; without one, the camera viewport is recorded (free-form).
 */
export function startWalkthroughRecording(storyId: string | null = null): void {
  const walkthrough = useWalkthroughStore.getState();
  if (walkthrough.recorder) {
    toast.info('A walkthrough recorder is already open.');
    return;
  }
  if (storyId !== null && useUiStore.getState().presentation?.storyId !== storyId) {
    startPresentation(storyId);
    if (!useUiStore.getState().presentation) {
      // The story is missing or empty; startPresentation already told the user.
      return;
    }
  }
  walkthrough.openRecorder({ storyId });
}

export function openWalkthroughLibrary(): void {
  if (useWalkthroughStore.getState().isRecording) {
    toast.info('Stop the current recording first.');
    return;
  }
  useWalkthroughStore.getState().setLibraryOpen(true);
}

export function playWalkthrough(id: string): void {
  if (useWalkthroughStore.getState().isRecording) {
    toast.info('Stop the current recording first.');
    return;
  }
  useWalkthroughStore.getState().closeRecorder();
  useWalkthroughStore.getState().openPlayer(id);
}

/** Downloads a recording's media file plus its timeline `.json` (for keeping or sharing outside the browser). */
export function downloadWalkthrough(record: Omit<WalkthroughRecord, 'id' | 'boardId'>): void {
  const baseName = slugify(record.name) || 'walkthrough';
  const extension = fileExtensionForMimeType(record.mimeType, record.hasVideo);
  const url = URL.createObjectURL(record.blob);
  downloadDataUrl(url, `${baseName}.${extension}`);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  const timeline = serializeTimeline(
    {
      name: record.name,
      storyId: record.storyId,
      createdAt: record.createdAt,
      durationMs: record.durationMs,
      mimeType: record.mimeType,
      hasVideo: record.hasVideo,
    },
    record.timeline,
  );
  downloadText(timeline, `${baseName}.timeline.json`, 'application/json');
}
