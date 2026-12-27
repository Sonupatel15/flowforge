import { AnimatePresence, motion } from 'framer-motion';
import { BookmarkPlus, Box, ChevronLeft, ChevronRight, Square, X } from 'lucide-react';
import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { NativeSelect } from '@/components/ui/native-select';
import { useActivePresentation } from '@/hooks/useDerivedGraph';
import {
  savePreviewAsStory,
  startCyclePreview,
  startPresentation,
  stopPresentation,
} from '@/lib/actions';
import { PREVIEW_CYCLE_META, type PreviewCyclePreset } from '@/lib/flowAnalysis';
import { nodeIdsForStep } from '@/lib/highlight';
import { cn } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const CAMERA_SETTLE_DELAY_MS = 120;

function isFormField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName);
}

export function PresentationOverlay(): React.JSX.Element | null {
  const presentation = useActivePresentation();
  const isPresentationRequested = useUiStore((state) => state.presentation !== null);
  const viewMode = useUiStore((state) => state.viewMode);
  const edges = useGraphStore((state) => state.edges);
  const nodes = useGraphStore((state) => state.nodes);
  const stories = useGraphStore((state) => state.stories);

  const step = presentation?.step ?? null;
  const stepIndex = presentation?.stepIndex ?? 0;
  const stepCount = presentation?.steps.length ?? 0;

  function goTo(index: number): void {
    if (index < 0 || index >= stepCount) {
      return;
    }
    useUiStore.getState().setPresentationStep(index);
  }

  /* The presented story was deleted (or never existed): end the presentation instead of leaving a blank, chrome-less screen. */
  useEffect(() => {
    if (isPresentationRequested && !presentation) {
      stopPresentation();
    }
  }, [isPresentationRequested, presentation]);

  /* Keep the stored step in range when steps disappear (story edited or targets deleted). */
  useEffect(() => {
    const stored = useUiStore.getState().presentation;
    if (presentation && stored && stored.stepIndex !== presentation.stepIndex) {
      useUiStore.getState().setPresentationStep(presentation.stepIndex);
    }
  }, [presentation]);

  /* Move the camera to the active step (also after switching between 2D and 3D). */
  useEffect(() => {
    if (!step) {
      return;
    }
    const timer = window.setTimeout(() => {
      getViewCommands().focusNodes(nodeIdsForStep(step, edges));
    }, CAMERA_SETTLE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [step, edges, viewMode]);

  /* Keyboard navigation */
  useEffect(() => {
    if (!presentation) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        stopPresentation();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || isFormField(event.target)) {
        return;
      }
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
        case ' ':
          event.preventDefault();
          goTo(stepIndex + 1);
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
          event.preventDefault();
          goTo(stepIndex - 1);
          break;
        case 'Home':
          event.preventDefault();
          goTo(0);
          break;
        case 'End':
          event.preventDefault();
          goTo(stepCount - 1);
          break;
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  /* Leaving browser fullscreen (Esc is captured by the browser) ends the presentation. */
  useEffect(() => {
    function handleFullscreenChange(): void {
      if (!document.fullscreenElement && useUiStore.getState().presentation) {
        useUiStore.getState().stopPresentation();
      }
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  if (!presentation) {
    return null;
  }

  let subject = '';
  if (step?.targetType === 'node') {
    subject = nodes.find((node) => node.id === step.targetId)?.title ?? '';
  } else if (step) {
    const edge = edges.find((candidate) => candidate.id === step.targetId);
    const from = nodes.find((node) => node.id === edge?.source)?.title ?? '';
    const to = nodes.find((node) => node.id === edge?.target)?.title ?? '';
    subject = `${from} → ${to}${edge?.label ? ` · ${edge.label}` : ''}`;
  }

  const isLast = stepIndex >= stepCount - 1;

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 p-4">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border bg-card/95 px-3 py-1 shadow-sm backdrop-blur">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Preview:
          </span>
          <NativeSelect
            aria-label="Switch preview cycle or story"
            value={
              presentation.story.id.startsWith('cycle:')
                ? presentation.story.id.split(':').slice(0, 2).join(':')
                : `story:${presentation.story.id}`
            }
            onChange={(event) => {
              const value = event.target.value;
              if (value.startsWith('cycle:')) {
                startCyclePreview(value.replace('cycle:', '') as PreviewCyclePreset);
              } else if (value.startsWith('story:')) {
                startPresentation(value.replace('story:', ''));
              }
            }}
            className="h-7 border-0 bg-transparent pr-6 text-xs font-semibold shadow-none focus-visible:ring-0"
          >
            <optgroup label="Cycle Previews">
              {(['complete', 'feature', 'bug', 'revenue'] as const).map((preset) => (
                <option key={preset} value={`cycle:${preset}`}>
                  {PREVIEW_CYCLE_META[preset].label}
                </option>
              ))}
            </optgroup>
            {stories.length > 0 && (
              <optgroup label="Custom Stories">
                {stories.map((story) => (
                  <option
                    key={story.id}
                    value={`story:${story.id}`}
                    disabled={story.steps.length === 0}
                  >
                    {story.name}
                  </option>
                ))}
              </optgroup>
            )}
          </NativeSelect>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <div
            className="flex rounded-full border bg-card/90 p-0.5 shadow-sm backdrop-blur"
            role="radiogroup"
            aria-label="View"
          >
            {(['2d', '3d'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={viewMode === mode}
                onClick={() => useUiStore.getState().setViewMode(mode)}
                className={cn(
                  'flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold uppercase text-muted-foreground',
                  viewMode === mode && 'bg-primary text-primary-foreground',
                )}
              >
                {mode === '2d' ? <Square className="size-3" /> : <Box className="size-3" />}
                {mode}
              </button>
            ))}
          </div>
          {presentation.story.id.startsWith('cycle:') && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full bg-card/90"
              title="Save this generated flow as a story you can reorder and edit"
              onClick={() => void savePreviewAsStory()}
            >
              <BookmarkPlus /> Save as story
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="rounded-full bg-card/90"
            onClick={stopPresentation}
          >
            <X /> Exit <Kbd className="ml-1">Esc</Kbd>
          </Button>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center p-6">
        <AnimatePresence mode="wait">
          <motion.section
            key={step?.id ?? 'empty'}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="pointer-events-auto w-full max-w-3xl rounded-2xl border bg-card/95 p-6 shadow-2xl backdrop-blur"
            aria-live="polite"
            aria-label="Presentation caption"
          >
            {step ? (
              <>
                <div className="flex items-center justify-between gap-4">
                  <span className="shrink-0 text-xs font-semibold uppercase tracking-wider text-primary">
                    Step {stepIndex + 1} of {stepCount}
                  </span>
                  <span className="min-w-0 truncate text-xs text-muted-foreground" title={subject}>
                    {subject}
                  </span>
                </div>
                <h2 className="mt-2 break-words text-2xl font-semibold leading-tight md:text-3xl">
                  {step.title || subject}
                </h2>
                {step.caption && (
                  <p className="mt-2 max-h-[30vh] overflow-y-auto whitespace-pre-line break-words text-base text-muted-foreground md:text-lg">
                    {step.caption}
                  </p>
                )}
                <div className="mt-5 flex items-center justify-between gap-4">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {presentation.steps.map((candidate, index) => (
                      <button
                        key={candidate.id}
                        type="button"
                        tabIndex={-1}
                        aria-label={`Go to step ${index + 1}`}
                        aria-current={index === stepIndex ? 'step' : undefined}
                        title={candidate.title || `Step ${index + 1}`}
                        onClick={() => goTo(index)}
                        className={cn(
                          'h-1.5 rounded-full transition-all hover:bg-primary/60',
                          index === stepIndex ? 'w-6 bg-primary' : 'w-1.5 bg-muted-foreground/30',
                        )}
                      />
                    ))}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="outline"
                      onClick={() => goTo(stepIndex - 1)}
                      disabled={stepIndex === 0}
                    >
                      <ChevronLeft /> Previous
                    </Button>
                    {isLast ? (
                      <Button onClick={stopPresentation}>Finish</Button>
                    ) : (
                      <Button onClick={() => goTo(stepIndex + 1)}>
                        Next <ChevronRight />
                      </Button>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                This story has no steps that match the current board.
              </p>
            )}
          </motion.section>
        </AnimatePresence>
      </div>
    </>
  );
}
