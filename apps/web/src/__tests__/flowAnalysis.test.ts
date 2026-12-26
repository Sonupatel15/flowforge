import type { ConnectionEdge, RoleNode } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import {
  buildCyclePreviewStory,
  buildFlowChains,
  buildRoleIOMatrix,
  formatAnalysisMarkdown,
} from '@/lib/flowAnalysis';
import { computeAlignedPositions, computeDistributedPositions } from '@/lib/layout';

function makeNode(id: string, title: string, x: number, y: number): RoleNode {
  return {
    id,
    boardId: 'b1',
    title,
    oneLiner: '',
    description: '',
    inputs: [],
    outputs: [],
    metrics: [],
    outcome: '',
    category: 'custom',
    color: null,
    icon: 'Circle',
    position: { x, y },
    tags: [],
    shape: 'card',
    width: null,
    height: null,
    fillStyle: 'solid',
    strokeStyle: 'solid',
    strokeWidth: 1,
    opacity: 100,
    fontFamily: 'sans',
    fontSize: 'md',
    textAlign: 'left',
    zIndex: 0,
    locked: false,
    groupId: null,
    imageUrl: null,
    codeLang: null,
    tableColumns: [],
    reactions: {},
    sysMeta: null,
    createdBy: '',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeEdge(
  id: string,
  source: string,
  target: string,
  whatFlows: string,
  label = '',
): ConnectionEdge {
  return {
    id,
    boardId: 'b1',
    source,
    target,
    label,
    whatFlows,
    description: '',
    outcome: '',
    type: 'planned-work',
    direction: 'one-way',
    style: 'solid',
    color: null,
    controlPoint: null,
    createdBy: '',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('flowAnalysis', () => {
  it('builds a role I/O matrix and traces multi-hop chains without cycling', () => {
    const customer = makeNode('c', 'Customer', 0, 0);
    const tech = makeNode('t', 'Technical Team', 200, 0);
    const pm = makeNode('p', 'Product Management', 400, 0);

    const edges = [
      makeEdge('e1', 'c', 't', 'Pain points & feature requests'),
      makeEdge('e2', 't', 'p', 'Technical insights & feasibility'),
      makeEdge('e3', 'p', 't', 'Prioritized roadmap'),
    ];

    const matrix = buildRoleIOMatrix([customer, tech, pm], edges);
    const techRow = matrix.find((row) => row.role.id === 't');
    expect(techRow?.receivedFrom.map((entry) => entry.otherRole.title)).toEqual([
      'Customer',
      'Product Management',
    ]);
    expect(techRow?.sentTo.map((entry) => entry.otherRole.title)).toEqual(['Product Management']);

    const chains = buildFlowChains([customer, tech, pm], edges);
    expect(chains).toHaveLength(1);
    expect(chains[0].hops.map((hop) => `${hop.from.title}->${hop.to.title}`)).toEqual([
      'Customer->Technical Team',
      'Technical Team->Product Management',
    ]);

    const markdown = formatAnalysisMarkdown('Org Analysis', [customer, tech, pm], edges);
    expect(markdown).toContain('Pain points & feature requests');
    expect(markdown).toContain('Technical insights & feasibility');
  });

  it('builds cycle previews filtered by cycle type and starting role', () => {
    const customer = makeNode('c', 'Customer', 0, 0);
    const support = makeNode('s', 'Support', 200, 0);
    const eng = makeNode('e', 'Engineering', 400, 0);
    const pm = makeNode('p', 'Product', 200, 200);

    const edges = [
      { ...makeEdge('e1', 'c', 's', 'Bug ticket'), type: 'bug' as const },
      { ...makeEdge('e2', 's', 'e', 'Repro steps'), type: 'escalation' as const },
      { ...makeEdge('e3', 'c', 'p', 'Feature idea'), type: 'feedback' as const },
    ];

    const bugCycle = buildCyclePreviewStory([customer, support, eng, pm], edges, 'bug');
    const bugTargets = bugCycle.steps.map((step) => step.targetId);
    expect(bugTargets).toContain('c');
    expect(bugTargets).toContain('s');
    expect(bugTargets).toContain('e');
    expect(bugTargets).not.toContain('p');

    const fromSupport = buildCyclePreviewStory([customer, support, eng, pm], edges, 'complete', 's');
    expect(fromSupport.steps[0].targetId).toBe('s');
  });
});

describe('layout align and distribute', () => {
  it('aligns nodes along left and bottom edges', () => {
    const a = makeNode('a', 'A', 100, 50);
    const b = makeNode('b', 'B', 300, 200);
    const sizes = new Map([
      ['a', { width: 200, height: 100 }],
      ['b', { width: 200, height: 120 }],
    ]);

    expect(computeAlignedPositions([a, b], 'left', sizes)).toEqual({
      a: { x: 100, y: 50 },
      b: { x: 100, y: 200 },
    });
    expect(computeAlignedPositions([a, b], 'bottom', sizes)).toEqual({
      a: { x: 100, y: 220 },
      b: { x: 300, y: 200 },
    });
  });

  it('distributes three nodes evenly along the horizontal axis', () => {
    const a = makeNode('a', 'A', 0, 10);
    const b = makeNode('b', 'B', 80, 20);
    const c = makeNode('c', 'C', 400, 30);
    const sizes = new Map([
      ['a', { width: 100, height: 80 }],
      ['b', { width: 100, height: 80 }],
      ['c', { width: 100, height: 80 }],
    ]);

    expect(computeDistributedPositions([a, b, c], 'horizontal', sizes)).toEqual({
      a: { x: 0, y: 10 },
      b: { x: 200, y: 20 },
      c: { x: 400, y: 30 },
    });
  });
});
