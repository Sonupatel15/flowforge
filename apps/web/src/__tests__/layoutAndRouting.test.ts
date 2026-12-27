import { describe, expect, it } from 'vitest';

import { computeLShapeRoute } from '@/components/editor/floatingEdge';
import {
  buildRoundedPolylinePath,
  computeSmartRoute,
  computeZShapeRoute,
  polylineCrossesBoxes,
} from '@/components/editor/orthogonalRoutes';
import { computePackedPositions, computeTidyPositions } from '@/lib/layout';
import { describeReactors } from '@/lib/reactions';

import { node } from './testFixtures';

describe('L-shaped connections', () => {
  const source = { x: 0, y: 0, width: 200, height: 100 };
  const belowRight = { x: 400, y: 300, width: 200, height: 100 };

  it('bends once with axis-aligned legs, whichever way the nodes sit', () => {
    const route = computeLShapeRoute(source, belowRight);
    expect(route).not.toBeNull();
    // Wider than tall: leave the source to the right, drop into the target from the top.
    expect(route).toEqual({
      sourceX: 200,
      sourceY: 50,
      cornerX: 500,
      cornerY: 50,
      targetX: 500,
      targetY: 300,
    });

    const aboveLeft = computeLShapeRoute(belowRight, source);
    expect(aboveLeft?.sourceY).toBe(aboveLeft?.cornerY);
    expect(aboveLeft?.cornerX).toBe(aboveLeft?.targetX);
  });

  it('flips to the corner nearest a dragged handle', () => {
    const flipped = computeLShapeRoute(source, belowRight, null, null, { x: 100, y: 400 });
    expect([flipped?.cornerX, flipped?.cornerY]).toEqual([100, 350]);
    expect([flipped?.sourceX, flipped?.sourceY]).toEqual([100, 100]);
    expect([flipped?.targetX, flipped?.targetY]).toEqual([400, 350]);
  });

  it('follows a pinned source side', () => {
    const route = computeLShapeRoute(source, belowRight, { side: 'bottom', offset: 0.5 }, null);
    expect([route?.sourceX, route?.sourceY]).toEqual([100, 100]);
    expect(route?.cornerX).toBe(100);
  });

  it('gives up when the boxes overlap too much for a single bend', () => {
    const overlapping = { x: 50, y: 150, width: 200, height: 100 };
    expect(computeLShapeRoute(source, overlapping)).toBeNull();
  });

  it('draws a path ending exactly at both endpoints', () => {
    const route = computeLShapeRoute(source, belowRight);
    if (!route) throw new Error('expected a route');
    const [path] = buildRoundedPolylinePath([
      { x: route.sourceX, y: route.sourceY },
      { x: route.cornerX, y: route.cornerY },
      { x: route.targetX, y: route.targetY },
    ]);
    expect(path.startsWith('M 200,50 ')).toBe(true);
    expect(path.endsWith('L 500,300')).toBe(true);
  });
});

describe('Z-shaped connections', () => {
  const source = { x: 0, y: 0, width: 200, height: 100 };
  const target = { x: 600, y: 300, width: 200, height: 100 };

  it('bends twice with the middle segment half-way by default', () => {
    const route = computeZShapeRoute(source, target);
    expect(route?.orientation).toBe('hvh');
    expect(route?.points).toEqual([
      { x: 200, y: 50 },
      { x: 400, y: 50 },
      { x: 400, y: 350 },
      { x: 600, y: 350 },
    ]);
  });

  it('moves the middle segment to a dragged point', () => {
    const route = computeZShapeRoute(source, target, null, null, { x: 520, y: 0 });
    expect(route?.points[1]).toEqual({ x: 520, y: 50 });
    expect(route?.points[2]).toEqual({ x: 520, y: 350 });
  });

  it('shifts the middle segment off a card sitting half-way', () => {
    const blocker = { x: 360, y: 150, width: 80, height: 80 };
    const route = computeZShapeRoute(source, target, null, null, null, [blocker]);
    expect(route).not.toBeNull();
    expect(polylineCrossesBoxes(route?.points ?? [], [blocker])).toBe(false);
  });
});

describe('smart routing', () => {
  const source = { x: 0, y: 0, width: 100, height: 60 };
  const target = { x: 600, y: 0, width: 100, height: 60 };

  it('goes straight when nothing is in the way', () => {
    expect(computeSmartRoute(source, target)).toEqual([
      { x: 100, y: 30 },
      { x: 600, y: 30 },
    ]);
  });

  it('goes around a card in the way with right angles and a clear margin', () => {
    const blocker = { x: 300, y: -40, width: 80, height: 140 };
    const route = computeSmartRoute(source, target, null, null, [blocker]);
    expect(route).not.toBeNull();
    const points = route ?? [];
    expect(points[0]).toEqual({ x: 100, y: 30 });
    expect(points[points.length - 1]).toEqual({ x: 600, y: 30 });
    expect(polylineCrossesBoxes(points, [blocker])).toBe(false);
    for (let index = 1; index < points.length; index += 1) {
      const a = points[index - 1];
      const b = points[index];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  });
});

describe('pack layout', () => {
  const size = { width: 100, height: 100 };
  const nodes = Array.from({ length: 9 }, (_, index) =>
    node(`n${index}`, { position: { x: index * 1000, y: 0 } }),
  );
  const sizes = new Map(nodes.map((candidate) => [candidate.id, size]));

  function bounds(positions: Record<string, { x: number; y: number }>): {
    width: number;
    height: number;
  } {
    const all = Object.values(positions);
    const xs = all.map((p) => p.x);
    const ys = all.map((p) => p.y);
    return {
      width: Math.max(...xs) + size.width - Math.min(...xs),
      height: Math.max(...ys) + size.height - Math.min(...ys),
    };
  }

  it('packs into a square grid starting at the origin', () => {
    const positions = computePackedPositions(nodes, 1, { x: 10, y: 20 }, sizes, 50);
    expect(positions.n0).toEqual({ x: 10, y: 20 });
    expect(positions.n4).toEqual({ x: 160, y: 170 });
    const box = bounds(positions);
    expect(box.width).toBe(box.height);
  });

  it('follows a wide aspect ratio with more columns than rows', () => {
    const box = bounds(computePackedPositions(nodes, 16 / 9, { x: 0, y: 0 }, sizes, 50));
    expect(box.width).toBeGreaterThan(box.height);
  });

  it('never overlaps nodes of different sizes', () => {
    const mixed = new Map(sizes);
    mixed.set('n0', { width: 300, height: 220 });
    const positions = computePackedPositions(nodes, 1, { x: 0, y: 0 }, mixed, 40);
    const rects = nodes.map((candidate) => ({
      ...positions[candidate.id],
      ...(mixed.get(candidate.id) ?? size),
    }));
    for (const a of rects) {
      for (const b of rects) {
        if (a === b) continue;
        const overlap =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        expect(overlap).toBe(false);
      }
    }
  });
});

describe('tidy up', () => {
  const size = { width: 100, height: 60 };
  const sizes = new Map(['a', 'b', 'c', 'far'].map((id) => [id, size]));

  it('lines nearly-aligned items up on a shared grid row and moves them only slightly', () => {
    const nodes = [
      node('a', { position: { x: 3, y: 101 } }),
      node('b', { position: { x: 205, y: 110 } }),
      node('c', { position: { x: 398, y: 95 } }),
      node('far', { position: { x: 600, y: 400 } }),
    ];
    const positions = computeTidyPositions(nodes, sizes);
    const centerY = (id: string): number =>
      (positions[id]?.y ?? nodes.find((n) => n.id === id)?.position.y ?? 0) + size.height / 2;
    expect(centerY('a')).toBe(centerY('b'));
    expect(centerY('b')).toBe(centerY('c'));
    expect(centerY('a') % 16).toBe(0);
    for (const candidate of nodes) {
      const next = positions[candidate.id] ?? candidate.position;
      expect(Math.abs(next.x - candidate.position.x)).toBeLessThanOrEqual(16);
      expect(Math.abs(next.y - candidate.position.y)).toBeLessThanOrEqual(16);
    }
    expect(centerY('far')).not.toBe(centerY('a'));
  });

  it('returns nothing when everything is already tidy', () => {
    // Centre (48, 32) already sits on the 16px grid.
    const tidy = [node('a', { position: { x: -2, y: 2 } })];
    expect(computeTidyPositions(tidy, sizes)).toEqual({});
  });
});

describe('who reacted', () => {
  it('lists names, repeat votes and older unnamed votes', () => {
    expect(describeReactors(4, ['Asha', 'Ben', 'Asha'])).toBe('Asha ×2, Ben and 1 earlier vote');
    expect(describeReactors(1, ['Asha'])).toBe('Asha');
    expect(describeReactors(3)).toBe('3 earlier votes');
  });
});
