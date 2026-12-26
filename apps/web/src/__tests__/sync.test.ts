import type { ConnectionEdge, RoleNode } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { diffGraphs } from '@/lib/sync';

function node(id: string, overrides: Partial<RoleNode> = {}): RoleNode {
  return {
    id,
    boardId: 'b',
    title: id,
    oneLiner: '',
    description: '',
    inputs: [],
    outputs: [],
    metrics: [],
    outcome: '',
    category: 'custom',
    color: null,
    icon: 'Circle',
    position: { x: 0, y: 0 },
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
    updatedAt: 't0',
    ...overrides,
  };
}

function edge(id: string, source: string, target: string): ConnectionEdge {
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
    direction: 'one-way',
    style: 'solid',
    color: null,
    controlPoint: null,
    createdBy: '',
    updatedAt: 't0',
  };
}

describe('diffGraphs', () => {
  it('returns nothing when graphs are equal or only updatedAt changed', () => {
    const before = { nodes: [node('a')], edges: [] };
    const after = { nodes: [node('a', { updatedAt: 't1' })], edges: [] };
    expect(diffGraphs(before, after)).toEqual([]);
  });

  it('sends only changed fields in a patch', () => {
    const before = { nodes: [node('a')], edges: [] };
    const after = { nodes: [node('a', { title: 'New', inputs: ['x'] })], edges: [] };
    expect(diffGraphs(before, after)).toEqual([
      { kind: 'update-node', id: 'a', patch: { title: 'New', inputs: ['x'] } },
    ]);
  });

  it('creates nodes before edges and deletes edges before nodes', () => {
    const before = { nodes: [node('a'), node('old')], edges: [edge('e-old', 'a', 'old')] };
    const after = { nodes: [node('a'), node('b')], edges: [edge('e-new', 'a', 'b')] };
    const kinds = diffGraphs(before, after).map((operation) => operation.kind);
    expect(kinds).toEqual(['create-node', 'delete-edge', 'create-edge', 'delete-node']);
  });
});
