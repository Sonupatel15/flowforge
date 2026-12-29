import type { Story } from '@flowforge/shared';
import {
  Circle,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Square,
  Trash2,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { useActivePresentation } from '@/hooks/useDerivedGraph';
import { downloadWalkthrough, playWalkthrough } from '@/lib/actions';
import { errorMessage } from '@/lib/actions/shared';
import { cn, createId } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import {
  appendTimelineEntry,
  formatBytes,
  formatDuration,
  isStorageLow,
  MAX_RECORDING_MS,
  normalizeTimeline,
  pickRecordingMimeType,
  type TimelineEntry,
  VIEWPORT_SAMPLE_MS,
} from '@/lib/walkthrough/timeline';
import { getStorageEstimate, saveWalkthrough } from '@/lib/walkthrough/walkthroughStorage';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';
import { useWalkthroughStore } from '@/store/walkthroughStore';

const COUNTDOWN_SECONDS = 3;

type Phase = 'setup' | 'requesting' | 'countdown' | 'recording' | 'paused' | 'saving';

interface RecordingResult {
  blob: Blob;
  durationMs: number;
  timeline: TimelineEntry[];
  mimeType: string;
  hasVideo: boolean;
  discarded: boolean;
}

interface RecordingMeta {
  storyId: string | null;
  story: Story | null;
  name: string;
  createdAt: string;
}

/** Wraps one MediaRecorder run: the clock (pauses excluded), the chunks and the timeline. */
class RecordingSession {
  private readonly recorder: MediaRecorder;
  private readonly chunks: Blob[] = [];
  private timeline: TimelineEntry[] = [];
  private accumulatedMs = 0;
  private segmentStart: number | null = null;
  private discarded = false;

  constructor(
    private readonly stream: MediaStream,
    mimeType: string,
    onFinished: (result: RecordingResult) => void,
  ) {
    this.recorder = new MediaRecorder(stream, { mimeType });
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };
    this.recorder.onerror = (event) => {
      console.warn('Walkthrough recorder error', event);
      toast.error('Recording stopped unexpectedly', {
        description: 'What was captured so far is being saved.',
      });
    };
    this.recorder.onstop = () => {
      this.releaseStream();
      const finalMimeType = this.recorder.mimeType || mimeType;
      onFinished({
        blob: new Blob(this.chunks, { type: finalMimeType }),
        durationMs: this.accumulatedMs,
        timeline: normalizeTimeline(this.timeline, this.accumulatedMs),
        mimeType: finalMimeType,
        hasVideo: stream.getVideoTracks().length > 0,
        discarded: this.discarded,
      });
    };
  }

  get isActive(): boolean {
    return this.recorder.state !== 'inactive';
  }

  start(initial: Omit<TimelineEntry, 't'> | null): void {
    this.timeline = initial ? [{ t: 0, ...initial }] : [];
    // A device that is unplugged or whose permission is revoked ends the recording.
    this.stream.getTracks().forEach((track) => track.addEventListener('ended', () => this.stop()));
    this.recorder.start(1000);
    this.segmentStart = performance.now();
  }

  elapsedMs(): number {
    const running = this.segmentStart === null ? 0 : performance.now() - this.segmentStart;
    return this.accumulatedMs + running;
  }

  addEntry(entry: Omit<TimelineEntry, 't'>): void {
    if (this.isActive) {
      this.timeline = appendTimelineEntry(this.timeline, {
        t: Math.round(this.elapsedMs()),
        ...entry,
      });
    }
  }

  pause(): void {
    if (this.recorder.state === 'recording') {
      this.recorder.pause();
      this.accumulatedMs = this.elapsedMs();
      this.segmentStart = null;
    }
  }

  resume(): void {
    if (this.recorder.state === 'paused') {
      this.recorder.resume();
      this.segmentStart = performance.now();
    }
  }

  stop(discard = false): void {
    this.discarded = this.discarded || discard;
    if (!this.isActive) {
      return;
    }
    this.accumulatedMs = Math.min(this.elapsedMs(), MAX_RECORDING_MS);
    this.segmentStart = null;
    this.recorder.stop();
  }

  releaseStream(): void {
    this.stream.getTracks().forEach((track) => track.stop());
  }
}

function deviceLabel(mic: boolean, camera: boolean): string {
  if (mic && camera) {
    return 'microphone and camera';
  }
  return camera ? 'camera' : 'microphone';
}

function showMediaError(error: unknown, mic: boolean, camera: boolean): void {
  const devices = deviceLabel(mic, camera);
  const name = error instanceof DOMException ? error.name : '';
  console.warn('Could not open the microphone/camera for a walkthrough', error);
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    toast.error(`Access to the ${devices} was blocked`, {
      description:
        'Allow it in your browser’s site settings (the icon in the address bar), then try again.',
    });
    return;
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    toast.error(`No ${devices} found`, {
      description: 'Connect one, or turn it off in the recorder, and try again.',
    });
    return;
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    toast.error(`Could not use the ${devices}`, {
      description: 'Another app may be using it. Close that app and try again.',
    });
    return;
  }
  toast.error(`Could not start the ${devices}`, { description: errorMessage(error) });
}

async function warnIfStorageLow(): Promise<void> {
  const estimate = await getStorageEstimate();
  if (estimate && isStorageLow(estimate)) {
    toast.warning('Browser storage is almost full', {
      description: `About ${formatBytes(estimate.quota - estimate.usage)} left. Long recordings may fail to save; delete old walkthroughs to free space.`,
    });
  }
}

async function persistRecording(result: RecordingResult, meta: RecordingMeta): Promise<void> {
  const walkthroughStore = useWalkthroughStore.getState();
  walkthroughStore.setRecording(false);
  try {
    if (result.discarded) {
      toast.info('Recording discarded.');
      return;
    }
    if (result.blob.size === 0) {
      toast.error('Nothing was recorded', {
        description: 'The browser did not deliver any audio or video. Try again.',
      });
      return;
    }
    const download = {
      ...meta,
      durationMs: result.durationMs,
      mimeType: result.mimeType,
      hasVideo: result.hasVideo,
      timeline: result.timeline,
      blob: result.blob,
    };
    const boardId = useGraphStore.getState().boardId;
    if (!boardId) {
      toast.error('Could not save the walkthrough', {
        description: 'No sheet is open. Download it so it is not lost.',
        duration: Infinity,
        action: { label: 'Download', onClick: () => downloadWalkthrough(download) },
      });
      return;
    }
    const id = createId();
    try {
      await saveWalkthrough({ id, boardId, ...download });
    } catch (error) {
      console.warn('Could not save the walkthrough recording', error);
      toast.error('Could not save the walkthrough', {
        description: `${errorMessage(error)} Download it now so it is not lost.`,
        duration: Infinity,
        action: { label: 'Download', onClick: () => downloadWalkthrough(download) },
      });
      return;
    }
    useWalkthroughStore.getState().bumpRevision();
    toast.success('Walkthrough saved', {
      description: 'Kept in this browser only. Find it under Walkthroughs.',
      action: { label: 'Play', onClick: () => playWalkthrough(id) },
    });
  } finally {
    useWalkthroughStore.getState().closeRecorder();
  }
}

function CameraPreview({ stream }: { stream: MediaStream }): React.JSX.Element {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    video.srcObject = stream;
    return () => {
      video.srcObject = null;
    };
  }, [stream]);
  return (
    <div className="pointer-events-none fixed bottom-6 left-6 z-40 size-40 overflow-hidden rounded-full border-4 border-card bg-black shadow-2xl">
      {/* Muted: the presenter must not hear themselves (and it avoids feedback). */}
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className="size-full -scale-x-100 object-cover"
      />
    </div>
  );
}

export function WalkthroughRecorder({ storyId }: { storyId: string | null }): React.JSX.Element {
  const presentation = useActivePresentation();
  const boardName = useGraphStore((state) => state.boardName);
  const viewMode = useUiStore((state) => state.viewMode);

  const [phase, setPhase] = useState<Phase>('setup');
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const sessionRef = useRef<RecordingSession | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /** Bumped to abandon a pending permission request or countdown. */
  const attemptRef = useRef(0);

  const isStoryMode = storyId !== null;
  const storyName = presentation?.story.name ?? '';
  const isLive = phase === 'recording' || phase === 'paused';

  function releaseStream(): void {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
  }

  function cancelPending(): void {
    attemptRef.current += 1;
    releaseStream();
    setPhase('setup');
  }

  function close(): void {
    attemptRef.current += 1;
    releaseStream();
    useWalkthroughStore.getState().closeRecorder();
  }

  function initialEntry(): Omit<TimelineEntry, 't'> | null {
    if (isStoryMode) {
      return { stepIndex: useUiStore.getState().presentation?.stepIndex ?? 0 };
    }
    const viewport = getViewCommands().getViewport?.();
    return viewport ? { viewport } : null;
  }

  function beginRecording(mediaStream: MediaStream, mimeType: string): void {
    const story = presentation ? { ...presentation.story, steps: presentation.steps } : null;
    const createdAt = new Date().toISOString();
    const title = isStoryMode ? story?.name || 'Story' : boardName || 'Canvas';
    const meta: RecordingMeta = {
      storyId: isStoryMode ? (story?.id ?? storyId) : null,
      story: isStoryMode ? story : null,
      name: `${title} walkthrough · ${new Date(createdAt).toLocaleString()}`.slice(0, 200),
      createdAt,
    };
    let session: RecordingSession;
    try {
      session = new RecordingSession(mediaStream, mimeType, (result) => {
        sessionRef.current = null;
        void persistRecording(result, meta);
      });
    } catch (error) {
      console.warn('Could not create the MediaRecorder', error);
      toast.error('Could not start recording', { description: errorMessage(error) });
      releaseStream();
      setPhase('setup');
      return;
    }
    // From here the session owns the media tracks and stops them when it ends.
    streamRef.current = null;
    sessionRef.current = session;
    session.start(initialEntry());
    useWalkthroughStore.getState().setRecording(true);
    setElapsedMs(0);
    setPhase('recording');
  }

  async function handleStart(): Promise<void> {
    if (!micOn && !cameraOn) {
      toast.error('Turn on the microphone or the camera to record.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Recording is not supported here', {
        description: 'Use a recent Chrome, Edge, Firefox or Safari on a secure (https) page.',
      });
      return;
    }
    const mimeType = pickRecordingMimeType((type) => MediaRecorder.isTypeSupported(type), cameraOn);
    if (!mimeType) {
      toast.error(
        cameraOn
          ? 'This browser cannot record camera video. Turn the camera off and try again.'
          : 'This browser cannot record audio.',
      );
      return;
    }
    if (isStoryMode && !useUiStore.getState().presentation) {
      toast.info('Start presenting the story, then record.');
      return;
    }
    if (!isStoryMode && !getViewCommands().getViewport) {
      toast.info('Camera moves are only recorded in the 2D view; only your voice will be kept.');
    }
    const attempt = ++attemptRef.current;
    setPhase('requesting');
    void warnIfStorageLow();
    let mediaStream: MediaStream;
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: micOn,
        video: cameraOn
          ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
          : false,
      });
    } catch (error) {
      if (attempt === attemptRef.current) {
        setPhase('setup');
        showMediaError(error, micOn, cameraOn);
      }
      return;
    }
    if (attempt !== attemptRef.current) {
      // Cancelled (or closed) while the browser was asking for permission.
      mediaStream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = mediaStream;
    setStream(mediaStream);
    setPhase('countdown');
    for (let remaining = COUNTDOWN_SECONDS; remaining > 0; remaining -= 1) {
      setCountdown(remaining);
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      if (attempt !== attemptRef.current) {
        return;
      }
    }
    beginRecording(mediaStream, mimeType);
  }

  function togglePause(): void {
    const session = sessionRef.current;
    if (!session) {
      return;
    }
    if (phase === 'paused') {
      session.resume();
      setPhase('recording');
    } else {
      session.pause();
      setElapsedMs(session.elapsedMs());
      setPhase('paused');
    }
  }

  function stop(discard = false): void {
    setConfirmDiscard(false);
    setPhase('saving');
    sessionRef.current?.stop(discard);
  }

  /* Clock: elapsed time, viewport samples (free-form) and the 30-minute cap. */
  useEffect(() => {
    if (phase !== 'recording') {
      return;
    }
    const timer = window.setInterval(() => {
      const session = sessionRef.current;
      if (!session) {
        return;
      }
      const elapsed = session.elapsedMs();
      setElapsedMs(elapsed);
      if (!isStoryMode) {
        const viewport = getViewCommands().getViewport?.();
        if (viewport) {
          session.addEntry({ viewport });
        }
      }
      if (elapsed >= MAX_RECORDING_MS) {
        toast.info('Recordings are limited to 30 minutes; this one was stopped and saved.');
        setPhase('saving');
        session.stop();
      }
    }, VIEWPORT_SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [phase, isStoryMode]);

  /* Story mode: record step changes; ending the presentation stops the recording (or closes set-up). */
  useEffect(() => {
    if (!isStoryMode) {
      return;
    }
    return useUiStore.subscribe((state, previous) => {
      if (state.presentation === previous.presentation) {
        return;
      }
      const session = sessionRef.current;
      if (!state.presentation) {
        if (session) {
          setPhase('saving');
          session.stop();
        } else {
          useWalkthroughStore.getState().closeRecorder();
        }
        return;
      }
      if (session && state.presentation.stepIndex !== previous.presentation?.stepIndex) {
        session.addEntry({ stepIndex: state.presentation.stepIndex });
      }
    });
  }, [isStoryMode]);

  /* Unmounting abandons set-up, and saves a recording in progress; media tracks are always stopped. */
  useEffect(() => {
    const attempts = attemptRef;
    const pendingStream = streamRef;
    const activeSession = sessionRef;
    return () => {
      attempts.current += 1;
      pendingStream.current?.getTracks().forEach((track) => track.stop());
      pendingStream.current = null;
      if (activeSession.current) {
        activeSession.current.stop();
        activeSession.current.releaseStream();
      }
    };
  }, []);

  const showCamera = stream !== null && stream.getVideoTracks().length > 0;

  return (
    <>
      {showCamera && <CameraPreview stream={stream} />}

      {phase === 'countdown' && (
        <div
          className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center"
          aria-live="assertive"
        >
          <span className="flex size-32 items-center justify-center rounded-full bg-black/60 text-6xl font-semibold tabular-nums text-white shadow-2xl">
            {countdown}
          </span>
        </div>
      )}

      <div
        className="fixed left-1/2 top-16 z-40 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-2xl border bg-card/95 p-3 shadow-2xl backdrop-blur"
        role="region"
        aria-label="Walkthrough recorder"
      >
        {(phase === 'setup' || phase === 'requesting') && (
          <div className="flex w-80 max-w-full flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">Record walkthrough</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {isStoryMode
                    ? `Talk through “${storyName || 'this story'}”; step changes are recorded with your voice.`
                    : 'Talk while you move around the canvas; your camera moves are recorded with your voice.'}
                </p>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Close recorder" onClick={close}>
                <X />
              </Button>
            </div>
            <div className="flex gap-2">
              <Button
                variant={micOn ? 'secondary' : 'outline'}
                size="sm"
                className="flex-1"
                aria-pressed={micOn}
                disabled={phase === 'requesting'}
                onClick={() => setMicOn((current) => !current)}
              >
                {micOn ? <Mic /> : <MicOff />} {micOn ? 'Microphone on' : 'Microphone off'}
              </Button>
              <Button
                variant={cameraOn ? 'secondary' : 'outline'}
                size="sm"
                className="flex-1"
                aria-pressed={cameraOn}
                disabled={phase === 'requesting'}
                onClick={() => setCameraOn((current) => !current)}
              >
                {cameraOn ? <Video /> : <VideoOff />} {cameraOn ? 'Camera on' : 'Camera off'}
              </Button>
            </div>
            {!isStoryMode && viewMode === '3d' && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Switch to the 2D view to record camera moves.
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              Saved in this browser only (not uploaded). Up to 30 minutes.
            </p>
            <Button disabled={phase === 'requesting'} onClick={() => void handleStart()}>
              {phase === 'requesting' ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Circle className="fill-current" />
              )}
              {phase === 'requesting' ? 'Waiting for permission…' : 'Start recording'}
            </Button>
          </div>
        )}

        {phase === 'countdown' && (
          <div className="flex items-center gap-3">
            <span className="text-sm">Recording starts in {countdown}…</span>
            <Button variant="outline" size="sm" onClick={cancelPending}>
              Cancel
            </Button>
          </div>
        )}

        {isLive && !confirmDiscard && (
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'size-2.5 rounded-full bg-red-500',
                phase === 'recording' && 'animate-pulse',
              )}
              aria-hidden
            />
            <span className="text-sm font-medium tabular-nums" aria-live="off">
              {formatDuration(elapsedMs)}
              <span className="text-muted-foreground"> / {formatDuration(MAX_RECORDING_MS)}</span>
            </span>
            {phase === 'paused' && <span className="text-xs text-muted-foreground">Paused</span>}
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={phase === 'paused' ? 'Resume recording' : 'Pause recording'}
              title={phase === 'paused' ? 'Resume' : 'Pause'}
              onClick={togglePause}
            >
              {phase === 'paused' ? <Play /> : <Pause />}
            </Button>
            <Button size="sm" onClick={() => stop()}>
              <Square className="fill-current" /> Stop &amp; save
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Discard recording"
              title="Discard recording"
              onClick={() => setConfirmDiscard(true)}
            >
              <Trash2 />
            </Button>
          </div>
        )}

        {isLive && confirmDiscard && (
          <div
            className="flex items-center gap-2"
            role="alertdialog"
            aria-label="Discard recording?"
          >
            <span className="text-sm">Discard this recording?</span>
            <Button variant="destructive" size="sm" onClick={() => stop(true)}>
              Discard
            </Button>
            <Button variant="outline" size="sm" onClick={() => setConfirmDiscard(false)}>
              Keep recording
            </Button>
          </div>
        )}

        {phase === 'saving' && (
          <div className="flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Saving walkthrough…
          </div>
        )}
      </div>
    </>
  );
}
