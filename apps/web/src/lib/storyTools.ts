import type { Story, StoryStep } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useStoryToolsStore } from '@/store/storyToolsStore';
import { useUiStore } from '@/store/uiStore';

import { saveStories } from './actions';
import { downloadText } from './download';
import {
  buildStoryDeckHtml,
  defaultStepTitle,
  stepSubject,
  type StoryDeckFormat,
  type StorySlide,
} from './storySlides';
import { createId, slugify } from './utils';
import { getViewCommands } from './viewCommands';

/** Server limit on steps per story. */
const MAX_STORY_STEPS = 200;
/** Presentation waits 120 ms before moving the camera, which then animates for 700 ms. */
const STEP_SETTLE_MS = 1100;
const OVERVIEW_SETTLE_MS = 800;
const EXPORT_IMAGE_MAX_WIDTH = 1600;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/* ---------- Record a story from clicks ---------- */

/**
 * Starts recording: each card or connection the user then clicks becomes a step.
 * Pass an existing story id to append to it, or a name to create a new story on Done.
 */
export function startStoryRecording(target: { storyId: string } | { name: string }): void {
  const ui = useUiStore.getState();
  const graph = useGraphStore.getState();
  if ('storyId' in target) {
    const story = graph.stories.find((candidate) => candidate.id === target.storyId);
    if (!story) {
      toast.error('That story no longer exists.');
      return;
    }
    useStoryToolsStore.getState().startRecording({
      storyId: story.id,
      name: story.name,
      isNew: false,
      baseSteps: story.steps,
    });
  } else {
    const name = target.name.trim().slice(0, 200) || `Story ${graph.stories.length + 1}`;
    useStoryToolsStore
      .getState()
      .startRecording({ storyId: createId(), name, isNew: true, baseSteps: [] });
  }
  if (ui.presentation) {
    ui.stopPresentation();
  }
  ui.setStoryEditorOpen(false);
  graph.clearSelection();
}

/** Adds the clicked card or connection as the next recorded step. */
export function recordStoryStep(target: Pick<StoryStep, 'targetType' | 'targetId'>): void {
  const recording = useStoryToolsStore.getState().recording;
  if (!recording) {
    return;
  }
  if (recording.baseSteps.length + recording.recordedSteps.length >= MAX_STORY_STEPS) {
    toast.info(`A story can have at most ${MAX_STORY_STEPS} steps.`);
    return;
  }
  const { nodes, edges } = useGraphStore.getState();
  useStoryToolsStore.getState().appendRecordedStep({
    id: createId(),
    ...target,
    title: defaultStepTitle(target, nodes, edges).slice(0, 200),
    caption: '',
  });
}

export function cancelStoryRecording(): void {
  useStoryToolsStore.getState().stopRecording();
}

/** Saves the recorded steps (appended to the story, or as a new story); the toast offers Undo. */
export async function finishStoryRecording(): Promise<boolean> {
  const recording = useStoryToolsStore.getState().recording;
  if (!recording) {
    return false;
  }
  if (recording.recordedSteps.length === 0) {
    useStoryToolsStore.getState().stopRecording();
    toast.info('Recording stopped — no steps were added.');
    return false;
  }
  const previous = useGraphStore.getState().stories;
  const existing = previous.find((story) => story.id === recording.storyId);
  let next: Story[];
  if (existing) {
    next = previous.map((story) =>
      story.id === existing.id
        ? {
            ...story,
            steps: [...story.steps, ...recording.recordedSteps].slice(0, MAX_STORY_STEPS),
          }
        : story,
    );
  } else {
    const created: Story = {
      id: recording.storyId,
      name: recording.name,
      steps: [...recording.baseSteps, ...recording.recordedSteps].slice(0, MAX_STORY_STEPS),
    };
    next = [...previous, created];
  }
  const count = recording.recordedSteps.length;
  const saved = await saveStories(next, {
    successMessage: `Recorded ${count} step${count === 1 ? '' : 's'} into “${recording.name}”`,
    undo: () => void saveStories(previous, { successMessage: 'Recording undone' }),
  });
  if (saved) {
    useStoryToolsStore.getState().stopRecording();
  }
  return saved;
}

/* ---------- Export a story as PDF or slides ---------- */

/** Shrinks a captured PNG to a JPEG so a many-step deck stays a reasonable file size. */
async function compressImage(dataUrl: string): Promise<string> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const scale = Math.min(1, EXPORT_IMAGE_MAX_WIDTH / image.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    return dataUrl;
  }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

async function captureDiagram(): Promise<string | null> {
  const capture = getViewCommands().capturePngDataUrl;
  if (!capture) {
    return null;
  }
  const dataUrl = await capture();
  if (!dataUrl) {
    return null;
  }
  try {
    return await compressImage(dataUrl);
  } catch (error) {
    console.warn('Could not compress the story slide image; using the original.', error);
    return dataUrl;
  }
}

function isCancelled(): boolean {
  return useStoryToolsStore.getState().exportProgress?.cancelRequested ?? true;
}

/**
 * Exports a saved story with a title slide and one slide per step. Each step is captured by
 * presenting it (camera focus + highlight) and taking a picture of the canvas; the previous
 * presentation, selection and camera are restored afterwards.
 * `print` opens a print-ready page (Save as PDF); `slides` downloads a self-contained HTML slideshow.
 */
export async function exportStory(storyId: string, format: StoryDeckFormat): Promise<void> {
  const tools = useStoryToolsStore.getState();
  if (tools.exportProgress) {
    toast.info('A story export is already running.');
    return;
  }
  const graph = useGraphStore.getState();
  const story = graph.stories.find((candidate) => candidate.id === storyId);
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const edgeIds = new Set(graph.edges.map((edge) => edge.id));
  const steps = (story?.steps ?? []).filter((step) =>
    step.targetType === 'node' ? nodeIds.has(step.targetId) : edgeIds.has(step.targetId),
  );
  if (!story || steps.length === 0) {
    toast.info('This story has no steps that match the current board.');
    return;
  }

  // Open the print window now, while the click still counts as a user gesture (pop-up blockers).
  const printWindow = format === 'print' ? window.open('', '_blank') : null;
  printWindow?.document.write('<p style="font-family:sans-serif">Preparing story PDF…</p>');

  const ui = useUiStore.getState();
  const commands = getViewCommands();
  const previousPresentation = ui.presentation;
  const previousSelection = graph.selection;
  const previousViewport = commands.getViewport?.() ?? null;
  const slides: StorySlide[] = [];
  let overviewDataUrl: string | null = null;
  let missingImages = !commands.capturePngDataUrl;
  let failure: unknown = null;
  let cancelled = false;

  tools.setExportProgress({
    storyName: story.name,
    done: 0,
    total: steps.length + 1,
    cancelRequested: false,
  });
  try {
    graph.clearSelection();
    if (previousPresentation) {
      ui.stopPresentation();
    }
    commands.fitView();
    await delay(OVERVIEW_SETTLE_MS);
    overviewDataUrl = await captureDiagram();
    useStoryToolsStore.setState((state) => ({
      exportProgress: state.exportProgress && { ...state.exportProgress, done: 1 },
    }));

    useUiStore.getState().startPresentation(story.id);
    for (const [index, step] of steps.entries()) {
      if (isCancelled() || !useUiStore.getState().presentation) {
        break;
      }
      useUiStore.getState().setPresentationStep(index);
      await delay(STEP_SETTLE_MS);
      if (!useUiStore.getState().presentation) {
        break;
      }
      const imageDataUrl = await captureDiagram();
      missingImages ||= imageDataUrl === null;
      slides.push({
        title: step.title,
        subject: stepSubject(step, graph.nodes, graph.edges),
        caption: step.caption,
        notes: step.notes ?? '',
        imageDataUrl,
      });
      useStoryToolsStore.setState((state) => ({
        exportProgress: state.exportProgress && { ...state.exportProgress, done: index + 2 },
      }));
    }
  } catch (error) {
    failure = error;
  } finally {
    cancelled = isCancelled() || slides.length < steps.length;
    useUiStore.getState().stopPresentation();
    if (previousPresentation) {
      useUiStore
        .getState()
        .startPresentation(previousPresentation.storyId, previousPresentation.customStory);
      useUiStore.getState().setPresentationStep(previousPresentation.stepIndex);
    }
    useGraphStore.getState().setSelection(previousSelection);
    if (previousViewport && commands.setViewport) {
      commands.setViewport(previousViewport);
    } else if (!previousPresentation) {
      commands.fitView();
    }
    useStoryToolsStore.getState().setExportProgress(null);
  }

  if (failure !== null) {
    printWindow?.close();
    toast.error('Story export failed', { description: errorMessage(failure) });
    return;
  }
  if (cancelled) {
    printWindow?.close();
    toast.info('Story export cancelled.');
    return;
  }

  const html = buildStoryDeckHtml(
    { storyName: story.name, boardName: graph.boardName, overviewDataUrl, slides },
    format,
  );
  const baseName = `${slugify(graph.boardName)}-${slugify(story.name)}`;
  if (missingImages) {
    toast.warning('Some diagram images could not be captured; those slides show text only.');
  }
  if (format === 'slides') {
    downloadText(html, `${baseName}-slides.html`, 'text/html;charset=utf-8');
    toast.success(`Exported “${story.name}” as slides (${slides.length + 1} slides)`);
    return;
  }
  if (!printWindow || printWindow.closed) {
    downloadText(html, `${baseName}-print.html`, 'text/html;charset=utf-8');
    toast.info(
      'Pop-up blocked — downloaded printable HTML instead (open and press Ctrl+P → Save as PDF).',
    );
    return;
  }
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}
