import type { Position, RoleNode } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import type { NodeSize } from '@/lib/layout';
import { computeRadialLayout } from '@/lib/layoutAlgorithms/radial';
import { computeSwimlaneLayout } from '@/lib/layoutAlgorithms/swimlane';
import { LANE_HEADER_WIDTH, LANE_PADDING } from '@/lib/swimlanes';

import { edge, lane, node } from './testFixtures';

const SIZE: NodeSize = { width: 200, height: 100 };

function sizesFor(nodes: RoleNode[]): Map<string, NodeSize> {
  return new Map(
    nodes.map((item) => [item.id, { width: item.width ?? SIZE.width, height: item.height ?? SIZE.height }]),
  );
}

function centreOf(position: Position, size: NodeSize = SIZE): Position {
  return { x: position.x + size.width / 2, y: position.y + size.height / 2 };
}

function overlaps(a: Position, b: Position, size: NodeSize = SIZE): boolean {
  return a.x < b.x + size.width && b.x < a.x + size.width && a.y < b.y + size.height && b.y < a.y + size.height;
}

function expectNoOverlaps(positions: Record<string, Position>, ids: string[]): void {
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      expect(overlaps(positions[ids[i]], positions[ids[j]]), `${ids[i]} overlaps ${ids[j]}`).toBe(false);
    }
  }
}

describe('computeRadialLayout', () => {
  // hub has 4 neighbours; a1/a2 hang off a, b1 off b.
  const nodes = [
    node('a', { position: { x: 0, y: 0 } }),
    node('hub', { position: { x: 500, y: 300 } }),
    node('b'),
    node('c'),
    node('d'),
    node('a1'),
    node('a2'),
    node('b1'),
  ];
  const edges = [
    edge('e1', 'hub', 'a'),
    edge('e2', 'hub', 'b'),
    edge('e3', 'c', 'hub'),
    edge('e4', 'hub', 'd'),
    edge('e5', 'a', 'a1'),
    edge('e6', 'a', 'a2'),
    edge('e7', 'b', 'b1'),
  ];

  it('keeps the most connected node at its current centre', () => {
    const positions = computeRadialLayout(nodes, edges, sizesFor(nodes));
    expect(positions.hub).toEqual({ x: 500, y: 300 });
  });

  it('honours an explicit root', () => {
    const positions = computeRadialLayout(nodes, edges, sizesFor(nodes), { rootId: 'a' });
    expect(positions.a).toEqual({ x: 0, y: 0 });
  });

  it('puts ring-1 nodes at the same distance from the root', () => {
    const positions = computeRadialLayout(nodes, edges, sizesFor(nodes));
    const root = centreOf(positions.hub);
    const distances = ['a', 'b', 'c', 'd'].map((id) => {
      const centre = centreOf(positions[id]);
      return Math.hypot(centre.x - root.x, centre.y - root.y);
    });
    // Positions are rounded to whole pixels.
    for (const distance of distances) expect(Math.abs(distance - distances[0])).toBeLessThanOrEqual(1.5);
    const ring2 = centreOf(positions.a1);
    expect(Math.hypot(ring2.x - root.x, ring2.y - root.y)).toBeGreaterThan(distances[0]);
  });

  it('does not overlap boxes and is deterministic', () => {
    const first = computeRadialLayout(nodes, edges, sizesFor(nodes));
    const second = computeRadialLayout(nodes, edges, sizesFor(nodes));
    expect(second).toEqual(first);
    expectNoOverlaps(
      first,
      nodes.map((item) => item.id),
    );
  });

  it('places a lone child to the right of the root', () => {
    const pair = [node('r', { position: { x: 0, y: 0 } }), node('s')];
    const positions = computeRadialLayout(pair, [edge('e', 'r', 's')], sizesFor(pair));
    expect(positions.s.x).toBeGreaterThan(positions.r.x + SIZE.width);
    expect(positions.s.y).toBe(positions.r.y);
  });

  it('ignores containers and text labels', () => {
    const withContainers = [
      ...nodes,
      lane('lane1', -100, -100),
      node('frame1', { shape: 'frame', position: { x: 10, y: 10 }, width: 460, height: 320 }),
      node('label', { shape: 'text', position: { x: 7, y: 7 } }),
    ];
    const positions = computeRadialLayout(withContainers, [...edges, edge('e8', 'hub', 'label')]);
    expect(positions.lane1).toBeUndefined();
    expect(positions.frame1).toBeUndefined();
    expect(positions.label).toBeUndefined();
    expect(Object.keys(positions).sort()).toEqual(nodes.map((item) => item.id).sort());
  });

  it('lays out disconnected groups to the right without overlap', () => {
    const extra = [node('x'), node('y'), node('z'), node('alone')];
    const all = [...nodes, ...extra];
    const allEdges = [...edges, edge('e9', 'x', 'y'), edge('e10', 'x', 'z')];
    const positions = computeRadialLayout(all, allEdges, sizesFor(all));
    expectNoOverlaps(
      positions,
      all.map((item) => item.id),
    );
    const mainRight = Math.max(...nodes.map((item) => positions[item.id].x + SIZE.width));
    for (const item of extra) expect(positions[item.id].x).toBeGreaterThan(mainRight);
  });

  it('returns nothing when there is nothing to arrange', () => {
    expect(computeRadialLayout([lane('l', 0, 0)], [])).toEqual({});
  });
});

describe('computeSwimlaneLayout', () => {
  const laneA = lane('laneA', 0, 0, 600, 220);
  const laneB = lane('laneB', 0, 220, 600, 220);
  const members = [
    node('a1', { position: { x: 100, y: 20 } }),
    node('a2', { position: { x: 120, y: 30 } }),
    node('a3', { position: { x: 140, y: 40 } }),
    node('b1', { position: { x: 100, y: 240 } }),
    node('b2', { position: { x: 300, y: 260 } }),
  ];
  const outside = node('outside', { position: { x: 900, y: 900 } });
  const nodes = [laneA, laneB, ...members, outside];
  const edges = [
    edge('e1', 'a1', 'a2'),
    edge('e2', 'a2', 'a3'),
    edge('e3', 'b1', 'b2'),
    edge('cross', 'a3', 'b1'),
  ];

  function laneBox(laneNode: RoleNode, result: ReturnType<typeof computeSwimlaneLayout>): {
    x: number;
    y: number;
    width: number;
    height: number;
  } {
    const size = result.laneSizes[laneNode.id] ?? {
      width: laneNode.width as number,
      height: laneNode.height as number,
    };
    return { ...laneNode.position, ...size };
  }

  it('keeps members inside their lane, clear of the header and padding', () => {
    for (const direction of ['TB', 'LR'] as const) {
      const result = computeSwimlaneLayout(nodes, edges, sizesFor(nodes), direction);
      for (const [laneNode, ids] of [
        [laneA, ['a1', 'a2', 'a3']],
        [laneB, ['b1', 'b2']],
      ] as const) {
        const box = laneBox(laneNode, result);
        for (const id of ids) {
          const position = result.positions[id];
          expect(position.x).toBeGreaterThanOrEqual(box.x + LANE_HEADER_WIDTH + LANE_PADDING);
          expect(position.y).toBeGreaterThanOrEqual(box.y + LANE_PADDING);
          expect(position.x + SIZE.width).toBeLessThanOrEqual(box.x + box.width - LANE_PADDING);
          expect(position.y + SIZE.height).toBeLessThanOrEqual(box.y + box.height - LANE_PADDING);
        }
        expectNoOverlaps(result.positions, [...ids]);
      }
    }
  });

  it('flows left to right for LR and top to bottom for TB', () => {
    const lr = computeSwimlaneLayout(nodes, edges, sizesFor(nodes), 'LR');
    expect(lr.positions.a2.x).toBeGreaterThan(lr.positions.a1.x + SIZE.width);
    expect(lr.positions.a3.x).toBeGreaterThan(lr.positions.a2.x + SIZE.width);
    expect(lr.positions.a1.y).toBe(lr.positions.a3.y);
    // Three cards in a row do not fit a 600-wide lane, so it grows wider (not taller).
    expect(lr.laneSizes.laneA.width).toBeGreaterThan(600);
    expect(lr.laneSizes.laneA.height).toBe(220);

    const tb = computeSwimlaneLayout(nodes, edges, sizesFor(nodes), 'TB');
    expect(tb.positions.a2.y).toBeGreaterThan(tb.positions.a1.y + SIZE.height);
    expect(tb.positions.a3.y).toBeGreaterThan(tb.positions.a2.y + SIZE.height);
    expect(tb.positions.a1.x).toBe(tb.positions.a3.x);
    expect(tb.laneSizes.laneA.height).toBeGreaterThan(220);
  });

  it('leaves nodes outside lanes and the lanes themselves in place', () => {
    const result = computeSwimlaneLayout(nodes, edges, sizesFor(nodes), 'LR');
    expect(result.positions.outside).toBeUndefined();
    expect(result.positions.laneA).toBeUndefined();
    expect(result.positions.laneB).toBeUndefined();
  });

  it('only reports lanes that grow', () => {
    const roomy = [lane('wide', 0, 0, 2000, 600), node('only', { position: { x: 500, y: 300 } })];
    const result = computeSwimlaneLayout(roomy, [], undefined, 'LR');
    expect(result.laneSizes).toEqual({});
    expect(result.positions.only.x).toBe(LANE_HEADER_WIDTH + LANE_PADDING);
  });

  it('moves a frame together with the items inside it', () => {
    const frameLane = lane('fl', 0, 0, 1200, 600);
    const frame = node('frame', { shape: 'frame', position: { x: 400, y: 100 }, width: 460, height: 320 });
    const inner = node('inner', { position: { x: 450, y: 150 } });
    const other = node('other', { position: { x: 100, y: 100 } });
    const all = [frameLane, frame, inner, other];
    const result = computeSwimlaneLayout(all, [edge('e', 'other', 'inner')], sizesFor(all), 'LR');
    const dx = result.positions.frame.x - frame.position.x;
    const dy = result.positions.frame.y - frame.position.y;
    expect(result.positions.inner).toEqual({ x: inner.position.x + dx, y: inner.position.y + dy });
    // The connection to the inner card puts the frame after "other".
    expect(result.positions.frame.x).toBeGreaterThan(result.positions.other.x + SIZE.width);
  });
});
