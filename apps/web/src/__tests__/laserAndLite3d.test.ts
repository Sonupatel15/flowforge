import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatRemaining, isClosedStroke, targetAtPoint } from '@/lib/laserMarks';
import { buildScene, hitEdge, hitNode, projectScene, sceneRadius } from '@/lib/lite3d';
import { classify3DError } from '@/lib/webgl';
import { useLaserStore } from '@/store/laserStore';

import { lane, node } from './testFixtures';

/** A stand-in for a DOM element: `closest` answers for the React Flow classes it belongs to. */
function fakeElement(owners: Record<string, string>): Element {
  return {
    closest: (selector: string) => {
      const id = owners[selector];
      return id ? { getAttribute: (name: string) => (name === 'data-id' ? id : null) } : null;
    },
  } as unknown as Element;
}

describe('lightweight 3D view maths', () => {
  const nodes = [
    node('a', { position: { x: 0, y: 0 }, width: 200, height: 100, category: 'client' }),
    node('b', { position: { x: 400, y: 0 }, width: 200, height: 100, category: 'compute' }),
    lane('lane-1', -100, -100),
  ];

  it('leaves lanes out and centres the cards on the origin, with depth by category', () => {
    const scene = buildScene(nodes);
    expect(scene.map((point) => point.id)).toEqual(['a', 'b']);
    expect(scene[0].x + scene[1].x).toBeCloseTo(0);
    expect(scene[0].z).not.toBe(scene[1].z);
  });

  it('projects into the view and finds cards and connections under the pointer', () => {
    const scene = buildScene(nodes);
    const projected = projectScene(
      scene,
      { yaw: 0, pitch: 0, zoom: 1 },
      800,
      600,
      sceneRadius(scene),
    );
    for (const point of projected) {
      expect(point.sx).toBeGreaterThan(0);
      expect(point.sx).toBeLessThan(800);
    }
    const [a, b] = projected;
    expect(hitNode(projected, a.sx, a.sy, 10)).toBe('a');
    expect(hitNode(projected, 5, 5, 10)).toBeNull();
    const byId = new Map(projected.map((point) => [point.id, point]));
    const edges = [{ id: 'e1', source: 'a', target: 'b' }];
    expect(hitEdge(byId, edges, (a.sx + b.sx) / 2, (a.sy + b.sy) / 2)).toBe('e1');
    expect(hitEdge(byId, edges, (a.sx + b.sx) / 2, a.sy + 200)).toBeNull();
  });

  it('builds an empty scene for a sheet without cards', () => {
    expect(buildScene([lane('only', 0, 0)])).toEqual([]);
  });
});

describe('3D failure classification', () => {
  it('tells a stale code file apart from missing WebGL', () => {
    const stale = new TypeError('Failed to fetch dynamically imported module: /assets/Graph3D.js');
    expect(classify3DError(stale, 'webgl2')).toBe('stale-code');
    expect(classify3DError(new Error('Error creating WebGL context.'), 'webgl2')).toBe('webgl');
    expect(classify3DError(new Error('boom'), 'none')).toBe('webgl');
    expect(classify3DError(new Error('boom'), 'webgl2')).toBe('other');
  });
});

describe('laser marks helpers', () => {
  it('treats a line that comes back to its start as a loop', () => {
    const loop = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
      { x: 5, y: 10 },
    ];
    expect(isClosedStroke(loop, 40)).toBe(true);
    const line = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 200, y: 0 },
      { x: 300, y: 0 },
    ];
    expect(isClosedStroke(line, 40)).toBe(false);
    // A tiny scribble is not a loop.
    expect(
      isClosedStroke(
        [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
          { x: 2, y: 2 },
          { x: 0, y: 1 },
        ],
        40,
      ),
    ).toBe(false);
  });

  it('finds the card or arrow under the pointer, cards first', () => {
    const edgeEl = fakeElement({ '.react-flow__edge': 'e1' });
    const nodeEl = fakeElement({ '.react-flow__node': 'n1' });
    const canvas = fakeElement({});
    expect(targetAtPoint([canvas, edgeEl])).toEqual({ kind: 'edge', id: 'e1' });
    expect(targetAtPoint([canvas, edgeEl, nodeEl])).toEqual({ kind: 'node', id: 'n1' });
    expect(targetAtPoint([canvas])).toBeNull();
  });

  it('formats the time left as m:ss', () => {
    expect(formatRemaining(1_000 + 5 * 60_000, 1_000)).toBe('5:00');
    expect(formatRemaining(61_500, 0)).toBe('1:02');
    expect(formatRemaining(0, 10_000)).toBe('0:00');
  });
});

describe('laser store', () => {
  afterEach(() => {
    useLaserStore.setState({ marks: [], strokes: [], hover: null, keep: 0 });
    vi.restoreAllMocks();
  });

  it('toggles marks on click and clears everything', () => {
    const store = useLaserStore.getState();
    store.toggleMark({ kind: 'edge', id: 'e1' }, '#ff2a55');
    store.toggleMark({ kind: 'node', id: 'n1' }, '#06b6d4');
    expect(useLaserStore.getState().marks).toHaveLength(2);
    store.toggleMark({ kind: 'edge', id: 'e1' }, '#ff2a55');
    expect(useLaserStore.getState().marks.map((mark) => mark.id)).toEqual(['n1']);
    store.addStroke('s1', [{ x: 0, y: 0 }], '#ff2a55');
    store.clearAll();
    expect(useLaserStore.getState().marks).toEqual([]);
    expect(useLaserStore.getState().strokes).toEqual([]);
  });

  it('keeps marks until cleared, or drops them when the chosen time runs out', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Date, 'now').mockReturnValue(0);
    const store = useLaserStore.getState();
    store.mark([{ kind: 'node', id: 'forever' }], '#ff2a55');
    store.setKeep(5);
    store.mark([{ kind: 'node', id: 'timed' }], '#ff2a55');
    store.addStroke('s1', [{ x: 0, y: 0 }], '#ff2a55');
    expect(useLaserStore.getState().marks.find((mark) => mark.id === 'timed')?.expiresAt).toBe(
      5 * 60_000,
    );
    store.prune(5 * 60_000 - 1);
    expect(useLaserStore.getState().marks).toHaveLength(2);
    store.prune(5 * 60_000);
    expect(useLaserStore.getState().marks.map((mark) => mark.id)).toEqual(['forever']);
    expect(useLaserStore.getState().strokes).toEqual([]);
  });

  it('re-marking an item refreshes it instead of adding a duplicate', () => {
    const store = useLaserStore.getState();
    store.mark([{ kind: 'node', id: 'n1' }], '#ff2a55');
    store.mark([{ kind: 'node', id: 'n1' }], '#10b981');
    expect(useLaserStore.getState().marks).toEqual([
      { kind: 'node', id: 'n1', color: '#10b981', expiresAt: null },
    ]);
  });
});
