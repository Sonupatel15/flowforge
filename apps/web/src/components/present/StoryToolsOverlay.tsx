import { Check, Circle, Loader2, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { cancelStoryRecording, finishStoryRecording, recordStoryStep } from '@/lib/storyTools';
import { useGraphStore } from '@/store/graphStore';
import { useStoryToolsStore } from '@/store/storyToolsStore';

/** Turns "exactly one card or one connection selected" into a step target. */
function singleTarget(selection: {
  nodeIds: string[];
  edgeIds: string[];
}): { targetType: 'node' | 'edge'; targetId: string } | null {
  if (selection.nodeIds.length === 1 && selection.edgeIds.length === 0) {
    return { targetType: 'node', targetId: selection.nodeIds[0] };
  }
  if (selection.edgeIds.length === 1 && selection.nodeIds.length === 0) {
    return { targetType: 'edge', targetId: selection.edgeIds[0] };
  }
  return null;
}

function RecordingBanner(): React.JSX.Element | null {
  const recording = useStoryToolsStore((state) => state.recording);
  const [isSaving, setIsSaving] = useState(false);
  const isRecording = recording !== null;

  /* Each click that selects a single card or connection becomes the next step. */
  useEffect(() => {
    if (!isRecording) {
      return;
    }
    return useGraphStore.subscribe((state, previous) => {
      if (state.selection === previous.selection) {
        return;
      }
      const next = singleTarget(state.selection);
      const before = singleTarget(previous.selection);
      if (!next) {
        return;
      }
      if (before && before.targetType === next.targetType && before.targetId === next.targetId) {
        return;
      }
      recordStoryStep(next);
    });
  }, [isRecording]);

  /* Esc cancels the recording. */
  useEffect(() => {
    if (!isRecording) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"]')) {
        cancelStoryRecording();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isRecording]);

  if (!recording) {
    return null;
  }
  const count = recording.recordedSteps.length;
  const lastStep = recording.recordedSteps[count - 1];

  async function handleDone(): Promise<void> {
    setIsSaving(true);
    await finishStoryRecording();
    setIsSaving(false);
  }

  return (
    <div
      className="pointer-events-auto absolute left-1/2 top-4 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border bg-card/95 px-3 py-1.5 text-sm shadow-lg backdrop-blur"
      role="status"
      aria-live="polite"
    >
      <Circle className="size-3 shrink-0 fill-red-500 text-red-500" aria-hidden />
      <span className="min-w-0 truncate">
        Recording <strong>“{recording.name}”</strong> — {count} step{count === 1 ? '' : 's'}
        {lastStep && (
          <span className="hidden text-muted-foreground sm:inline">
            {' '}
            · last: {lastStep.title || 'untitled'}
          </span>
        )}
      </span>
      <span className="hidden text-xs text-muted-foreground md:inline">
        Click cards or connections in order
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 gap-1 rounded-full px-2"
        disabled={count === 0}
        onClick={() => useStoryToolsStore.getState().undoRecordedStep()}
      >
        <Undo2 className="size-3.5" /> Undo last
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 gap-1 rounded-full px-2"
        onClick={cancelStoryRecording}
        aria-label="Cancel recording"
      >
        <X className="size-3.5" /> <Kbd>Esc</Kbd>
      </Button>
      <Button
        size="sm"
        className="h-7 gap-1 rounded-full px-3"
        disabled={isSaving}
        onClick={() => void handleDone()}
      >
        <Check className="size-3.5" /> Done
      </Button>
    </div>
  );
}

function ExportProgress(): React.JSX.Element | null {
  const progress = useStoryToolsStore((state) => state.exportProgress);
  if (!progress) {
    return null;
  }
  const percent = Math.round((progress.done / Math.max(progress.total, 1)) * 100);
  return (
    <div
      className="pointer-events-auto absolute right-4 top-16 z-50 w-72 rounded-xl border bg-card/95 p-3 shadow-xl backdrop-blur"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
        <span className="min-w-0 flex-1 truncate">Exporting “{progress.storyName}”</span>
      </div>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Story export progress"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
      >
        <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {progress.done} of {progress.total} slides captured
        </span>
        <Button
          size="sm"
          variant="outline"
          className="h-7"
          disabled={progress.cancelRequested}
          onClick={() => useStoryToolsStore.getState().requestExportCancel()}
        >
          {progress.cancelRequested ? 'Cancelling…' : 'Cancel'}
        </Button>
      </div>
    </div>
  );
}

/** Canvas overlays for story recording and story export progress. */
export function StoryToolsOverlay(): React.JSX.Element {
  return (
    <>
      <RecordingBanner />
      <ExportProgress />
    </>
  );
}
