import type { Board } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';
import { createStore } from 'zustand/vanilla';

import {
  blockEdges,
  carriedNodeIds,
  containerMembers,
  expandBlockPositions,
  groupLayoutBlocks,
  keepInLanes,
  sameSizePatch,
  sizeableNodes,
} from '@/lib/containers';
import { computeTidyPositions } from '@/lib/layout';
import { type GraphState, graphStoreCreator } from '@/store/graphStore';

import { edge, lane, node } from './testFixtures';

function frame(id: string, x: number, y: number, width = 600, height = 400) {
  return node(id, { shape: 'frame', position: { x, y }, width, height });
}

describe('container membership', () => {
  it('a frame holds items whose centre is inside it', () => {
    const f = frame('f', 0, 0);
    const inside = node('in', { position: { x: 50, y: 50 } });
    // Top-left inside, but centre (650, 450) outside.
    const overhanging = node('over', { position: { x: 550, y: 400 } });
    // Top-left outside, centre (40, 40) inside.
    const poking = node('poke', { position: { x: -60, y: -10 } });
    const members = containerMembers(f, [f, inside, overhanging, poking]).map((n) => n.id);
    expect(members.sort()).toEqual(['in', 'poke']);
  });

  it('a frame never holds a bigger frame or a swimlane', () => {
    const small = frame('small', 100, 100, 200, 150);
    const big = frame('big', 0, 0, 800, 600);
    const l = lane('lane', 0, 0, 400, 300);
    expect(containerMembers(small, [small, big, l])).toEqual([]);
  });

  it('a swimlane holds items by the swimlane rule (top-left inside)', () => {
    const l = lane('lane', 0, 0);
    const a = node('a', { position: { x: 100, y: 50 } });
    const below = node('below', { position: { x: 100, y: 300 } });
    expect(containerMembers(l, [l, a, below]).map((n) => n.id)).toEqual(['a']);
  });
});

describe('carriedNodeIds', () => {
  it('follows nested containers and skips locked and already-moving items', () => {
    const l = lane('lane', 0, 0, 1200, 600);
    const f = frame('f', 100, 100, 400, 300);
    const inFrame = node('inFrame', { position: { x: 150, y: 150 } });
    const locked = node('locked', { position: { x: 700, y: 100 }, locked: true });
    const selected = node('selected', { position: { x: 800, y: 300 } });
    const outside = node('outside', { position: { x: 0, y: 900 } });
    const nodes = [l, f, inFrame, locked, selected, outside];
    expect(carriedNodeIds(['lane', 'selected'], nodes).sort()).toEqual(['f', 'inFrame']);
    expect(carriedNodeIds(['f'], nodes)).toEqual(['inFrame']);
    expect(carriedNodeIds(['inFrame'], nodes)).toEqual([]);
  });
});

describe('layout blocks', () => {
  const outer = frame('outer', 0, 0, 800, 600);
  const inner = frame('inner', 50, 50, 300, 200);
  const child = node('child', { position: { x: 80, y: 80 } });
  const free = node('free', { position: { x: 1000, y: 0 } });
  const all = [outer, inner, child, free];

  it('treats a frame and its contents (nested frames included) as one unit', () => {
    const blocks = groupLayoutBlocks(all, all);
    expect(blocks.units.map((n) => n.id).sort()).toEqual(['free', 'outer']);
    expect(
      blocks.members
        .get('outer')
        ?.map((n) => n.id)
        .sort(),
    ).toEqual(['child', 'inner']);
    expect(blocks.members.has('inner')).toBe(false);
  });

  it('a selected frame brings its unselected contents', () => {
    const blocks = groupLayoutBlocks([inner, free], all);
    expect(blocks.members.get('inner')?.map((n) => n.id)).toEqual(['child']);
  });

  it('moves contents by their frame offset', () => {
    const blocks = groupLayoutBlocks(all, all);
    const positions = expandBlockPositions(
      { outer: { x: 100, y: -20 }, free: { x: 0, y: 0 } },
      blocks,
      all,
    );
    expect(positions.inner).toEqual({ x: 150, y: 30 });
    expect(positions.child).toEqual({ x: 180, y: 60 });
    expect(positions.free).toEqual({ x: 0, y: 0 });
  });

  it('attributes edges to the frame and drops internal ones', () => {
    const blocks = groupLayoutBlocks(all, all);
    const edges = blockEdges(
      [edge('e1', 'child', 'free'), edge('e2', 'inner', 'child'), edge('e3', 'outer', 'free')],
      blocks,
    );
    expect(edges.map((e) => [e.source, e.target])).toEqual([['outer', 'free']]);
  });
});

describe('keepInLanes', () => {
  it('drops tidy moves that would cross a lane boundary', () => {
    const top = lane('top', 0, 0, 1200, 200);
    const bottom = lane('bottom', 0, 200, 1200, 200);
    const nearEdge = node('near', { position: { x: 100, y: 190 } });
    const free = node('free', { position: { x: 100, y: 50 } });
    const result = keepInLanes({ near: { x: 100, y: 208 }, free: { x: 104, y: 48 } }, [
      top,
      bottom,
      nearEdge,
      free,
    ]);
    expect(result).toEqual({ free: { x: 104, y: 48 } });
  });

  it('tidy keeps frame contents at their offset', () => {
    const f = frame('f', 3, 5, 400, 300);
    const child = node('child', { position: { x: 50, y: 60 } });
    const all = [f, child];
    const blocks = groupLayoutBlocks(all, all);
    const sizes = new Map([['f', { width: 400, height: 300 }]]);
    const positions = expandBlockPositions(computeTidyPositions(blocks.units, sizes), blocks, all);
    const dx = positions.f.x - f.position.x;
    const dy = positions.f.y - f.position.y;
    expect(positions.child).toEqual({ x: 50 + dx, y: 60 + dy });
  });
});

describe('make same size', () => {
  const sizes = new Map([
    ['a', { width: 200, height: 160 }],
    ['b', { width: 276, height: 120 }],
  ]);
  const sizeOf = (n: ReturnType<typeof node>) => sizes.get(n.id) ?? { width: 0, height: 0 };
  const a = node('a', { height: null });
  const b = node('b');

  it('matches the largest rendered width and/or height', () => {
    expect(sameSizePatch([a, b], 'width', sizeOf)).toEqual({ width: 276 });
    expect(sameSizePatch([a, b], 'height', sizeOf)).toEqual({ height: 160 });
    expect(sameSizePatch([a, b], 'both', sizeOf)).toEqual({ width: 276, height: 160 });
  });

  it('skips swimlanes and locked items', () => {
    const l = lane('l', 0, 0);
    const locked = node('locked', { locked: true });
    expect(sizeableNodes([a, l, locked, b]).map((n) => n.id)).toEqual(['a', 'b']);
  });
});

describe('nudging a container', () => {
  it('moves its contents in the same undo step', () => {
    const store = createStore<GraphState>()(graphStoreCreator);
    const board: Board = {
      id: 'board-1',
      name: 'Test board',
      description: '',
      tabColor: null,
      folder: null,
      freehandStrokes: [],
      versions: [],
      stories: [],
      comments: [],
      nodes: [
        frame('f', 0, 0),
        node('child', { position: { x: 50, y: 50 } }),
        node('locked', { position: { x: 300, y: 50 }, locked: true }),
      ],
      edges: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    store.getState().loadBoard(board);
    store.getState().setSelection({ nodeIds: ['f'], edgeIds: [] });
    store.getState().nudgeSelection(16, 0);
    const byId = (id: string) => store.getState().nodes.find((n) => n.id === id)?.position;
    expect(byId('f')).toEqual({ x: 16, y: 0 });
    expect(byId('child')).toEqual({ x: 66, y: 50 });
    expect(byId('locked')).toEqual({ x: 300, y: 50 });
    store.getState().undo();
    expect(byId('child')).toEqual({ x: 50, y: 50 });
  });
});
