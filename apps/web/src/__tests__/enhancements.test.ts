import { describe, expect, it } from 'vitest';

import { keepArrowVisibleBesideLabel } from '@/components/editor/edgeGeometry';
import { analyzeArchitecture } from '@/lib/architectureLint';
import { computeAutoLayout, LABEL_LINE_CLEARANCE, packGapsForLabels } from '@/lib/layout';

import { edge, node } from './testFixtures';

describe('circular-dependency check', () => {
  const services = [
    node('api', { category: 'compute' }),
    node('queue', { category: 'messaging' }),
    node('worker', { category: 'compute' }),
  ];
  const serviceLoop = [
    edge('a', 'api', 'queue'),
    edge('b', 'queue', 'worker'),
    edge('c', 'worker', 'api'),
  ];

  it('is off by default', () => {
    const report = analyzeArchitecture(services, serviceLoop);
    expect(report.findings.some((finding) => finding.id === 'cycles')).toBe(false);
    expect(report.systemComponentCount).toBe(3);
  });

  it('finds loops between system-design components when turned on', () => {
    const report = analyzeArchitecture(services, serviceLoop, [], { detectCycles: true });
    const cycle = report.findings.find((finding) => finding.id === 'cycles');
    expect(cycle?.nodeIds.sort()).toEqual(['api', 'queue', 'worker']);
  });

  it('never flags org or workflow loops (feedback, escalation)', () => {
    const org = [
      node('customer', { category: 'customer' }),
      node('product', { category: 'product' }),
      node('eng', { category: 'engineering' }),
    ];
    const feedbackLoop = [
      edge('a', 'customer', 'product', { type: 'feedback' }),
      edge('b', 'product', 'eng', { type: 'planned-work' }),
      edge('c', 'eng', 'customer', { type: 'planned-work' }),
    ];
    const report = analyzeArchitecture(org, feedbackLoop, [], { detectCycles: true });
    expect(report.findings.some((finding) => finding.id === 'cycles')).toBe(false);
    expect(report.systemComponentCount).toBe(0);
  });

  it('ignores loops that only close through an org role on a mixed sheet', () => {
    const mixed = [...services.slice(0, 2), node('support', { category: 'customer' })];
    const loopViaRole = [
      edge('a', 'api', 'queue'),
      edge('b', 'queue', 'support'),
      edge('c', 'support', 'api'),
    ];
    const report = analyzeArchitecture(mixed, loopViaRole, [], { detectCycles: true });
    expect(report.findings.some((finding) => finding.id === 'cycles')).toBe(false);
  });
});

describe('arrows stay readable next to labels', () => {
  const size = { width: 200, height: 100 };
  const sizes = new Map([
    ['a', size],
    ['b', size],
  ]);

  it('auto-layout leaves room for a label plus visible line on both sides', () => {
    const nodes = [node('a'), node('b')];
    const edges = [edge('e', 'a', 'b', { label: 'Publishes order events to the queue' })];
    const labelSize = { width: 230, height: 25 };

    const plain = computeAutoLayout(nodes, edges, 'LR', sizes);
    const withLabels = computeAutoLayout(nodes, edges, 'LR', sizes, 1, () => labelSize);
    const gap = (positions: typeof plain): number => positions.b.x - (positions.a.x + size.width);

    expect(gap(withLabels)).toBeGreaterThan(gap(plain));
    expect(gap(withLabels)).toBeGreaterThanOrEqual(labelSize.width + LABEL_LINE_CLEARANCE);
  });

  it('packing widens the gaps to fit labels', () => {
    expect(packGapsForLabels(48, [])).toEqual({ columnGap: 48, rowGap: 48 });
    expect(packGapsForLabels(48, [{ width: 120, height: 25 }])).toEqual({
      columnGap: 120 + 2 * LABEL_LINE_CLEARANCE,
      rowGap: 25 + 2 * LABEL_LINE_CLEARANCE,
    });
  });

  it('moves a label beside a line that is too short to show it and the arrow', () => {
    const label = { width: 120, height: 25 };
    const from = { x: 0, y: 0 };
    const shortTo = { x: 0, y: 60 };
    const moved = keepArrowVisibleBesideLabel({ x: 0, y: 30 }, label, from, shortTo);
    // Vertical line: the label shifts sideways, clear of the line.
    expect(moved.y).toBe(30);
    expect(Math.abs(moved.x)).toBeGreaterThanOrEqual(label.width / 2);

    const longTo = { x: 0, y: 400 };
    expect(keepArrowVisibleBesideLabel({ x: 0, y: 200 }, label, from, longTo)).toEqual({ x: 0, y: 200 });
  });
});
