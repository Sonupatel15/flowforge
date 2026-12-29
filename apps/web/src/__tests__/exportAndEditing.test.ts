import type { Board, CreateBoardInput } from '@flowforge/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { computeEdgeEndpoints } from '@/components/editor/floatingEdge';
import { computeSpacing } from '@/components/editor/spacingGuides';
import { buildBoardExport, formatBytes, measureJsonFile } from '@/lib/boardFile';
import { buildMatcher, edgeReplacementPatch, findInGraph, nodeReplacementPatch } from '@/lib/findReplace';
import { measureImportGeometry, prepareImportedSheet, suggestedImportLayout } from '@/lib/importLayout';
import { computeTidyPositions } from '@/lib/layout';
import {
  decodeScene,
  embedPngText,
  embedSceneInSvgText,
  encodeScene,
  extractPngText,
  extractSceneFromSvgText,
  SCENE_KEYWORD,
} from '@/lib/sceneEmbed';
import { type GraphState, graphStoreCreator } from '@/store/graphStore';

import { edge, node } from './testFixtures';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function pngBytes(): Uint8Array {
  return Uint8Array.from(atob(TINY_PNG_BASE64), (char) => char.charCodeAt(0));
}

function emptyBoard(): Board {
  return {
    id: 'board-1',
    name: 'Test board',
    description: '',
    tabColor: null,
    folder: null,
    freehandStrokes: [],
    versions: [],
    stories: [],
    comments: [],
    nodes: [],
    edges: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('spacing guides', () => {
  const left = { x: 0, y: 0, width: 100, height: 100 };
  const right = { x: 400, y: 0, width: 100, height: 100 };

  it('marks equal gaps and offers the exact middle position', () => {
    // Gaps of 104 and 96 px: within the 8 px threshold, so the exact middle (x = 200) is offered.
    const dragged = { x: 204, y: 0, width: 100, height: 100 };
    const result = computeSpacing(dragged, [left, right], 8);
    expect(result.gaps).toHaveLength(2);
    expect(result.gaps.every((gap) => gap.equal)).toBe(true);
    expect(result.snap).toEqual({ x: 200, y: null });
  });

  it('does not snap when the gaps are clearly different', () => {
    const dragged = { x: 120, y: 0, width: 100, height: 100 };
    const result = computeSpacing(dragged, [left, right], 8);
    expect(result.gaps.some((gap) => gap.equal)).toBe(false);
    expect(result.snap.x).toBeNull();
  });

  it('ignores neighbours that do not share a row or column', () => {
    const far = { x: 400, y: 600, width: 100, height: 100 };
    const result = computeSpacing({ x: 152, y: 0, width: 100, height: 100 }, [far], 8);
    expect(result.gaps).toHaveLength(0);
  });
});

describe('tidy with even spacing', () => {
  it('evens out nearly-even gaps in a row', () => {
    const sizes = new Map(['a', 'b', 'c'].map((id) => [id, { width: 100, height: 100 }]));
    const nodes = [
      node('a', { position: { x: 0, y: 0 } }),
      node('b', { position: { x: 180, y: 0 } }),
      node('c', { position: { x: 400, y: 0 } }),
    ];
    const positions = computeTidyPositions(nodes, sizes, 16, 24, { equalizeSpacing: true });
    const x = (id: string): number => positions[id]?.x ?? nodes.find((n) => n.id === id)!.position.x;
    expect(Math.abs(x('a'))).toBeLessThanOrEqual(16);
    expect(x('b') - (x('a') + 100)).toBe(x('c') - (x('b') + 100));
  });

  it('keeps the default behaviour without options', () => {
    const nodes = [node('a', { position: { x: 0, y: 0 } }), node('b', { position: { x: 180, y: 0 } })];
    const sizes = new Map(['a', 'b'].map((id) => [id, { width: 100, height: 100 }]));
    const positions = computeTidyPositions(nodes, sizes);
    for (const position of Object.values(positions)) {
      expect(Math.abs(position.x) % 1).toBe(0);
    }
  });

  it('pushes overlapping items in a row apart with minGap', () => {
    const sizes = new Map(['a', 'b'].map((id) => [id, { width: 100, height: 100 }]));
    const nodes = [node('a', { position: { x: 0, y: 0 } }), node('b', { position: { x: 60, y: 0 } })];
    const positions = computeTidyPositions(nodes, sizes, 16, 24, { minGap: 32 });
    const bx = positions.b?.x ?? 60;
    const ax = positions.a?.x ?? 0;
    expect(bx - (ax + 100)).toBeGreaterThanOrEqual(32);
  });
});

describe('find & replace', () => {
  it('returns no matcher for empty, invalid or empty-matching patterns', () => {
    const plain = { caseSensitive: false, wholeWord: false, regex: false };
    expect(buildMatcher('', plain)).toBeNull();
    expect(buildMatcher('(', { ...plain, regex: true })).toBeNull();
    expect(buildMatcher('x*', { ...plain, regex: true })).toBeNull();
    expect(buildMatcher('a.b', plain)?.test('axb')).toBe(false);
  });

  it('finds text in node fields, list items and connection labels', () => {
    const matcher = buildMatcher('order', { caseSensitive: false, wholeWord: false, regex: false })!;
    const nodes = [
      node('api', { title: 'Order API', inputs: ['order request'] }),
      node('db', { title: 'Database' }),
    ];
    const edges = [edge('e1', 'api', 'db', { label: 'writes orders' })];
    const matches = findInGraph(nodes, edges, matcher);
    expect(matches.map((match) => match.field).sort()).toEqual(['Inputs', 'Label', 'Title']);
    expect(matches.find((match) => match.kind === 'edge')?.name).toBe('Order API → Database');
  });

  it('builds patches and never empties a title', () => {
    const whole = { caseSensitive: true, wholeWord: true, regex: false };
    const matcher = buildMatcher('API', whole)!;
    const patch = nodeReplacementPatch(node('n', { title: 'API', tags: ['API', 'web'] }), matcher, '');
    expect(patch).toEqual({ tags: ['web'] });
    const edgePatch = edgeReplacementPatch(edge('e', 'a', 'b', { label: 'API call' }), matcher, 'RPC');
    expect(edgePatch).toEqual({ label: 'RPC call' });
    expect(nodeReplacementPatch(node('m', { title: 'Mapping' }), matcher, 'x')).toBeNull();
  });
});

describe('lossless JSON export', () => {
  const board = {
    ...emptyBoard(),
    folder: 'Platform',
    locked: true,
    tabColor: '#0ea5e9',
    nodes: [
      node('a', { imageUrl: 'data:image/png;base64,AAAA', icon: 'data:image/png;base64,BBBB' }),
      node('b'),
      node('c'),
    ],
    edges: [edge('ab', 'a', 'b'), edge('bc', 'b', 'c')],
    comments: [
      { id: 'c1', targetType: 'node' as const, targetId: 'c', author: 'x', text: 'hi', resolved: false, createdAt: '2026-01-01T00:00:00.000Z' },
    ],
  };

  it('keeps sheet settings such as folder, tab colour and lock', () => {
    const file = buildBoardExport(board);
    expect(file.board).toMatchObject({ id: 'board-1', folder: 'Platform', locked: true, tabColor: '#0ea5e9' });
  });

  it('exports only the selection with the connections between selected items', () => {
    const file = buildBoardExport(board, { nodeIds: ['a', 'b'] });
    expect(file.board.nodes?.map((n) => n.id)).toEqual(['a', 'b']);
    expect(file.board.edges?.map((e) => e.id)).toEqual(['ab']);
    expect(file.board.comments).toEqual([]);
  });

  it('can strip embedded images', () => {
    const file = buildBoardExport(board, { includeImages: false });
    const first = file.board.nodes?.[0];
    expect(first?.imageUrl).toBeNull();
    expect(first?.icon?.startsWith('data:')).toBe(false);
  });

  it('measures size and contents', () => {
    const file = buildBoardExport(board);
    const text = JSON.stringify(file);
    const stats = measureJsonFile(text, [file.board]);
    expect(stats.bytes).toBe(new TextEncoder().encode(text).length);
    expect(stats).toMatchObject({ sheets: 1, nodes: 3, edges: 2, comments: 1 });
    expect(stats.images).toBeGreaterThan(0);
    expect(formatBytes(2048)).toBe('2.0 KB');
  });
});

describe('embedded scene in images', () => {
  it('round-trips text through a PNG tEXt chunk', () => {
    const embedded = embedPngText(pngBytes(), SCENE_KEYWORD, 'hello scene');
    expect(extractPngText(embedded, SCENE_KEYWORD)).toBe('hello scene');
    expect(extractPngText(pngBytes(), SCENE_KEYWORD)).toBeNull();
  });

  it('round-trips through SVG metadata', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect/></svg>';
    const withScene = embedSceneInSvgText(svg, 'payload-123');
    expect(extractSceneFromSvgText(withScene)).toBe('payload-123');
    expect(extractSceneFromSvgText(svg)).toBeNull();
  });

  it('encodes and decodes scene JSON', async () => {
    const json = JSON.stringify({ format: 'flowforge-board', board: { name: 'Ä sheet', nodes: [] } });
    expect(await decodeScene(await encodeScene(json))).toBe(json);
  });
});

describe('import layout', () => {
  function sheet(nodes: CreateBoardInput['nodes'], edges: CreateBoardInput['edges'] = []): CreateBoardInput {
    return { name: 'Imported', nodes, edges } as CreateBoardInput;
  }

  it('detects stacked nodes and suggests a layout', () => {
    const stacked = sheet([
      node('a', { position: { x: 0, y: 0 } }),
      node('b', { position: { x: 0, y: 0 } }),
      node('c', { position: { x: 0, y: 0 } }),
    ]);
    expect(measureImportGeometry(stacked).overlaps).toBeGreaterThan(0);
    expect(suggestedImportLayout(stacked)).not.toBe('keep');
  });

  it('keeps clean layouts as they are', () => {
    const clean = sheet([node('a', { position: { x: 0, y: 0 } }), node('b', { position: { x: 400, y: 0 } })]);
    expect(suggestedImportLayout(clean)).toBe('keep');
  });

  it('lays out nodes so they no longer overlap', () => {
    const stacked = sheet(
      [node('a', { position: { x: 0, y: 0 } }), node('b', { position: { x: 0, y: 0 } })],
      [edge('ab', 'a', 'b')],
    );
    const prepared = prepareImportedSheet(stacked, { layout: 'TB', fitContainers: false });
    expect(measureImportGeometry(prepared).overlaps).toBe(0);
  });
});

describe('locking and inserting in the graph store', () => {
  let store: StoreApi<GraphState>;

  beforeEach(() => {
    store = createStore<GraphState>()(graphStoreCreator);
    store.getState().loadBoard({
      ...emptyBoard(),
      nodes: [node('a', { locked: true }), node('b'), node('c', { locked: true })],
      edges: [edge('ab', 'a', 'b')],
    });
  });

  it('keeps locked nodes when deleting a selection and reports them', () => {
    store.getState().selectAll();
    const skipped = store.getState().deleteSelection();
    expect(skipped).toBe(2);
    expect(store.getState().nodes.map((n) => n.id).sort()).toEqual(['a', 'c']);
  });

  it('unlocks every locked node', () => {
    expect(store.getState().unlockAllNodes()).toBe(2);
    expect(store.getState().nodes.every((n) => !n.locked)).toBe(true);
  });

  it('inserts copies with fresh ids and re-wired connections as one undo step', () => {
    const { nodes, edges } = store.getState();
    const toCopy = nodes.filter((n) => n.id === 'a' || n.id === 'b').map(({ boardId: _b, updatedAt: _u, ...n }) => n);
    const edgeCopies = edges.map(({ boardId: _b, updatedAt: _u, ...e }) => e);
    const ids = store.getState().insertElements(toCopy, edgeCopies);
    expect(ids).toHaveLength(2);
    expect(ids).not.toContain('a');
    const newEdge = store.getState().edges.find((e) => e.id !== 'ab');
    expect(newEdge && ids.includes(newEdge.source) && ids.includes(newEdge.target)).toBe(true);
    store.getState().undo();
    expect(store.getState().nodes).toHaveLength(3);
  });

  it('duplicates locked nodes as unlocked copies', () => {
    store.getState().duplicateNodes(['a'], 'tester');
    const copy = store.getState().nodes.find((n) => n.title === 'a (copy)');
    expect(copy?.locked).toBe(false);
  });
});

describe('connection endpoints on shape outlines', () => {
  const target = { x: 600, y: 600, width: 100, height: 100 };

  it('ends on the circle, not the bounding-box corner', () => {
    const circle = { x: 0, y: 0, width: 100, height: 100, shape: 'circle' };
    const params = computeEdgeEndpoints(circle, target);
    const distance = Math.hypot(params.sourceX - 50, params.sourceY - 50);
    expect(distance).toBeCloseTo(50, 5);
  });

  it('ends on the diamond edge', () => {
    const diamond = { x: 0, y: 0, width: 200, height: 100, shape: 'diamond' };
    const params = computeEdgeEndpoints(diamond, { ...target, y: 0 });
    // Straight to the right: the diamond's right tip.
    expect(params.sourceX).toBeCloseTo(200, 5);
    expect(params.sourceY).toBeCloseTo(50, 5);
    const diagonal = computeEdgeEndpoints(diamond, target);
    const dx = Math.abs(diagonal.sourceX - 100) / 100;
    const dy = Math.abs(diagonal.sourceY - 50) / 50;
    expect(dx + dy).toBeCloseTo(1, 5);
    expect(diagonal.sourcePosition).toBe('bottom');
  });

  it('ends on the hexagon top edge or slanted side', () => {
    const hexagon = { x: 0, y: 0, width: 200, height: 100, shape: 'hexagon' };
    const up = computeEdgeEndpoints(hexagon, { x: 50, y: -600, width: 100, height: 100 });
    expect(up.sourceY).toBeCloseTo(0, 5);
    const right = computeEdgeEndpoints(hexagon, { ...target, y: 0 });
    expect(right.sourceX).toBeCloseTo(200, 5);
  });

  it('keeps rectangles unchanged', () => {
    const rect = { x: 0, y: 0, width: 100, height: 100 };
    const params = computeEdgeEndpoints(rect, target);
    expect([params.sourceX, params.sourceY]).toEqual([100, 100]);
  });
});
