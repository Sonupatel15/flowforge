import type { Board } from '@flowforge/shared';
import { getSmoothStepPath } from '@xyflow/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { computeEdgeEndpoints } from '@/components/editor/floatingEdge';
import { computeSmartRoute, simplifyPolyline } from '@/components/editor/orthogonalRoutes';
import { computeAutoLayout } from '@/lib/layout';
import {
  draggableSegments,
  exactAnchor,
  moveSegment,
  pathCornerPoints,
  pinRouteEnds,
  routeWaypoints,
  segmentHandlePoint,
} from '@/lib/orthogonalSegments';
import {
  computeSelfLoop,
  selfLoopPolyline,
  selfLoopReturnSide,
  selfLoopSide,
  selfLoopSize,
} from '@/lib/selfLoop';
import {
  detectSpacingRun,
  gapDeltaForDrag,
  gapHandles,
  positionsForGapDelta,
  type SpacingItem,
} from '@/lib/spacingHandles';
import { type GraphState, graphStoreCreator } from '@/store/graphStore';

import { edge, node } from './testFixtures';

const box = { x: 100, y: 100, width: 200, height: 100 };

describe('self-loop geometry', () => {
  it('leaves the top side and returns on the right side by default', () => {
    const loop = computeSelfLoop(box);
    expect(loop.side).toBe('top');
    expect(loop.start.y).toBe(100);
    expect(loop.start.x).toBeGreaterThan(100);
    expect(loop.start.x).toBeLessThan(300);
    expect(loop.end.x).toBe(300);
    expect(loop.end.y).toBeGreaterThan(100);
    expect(loop.end.y).toBeLessThan(200);
    // The apex sits outside the card, up and to the right of the corner.
    expect(loop.apex.x).toBeGreaterThan(300);
    expect(loop.apex.y).toBeLessThan(100);
    expect(loop.path.startsWith(`M ${loop.start.x},${loop.start.y} C`)).toBe(true);
  });

  it('turns to each side and returns on the next side clockwise', () => {
    expect(selfLoopReturnSide('top')).toBe('right');
    const right = computeSelfLoop(box, 'right');
    expect(right.start.x).toBe(300);
    expect(right.end.y).toBe(200);
    const bottom = computeSelfLoop(box, 'bottom');
    expect(bottom.start.y).toBe(200);
    expect(bottom.end.x).toBe(100);
    const left = computeSelfLoop(box, 'left');
    expect(left.start.x).toBe(100);
    expect(left.end.y).toBe(100);
    expect(left.apex.x).toBeLessThan(100);
    expect(left.apex.y).toBeLessThan(100);
  });

  it('scales with the card within bounds', () => {
    expect(selfLoopSize({ x: 0, y: 0, width: 20, height: 20 })).toBe(24);
    expect(selfLoopSize({ x: 0, y: 0, width: 1000, height: 1000 })).toBe(72);
    const small = computeSelfLoop({ x: 0, y: 0, width: 80, height: 60 });
    const large = computeSelfLoop({ x: 0, y: 0, width: 400, height: 300 });
    const reach = (loop: typeof small, corner: { x: number; y: number }): number =>
      Math.hypot(loop.apex.x - corner.x, loop.apex.y - corner.y);
    expect(reach(large, { x: 400, y: 0 })).toBeGreaterThan(reach(small, { x: 80, y: 0 }));
  });

  it('starts at side midpoints on round shapes and stays finite on empty boxes', () => {
    const circle = computeSelfLoop({ ...box, shape: 'circle' });
    expect(circle.start).toEqual({ x: 200, y: 100 });
    expect(circle.end).toEqual({ x: 300, y: 150 });
    const empty = computeSelfLoop({ x: 0, y: 0, width: 0, height: 0 });
    expect(Number.isFinite(empty.apex.x) && Number.isFinite(empty.apex.y)).toBe(true);
  });

  it('picks the side from pinned anchors', () => {
    expect(selfLoopSide(null, null)).toBe('top');
    expect(selfLoopSide({ side: 'bottom', offset: 0.5 }, null)).toBe('bottom');
    // A pinned end on the right side means the loop leaves the top.
    expect(selfLoopSide(null, { side: 'right', offset: 0.2 })).toBe('top');
  });

  it('samples the curve from start to end', () => {
    const loop = computeSelfLoop(box);
    const points = selfLoopPolyline(loop, 8);
    expect(points).toHaveLength(9);
    expect(points[0]).toEqual(loop.start);
    expect(points[8]).toEqual(loop.end);
  });
});

describe('orthogonal segment dragging', () => {
  const route = [
    { x: 0, y: 50 },
    { x: 100, y: 50 },
    { x: 100, y: 200 },
    { x: 300, y: 200 },
    { x: 300, y: 300 },
  ];

  it('offers only the middle segments', () => {
    const segments = draggableSegments(route);
    expect(segments.map((segment) => segment.index)).toEqual([1, 2]);
    expect(segments[0]).toMatchObject({ axis: 'x', mid: { x: 100, y: 125 } });
    expect(segments[1]).toMatchObject({ axis: 'y', mid: { x: 200, y: 200 } });
    expect(draggableSegments(route.slice(0, 3))).toEqual([]);
  });

  it('moves a segment perpendicular to itself and stretches its neighbours', () => {
    const moved = moveSegment(route, 2, 260);
    expect(moved).toEqual([
      { x: 0, y: 50 },
      { x: 100, y: 50 },
      { x: 100, y: 260 },
      { x: 300, y: 260 },
      { x: 300, y: 300 },
    ]);
    expect(moved).toHaveLength(route.length);
  });

  it('keeps the end segments pointing out of the cards', () => {
    // The last segment runs down from y 200 to 300: the moved segment stays at least 20 above it.
    expect(moveSegment(route, 2, 400)[3].y).toBe(280);
    // The first segment runs right from x 0: the vertical segment stays at least 20 to the right.
    expect(moveSegment(route, 1, -50)[1].x).toBe(20);
    expect(moveSegment(route, 0, 10)).toBe(route);
  });

  it('turns a dragged route into bend points and back', () => {
    expect(routeWaypoints(moveSegment(route, 2, 260))).toEqual([
      { x: 100, y: 50 },
      { x: 100, y: 260 },
      { x: 300, y: 260 },
    ]);
    const tooMany = Array.from({ length: 30 }, (_, index) => ({
      x: index * 10,
      y: index % 2 === 0 ? 0 : 10,
    }));
    expect(routeWaypoints(tooMany)).toBeNull();
  });

  it('keeps handles off the label', () => {
    const [segment] = draggableSegments(route);
    expect(segmentHandlePoint(route, segment, null)).toEqual(segment.mid);
    expect(segmentHandlePoint(route, segment, { x: 100, y: 125 })).toEqual({ x: 100, y: 162.5 });
  });

  it('reads the corners of a sharp smooth-step path', () => {
    const path = 'M0 50L 100,50Q 100,50 100,50L 100,200Q 100,200 100,200L300 200';
    expect(pathCornerPoints(path)).toEqual([
      { x: 0, y: 50 },
      { x: 100, y: 50 },
      { x: 100, y: 200 },
      { x: 300, y: 200 },
    ]);
  });

  it('pins the ends exactly where the line touches the cards', () => {
    const sourceBox = { x: -200, y: 0, width: 200, height: 100 };
    const targetBox = { x: 250, y: 300, width: 100, height: 80 };
    const pinned = pinRouteEnds(route, sourceBox, targetBox);
    expect(pinned?.sourceAnchor).toEqual({ side: 'right', offset: 0.5 });
    expect(pinned?.targetAnchor).toEqual({ side: 'top', offset: 0.5 });
    expect(exactAnchor(sourceBox, { x: 0, y: 33 })).toEqual({ side: 'right', offset: 0.33 });
  });

  it('lets the Smart router redraw a dragged route through its bend points', () => {
    const sourceBox = { x: 0, y: 0, width: 100, height: 60 };
    const targetBox = { x: 400, y: 300, width: 100, height: 60 };
    const original = computeSmartRoute(sourceBox, targetBox) ?? [];
    const segments = draggableSegments(original);
    expect(segments.length).toBeGreaterThan(0);
    const segment = segments[0];
    const moved = moveSegment(original, segment.index, segment.mid[segment.axis] + 40);
    const waypoints = routeWaypoints(moved) ?? [];
    const redrawn = computeSmartRoute(sourceBox, targetBox, null, null, [], waypoints);
    expect(redrawn).toEqual(simplifyPolyline(moved));
  });
});

describe('smooth-step segment drag', () => {
  it('becomes a Smart route with pinned ends that keeps the dragged shape', () => {
    const sourceBox = { x: 0, y: 0, width: 120, height: 60 };
    const targetBox = { x: 400, y: 250, width: 120, height: 60 };
    const ends = computeEdgeEndpoints(sourceBox, targetBox);
    const [path] = getSmoothStepPath({ ...ends, borderRadius: 0 });
    const corners = pathCornerPoints(path);
    const [segment] = draggableSegments(corners);
    expect(segment).toBeDefined();
    const moved = moveSegment(corners, segment.index, segment.mid[segment.axis] + 30);
    const pinned = pinRouteEnds(moved, sourceBox, targetBox);
    if (!pinned) throw new Error('expected a pinned route');
    const waypoints = routeWaypoints(pinned.points) ?? [];
    const redrawn = computeSmartRoute(
      sourceBox,
      targetBox,
      pinned.sourceAnchor,
      pinned.targetAnchor,
      [],
      waypoints,
    );
    expect(redrawn).toEqual(simplifyPolyline(pinned.points));
  });
});

describe('spacing handles', () => {
  const row: SpacingItem[] = [
    { id: 'c', x: 400, y: 10, width: 100, height: 50 },
    { id: 'a', x: 0, y: 0, width: 100, height: 60 },
    { id: 'b', x: 150, y: 20, width: 100, height: 60 },
  ];

  it('detects a row sorted along x with its gaps', () => {
    const run = detectSpacingRun(row);
    expect(run?.axis).toBe('x');
    expect(run?.items.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(run?.gaps).toEqual([50, 150]);
    expect(run?.crossStart).toBe(20);
    expect(run?.crossEnd).toBe(60);
  });

  it('detects a column and rejects overlaps, stairs and small selections', () => {
    const column = detectSpacingRun([
      { id: 'a', x: 0, y: 0, width: 100, height: 50 },
      { id: 'b', x: 20, y: 100, width: 100, height: 50 },
      { id: 'c', x: 10, y: 200, width: 100, height: 50 },
    ]);
    expect(column?.axis).toBe('y');
    expect(column?.gaps).toEqual([50, 50]);
    expect(detectSpacingRun(row.slice(0, 2))).toBeNull();
    expect(
      detectSpacingRun([
        { id: 'a', x: 0, y: 0, width: 100, height: 50 },
        { id: 'b', x: 50, y: 0, width: 100, height: 50 },
        { id: 'c', x: 300, y: 0, width: 100, height: 50 },
      ]),
    ).toBeNull();
    expect(
      detectSpacingRun([
        { id: 'a', x: 0, y: 0, width: 100, height: 50 },
        { id: 'b', x: 150, y: 100, width: 100, height: 50 },
        { id: 'c', x: 300, y: 200, width: 100, height: 50 },
      ]),
    ).toBeNull();
  });

  it('places a handle in the middle of each gap', () => {
    const run = detectSpacingRun(row);
    expect(run && gapHandles(run)).toEqual([
      { index: 0, x: 125, y: 40, gap: 50 },
      { index: 1, x: 325, y: 40, gap: 150 },
    ]);
  });

  it('changes every gap by the same amount, keeping the first card', () => {
    const run = detectSpacingRun(row);
    if (!run) throw new Error('expected a row');
    expect(positionsForGapDelta(run, 10)).toEqual({
      b: { x: 160, y: 20 },
      c: { x: 420, y: 10 },
    });
    // Gaps never go below zero.
    expect(positionsForGapDelta(run, -500)).toEqual({
      b: { x: 100, y: 20 },
      c: { x: 300, y: 10 },
    });
    expect(positionsForGapDelta(run, 0)).toEqual({});
  });

  it('makes the dragged handle follow the pointer', () => {
    const run = detectSpacingRun(row);
    if (!run) throw new Error('expected a row');
    // The second gap's handle moves by 1.5 gap changes.
    expect(gapDeltaForDrag(run, 1, 30)).toBe(20);
    expect(gapDeltaForDrag(run, 0, -1000)).toBe(-50);
  });
});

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

describe('graph store: self-loops and locked connections', () => {
  let store: StoreApi<GraphState>;
  let a: string;
  let b: string;

  beforeEach(() => {
    store = createStore<GraphState>()(graphStoreCreator);
    store.getState().loadBoard(emptyBoard());
    a = store.getState().addNode({ position: { x: 0, y: 0 }, title: 'A' })?.id ?? '';
    b = store.getState().addNode({ position: { x: 300, y: 0 }, title: 'B' })?.id ?? '';
  });

  it('creates a self-loop once and keeps via', () => {
    const loop = store.getState().addEdge({ source: a, target: a, via: b });
    expect(loop).toMatchObject({ source: a, target: a, via: b });
    expect(store.getState().addEdge({ source: a, target: a })).toBeNull();
    expect(store.getState().edges).toHaveLength(1);
  });

  it('keeps locked connections on delete and reports how many were skipped', () => {
    const ab = store.getState().addEdge({ source: a, target: b })?.id ?? '';
    const ba = store.getState().addEdge({ source: b, target: a, locked: true })?.id ?? '';
    expect(store.getState().deleteEdges([ab, ba])).toBe(1);
    expect(store.getState().edges.map((item) => item.id)).toEqual([ba]);

    store.getState().setSelection({ nodeIds: [], edgeIds: [ba] });
    expect(store.getState().deleteSelection()).toBe(1);
    expect(store.getState().edges).toHaveLength(1);
    expect(store.getState().selection.edgeIds).toEqual([ba]);
  });

  it('still removes a locked connection with a deleted card', () => {
    store.getState().addEdge({ source: a, target: b, locked: true });
    store.getState().setSelection({ nodeIds: [a], edgeIds: [] });
    expect(store.getState().deleteSelection()).toBe(0);
    expect(store.getState().edges).toHaveLength(0);
  });

  it('ignores edits to a locked connection except unlocking', () => {
    const id = store.getState().addEdge({ source: a, target: b, label: 'calls' })?.id ?? '';
    store.getState().updateEdge(id, { locked: true });
    const historyLength = store.getState().past.length;

    store.getState().updateEdge(id, { label: 'changed' });
    store.getState().updateEdge(id, { label: 'changed', locked: false });
    store.getState().updateEdge(id, { source: b, target: a });
    store.getState().updateEdge(id, { waypoints: [{ x: 1, y: 2 }] });
    expect(store.getState().edges[0]).toMatchObject({ label: 'calls', source: a, locked: true });
    expect(store.getState().past).toHaveLength(historyLength);

    store.getState().updateEdge(id, { locked: false });
    store.getState().updateEdge(id, { label: 'changed' });
    expect(store.getState().edges[0]).toMatchObject({ label: 'changed', locked: false });
  });

  it('applies bulk patches to unlocked connections only', () => {
    const ab = store.getState().addEdge({ source: a, target: b })?.id ?? '';
    const ba = store.getState().addEdge({ source: b, target: a, locked: true })?.id ?? '';
    store.getState().bulkUpdateEdges([ab, ba], { style: 'dashed' });
    expect(store.getState().edges.map((item) => item.style)).toEqual(['dashed', 'solid']);
    store.getState().bulkUpdateEdges([ab, ba], { locked: false });
    expect(store.getState().edges.every((item) => !item.locked)).toBe(true);
  });

  it('unlocks connections with unlock-all and copies them unlocked', () => {
    store.getState().addEdge({ source: a, target: b, locked: true });
    store.getState().duplicateNodes([a, b], 'Tester');
    expect(store.getState().edges.map((item) => Boolean(item.locked))).toEqual([true, false]);
    expect(store.getState().unlockAllNodes()).toBe(1);
    expect(store.getState().edges.some((item) => item.locked)).toBe(false);
  });
});

describe('self-loops in other graph code', () => {
  it('lays out a sheet with a self-loop', () => {
    const nodes = [node('a'), node('b', { position: { x: 300, y: 0 } })];
    const edges = [edge('aa', 'a', 'a'), edge('ab', 'a', 'b')];
    const positions = computeAutoLayout(nodes, edges, 'TB', new Map(), 1, () => ({
      width: 60,
      height: 20,
    }));
    expect(Object.keys(positions).sort()).toEqual(['a', 'b']);
  });
});
