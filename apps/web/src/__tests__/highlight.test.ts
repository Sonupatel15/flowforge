import type { ConnectionEdge } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { computeHighlight } from '@/lib/highlight';

function edge(
  id: string,
  source: string,
  target: string,
  direction: ConnectionEdge['direction'] = 'one-way',
): ConnectionEdge {
  return {
    id,
    boardId: 'b',
    source,
    target,
    label: '',
    whatFlows: '',
    description: '',
    outcome: '',
    type: 'custom',
    direction,
    style: 'solid',
    color: null,
    controlPoint: null,
    createdBy: '',
    updatedAt: '',
  };
}

const edges = [
  edge('ab', 'a', 'b'),
  edge('bc', 'b', 'c'),
  edge('cd', 'c', 'd'),
  edge('xc', 'x', 'c', 'two-way'),
];

describe('computeHighlight', () => {
  it('highlights nothing special without focus', () => {
    expect(computeHighlight(edges, null, null)).toEqual({ nodeIds: null, edgeIds: null });
  });

  it('focus highlights direct neighbours only', () => {
    const result = computeHighlight(edges, { mode: 'neighbors', nodeId: 'b' }, null);
    expect([...(result.nodeIds ?? [])].sort()).toEqual(['a', 'b', 'c']);
    expect([...(result.edgeIds ?? [])].sort()).toEqual(['ab', 'bc']);
  });

  it('"what reaches this" walks all upstream sources', () => {
    const result = computeHighlight(edges, { mode: 'upstream', nodeId: 'c' }, null);
    expect([...(result.nodeIds ?? [])].sort()).toEqual(['a', 'b', 'c', 'x']);
    expect(result.edgeIds?.has('cd')).toBe(false);
  });

  it('a presentation step wins over focus', () => {
    const step = { id: 's', targetType: 'edge' as const, targetId: 'cd', title: '', caption: '' };
    const result = computeHighlight(edges, { mode: 'neighbors', nodeId: 'a' }, step);
    expect([...(result.nodeIds ?? [])].sort()).toEqual(['c', 'd']);
  });
});
