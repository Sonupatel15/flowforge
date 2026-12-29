import { Loader2, Pause, Play, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { errorMessage } from '@/lib/actions/shared';
import { cn } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import {
  entryIndexAt,
  formatDuration,
  normalizeTimeline,
  stepMarkers,
  timelineDuration,
  type TimelineEntry,
} from '@/lib/walkthrough/timeline';
import { getWalkthrough, type WalkthroughRecord } from '@/lib/walkthrough/walkthroughStorage';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';
import { useWalkthroughStore } from '@/store/walkthroughStore';

const SPEEDS = [1, 1.5, 2] as const;
/** Re-render the seek bar only when playback moved at least this far. */
const SEEK_BAR_STEP_MS = 100;

/** Shows what the timeline says was on screen: the story step, or the camera viewport. */
function applyEntry(entry: TimelineEntry): void {
  if (entry.stepIndex !== undefined) {
    const presentation = useUiStore.getState().presentation;
    if (presentation && presentation.stepIndex !== entry.stepIndex) {
      useUiStore.getState().setPresentationStep(entry.stepIndex);
    }
  }
  if (entry.viewport) {
    getViewCommands().setViewport?.(entry.viewport);
  }
}

/** Starts presenting the recorded story; returns the presented story id, or null when there is none. */
function presentRecordedStory(record: WalkthroughRecord): string | null {
  if (record.storyId === null) {
    if (useUiStore.getState().presentation) {
      useUiStore.getState().stopPresentation();
    }
    return null;
  }
  if (record.story && record.story.steps.length > 0) {
    useUiStore.getState().startPresentation(record.story.id, record.story);
    return record.story.id;
  }
  const saved = useGraphStore.getState().stories.find((story) => story.id === record.storyId);
  if (!saved) {
    toast.warning('The story of this recording no longer exists', {
      description: 'Only the audio and camera will play.',
    });
    return null;
  }
  useUiStore.getState().startPresentation(saved.id);
  return saved.id;
}

export function WalkthroughPlayer({ id }: { id: string }): React.JSX.Element {
  const [record, setRecord] = useState<WalkthroughRecord | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const videoRef = useRef<HTMLVideoElement>(null);
  const appliedIndexRef = useRef(-1);

  const timeline = useMemo(
    () => (record ? normalizeTimeline(record.timeline, record.durationMs) : []),
    [record],
  );
  const durationMs = record ? timelineDuration(timeline, record.durationMs) : 0;
  const markers = useMemo(() => stepMarkers(timeline, durationMs), [timeline, durationMs]);

  function close(): void {
    videoRef.current?.pause();
    useWalkthroughStore.getState().closePlayer();
  }

  function seek(ms: number): void {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    const target = Math.min(Math.max(ms, 0), durationMs);
    video.currentTime = target / 1000;
    setCurrentMs(target);
  }

  function togglePlay(): void {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (!video.paused) {
      video.pause();
      return;
    }
    if (video.ended || currentMs >= durationMs) {
      seek(0);
    }
    video.play().catch((error: unknown) => {
      console.warn('Walkthrough playback failed', error);
      toast.error('Could not play the recording', { description: errorMessage(error) });
    });
  }

  /* Load the recording. */
  useEffect(() => {
    let cancelled = false;
    getWalkthrough(id)
      .then((loaded) => {
        if (cancelled) {
          return;
        }
        if (!loaded) {
          toast.error('That recording no longer exists.');
          useWalkthroughStore.getState().closePlayer();
          return;
        }
        setRecord(loaded);
        setMediaUrl(URL.createObjectURL(loaded.blob));
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        console.warn('Could not load walkthrough', error);
        toast.error('Could not open the walkthrough', { description: errorMessage(error) });
        useWalkthroughStore.getState().closePlayer();
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!mediaUrl) {
      return;
    }
    return () => URL.revokeObjectURL(mediaUrl);
  }, [mediaUrl]);

  /* Present the recorded story for the length of the playback. */
  useEffect(() => {
    if (!record) {
      return;
    }
    appliedIndexRef.current = -1;
    const presentedId = presentRecordedStory(record);
    return () => {
      if (presentedId && useUiStore.getState().presentation?.storyId === presentedId) {
        useUiStore.getState().stopPresentation();
      }
    };
  }, [record]);

  /* Keep the canvas in step with the media clock (also after seeking). */
  useEffect(() => {
    if (!record) {
      return;
    }
    let frame = 0;
    const tick = (): void => {
      const video = videoRef.current;
      if (video) {
        const ms = video.currentTime * 1000;
        const index = entryIndexAt(timeline, ms);
        if (index >= 0 && index !== appliedIndexRef.current) {
          appliedIndexRef.current = index;
          applyEntry(timeline[index]);
        }
        setCurrentMs((previous) => (Math.abs(previous - ms) >= SEEK_BAR_STEP_MS ? ms : previous));
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [record, timeline]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, mediaUrl]);

  /* Escape closes the player before the presentation sees it. */
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || document.querySelector('[role="dialog"]')) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      videoRef.current?.pause();
      useWalkthroughStore.getState().closePlayer();
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  const shownMs = Math.min(currentMs, durationMs);

  return (
    <>
      {mediaUrl && (
        <div
          className={cn(
            'pointer-events-none fixed bottom-6 left-6 z-40 size-40 overflow-hidden rounded-full border-4 border-card bg-black shadow-2xl',
            !record?.hasVideo && 'hidden',
          )}
        >
          <video
            ref={videoRef}
            src={mediaUrl}
            autoPlay
            playsInline
            className="size-full object-cover"
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            onLoadedMetadata={(event) => {
              event.currentTarget.playbackRate = speed;
            }}
            onError={() => {
              console.warn('Walkthrough media error', videoRef.current?.error);
              toast.error('This recording cannot be played in this browser', {
                description: videoRef.current?.error?.message || record?.mimeType || undefined,
              });
            }}
          />
        </div>
      )}

      <div
        className="fixed left-1/2 top-16 z-40 w-[34rem] max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-2xl border bg-card/95 p-3 shadow-2xl backdrop-blur"
        role="region"
        aria-label="Walkthrough player"
      >
        {!record ? (
          <div className="flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Loading walkthrough…
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-xs font-medium" title={record.name}>
                {record.name}
              </span>
              <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2" onClick={close}>
                <X /> Close <Kbd className="ml-1">Esc</Kbd>
              </Button>
            </div>
            <div className="flex items-center gap-3">
              <Button
                variant="default"
                size="icon"
                className="shrink-0 rounded-full"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={togglePlay}
              >
                {isPlaying ? <Pause /> : <Play />}
              </Button>
              <div className="min-w-0 flex-1">
                <div className="relative h-2" aria-hidden={markers.length === 0}>
                  {markers.map((marker) => (
                    <button
                      key={`${marker.t}-${marker.stepIndex}`}
                      type="button"
                      tabIndex={-1}
                      title={`Step ${marker.stepIndex + 1} · ${formatDuration(marker.t)}`}
                      aria-label={`Jump to step ${marker.stepIndex + 1}`}
                      onClick={() => seek(marker.t)}
                      className="absolute top-0 h-2 w-1.5 -translate-x-1/2 rounded-sm bg-primary/70 hover:bg-primary"
                      style={{ left: `${marker.percent}%` }}
                    />
                  ))}
                </div>
                <input
                  type="range"
                  aria-label="Seek"
                  min={0}
                  max={Math.max(durationMs, 1)}
                  step={100}
                  value={shownMs}
                  onChange={(event) => seek(Number(event.target.value))}
                  className="w-full accent-primary"
                />
              </div>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {formatDuration(shownMs)} / {formatDuration(durationMs)}
              </span>
              <div
                className="flex shrink-0 rounded-full border p-0.5"
                role="radiogroup"
                aria-label="Playback speed"
              >
                {SPEEDS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={speed === option}
                    onClick={() => setSpeed(option)}
                    className={cn(
                      'rounded-full px-2 py-0.5 text-xs font-medium text-muted-foreground',
                      speed === option && 'bg-primary text-primary-foreground',
                    )}
                  >
                    {option}×
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
