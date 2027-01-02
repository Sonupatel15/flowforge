import {
  type Board,
  type BoardComment,
  buildBoardComment,
  type FreehandStroke,
  type StoryStep,
  withoutCommentThread,
} from '@flowforge/shared';
import { describe, expect, it } from 'vitest';
import { createStore } from 'zustand/vanilla';

import { lineCrossesBoxes } from '@/components/editor/orthogonalRoutes';
import { codeBlockColors, codeLanguageLabel } from '@/lib/codeBlock';
import { groupThreads, threadActivity, unreadComments } from '@/lib/commentThreads';
import { buildFlowStory, detectFlows } from '@/lib/flowStories';
import { densifyPoints, eraseStrokePart } from '@/lib/freehandErase';
import { rankItems, scoreItem } from '@/lib/globalSearch';
import { NODE_ICONS } from '@/lib/icons';
import { measureImportGeometry, readabilitySpread, spreadForReadability } from '@/lib/importLayout';
import { lassoSelection, pointInPolygon } from '@/lib/lasso';
import { storyPathColor, storyPathSegments } from '@/lib/storyPath';
import { stackResizeFor } from '@/lib/swimlanes';
import { ARCHITECTURE_TEMPLATES } from '@/lib/systemDesignLibrary';
import { resolveExportBackground } from '@/lib/viewCommands';
import { type GraphState, graphStoreCreator } from '@/store/graphStore';

import { edge, lane, node } from './testFixtures';

function stroke(points: Array<[number, number]>): FreehandStroke {
  return { id: 's1', color: '#000000', width: 2, opacity: 1, highlighter: false, points };
}

describe('partial eraser', () => {
  it('adds points along long segments so a straight line can be cut', () => {
    const dense = densifyPoints(
      [
        [0, 0],
        [100, 0],
      ],
      10,
    );
    expect(dense.length).toBe(11);
    expect(dense[0]).toEqual([0, 0]);
    expect(dense[dense.length - 1]).toEqual([100, 0]);
  });

  it('splits a stroke in two around the erased spot, keeping the first id', () => {
    let next = 0;
    const pieces = eraseStrokePart(
      stroke([
        [0, 0],
        [200, 0],
      ]),
      [[100, 0]],
      10,
      () => `new-${++next}`,
    );
    expect(pieces).toHaveLength(2);
    expect(pieces?.[0].id).toBe('s1');
    expect(pieces?.[1].id).toBe('new-1');
    expect(Math.max(...(pieces?.[0].points.map((p) => p[0]) ?? []))).toBeLessThan(100);
    expect(Math.min(...(pieces?.[1].points.map((p) => p[0]) ?? []))).toBeGreaterThan(100);
  });

  it('returns null when the eraser misses and [] when everything is erased', () => {
    const line = stroke([
      [0, 0],
      [10, 0],
    ]);
    expect(eraseStrokePart(line, [[0, 500]], 10, () => 'x')).toBeNull();
    expect(eraseStrokePart(line, [[5, 0]], 30, () => 'x')).toEqual([]);
  });
});

describe('code block colours', () => {
  it('keeps the original dark look for the default colour', () => {
    expect(codeBlockColors(null).background).toBe('#020617');
    expect(codeBlockColors('#475569').background).toBe('#020617');
  });

  it('uses dark text on light boxes and light text on dark boxes', () => {
    expect(codeBlockColors('#fef3c7').code).toBe('#1e293b');
    expect(codeBlockColors('#1e3a8a').title).not.toBe('#0f172a');
  });

  it('labels languages, falling back to the raw value', () => {
    expect(codeLanguageLabel('sql')).toBe('SQL');
    expect(codeLanguageLabel(null)).toBeTruthy();
  });
});

describe('global search ranking', () => {
  it('requires every word and ranks title matches first', () => {
    expect(scoreItem({ title: 'Copy PNG to clipboard' }, 'copy png')).toBeGreaterThan(0);
    expect(scoreItem({ title: 'Copy PNG to clipboard' }, 'copy svg')).toBe(0);
    const ranked = rankItems(
      [{ title: 'Export settings', keywords: 'redis' }, { title: 'Redis cache' }],
      'redis',
      (item) => item,
      5,
    );
    expect(ranked[0].title).toBe('Redis cache');
  });

  it('understands everyday synonyms', () => {
    expect(scoreItem({ title: 'Copy PNG', keywords: 'image' }, 'screenshot')).toBeGreaterThan(0);
  });
});

describe('swimlane stack resize', () => {
  it('gives the other lanes of the stack the same x and width, skipping locked lanes', () => {
    const nodes = [
      lane('a', 0, 0, 1000, 200),
      lane('b', 0, 200, 1000, 200),
      { ...lane('c', 0, 400, 1000, 200), locked: true },
    ];
    const result = stackResizeFor(nodes, 'a', { x: -50, y: 0, width: 1300, height: 200 });
    expect(result.b).toEqual({ position: { x: -50, y: 200 }, width: 1300 });
    expect(result.c).toBeUndefined();
  });
});

describe('export background', () => {
  it('prefers the explicit choice and migrates the old grid switch', () => {
    expect(resolveExportBackground({ background: 'grid' }, 'dots')).toBe('grid');
    expect(resolveExportBackground({ showGrid: true }, 'dots')).toBe('dots');
    expect(resolveExportBackground({ showGrid: true }, 'lines')).toBe('grid');
    expect(resolveExportBackground({ showGrid: false }, 'dots')).toBe('plain');
    expect(resolveExportBackground(undefined, 'dots')).toBe('plain');
  });
});

describe('flow stories', () => {
  const at = (id: string, x: number, y: number) =>
    node(id, { title: id.toUpperCase(), position: { x, y } });

  it('finds each separate flow and ignores lanes and lone cards', () => {
    const nodes = [
      at('a', 0, 0),
      at('b', 300, 0),
      at('x', 0, 500),
      at('y', 300, 500),
      at('lonely', 900, 900),
      lane('lane', -100, -100),
    ];
    const flows = detectFlows(nodes, [edge('e1', 'a', 'b'), edge('e2', 'x', 'y')]);
    expect(flows.map((flow) => flow.id)).toEqual(['a', 'x']);
    expect(flows[0].name).toBe('Flow from A');
    expect(flows[1].nodeIds.sort()).toEqual(['x', 'y']);
  });

  it('tells the main path first, then the branch, and marks loops', () => {
    // start → decide → ok → done is the main path; decide → fix is a branch that loops back.
    const nodes = [
      at('start', 0, 0),
      at('decide', 300, 0),
      at('ok', 600, 0),
      at('done', 900, 0),
      at('fix', 300, 300),
    ];
    const edges = [
      edge('e1', 'start', 'decide'),
      edge('e2', 'decide', 'ok', { label: 'Yes' }),
      edge('e3', 'ok', 'done'),
      edge('e4', 'decide', 'fix', { label: 'No', style: 'dashed' }),
      edge('e5', 'fix', 'start', { label: 'Retry', style: 'dashed' }),
    ];
    const story = buildFlowStory(nodes, edges);
    const order = story.steps.map((step) => step.targetId);
    expect(order).toEqual(['start', 'e1', 'decide', 'e2', 'ok', 'e3', 'done', 'e4', 'fix', 'e5']);
    expect(story.steps[7].title).toContain('Branch from DECIDE');
    expect(story.steps[9].title).toContain('Back to START');
  });

  it('keeps to the given cards', () => {
    const nodes = [at('a', 0, 0), at('b', 300, 0), at('c', 600, 0)];
    const story = buildFlowStory(nodes, [edge('e1', 'a', 'b'), edge('e2', 'b', 'c')], {
      nodeIds: ['a', 'b'],
    });
    expect(story.steps.map((step) => step.targetId)).toEqual(['a', 'e1', 'b']);
  });
});

describe('template readability', () => {
  it('spreads cards so every label fits between connected cards', () => {
    const sheet = {
      name: 'T',
      nodes: [
        { id: 'a', title: 'A', shape: 'rectangle' as const, position: { x: 0, y: 0 } },
        { id: 'b', title: 'B', shape: 'rectangle' as const, position: { x: 220, y: 0 } },
      ],
      edges: [{ source: 'a', target: 'b', label: 'A fairly long connection label' }],
    };
    expect(readabilitySpread(sheet).x).toBeGreaterThan(1);
    const spread = spreadForReadability(sheet);
    const [a, b] = spread.nodes ?? [];
    // 200px wide cards: the gap now fits the label plus visible line on both sides.
    expect((b.position?.x ?? 0) - (a.position?.x ?? 0) - 200).toBeGreaterThan(200);
  });

  it('leaves roomy sheets alone', () => {
    const sheet = {
      name: 'T',
      nodes: [
        { id: 'a', title: 'A', shape: 'rectangle' as const, position: { x: 0, y: 0 } },
        { id: 'b', title: 'B', shape: 'rectangle' as const, position: { x: 800, y: 0 } },
      ],
      edges: [{ source: 'a', target: 'b', label: 'Short' }],
    };
    expect(spreadForReadability(sheet)).toBe(sheet);
  });

  it('builds every template into a valid, non-overlapping sheet', () => {
    const categories = new Set(ARCHITECTURE_TEMPLATES.map((template) => template.category));
    expect(categories.size).toBeGreaterThanOrEqual(8);
    expect(new Set(ARCHITECTURE_TEMPLATES.map((template) => template.id)).size).toBe(
      ARCHITECTURE_TEMPLATES.length,
    );
    for (const template of ARCHITECTURE_TEMPLATES) {
      const sheet = spreadForReadability(template.build());
      const ids = new Set((sheet.nodes ?? []).map((item) => item.id));
      expect(ids.size, template.id).toBe((sheet.nodes ?? []).length);
      for (const link of sheet.edges ?? []) {
        expect(ids.has(link.source) && ids.has(link.target), `${template.id} ${link.source}`).toBe(
          true,
        );
      }
      // Icons of the newer templates must come from the picker set (others fall back to a circle).
      const newer = [
        'Business Process',
        'People & HR',
        'Product & Planning',
        'Marketing',
        'Engineering Process',
      ];
      for (const item of newer.includes(template.category) ? (sheet.nodes ?? []) : []) {
        const icon = item.icon ?? 'Circle';
        expect(icon.startsWith('sd:') || icon in NODE_ICONS, `${template.id} ${icon}`).toBe(true);
      }
      expect(measureImportGeometry(sheet).overlaps, template.id).toBe(0);
    }
  });
});

describe('auto-layout clears stale bends', () => {
  function board(): Board {
    return {
      id: 'board-1',
      name: 'Test',
      description: '',
      tabColor: null,
      folder: null,
      freehandStrokes: [],
      versions: [],
      stories: [],
      comments: [],
      nodes: [node('a'), node('b'), node('c')],
      edges: [
        edge('ab', 'a', 'b', { controlPoint: { x: 5, y: 5 }, waypoints: [{ x: 1, y: 1 }] }),
        edge('bc', 'b', 'c', { controlPoint: { x: 5, y: 5 } }),
        edge('locked', 'a', 'b', { controlPoint: { x: 9, y: 9 }, locked: true }),
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
  }

  it('resets bends only where both ends moved, in one undo step', () => {
    const store = createStore<GraphState>()(graphStoreCreator);
    store.getState().loadBoard(board());
    store.getState().moveNodes({ a: { x: 10, y: 0 }, b: { x: 400, y: 0 } }, { clearBends: true });
    const byId = new Map(store.getState().edges.map((item) => [item.id, item]));
    expect(byId.get('ab')?.controlPoint).toBeNull();
    expect(byId.get('ab')?.waypoints).toBeNull();
    expect(byId.get('bc')?.controlPoint).toEqual({ x: 5, y: 5 });
    expect(byId.get('locked')?.controlPoint).toEqual({ x: 9, y: 9 });
    store.getState().undo();
    expect(store.getState().edges.find((item) => item.id === 'ab')?.controlPoint).toEqual({
      x: 5,
      y: 5,
    });
  });

  it('keeps bends on a plain move', () => {
    const store = createStore<GraphState>()(graphStoreCreator);
    store.getState().loadBoard(board());
    store.getState().moveNodes({ a: { x: 10, y: 0 }, b: { x: 400, y: 0 } });
    expect(store.getState().edges.find((item) => item.id === 'ab')?.controlPoint).toEqual({
      x: 5,
      y: 5,
    });
  });
});

describe('lasso selection', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];

  it('tests points against any shape', () => {
    expect(pointInPolygon({ x: 50, y: 50 }, square)).toBe(true);
    expect(pointInPolygon({ x: 150, y: 50 }, square)).toBe(false);
    // An L shape: the notch is outside.
    const lShape = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 40 },
      { x: 40, y: 40 },
      { x: 40, y: 100 },
      { x: 0, y: 100 },
    ];
    expect(pointInPolygon({ x: 80, y: 80 }, lShape)).toBe(false);
    expect(pointInPolygon({ x: 20, y: 80 }, lShape)).toBe(true);
  });

  it('picks cards by centre, containers only when enclosed, and edges between picked cards', () => {
    const items = [
      { id: 'in', x: 10, y: 10, width: 40, height: 20 },
      { id: 'half', x: 80, y: 80, width: 60, height: 60 },
      { id: 'out', x: 300, y: 300, width: 40, height: 20 },
      { id: 'lane', x: -10, y: -10, width: 120, height: 50, container: true },
    ];
    const edges = [
      { id: 'e1', source: 'in', target: 'half' },
      { id: 'e2', source: 'in', target: 'out' },
    ];
    const picked = lassoSelection(items, edges, square);
    // 'half' has its centre (110, 110) outside the square.
    expect(picked.nodeIds).toEqual(['in']);
    expect(picked.edgeIds).toEqual([]);
    const big = lassoSelection(items, edges, [
      { x: -50, y: -50 },
      { x: 200, y: -50 },
      { x: 200, y: 200 },
      { x: -50, y: 200 },
    ]);
    expect(big.nodeIds).toEqual(['in', 'half', 'lane']);
    expect(big.edgeIds).toEqual(['e1']);
  });

  it('needs at least three points', () => {
    expect(
      lassoSelection([{ id: 'a', x: 0, y: 0, width: 1, height: 1 }], [], square.slice(0, 2))
        .nodeIds,
    ).toEqual([]);
  });
});

describe('route around cards', () => {
  const box = { x: 100, y: 100, width: 100, height: 50 };
  it('detects a straight line through a card at any angle', () => {
    expect(lineCrossesBoxes({ x: 0, y: 0 }, { x: 300, y: 250 }, [box])).toBe(true);
    expect(lineCrossesBoxes({ x: 0, y: 0 }, { x: 300, y: 0 }, [box])).toBe(false);
    expect(lineCrossesBoxes({ x: 0, y: 125 }, { x: 90, y: 125 }, [box])).toBe(false);
    expect(lineCrossesBoxes({ x: 0, y: 125 }, { x: 400, y: 125 }, [box])).toBe(true);
  });
});

describe('comment threads', () => {
  const at = (id: string, createdAt: string, extra: Partial<BoardComment> = {}): BoardComment => ({
    id,
    targetType: 'node',
    targetId: 'n1',
    author: 'Ada',
    text: id,
    resolved: false,
    createdAt,
    ...extra,
  });

  it('replies take the thread place and attach to the first comment', () => {
    const root = at('root', '2026-01-01T00:00:00.000Z', {
      targetType: 'canvas',
      targetId: null,
      x: 10,
      y: 20,
    });
    const reply = at('r1', '2026-01-02T00:00:00.000Z', { parentId: 'root' });
    const built = buildBoardComment(
      [root, reply],
      { targetType: 'board', targetId: null, author: 'Bo', text: ' hi ', parentId: 'r1' },
      {
        id: 'r2',
        author: 'Bo',
        createdAt: '2026-01-03T00:00:00.000Z',
      },
    );
    expect(built).toMatchObject({
      parentId: 'root',
      targetType: 'canvas',
      x: 10,
      y: 20,
      text: 'hi',
    });
  });

  it('keeps the canvas spot of a new canvas comment and handles a missing parent', () => {
    const built = buildBoardComment(
      [],
      {
        targetType: 'canvas',
        targetId: null,
        x: 5,
        y: 6,
        author: 'A',
        text: 't',
        parentId: 'gone',
      },
      {
        id: 'c',
        author: 'A',
        createdAt: 'now',
      },
    );
    expect(built.x).toBe(5);
    expect(built.y).toBe(6);
    expect(built.parentId).toBeUndefined();
  });

  it('deleting the first comment deletes the replies', () => {
    const comments = [at('a', '1'), at('b', '2', { parentId: 'a' }), at('c', '3')];
    expect(withoutCommentThread(comments, 'a').map((comment) => comment.id)).toEqual(['c']);
    expect(withoutCommentThread(comments, 'b').map((comment) => comment.id)).toEqual(['a', 'c']);
  });

  it('groups replies under their thread, oldest first, and keeps orphans', () => {
    const threads = groupThreads([
      at('a', '1'),
      at('late', '5', { parentId: 'a' }),
      at('early', '3', { parentId: 'a' }),
      at('orphan', '4', { parentId: 'missing' }),
    ]);
    expect(threads.map((thread) => thread.root.id)).toEqual(['a', 'orphan']);
    expect(threads[0].replies.map((reply) => reply.id)).toEqual(['early', 'late']);
    expect(threadActivity(threads[0])).toBe('5');
  });

  it('counts only newer comments by other people as unread', () => {
    const comments = [
      at('old', '2026-01-01'),
      at('mine', '2026-03-01', { author: 'me' }),
      at('posted-here', '2026-03-01', { author: 'Reviewer' }),
      at('new', '2026-03-02'),
    ];
    const unread = unreadComments(comments, '2026-02-01', 'Me', new Set(['posted-here']));
    expect(unread.map((comment) => comment.id)).toEqual(['new']);
    expect(unreadComments(comments, undefined, 'Me', new Set())).toEqual([]);
  });
});

describe('story path on the canvas', () => {
  const step = (targetType: 'node' | 'edge', targetId: string): StoryStep => ({
    id: `${targetType}-${targetId}`,
    targetType,
    targetId,
    title: targetId,
    caption: '',
  });

  it('starts a new colour where a branch is told', () => {
    const edges = [
      edge('e1', 'start', 'decide'),
      edge('e2', 'decide', 'ok'),
      edge('e4', 'decide', 'fix'),
      edge('e5', 'fix', 'start'),
    ];
    const steps = [
      step('node', 'start'),
      step('edge', 'e1'),
      step('node', 'decide'),
      step('edge', 'e2'),
      step('node', 'ok'),
      step('edge', 'e4'),
      step('node', 'fix'),
      step('edge', 'e5'),
    ];
    expect(storyPathSegments(steps, edges)).toEqual([0, 0, 0, 0, 0, 1, 1, 1]);
    expect(storyPathColor(0)).not.toBe(storyPathColor(1));
  });

  it('treats consecutive connected cards as one path, either direction', () => {
    const edges = [edge('e1', 'a', 'b')];
    expect(
      storyPathSegments([step('node', 'b'), step('node', 'a'), step('node', 'c')], edges),
    ).toEqual([0, 0, 1]);
  });
});
