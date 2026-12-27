import { describe, expect, it } from 'vitest';

import {
  computeBridges,
  estimateLabelSize,
  pickCardAt,
  placeLabelClear,
  pointAlongPolyline,
  segmentCrossing,
  straightRunWithHops,
  waypointInsertIndex,
} from '@/components/editor/edgeGeometry';
import { buildRoundedPolylinePath, computeSmartRoute } from '@/components/editor/orthogonalRoutes';

describe('line bridges', () => {
  const horizontal = {
    id: 'a',
    points: [
      { x: 0, y: 50 },
      { x: 200, y: 50 },
    ],
  };
  const vertical = {
    id: 'b',
    points: [
      { x: 100, y: 0 },
      { x: 100, y: 200 },
    ],
  };

  it('finds where two segments cross, ignoring meetings at their ends', () => {
    expect(
      segmentCrossing({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }),
    ).toEqual({ x: 5, y: 5 });
    expect(
      segmentCrossing({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 }),
    ).toBeNull();
    // Touching right at an end does not count as a crossing.
    expect(
      segmentCrossing({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 1, y: -50 }, { x: 1, y: 50 }, 10),
    ).toBeNull();
  });

  it('puts the hop on the horizontal line only, whatever the ids', () => {
    expect(computeBridges(horizontal, [vertical])).toEqual([{ segment: 0, x: 100, y: 50 }]);
    expect(computeBridges(vertical, [horizontal])).toEqual([]);
    const renamed = { ...horizontal, id: 'z' };
    expect(computeBridges(renamed, [vertical])).toHaveLength(1);
  });

  it('breaks ties between two diagonal lines by id', () => {
    const one = {
      id: 'one',
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 90 },
      ],
    };
    const two = {
      id: 'two',
      points: [
        { x: 0, y: 90 },
        { x: 100, y: 0 },
      ],
    };
    const hopsOne = computeBridges(one, [two]).length;
    const hopsTwo = computeBridges(two, [one]).length;
    expect(hopsOne + hopsTwo).toBe(1);
    expect(hopsTwo).toBe(1); // 'two' > 'one'
  });

  it('draws an arc for each hop on a straight run', () => {
    const path = straightRunWithHops({ x: 0, y: 0 }, { x: 100, y: 0 }, [{ x: 50, y: 0 }], 5);
    expect(path).toBe(' L 45,0 A 5 5 0 0 1 55,0 L 100,0');
    // A hop that is not on the run (stale) is ignored.
    expect(straightRunWithHops({ x: 0, y: 0 }, { x: 100, y: 0 }, [{ x: 50, y: 20 }])).toBe(
      ' L 100,0',
    );
  });

  it('adds hops to rounded polylines without changing the plain path', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const [plain] = buildRoundedPolylinePath(points, 10);
    expect(plain).toBe('M 0,0 L 90,0 Q 100,0 100,10 L 100,100');
    const [bridged] = buildRoundedPolylinePath(points, 10, undefined, [
      { segment: 1, x: 100, y: 50 },
    ]);
    expect(bridged).toContain('A 5 5 0 0 1 100,55');
  });
});

describe('readable labels', () => {
  const size = { width: 80, height: 24 };

  it('keeps the default spot when no card is under it', () => {
    const anchor = { x: 0, y: 0 };
    expect(
      placeLabelClear({ anchor, size, boxes: [{ x: 300, y: 300, width: 50, height: 50 }] }),
    ).toBe(anchor);
  });

  it('slides the label along a polyline to a clear spot', () => {
    const polyline = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
    ];
    const card = { x: 440, y: -40, width: 120, height: 80 };
    const placed = placeLabelClear({ anchor: { x: 500, y: 0 }, size, boxes: [card], polyline });
    expect(placed.y).toBe(0);
    expect(
      placed.x < card.x - size.width / 2 || placed.x > card.x + card.width + size.width / 2,
    ).toBe(true);
  });

  it('steps sideways when the whole line is covered', () => {
    const card = { x: -100, y: -20, width: 200, height: 40 };
    const placed = placeLabelClear({
      anchor: { x: 0, y: 0 },
      size,
      boxes: [card],
      direction: { x: 1, y: 0 },
    });
    expect(placed.x).toBe(0);
    expect(Math.abs(placed.y)).toBeGreaterThan(20 + size.height / 2);
  });

  it('estimates a label size from its text', () => {
    expect(estimateLabelSize(['abc']).height).toBe(25);
    expect(estimateLabelSize(['x'.repeat(500)]).width).toBe(240);
  });

  it('finds points along a polyline by length', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    expect(pointAlongPolyline(line, 0.5)).toEqual({ x: 100, y: 0 });
    expect(pointAlongPolyline(line, 0.75)).toEqual({ x: 100, y: 50 });
  });
});

describe('waypoints for Smart lines', () => {
  const source = { x: 0, y: 0, width: 100, height: 60 };
  const target = { x: 400, y: 0, width: 100, height: 60 };

  it('routes through every waypoint in order with right angles', () => {
    const waypoints = [
      { x: 200, y: 200 },
      { x: 300, y: -150 },
    ];
    const route = computeSmartRoute(source, target, null, null, [], waypoints);
    expect(route).not.toBeNull();
    const points = route ?? [];
    const onRoute = (target: { x: number; y: number }): boolean =>
      points.some((point, index) => {
        const next = points[index + 1];
        if (!next) return point.x === target.x && point.y === target.y;
        const withinX =
          Math.min(point.x, next.x) <= target.x && target.x <= Math.max(point.x, next.x);
        const withinY =
          Math.min(point.y, next.y) <= target.y && target.y <= Math.max(point.y, next.y);
        return withinX && withinY;
      });
    expect(waypoints.every(onRoute)).toBe(true);
    for (let index = 1; index < points.length; index += 1) {
      const a = points[index - 1];
      const b = points[index];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  });

  it('routes the same as before without waypoints', () => {
    expect(computeSmartRoute(source, target, null, null, [], [])).toEqual(
      computeSmartRoute(source, target),
    );
  });

  it('inserts a new waypoint in route order', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
    ];
    const waypoints = [
      { x: 50, y: 0 },
      { x: 250, y: 0 },
    ];
    expect(waypointInsertIndex(route, waypoints, { x: 150, y: 0 })).toBe(1);
    expect(waypointInsertIndex(route, waypoints, { x: 10, y: 0 })).toBe(0);
    expect(waypointInsertIndex(route, waypoints, { x: 290, y: 0 })).toBe(2);
  });
});

describe('reconnecting a dragged end', () => {
  it('picks the smallest card under the pointer', () => {
    const cards = [
      { id: 'big', box: { x: 0, y: 0, width: 500, height: 500 } },
      { id: 'small', box: { x: 100, y: 100, width: 50, height: 50 } },
    ];
    expect(pickCardAt(cards, { x: 120, y: 120 })?.id).toBe('small');
    expect(pickCardAt(cards, { x: 300, y: 300 })?.id).toBe('big');
    expect(pickCardAt(cards, { x: 900, y: 900 })).toBeNull();
  });
});
