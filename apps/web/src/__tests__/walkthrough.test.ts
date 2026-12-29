import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  openWalkthroughLibrary,
  playWalkthrough,
  startWalkthroughRecording,
} from '@/lib/actions/presentation';
import {
  appendTimelineEntry,
  entryAt,
  entryIndexAt,
  fileExtensionForMimeType,
  formatBytes,
  formatDuration,
  isStorageLow,
  LOW_STORAGE_BYTES,
  normalizeTimeline,
  parseTimelineFile,
  pickRecordingMimeType,
  serializeTimeline,
  stepMarkers,
  timelineDuration,
  type TimelineEntry,
} from '@/lib/walkthrough/timeline';
import {
  getStorageEstimate,
  isWalkthroughStorageAvailable,
  listWalkthroughs,
} from '@/lib/walkthrough/walkthroughStorage';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';
import { useWalkthroughStore } from '@/store/walkthroughStore';

// The sheet actions pull in the router, which needs a browser window.
vi.mock('@/lib/actions/boards', () => ({ saveStories: vi.fn() }));

const stepTimeline: TimelineEntry[] = [
  { t: 0, stepIndex: 0 },
  { t: 4000, stepIndex: 1 },
  { t: 9000, stepIndex: 2 },
];

describe('appendTimelineEntry', () => {
  it('adds the first entry and skips unchanged states', () => {
    const first = appendTimelineEntry([], { t: 0, stepIndex: 0 });
    expect(first).toEqual([{ t: 0, stepIndex: 0 }]);
    expect(appendTimelineEntry(first, { t: 500, stepIndex: 0 })).toBe(first);
    expect(appendTimelineEntry(first, { t: 500, stepIndex: 1 })).toEqual([
      { t: 0, stepIndex: 0 },
      { t: 500, stepIndex: 1 },
    ]);
  });

  it('ignores sub-pixel viewport jitter', () => {
    const timeline = [{ t: 0, viewport: { x: 10, y: 20, zoom: 1 } }];
    expect(appendTimelineEntry(timeline, { t: 250, viewport: { x: 10.2, y: 20.1, zoom: 1 } })).toBe(
      timeline,
    );
    expect(
      appendTimelineEntry(timeline, { t: 250, viewport: { x: 40, y: 20, zoom: 1 } }),
    ).toHaveLength(2);
  });

  it('collapses several changes at the same time (e.g. while paused)', () => {
    let timeline: TimelineEntry[] = [{ t: 0, stepIndex: 0 }];
    timeline = appendTimelineEntry(timeline, { t: 3000, stepIndex: 1 });
    timeline = appendTimelineEntry(timeline, { t: 3000, stepIndex: 2 });
    expect(timeline).toEqual([
      { t: 0, stepIndex: 0 },
      { t: 3000, stepIndex: 2 },
    ]);
    // Going back to the previous state at the same moment removes the change entirely.
    timeline = appendTimelineEntry(timeline, { t: 3000, stepIndex: 0 });
    expect(timeline).toEqual([{ t: 0, stepIndex: 0 }]);
  });
});

describe('normalizeTimeline', () => {
  it('drops malformed entries, clamps, sorts and dedupes', () => {
    const raw = [
      { t: 9000, stepIndex: 2 },
      { t: -50, stepIndex: 0 },
      { t: 4000.4, stepIndex: 1 },
      { t: 4200, stepIndex: 1 },
      { t: 'soon', stepIndex: 3 },
      { t: 5000 },
      { t: 6000, stepIndex: -1 },
      { t: 7000, viewport: { x: 1, y: 2, zoom: 0 } },
      null,
      { t: 99_999, stepIndex: 3 },
    ];
    expect(normalizeTimeline(raw, 20_000)).toEqual([
      { t: 0, stepIndex: 0 },
      { t: 4000, stepIndex: 1 },
      { t: 9000, stepIndex: 2 },
      { t: 20_000, stepIndex: 3 },
    ]);
  });

  it('returns an empty list for non-arrays', () => {
    expect(normalizeTimeline(undefined, 1000)).toEqual([]);
    expect(normalizeTimeline({ t: 0 }, 1000)).toEqual([]);
  });

  it('keeps valid viewports', () => {
    expect(normalizeTimeline([{ t: 10, viewport: { x: 1, y: 2, zoom: 1.5 } }], 100)).toEqual([
      { t: 10, viewport: { x: 1, y: 2, zoom: 1.5 } },
    ]);
  });
});

describe('finding the entry for a playback time', () => {
  it('returns the last entry at or before the time', () => {
    expect(entryIndexAt(stepTimeline, 0)).toBe(0);
    expect(entryIndexAt(stepTimeline, 3999)).toBe(0);
    expect(entryIndexAt(stepTimeline, 4000)).toBe(1);
    expect(entryIndexAt(stepTimeline, 8999)).toBe(1);
    expect(entryAt(stepTimeline, 60_000)).toEqual({ t: 9000, stepIndex: 2 });
  });

  it('uses the first entry before the timeline starts and -1 when empty', () => {
    expect(entryIndexAt([{ t: 500, stepIndex: 3 }], 0)).toBe(0);
    expect(entryIndexAt([], 100)).toBe(-1);
    expect(entryAt([], 100)).toBeNull();
  });
});

describe('durations and markers', () => {
  it('uses the longer of the recording and the timeline', () => {
    expect(timelineDuration(stepTimeline, 12_000)).toBe(12_000);
    expect(timelineDuration(stepTimeline, 5000)).toBe(9000);
    expect(timelineDuration([], Number.NaN)).toBe(0);
  });

  it('places a marker where each step starts', () => {
    expect(stepMarkers(stepTimeline, 10_000)).toEqual([
      { t: 0, stepIndex: 0, percent: 0 },
      { t: 4000, stepIndex: 1, percent: 40 },
      { t: 9000, stepIndex: 2, percent: 90 },
    ]);
    expect(stepMarkers([{ t: 0, viewport: { x: 0, y: 0, zoom: 1 } }], 1000)).toEqual([]);
    expect(stepMarkers(stepTimeline, 0).every((marker) => marker.percent === 0)).toBe(true);
  });

  it('formats durations and sizes', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65_400)).toBe('1:05');
    expect(formatDuration(30 * 60 * 1000)).toBe('30:00');
    expect(formatDuration(3_723_000)).toBe('1:02:03');
    expect(formatDuration(Number.NaN)).toBe('0:00');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(250 * 1024 * 1024)).toBe('250 MB');
  });
});

describe('recording formats and storage', () => {
  it('picks the first supported container', () => {
    const supported = new Set(['video/webm', 'audio/webm']);
    const isSupported = (type: string): boolean => supported.has(type);
    expect(pickRecordingMimeType(isSupported, true)).toBe('video/webm');
    expect(pickRecordingMimeType(isSupported, false)).toBe('audio/webm');
    expect(pickRecordingMimeType((type) => type === 'audio/mp4', true)).toBeNull();
    expect(pickRecordingMimeType((type) => type === 'audio/mp4', false)).toBe('audio/mp4');
    expect(pickRecordingMimeType(() => true, true)).toBe('video/webm;codecs=vp9,opus');
  });

  it('names downloads after the container', () => {
    expect(fileExtensionForMimeType('video/webm;codecs=vp9,opus', true)).toBe('webm');
    expect(fileExtensionForMimeType('audio/mp4', false)).toBe('m4a');
    expect(fileExtensionForMimeType('video/mp4', true)).toBe('mp4');
  });

  it('flags low storage only when the browser reports a quota', () => {
    expect(isStorageLow(null)).toBe(false);
    expect(isStorageLow({ usage: 0 })).toBe(false);
    expect(isStorageLow({ usage: 0, quota: LOW_STORAGE_BYTES * 10 })).toBe(false);
    expect(isStorageLow({ usage: LOW_STORAGE_BYTES * 9.5, quota: LOW_STORAGE_BYTES * 10 })).toBe(
      true,
    );
  });

  it('reports storage as unavailable outside the browser', async () => {
    expect(isWalkthroughStorageAvailable()).toBe(false);
    await expect(listWalkthroughs('board-1')).rejects.toThrow(/IndexedDB/);
    await expect(getStorageEstimate()).resolves.toBeNull();
  });
});

describe('timeline files', () => {
  const meta = {
    name: 'Checkout walkthrough',
    storyId: 'story-1',
    createdAt: '2026-12-29T10:00:00.000Z',
    durationMs: 10_000,
    mimeType: 'audio/webm',
    hasVideo: false,
  };

  it('round-trips through JSON', () => {
    const text = serializeTimeline(meta, [...stepTimeline, { t: 9500, stepIndex: 2 }]);
    const parsed = parseTimelineFile(text);
    expect(parsed).toMatchObject(meta);
    expect(parsed.timeline).toEqual(stepTimeline);
  });

  it('rejects files that are not walkthrough timelines', () => {
    expect(() => parseTimelineFile('not json')).toThrow(/valid JSON/);
    expect(() => parseTimelineFile('{"format":"other"}')).toThrow(/not a FlowForge/);
    expect(() =>
      parseTimelineFile(JSON.stringify({ format: 'flowforge-walkthrough-timeline', version: 99 })),
    ).toThrow(/newer version/);
  });

  it('fills defaults for missing fields', () => {
    const parsed = parseTimelineFile(
      JSON.stringify({ format: 'flowforge-walkthrough-timeline', version: 1, timeline: 'x' }),
    );
    expect(parsed).toMatchObject({
      name: 'Walkthrough',
      storyId: null,
      durationMs: 0,
      timeline: [],
    });
  });
});

describe('walkthrough actions', () => {
  afterEach(() => {
    useWalkthroughStore.setState({
      recorder: null,
      isRecording: false,
      playerId: null,
      libraryOpen: false,
    });
    useUiStore.setState({ presentation: null, storyEditorOpen: false });
    vi.restoreAllMocks();
  });

  it('opens a free-form recorder once', () => {
    startWalkthroughRecording();
    expect(useWalkthroughStore.getState().recorder).toEqual({ storyId: null });
    startWalkthroughRecording('story-x');
    expect(useWalkthroughStore.getState().recorder).toEqual({ storyId: null });
  });

  it('does not open the recorder for a missing story', () => {
    useGraphStore.setState({ stories: [] });
    startWalkthroughRecording('missing-story');
    expect(useWalkthroughStore.getState().recorder).toBeNull();
    expect(useUiStore.getState().storyEditorOpen).toBe(true);
  });

  it('records the story that is already being presented without restarting it', () => {
    useUiStore.setState({ presentation: { storyId: 'cycle:bug', stepIndex: 2 } });
    startWalkthroughRecording('cycle:bug');
    expect(useWalkthroughStore.getState().recorder).toEqual({ storyId: 'cycle:bug' });
    expect(useUiStore.getState().presentation?.stepIndex).toBe(2);
  });

  it('keeps the library and player closed while recording', () => {
    useWalkthroughStore.setState({ recorder: { storyId: null }, isRecording: true });
    openWalkthroughLibrary();
    playWalkthrough('rec-1');
    expect(useWalkthroughStore.getState().libraryOpen).toBe(false);
    expect(useWalkthroughStore.getState().playerId).toBeNull();
  });

  it('opens the player and closes the library', () => {
    openWalkthroughLibrary();
    expect(useWalkthroughStore.getState().libraryOpen).toBe(true);
    playWalkthrough('rec-1');
    expect(useWalkthroughStore.getState()).toMatchObject({ playerId: 'rec-1', libraryOpen: false });
  });
});
