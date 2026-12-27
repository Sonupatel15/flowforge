import type { ConnectionEdge, RoleNode } from '@flowforge/shared';

/** A complete RoleNode with sensible defaults; override any field. */
export function node(id: string, overrides: Partial<RoleNode> = {}): RoleNode {
  return {
    id,
    boardId: 'b1',
    title: id,
    oneLiner: '',
    description: '',
    inputs: [],
    outputs: [],
    metrics: [],
    outcome: '',
    category: 'compute',
    color: null,
    icon: 'Circle',
    position: { x: 0, y: 0 },
    tags: [],
    shape: 'rectangle',
    width: 200,
    height: 100,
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
    ...overrides,
  };
}

export function lane(id: string, x: number, y: number, width = 1200, height = 220): RoleNode {
  return node(id, { shape: 'lane', position: { x, y }, width, height, zIndex: -20 });
}

export function edge(
  id: string,
  source: string,
  target: string,
  overrides: Partial<ConnectionEdge> = {},
): ConnectionEdge {
  return {
    id,
    boardId: 'b1',
    source,
    target,
    label: '',
    whatFlows: '',
    description: '',
    outcome: '',
    type: 'http',
    direction: 'one-way',
    style: 'solid',
    color: null,
    controlPoint: null,
    createdBy: '',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function sysMeta(overrides: Partial<NonNullable<RoleNode['sysMeta']>>): RoleNode['sysMeta'] {
  return { qps: '', latencyMs: null, storage: '', replicas: null, sla: '', ...overrides };
}
