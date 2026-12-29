/**
 * Pure helpers for recorded walkthroughs: the timeline of which story step (or which camera
 * viewport) was shown at each moment of the recording.
 */

export interface WalkthroughViewport {
  x: number;
  y: number;
  zoom: number;
}

/** One moment in a recording; `t` is milliseconds of recorded time (pauses excluded). */
export interface TimelineEntry {
  t: number;
  stepIndex?: number;
  viewport?: WalkthroughViewport;
}

export interface StepMarker {
  t: number;
  stepIndex: number;
  /** Position along the seek bar, 0–100. */
  percent: number;
}

/** Recordings stop automatically after 30 minutes. */
export const MAX_RECORDING_MS = 30 * 60 * 1000;
/** How often the viewport is sampled during a free-form recording. */
export const VIEWPORT_SAMPLE_MS = 250;
/** Warn when less than this much browser storage is left. */
export const LOW_STORAGE_BYTES = 200 * 1024 * 1024;

export const TIMELINE_FILE_FORMAT = 'flowforge-walkthrough-timeline';
const TIMELINE_FILE_VERSION = 1;

const VIDEO_MIME_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'];
const AUDIO_MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sameViewport(a: WalkthroughViewport, b: WalkthroughViewport): boolean {
  return (
    Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.zoom - b.zoom) < 0.0005
  );
}

/** True when two entries would show the same thing (time is ignored). */
export function sameState(a: TimelineEntry, b: TimelineEntry): boolean {
  if (a.stepIndex !== b.stepIndex) {
    return false;
  }
  if (a.viewport && b.viewport) {
    return sameViewport(a.viewport, b.viewport);
  }
  return !a.viewport && !b.viewport;
}

/**
 * Adds an entry while recording. Unchanged states are skipped; an entry at (or before) the time
 * of the last one replaces it, so several step changes while paused collapse into one.
 * Returns the same array when nothing changed.
 */
export function appendTimelineEntry(
  timeline: TimelineEntry[],
  entry: TimelineEntry,
): TimelineEntry[] {
  const last = timeline[timeline.length - 1];
  if (!last) {
    return [entry];
  }
  if (entry.t <= last.t) {
    const previous = timeline[timeline.length - 2];
    const withoutLast = timeline.slice(0, -1);
    if (previous && sameState(previous, entry)) {
      return withoutLast;
    }
    return [...withoutLast, { ...entry, t: last.t }];
  }
  if (sameState(last, entry)) {
    return timeline;
  }
  return [...timeline, entry];
}

function cleanEntry(raw: unknown, durationMs: number): TimelineEntry | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  if (!isFiniteNumber(candidate.t)) {
    return null;
  }
  const entry: TimelineEntry = {
    t: Math.round(Math.min(Math.max(candidate.t, 0), Math.max(durationMs, 0))),
  };
  if (
    isFiniteNumber(candidate.stepIndex) &&
    Number.isInteger(candidate.stepIndex) &&
    candidate.stepIndex >= 0
  ) {
    entry.stepIndex = candidate.stepIndex;
  }
  const viewport = candidate.viewport as Record<string, unknown> | undefined;
  if (
    viewport &&
    isFiniteNumber(viewport.x) &&
    isFiniteNumber(viewport.y) &&
    isFiniteNumber(viewport.zoom) &&
    viewport.zoom > 0
  ) {
    entry.viewport = { x: viewport.x, y: viewport.y, zoom: viewport.zoom };
  }
  if (entry.stepIndex === undefined && !entry.viewport) {
    return null;
  }
  return entry;
}

/**
 * Makes a timeline safe to play back: drops malformed entries, clamps times to the recording,
 * sorts by time and removes consecutive duplicates.
 */
export function normalizeTimeline(entries: unknown, durationMs: number): TimelineEntry[] {
  if (!Array.isArray(entries)) {
    return [];
  }
  const cleaned = entries
    .map((raw) => cleanEntry(raw, durationMs))
    .filter((entry): entry is TimelineEntry => entry !== null)
    .map((entry, order) => ({ entry, order }))
    .sort((a, b) => a.entry.t - b.entry.t || a.order - b.order)
    .map(({ entry }) => entry);
  let result: TimelineEntry[] = [];
  for (const entry of cleaned) {
    result = appendTimelineEntry(result, entry);
  }
  return result;
}

/** Index of the entry shown at `timeMs`: the last one at or before it (the first before any). -1 when empty. */
export function entryIndexAt(timeline: TimelineEntry[], timeMs: number): number {
  if (timeline.length === 0) {
    return -1;
  }
  let low = 0;
  let high = timeline.length - 1;
  let found = 0;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (timeline[middle].t <= timeMs) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

export function entryAt(timeline: TimelineEntry[], timeMs: number): TimelineEntry | null {
  const index = entryIndexAt(timeline, timeMs);
  return index >= 0 ? timeline[index] : null;
}

/** Playback length: the recorded duration, or the last timeline entry if that is later. */
export function timelineDuration(timeline: TimelineEntry[], recordedMs: number): number {
  const lastT = timeline[timeline.length - 1]?.t ?? 0;
  return Math.max(isFiniteNumber(recordedMs) ? recordedMs : 0, lastT, 0);
}

/** Where each story step starts, for markers on the seek bar. */
export function stepMarkers(timeline: TimelineEntry[], durationMs: number): StepMarker[] {
  const markers: StepMarker[] = [];
  for (const entry of timeline) {
    if (
      entry.stepIndex === undefined ||
      markers[markers.length - 1]?.stepIndex === entry.stepIndex
    ) {
      continue;
    }
    const percent = durationMs > 0 ? Math.min(100, (entry.t / durationMs) * 100) : 0;
    markers.push({ t: entry.t, stepIndex: entry.stepIndex, percent });
  }
  return markers;
}

/** `m:ss`, or `h:mm:ss` from one hour. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor((isFiniteNumber(ms) ? ms : 0) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`;
  }
  return `${minutes}:${seconds}`;
}

export function formatBytes(bytes: number): string {
  if (!isFiniteNumber(bytes) || bytes < 1024) {
    return `${Math.max(0, Math.round(isFiniteNumber(bytes) ? bytes : 0))} B`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** First container the browser can record; `null` when it supports none of them. */
export function pickRecordingMimeType(
  isTypeSupported: (mimeType: string) => boolean,
  withVideo: boolean,
): string | null {
  const candidates = withVideo ? VIDEO_MIME_TYPES : [...AUDIO_MIME_TYPES, 'video/webm'];
  return candidates.find((mimeType) => isTypeSupported(mimeType)) ?? null;
}

export function fileExtensionForMimeType(mimeType: string, hasVideo: boolean): string {
  if (mimeType.includes('mp4')) {
    return hasVideo ? 'mp4' : 'm4a';
  }
  return 'webm';
}

/** True when the browser reports less than {@link LOW_STORAGE_BYTES} free. */
export function isStorageLow(estimate: { usage?: number; quota?: number } | null): boolean {
  if (!estimate || !isFiniteNumber(estimate.quota) || estimate.quota <= 0) {
    return false;
  }
  const usage = isFiniteNumber(estimate.usage) ? estimate.usage : 0;
  return estimate.quota - usage < LOW_STORAGE_BYTES;
}

export interface TimelineFileMeta {
  name: string;
  storyId: string | null;
  createdAt: string;
  durationMs: number;
  mimeType: string;
  hasVideo: boolean;
}

export interface TimelineFile extends TimelineFileMeta {
  format: typeof TIMELINE_FILE_FORMAT;
  version: number;
  timeline: TimelineEntry[];
}

/** The downloadable `.json` that accompanies a recording's media file. */
export function serializeTimeline(meta: TimelineFileMeta, timeline: TimelineEntry[]): string {
  const file: TimelineFile = {
    format: TIMELINE_FILE_FORMAT,
    version: TIMELINE_FILE_VERSION,
    ...meta,
    timeline: normalizeTimeline(timeline, meta.durationMs),
  };
  return JSON.stringify(file, null, 2);
}

/** Reads a timeline `.json`; throws an Error with a readable message when it is not one. */
export function parseTimelineFile(text: string): TimelineFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The timeline file is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('The timeline file is empty.');
  }
  const raw = parsed as Record<string, unknown>;
  if (raw.format !== TIMELINE_FILE_FORMAT) {
    throw new Error('This is not a FlowForge walkthrough timeline.');
  }
  if (!isFiniteNumber(raw.version) || raw.version > TIMELINE_FILE_VERSION) {
    throw new Error('This timeline was made by a newer version of FlowForge.');
  }
  const durationMs = isFiniteNumber(raw.durationMs) ? Math.max(0, raw.durationMs) : 0;
  return {
    format: TIMELINE_FILE_FORMAT,
    version: raw.version,
    name: typeof raw.name === 'string' ? raw.name : 'Walkthrough',
    storyId: typeof raw.storyId === 'string' ? raw.storyId : null,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    durationMs,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : '',
    hasVideo: raw.hasVideo === true,
    timeline: normalizeTimeline(raw.timeline, durationMs),
  };
}
