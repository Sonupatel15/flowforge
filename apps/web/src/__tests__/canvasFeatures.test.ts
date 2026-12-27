import type { CustomEdgeType, CustomNodeType } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { anchorPoint, computeEdgeEndpoints, nearestAnchor } from '@/components/editor/floatingEdge';
import { containerCostTotal, costBreakdown, formatCost, sheetCostTotal } from '@/lib/cost';
import {
  createTypeId,
  edgeTypeLabel,
  mergeTypes,
  nodeTypeLabel,
  syncElementsToTypes,
} from '@/lib/customTypes';
import { nearestNodeInDirection } from '@/lib/keyboardNav';
import {
  fitLanes,
  LANE_PADDING,
  laneForNode,
  laneMembership,
  nextLanePlacement,
} from '@/lib/swimlanes';

import { edge, lane, node, sysMeta } from './testFixtures';

describe('swimlanes', () => {
  const sales = lane('sales', 0, 0);
  const ops = lane('ops', 0, 220);

  it('assigns a node to the lane holding its top-left corner, smallest lane first', () => {
    const inSales = node('a', { position: { x: 100, y: 40 } });
    const inOps = node('b', { position: { x: 100, y: 260 } });
    const outside = node('c', { position: { x: 100, y: 900 } });
    const nested = lane('nested', 50, 20, 400, 150);
    const nodes = [sales, ops, nested, inSales, inOps, outside];

    expect(laneForNode(inSales, nodes)?.id).toBe('nested');
    expect(laneForNode(inOps, nodes)?.id).toBe('ops');
    expect(laneForNode(outside, nodes)).toBeNull();
    expect(laneForNode(sales, nodes)).toBeNull();
    expect(
      laneMembership(nodes)
        .get('ops')
        ?.map((n) => n.id),
    ).toEqual(['b']);
  });

  it('grows a lane to fit its members and shifts the lanes below with their members', () => {
    const tall = node('tall', { position: { x: 100, y: 100 }, height: 300 });
    const below = node('below', { position: { x: 100, y: 260 } });
    const { sizes, positions } = fitLanes([sales, ops, tall, below]);

    const neededHeight = 100 + 300 + LANE_PADDING;
    expect(sizes.sales).toEqual({ width: 1200, height: neededHeight });
    expect(positions.ops).toEqual({ x: 0, y: neededHeight });
    expect(positions.below).toEqual({ x: 100, y: 260 + (neededHeight - 220) });
    expect(positions.tall).toBeUndefined();
  });

  it('keeps every lane of a stack at the widest width and only shrinks on request', () => {
    const wide = node('wide', { position: { x: 1100, y: 40 }, width: 400 });
    const grown = fitLanes([sales, ops, wide]);
    expect(grown.sizes.sales.width).toBe(1100 + 400 + LANE_PADDING);
    expect(grown.sizes.ops.width).toBe(1100 + 400 + LANE_PADDING);

    const shrunk = fitLanes([sales, node('small', { position: { x: 100, y: 40 } })], undefined, {
      shrink: true,
    });
    expect(shrunk.sizes.sales.width).toBeLessThan(1200);
  });

  it('places a new lane directly under the last one with the same width', () => {
    expect(nextLanePlacement([sales, ops], { x: 500, y: 500 })).toEqual({
      position: { x: 0, y: 440 },
      width: 1200,
    });
    expect(nextLanePlacement([], { x: 500, y: 500 }).position).toEqual({ x: 500, y: 500 });
  });
});

describe('cost estimates', () => {
  const frame = node('vpc', { shape: 'frame', position: { x: 0, y: 0 }, width: 600, height: 400 });
  const api = node('api', { position: { x: 50, y: 50 }, sysMeta: sysMeta({ costMonthly: 300 }) });
  const db = node('db', { position: { x: 300, y: 50 }, sysMeta: sysMeta({ costMonthly: 1200 }) });
  const cdn = node('cdn', { position: { x: 900, y: 50 }, sysMeta: sysMeta({ costMonthly: 80 }) });
  const opsLane = lane('lane', 0, 500);
  const worker = node('worker', {
    position: { x: 100, y: 550 },
    sysMeta: sysMeta({ costMonthly: 45 }),
  });
  const nodes = [frame, api, db, cdn, opsLane, worker];

  it('rolls costs up per frame and lane, and sums the sheet once', () => {
    expect(containerCostTotal(frame, nodes)).toBe(1500);
    expect(containerCostTotal(opsLane, nodes)).toBe(45);
    expect(sheetCostTotal(nodes)).toBe(1625);
    expect(costBreakdown(nodes).map((row) => [row.container.id, row.total, row.members])).toEqual([
      ['vpc', 1500, 2],
      ['lane', 45, 1],
    ]);
  });

  it('formats amounts compactly', () => {
    expect(formatCost(45)).toBe('$45/mo');
    expect(formatCost(1500)).toBe('$1.5k/mo');
    expect(formatCost(25_000)).toBe('$25k/mo');
    expect(formatCost(2_500_000)).toBe('$2.5M/mo');
  });
});

describe('custom types', () => {
  const nodeTypes: CustomNodeType[] = [
    {
      id: 'flags',
      label: 'Feature flags',
      color: '#16a34a',
      icon: 'ToggleRight',
      baseCategory: 'compute',
    },
  ];
  const edgeTypes: CustomEdgeType[] = [
    { id: 'contract', label: 'Contract', color: '#0f766e', baseType: 'custom' },
  ];

  it('labels elements by their custom type, falling back to the built-in one', () => {
    expect(nodeTypeLabel({ category: 'compute', customType: 'flags' }, nodeTypes)).toBe(
      'Feature flags',
    );
    expect(nodeTypeLabel({ category: 'database', customType: 'missing' }, nodeTypes)).not.toBe(
      'missing',
    );
    expect(edgeTypeLabel({ type: 'custom', customType: 'contract' }, edgeTypes)).toBe('Contract');
  });

  it('creates unique ids and merges type lists without duplicates', () => {
    const id = createTypeId('Feature Flags!', ['feature-flags']);
    expect(id).toMatch(/^feature-flags-/);
    expect(mergeTypes(nodeTypes, [{ ...nodeTypes[0], label: 'Other' }])).toHaveLength(1);
  });

  it('re-applies a changed type to the nodes and edges that use it', () => {
    const changed = [{ ...nodeTypes[0], color: '#ff0000', baseCategory: 'ai' as const }];
    const patches = syncElementsToTypes(
      [node('n1', { customType: 'flags', category: 'compute', color: '#16a34a' })],
      [edge('e1', 'n1', 'n1', { customType: 'contract', type: 'custom', color: '#0f766e' })],
      changed,
      edgeTypes,
    );
    expect(patches.nodes).toEqual([
      { id: 'n1', patch: expect.objectContaining({ color: '#ff0000', category: 'ai' }) },
    ]);
    expect(patches.edges).toEqual([]);
  });
});

describe('edge anchors', () => {
  const source = { x: 0, y: 0, width: 200, height: 100 };
  const target = { x: 400, y: 0, width: 200, height: 100 };

  it('places a pinned anchor on the chosen side at the chosen offset', () => {
    expect(anchorPoint(source, { side: 'bottom', offset: 0.25 })).toEqual({ x: 50, y: 100 });
    expect(anchorPoint(source, { side: 'left', offset: 0.5 })).toEqual({ x: 0, y: 50 });
    expect(anchorPoint(source, { side: 'right', offset: 2 })).toEqual({ x: 200, y: 100 });
  });

  it('snaps a dropped point to the nearest border position', () => {
    expect(nearestAnchor(source, { x: 150, y: 96 })).toEqual({ side: 'bottom', offset: 0.75 });
    expect(nearestAnchor(source, { x: -20, y: 50 })).toEqual({ side: 'left', offset: 0.5 });
  });

  it('uses anchors where set and the shortest route elsewhere', () => {
    const floating = computeEdgeEndpoints(source, target);
    expect(floating.sourceX).toBe(200);
    expect(floating.targetX).toBe(400);

    const pinned = computeEdgeEndpoints(source, target, { side: 'top', offset: 0.5 }, null);
    expect([pinned.sourceX, pinned.sourceY]).toEqual([100, 0]);
    expect(pinned.sourcePosition).toBe('top');
    expect(pinned.targetX).toBe(400);
  });
});

describe('keyboard navigation', () => {
  const a = node('a', { position: { x: 0, y: 0 } });
  const right = node('right', { position: { x: 400, y: 20 } });
  const farRightUp = node('far', { position: { x: 900, y: -300 } });
  const below = node('below', { position: { x: 0, y: 300 } });
  const background = lane('lane', -50, -50, 2000, 1000);
  const nodes = [background, a, right, farRightUp, below];

  it('moves to the closest node in line with the arrow', () => {
    expect(nearestNodeInDirection(nodes, 'a', 'right')?.id).toBe('right');
    expect(nearestNodeInDirection(nodes, 'a', 'down')?.id).toBe('below');
    expect(nearestNodeInDirection(nodes, 'a', 'left')).toBeNull();
  });

  it('starts at the top-left node and never stops on lanes or frames', () => {
    expect(nearestNodeInDirection(nodes, null, 'down')?.id).toBe('far');
    expect(nearestNodeInDirection(nodes, 'below', 'up')?.id).toBe('a');
  });
});
