import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  BookmarkPlus,
  Box,
  ChevronLeft,
  ChevronRight,
  Circle,
  NotebookText,
  Pause,
  Play,
  Radio,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { NativeSelect } from '@/components/ui/native-select';
import { useActivePresentation } from '@/hooks/useDerivedGraph';
import {
  savePreviewAsStory,
  startCyclePreview,
  startPresentation,
  startWalkthroughRecording,
  stopPresentation,
} from '@/lib/actions';
import { PREVIEW_CYCLE_META, type PreviewCyclePreset } from '@/lib/flowAnalysis';
import { nodeIdsForStep } from '@/lib/highlight';
import { stepDurationMs } from '@/lib/storySlides';
import { cn } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { usePresenceStore } from '@/store/presenceStore';
import { useUiStore } from '@/store/uiStore';
import { useWalkthroughStore } from '@/store/walkthroughStore';

const CAMERA_SETTLE_DELAY_MS = 120;
const AUTOPLAY_TICK_MS = 200;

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
  const leading = usePresenceStore((state) => state.leading);
  const canLead = usePresenceStore((state) => state.reach !== 'none');
  /* A recorded walkthrough is playing: it drives the steps, so manual navigation is hidden. */
  const isPlayback = useWalkthroughStore((state) => state.playerId !== null);
  const isRecorderOpen = useWalkthroughStore((state) => state.recorder !== null);

  const prefersReducedMotion = useReducedMotion();
  const [isPlaying, setIsPlaying] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  /* Auto-play time spent on a step; keyed by step id so moving to another step starts at zero. */
  const [elapsed, setElapsed] = useState<{ stepId: string; ms: number }>({ stepId: '', ms: 0 });

  const step = presentation?.step ?? null;
  const stepIndex = presentation?.stepIndex ?? 0;
  const stepCount = presentation?.steps.length ?? 0;
  const stepId = step?.id ?? '';
  const durationMs = step ? stepDurationMs(step) : 0;
  const elapsedMs = elapsed.stepId === stepId ? elapsed.ms : 0;

  function togglePlaying(): void {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    // Playing from the last step restarts the story.
    if (stepIndex >= stepCount - 1 && stepCount > 1) {
      goTo(0);
    }
    setIsPlaying(true);
  }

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

  /* Auto-play stops when the presentation ends. */
  useEffect(() => {
    if (!isPresentationRequested) {
      setIsPlaying(false);
    }
  }, [isPresentationRequested]);

  /* Auto-play clock: ticks while playing; pausing keeps the time already spent on the step. */
  useEffect(() => {
    if (!isPlaying || !stepId) {
      return;
    }
    const timer = window.setInterval(() => {
      setElapsed((current) => ({
        stepId,
        ms: (current.stepId === stepId ? current.ms : 0) + AUTOPLAY_TICK_MS,
      }));
    }, AUTOPLAY_TICK_MS);
    return () => window.clearInterval(timer);
  }, [isPlaying, stepId]);

  /* Auto-play advances after the step's duration and stops on the last step. */
  useEffect(() => {
    if (!isPlaying || !stepId || elapsedMs < durationMs) {
      return;
    }
    if (stepIndex >= stepCount - 1) {
      setIsPlaying(false);
      return;
    }
    useUiStore.getState().setPresentationStep(stepIndex + 1);
  }, [isPlaying, stepId, elapsedMs, durationMs, stepIndex, stepCount]);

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
      if (isPlayback) {
        return;
      }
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
        case 'p':
        case 'P':
          event.preventDefault();
          togglePlaying();
          break;
        case 'n':
        case 'N':
          event.preventDefault();
          setShowNotes((current) => !current);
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
  const autoPlayPercent = durationMs > 0 ? Math.min(100, (elapsedMs / durationMs) * 100) : 0;
  const secondsLeft = Math.max(0, Math.ceil((durationMs - elapsedMs) / 1000));
  const nextStep = presentation.steps[stepIndex + 1] ?? null;

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 p-4">
        {/* Switching story mid-recording or during playback would break the walkthrough timeline. */}
        <div
          className={cn(
            'pointer-events-auto flex items-center gap-2 rounded-full border bg-card/95 px-3 py-1 shadow-sm backdrop-blur',
            (isPlayback || isRecorderOpen) && 'invisible',
          )}
        >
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
          {!isPlayback && !isRecorderOpen && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full bg-card/90"
              title="Record your voice (and camera) while you step through this story"
              onClick={() => startWalkthroughRecording(presentation.story.id)}
            >
              <Circle className="fill-red-500 text-red-500" /> Record walkthrough
            </Button>
          )}
          {!isPlayback && presentation.story.id.startsWith('cycle:') && (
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
          {canLead && !isPlayback && (
            <Button
              variant={leading ? 'default' : 'outline'}
              size="sm"
              className={cn('rounded-full', !leading && 'bg-card/90')}
              aria-pressed={leading}
              title={
                leading
                  ? 'Others on this sheet are following your view and steps'
                  : 'Make everyone on this sheet follow your view and steps'
              }
              onClick={() => usePresenceStore.getState().setLeading(!leading)}
            >
              <Radio /> {leading ? 'Stop follow mode' : 'Start follow mode'}
            </Button>
          )}
          {!isPlayback && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full bg-card/90"
              onClick={stopPresentation}
            >
              <X /> Exit <Kbd className="ml-1">Esc</Kbd>
            </Button>
          )}
        </div>
      </div>

      {showNotes && (
        <aside
          className="pointer-events-auto absolute right-4 top-16 z-20 flex max-h-[45vh] w-80 max-w-[calc(100%-2rem)] flex-col gap-2 rounded-xl border bg-card/95 p-4 shadow-xl backdrop-blur"
          aria-label="Speaker notes"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Speaker notes · step {stepIndex + 1}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Hide speaker notes"
              onClick={() => setShowNotes(false)}
            >
              <X />
            </Button>
          </div>
          <p className="min-h-0 overflow-y-auto whitespace-pre-line break-words text-sm">
            {step?.notes || (
              <span className="text-muted-foreground">No speaker notes for this step.</span>
            )}
          </p>
          {nextStep && (
            <p className="truncate border-t pt-2 text-xs text-muted-foreground">
              Next: {nextStep.title || `Step ${stepIndex + 2}`}
            </p>
          )}
        </aside>
      )}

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
                {isPlaying && (
                  <div className="mt-4 flex items-center gap-2" aria-hidden>
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          'h-full bg-primary',
                          !prefersReducedMotion && 'transition-[width] duration-200 ease-linear',
                        )}
                        style={{ width: `${autoPlayPercent}%` }}
                      />
                    </div>
                    <span className="w-8 text-right text-xs tabular-nums text-muted-foreground">
                      {secondsLeft}s
                    </span>
                  </div>
                )}
                <div
                  className={cn(
                    'mt-5 flex items-center justify-between gap-4',
                    isPlayback && 'hidden',
                  )}
                >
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
                      variant={showNotes ? 'secondary' : 'ghost'}
                      size="icon"
                      aria-label={showNotes ? 'Hide speaker notes (N)' : 'Show speaker notes (N)'}
                      aria-pressed={showNotes}
                      title="Speaker notes (N)"
                      onClick={() => setShowNotes((current) => !current)}
                    >
                      <NotebookText />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={isPlaying ? 'Pause auto-play (P)' : 'Start auto-play (P)'}
                      aria-pressed={isPlaying}
                      title={isPlaying ? 'Pause auto-play (P)' : 'Auto-play (P)'}
                      onClick={togglePlaying}
                    >
                      {isPlaying ? <Pause /> : <Play />}
                    </Button>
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
