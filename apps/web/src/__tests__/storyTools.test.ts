import { StorySchema, UpdateBoardInputSchema } from '@flowforge/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildStoryDeckHtml,
  DEFAULT_STEP_DURATION_SEC,
  defaultStepTitle,
  parseDurationInput,
  stepDurationMs,
  stepSubject,
  type StoryDeck,
} from '@/lib/storySlides';
import { useStoryToolsStore } from '@/store/storyToolsStore';

const nodes = [
  { id: 'web', title: 'Web <App>' },
  { id: 'api', title: 'API' },
];
const edges = [
  { id: 'e1', source: 'web', target: 'api', label: 'REST' },
  { id: 'e2', source: 'web', target: 'api', label: '' },
];

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function deck(): StoryDeck {
  return {
    storyName: 'Checkout & pay',
    boardName: 'Shop',
    overviewDataUrl: PNG,
    slides: [
      {
        title: 'Order placed',
        subject: 'Web',
        caption: 'User <b>clicks</b>',
        notes: 'Say hi',
        imageDataUrl: PNG,
      },
      {
        title: '',
        subject: 'Web → API',
        caption: '',
        notes: '',
        imageDataUrl: 'javascript:alert(1)',
      },
    ],
  };
}

describe('story step timing', () => {
  it('defaults and clamps the auto-play duration', () => {
    expect(stepDurationMs({})).toBe(DEFAULT_STEP_DURATION_SEC * 1000);
    expect(stepDurationMs({ durationSec: 3 })).toBe(3000);
    expect(stepDurationMs({ durationSec: 0 })).toBe(1000);
    expect(stepDurationMs({ durationSec: 10_000 })).toBe(600_000);
  });

  it('parses the editor duration field', () => {
    expect(parseDurationInput('')).toBeUndefined();
    expect(parseDurationInput('abc')).toBeUndefined();
    expect(parseDurationInput('12.6')).toBe(13);
    expect(parseDurationInput('0')).toBe(1);
    expect(parseDurationInput('9999')).toBe(600);
  });
});

describe('story step naming', () => {
  it('names nodes and edges', () => {
    expect(stepSubject({ targetType: 'node', targetId: 'api' }, nodes, edges)).toBe('API');
    expect(stepSubject({ targetType: 'edge', targetId: 'e1' }, nodes, edges)).toBe(
      'Web <App> → API · REST',
    );
    expect(stepSubject({ targetType: 'edge', targetId: 'missing' }, nodes, edges)).toBe('');
  });

  it('prefills recorded titles from the node title or edge label', () => {
    expect(defaultStepTitle({ targetType: 'node', targetId: 'web' }, nodes, edges)).toBe(
      'Web <App>',
    );
    expect(defaultStepTitle({ targetType: 'edge', targetId: 'e1' }, nodes, edges)).toBe('REST');
    expect(defaultStepTitle({ targetType: 'edge', targetId: 'e2' }, nodes, edges)).toBe(
      'Web <App> → API',
    );
  });
});

describe('story deck export', () => {
  it('builds a title slide plus one slide per step, escaping text', () => {
    const html = buildStoryDeckHtml(deck(), 'slides');
    expect(html.match(/<section class="slide"/g)).toHaveLength(3);
    expect(html).toContain('Checkout &amp; pay');
    expect(html).toContain('User &lt;b&gt;clicks&lt;/b&gt;');
    expect(html).toContain('Say hi');
    expect(html).toContain('Step 2 of 2');
    expect(html).toContain('ArrowRight');
    expect(html).not.toContain('<b>clicks</b>');
  });

  it('only embeds data-URL images', () => {
    const html = buildStoryDeckHtml(deck(), 'slides');
    expect(html).not.toContain('javascript:alert');
    expect(html).toContain('Diagram image unavailable');
    expect(html.split(PNG).length - 1).toBe(2);
  });

  it('lays out landscape print pages that open the print dialog', () => {
    const html = buildStoryDeckHtml(deck(), 'print');
    expect(html).toContain('size: landscape');
    expect(html).toContain('window.print()');
    expect(html).not.toContain('id="next"');
  });
});

describe('story schema', () => {
  const baseStep = { id: 's1', targetType: 'node', targetId: 'web', title: 'T', caption: '' };

  it('accepts old steps without notes or duration', () => {
    expect(StorySchema.parse({ id: 'a', name: 'A', steps: [baseStep] }).steps[0]).toEqual(baseStep);
  });

  it('keeps notes and duration through the update schema', () => {
    const step = { ...baseStep, notes: 'Speaker note', durationSec: 15 };
    const parsed = UpdateBoardInputSchema.parse({
      stories: [{ id: 'a', name: 'A', steps: [step] }],
    });
    expect(parsed.stories?.[0].steps[0]).toEqual(step);
  });

  it('rejects out-of-range values', () => {
    const story = (extra: object) => ({ id: 'a', name: 'A', steps: [{ ...baseStep, ...extra }] });
    expect(StorySchema.safeParse(story({ durationSec: 0 })).success).toBe(false);
    expect(StorySchema.safeParse(story({ durationSec: 601 })).success).toBe(false);
    expect(StorySchema.safeParse(story({ durationSec: 2.5 })).success).toBe(false);
    expect(StorySchema.safeParse(story({ notes: 'x'.repeat(4001) })).success).toBe(false);
  });
});

describe('story recording store', () => {
  it('appends and undoes only recorded steps', () => {
    const store = useStoryToolsStore.getState();
    store.startRecording({ storyId: 's', name: 'S', isNew: true, baseSteps: [] });
    const step = {
      id: '1',
      targetType: 'node' as const,
      targetId: 'web',
      title: 'Web',
      caption: '',
    };
    useStoryToolsStore.getState().appendRecordedStep(step);
    useStoryToolsStore.getState().appendRecordedStep({ ...step, id: '2' });
    useStoryToolsStore.getState().undoRecordedStep();
    expect(useStoryToolsStore.getState().recording?.recordedSteps.map((s) => s.id)).toEqual(['1']);
    useStoryToolsStore.getState().stopRecording();
    expect(useStoryToolsStore.getState().recording).toBeNull();
  });
});

describe('browser-mode storage', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips speaker notes and durations', async () => {
    const { localDb } = await import('@/lib/localDb');
    const board = await localDb.createBoard({ name: 'Stories' });
    const stories = [
      {
        id: 'st',
        name: 'Story',
        steps: [
          {
            id: 's1',
            targetType: 'node' as const,
            targetId: 'x',
            title: 'T',
            caption: '',
            notes: 'N',
            durationSec: 20,
          },
        ],
      },
    ];
    await localDb.updateBoard(board.id, { stories });
    const reloaded = await localDb.getBoard(board.id);
    expect(reloaded?.stories[0].steps[0]).toMatchObject({ notes: 'N', durationSec: 20 });
  });
});
