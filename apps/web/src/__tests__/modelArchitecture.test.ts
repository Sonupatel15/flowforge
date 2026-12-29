import type { Perspective } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import {
  correlateDraftNodes,
  DRAFT_BASE_VERSION_NAME,
  draftChanges,
  draftContent,
  draftLinkFor,
  findDraftBase,
  mergePlanCounts,
  planDraftMerge,
  resolveNodeRef,
  type Snapshot,
} from '@/lib/model/drafts';
import {
  frameRollupConnections,
  impliedConnections,
  modelRollupConnections,
} from '@/lib/model/impliedConnections';
import {
  groupModelElements,
  isDraftLink,
  modelKeyOf,
  placementCopy,
  syncPatch,
} from '@/lib/model/modelElements';
import { applyPerspectiveFilter, perspectiveVisibility, sheetTags } from '@/lib/model/perspectives';

import { edge, node } from './testFixtures';

const frame = (
  id: string,
  x: number,
  y: number,
  width = 600,
  height = 400,
): ReturnType<typeof node> =>
  node(id, { shape: 'frame', position: { x, y }, width, height, zIndex: -10 });

function board(id: string, nodes = [node('n')], edges = [edge('e', 'n', 'n')], draftOf?: string) {
  return { id, name: `Sheet ${id}`, nodes, edges, draftOf: draftOf ?? null };
}

describe('model elements', () => {
  it('treats draft links as not linked', () => {
    expect(modelKeyOf({ modelId: 'm1' })).toBe('m1');
    expect(modelKeyOf({ modelId: null })).toBeNull();
    expect(modelKeyOf({ modelId: 'draft:abc' })).toBeNull();
    expect(isDraftLink('draft:abc')).toBe(true);
  });

  it('groups nodes by modelId across sheets, skipping drafts by default', () => {
    const boards = [
      board('a', [
        node('a1', { modelId: 'api', title: 'API', updatedAt: '2026-01-01T00:00:00.000Z' }),
        node('a2', { modelId: 'api', title: 'API' }),
        node('a3'),
      ]),
      board('b', [
        node('b1', { modelId: 'api', title: 'API v2', updatedAt: '2026-02-01T00:00:00.000Z' }),
      ]),
      board('c', [node('c1', { modelId: 'db', title: 'Database' })]),
      board('d', [node('d1', { modelId: 'api', title: 'API draft' })], [], 'a'),
    ];
    const elements = groupModelElements(boards);
    expect(elements.map((element) => element.modelId)).toEqual(['api', 'db']);
    const api = elements[0];
    expect(api.total).toBe(3);
    expect(api.appearances).toEqual([
      { boardId: 'a', boardName: 'Sheet a', nodeIds: ['a1', 'a2'] },
      { boardId: 'b', boardName: 'Sheet b', nodeIds: ['b1'] },
    ]);
    expect(api.representative.id).toBe('b1');
    expect(api.titles).toEqual(['API', 'API v2']);
    expect(groupModelElements(boards, { includeDrafts: true })[0].total).toBe(4);
  });

  it('builds sync patches only for differing synced fields', () => {
    const source = node('s', { title: 'API', tags: ['tier:1'], color: '#ff0000' });
    expect(syncPatch(source, node('t', { title: 'API', tags: ['tier:1'] }))).toBeNull();
    expect(syncPatch(source, node('t', { title: 'Old', tags: [] }))).toEqual({
      title: 'API',
      tags: ['tier:1'],
    });
  });

  it('places an unlocked, linked copy', () => {
    const copy = placementCopy(
      node('s', { modelId: 'm', locked: true, groupId: 'g', reactions: { '👍': 2 } }),
      { x: 5, y: 6 },
      'new',
      'Ann',
    );
    expect(copy).toMatchObject({
      id: 'new',
      modelId: 'm',
      locked: false,
      groupId: null,
      reactions: {},
      position: { x: 5, y: 6 },
      createdBy: 'Ann',
    });
    expect('boardId' in copy).toBe(false);
  });
});

describe('implied connections', () => {
  it('rolls edges between frames up to frame → frame', () => {
    const nodes = [
      frame('F1', 0, 0),
      frame('F2', 1000, 0),
      node('a', { position: { x: 50, y: 50 } }),
      node('b', { position: { x: 50, y: 200 } }),
      node('c', { position: { x: 1050, y: 50 } }),
      node('outside', { position: { x: 3000, y: 3000 } }),
    ];
    const edges = [
      edge('e1', 'a', 'c', { label: 'calls' }),
      edge('e2', 'b', 'c'),
      edge('e3', 'a', 'b'),
      edge('e4', 'a', 'outside'),
    ];
    const implied = frameRollupConnections(nodes, edges);
    expect(implied).toHaveLength(1);
    expect(implied[0]).toMatchObject({ source: 'F1', target: 'F2', count: 2 });
    expect(implied[0].reasons).toEqual(['a → c', 'b → c']);
  });

  it('uses the outermost frame and skips links that are already drawn', () => {
    const nodes = [
      frame('Outer', 0, 0, 900, 600),
      frame('Inner', 20, 20, 400, 300),
      frame('Other', 2000, 0),
      node('a', { position: { x: 60, y: 60 } }),
      node('c', { position: { x: 2050, y: 50 } }),
    ];
    expect(frameRollupConnections(nodes, [edge('e', 'a', 'c')])[0]).toMatchObject({
      source: 'Outer',
      target: 'Other',
    });
    const drawn = [edge('e', 'a', 'c'), edge('direct', 'Outer', 'Other')];
    expect(frameRollupConnections(nodes, drawn)).toEqual([]);
  });

  it('rolls up model edges from other sheets that this sheet does not draw', () => {
    const nodes = [
      node('api', { modelId: 'm-api' }),
      node('db', { modelId: 'm-db' }),
      node('cache', { modelId: 'm-cache' }),
    ];
    const local = [edge('drawn', 'cache', 'db')];
    const other = board(
      'x',
      [
        node('x-api', { modelId: 'm-api' }),
        node('x-db', { modelId: 'm-db' }),
        node('x-cache', { modelId: 'm-cache' }),
        node('x-free'),
      ],
      [
        edge('x1', 'x-api', 'x-db', { label: 'SQL' }),
        edge('x2', 'x-cache', 'x-db'),
        edge('x3', 'x-api', 'x-free'),
      ],
    );
    const draft = board('d', other.nodes, other.edges, 'x');
    const implied = modelRollupConnections(nodes, local, [other, draft]);
    expect(implied).toEqual([
      { source: 'api', target: 'db', count: 1, reasons: ['on “Sheet x”: SQL'] },
    ]);
  });

  it('merges both roll-ups per pair', () => {
    const nodes = [
      frame('F1', 0, 0),
      frame('F2', 1000, 0),
      node('a', { position: { x: 50, y: 50 } }),
      node('c', { position: { x: 1050, y: 50 } }),
    ];
    nodes[0].modelId = 'm1';
    nodes[1].modelId = 'm2';
    const other = board(
      'x',
      [node('p', { modelId: 'm1' }), node('q', { modelId: 'm2' })],
      [edge('x1', 'p', 'q')],
    );
    const implied = impliedConnections(nodes, [edge('e', 'a', 'c')], [other]);
    expect(implied).toHaveLength(1);
    expect(implied[0]).toMatchObject({ source: 'F1', target: 'F2', count: 2 });
  });
});

describe('perspectives', () => {
  const perspective = (overrides: Partial<Perspective>): Perspective => ({
    id: 'p',
    name: 'Payments',
    tags: [],
    categories: [],
    mode: 'highlight',
    ...overrides,
  });
  const nodes = [
    frame('F', 0, 0),
    node('pay', { tags: ['Domain:Payments'], position: { x: 50, y: 50 } }),
    node('db', { category: 'database', position: { x: 50, y: 200 } }),
    node('web', { category: 'client', position: { x: 2000, y: 0 } }),
  ];
  const edges = [edge('e1', 'pay', 'db'), edge('e2', 'web', 'pay')];

  it('highlights matches by tag (case-insensitive) or category and dims the rest', () => {
    const result = perspectiveVisibility(
      nodes,
      edges,
      perspective({ tags: ['domain:payments'], categories: ['database'] }),
    );
    expect(result.nodeState.get('pay')).toBe('match');
    expect(result.nodeState.get('db')).toBe('match');
    expect(result.nodeState.get('web')).toBe('dim');
    expect(result.nodeState.get('F')).toBe('dim');
    expect(result.edgeState.get('e1')).toBe('match');
    expect(result.edgeState.get('e2')).toBe('dim');
    expect(result.matchCount).toBe(2);
  });

  it('hides the rest in filter mode but keeps frames holding a match', () => {
    const result = perspectiveVisibility(
      nodes,
      edges,
      perspective({ tags: ['domain:payments'], mode: 'filter' }),
    );
    expect(result.nodeState.get('web')).toBe('hidden');
    expect(result.nodeState.get('db')).toBe('hidden');
    expect(result.nodeState.get('F')).toBe('dim');
    expect(result.edgeState.get('e2')).toBe('hidden');
    const filtered = applyPerspectiveFilter(nodes, edges, result);
    expect(filtered.nodes.map((item) => item.id)).toEqual(['F', 'pay']);
    expect(filtered.edges).toEqual([]);
  });

  it('matches everything when the perspective picks nothing', () => {
    const result = perspectiveVisibility(nodes, edges, perspective({ mode: 'filter' }));
    expect([...result.nodeState.values()].every((state) => state === 'match')).toBe(true);
  });

  it('lists sheet tags once each', () => {
    expect(sheetTags([node('a', { tags: ['b', 'A'] }), node('c', { tags: ['a', ' b '] })])).toEqual(
      ['A', 'b'],
    );
  });
});

describe('drafts', () => {
  const original: Snapshot = {
    nodes: [
      node('o1', { title: 'API' }),
      node('o2', { title: 'DB', modelId: 'm-db' }),
      node('o3', { title: 'Legacy' }),
      node('o4', { title: 'Locked', locked: true }),
    ],
    edges: [
      edge('oe1', 'o1', 'o2', { label: 'SQL' }),
      edge('oe2', 'o1', 'o3'),
      edge('oe3', 'o1', 'o4'),
    ],
  };

  it('links draft copies to their originals', () => {
    expect(draftLinkFor({ id: 'o1', modelId: null })).toBe('draft:o1');
    expect(draftLinkFor({ id: 'o2', modelId: 'm-db' })).toBe('m-db');
    expect(draftLinkFor({ id: 'x'.repeat(80), modelId: null })).toBeNull();
    const content = draftContent(original);
    expect(content.nodes.map((item) => item.modelId)).toEqual([
      'draft:o1',
      'm-db',
      'draft:o3',
      'draft:o4',
    ]);
    expect(content.nodes[0]).not.toHaveProperty('boardId');
  });

  /** Simulates createBoard: new ids, same content and order. */
  function makeDraft(): Snapshot {
    const content = draftContent(original);
    const ids = new Map(content.nodes.map((item) => [item.id, `d-${item.id}`]));
    return {
      nodes: content.nodes.map((item) =>
        node(ids.get(item.id) as string, {
          ...item,
          id: ids.get(item.id) as string,
          boardId: 'draft',
        }),
      ),
      edges: original.edges.map((item) =>
        edge(`d-${item.id}`, ids.get(item.source) as string, ids.get(item.target) as string, {
          label: item.label,
          boardId: 'draft',
        }),
      ),
    };
  }

  it('correlates draft nodes by draft link or shared modelId', () => {
    const draft = makeDraft();
    const map = correlateDraftNodes(original.nodes, draft.nodes);
    expect([...map]).toEqual([
      ['d-o1', 'o1'],
      ['d-o2', 'o2'],
      ['d-o3', 'o3'],
      ['d-o4', 'o4'],
    ]);
  });

  function editedDraft(base: Snapshot): Snapshot {
    return {
      nodes: [
        { ...base.nodes[0], title: 'API Gateway', position: { x: 300, y: 0 } },
        base.nodes[1],
        // o3 (Legacy) removed; o4 (locked on the original) renamed
        { ...base.nodes[3], title: 'Renamed' },
        node('d-new', { title: 'Queue', boardId: 'draft' }),
      ],
      edges: [
        { ...base.edges[0], label: 'Postgres' },
        base.edges[2],
        edge('d-e-new', 'd-o1', 'd-new', { boardId: 'draft' }),
      ],
    };
  }

  it('diffs the draft against the original (two-way)', () => {
    const draft = editedDraft(makeDraft());
    const changes = draftChanges(original, draft, null);
    expect(changes.usedBase).toBe(false);
    const summary = changes.nodes.map((item) => [item.kind, item.originalId, item.fields]);
    expect(summary).toEqual([
      ['changed', 'o1', ['title', 'position']],
      ['changed', 'o4', ['title']],
      ['added', null, []],
      ['removed', 'o3', []],
    ]);
    const edgeSummary = changes.edges.map((item) => [item.kind, item.originalId, item.fields]);
    expect(edgeSummary).toEqual([
      ['changed', 'oe1', ['label']],
      ['added', null, []],
      ['removed', 'oe2', []],
    ]);
  });

  it('plans a merge that skips locked items and wires new edges to new nodes', () => {
    const draft = editedDraft(makeDraft());
    const changes = draftChanges(original, draft, null);
    const plan = planDraftMerge(original, draft, changes);
    expect(plan.updateNodes).toEqual([
      { id: 'o1', patch: { title: 'API Gateway', position: { x: 300, y: 0 } } },
    ]);
    expect(plan.deleteNodes).toEqual(['o3']);
    expect(plan.createNodes).toHaveLength(1);
    expect(plan.createNodes[0].draftId).toBe('d-new');
    expect(plan.createNodes[0].input).not.toHaveProperty('id');
    expect(plan.createNodes[0].input.modelId).toBeNull();
    expect(plan.updateEdges).toEqual([{ id: 'oe1', patch: { label: 'Postgres' } }]);
    expect(plan.deleteEdges).toEqual(['oe2']);
    expect(plan.createEdges).toHaveLength(1);
    const created = plan.createEdges[0];
    expect(created.source).toEqual({ kind: 'existing', id: 'o1' });
    expect(created.target).toEqual({ kind: 'new', draftId: 'd-new' });
    expect(resolveNodeRef(created.target, new Map([['d-new', 'n-99']]))).toBe('n-99');
    expect(plan.skipped).toEqual([
      { type: 'node', title: 'Renamed', reason: 'locked on the original' },
    ]);
    expect(mergePlanCounts(plan)).toEqual({ added: 2, changed: 2, removed: 2, skipped: 1 });
  });

  it('with a starting point, applies only what the draft changed (three-way)', () => {
    const base = makeDraft();
    const draft = editedDraft(base);
    // Meanwhile someone edited the original: a new description and a new node.
    const current: Snapshot = {
      nodes: [
        { ...original.nodes[0], description: 'Edited on the original' },
        ...original.nodes.slice(1),
        node('o5', { title: 'Added on the original' }),
      ],
      edges: original.edges,
    };
    const changes = draftChanges(current, draft, base);
    expect(changes.usedBase).toBe(true);
    const plan = planDraftMerge(current, draft, changes);
    // The original's own edits are not reverted and its new node is not deleted.
    expect(plan.updateNodes).toEqual([
      { id: 'o1', patch: { title: 'API Gateway', position: { x: 300, y: 0 } } },
    ]);
    expect(plan.deleteNodes).toEqual(['o3']);
    expect(plan.deleteEdges).toEqual(['oe2']);
    expect(plan.updateEdges).toEqual([{ id: 'oe1', patch: { label: 'Postgres' } }]);
  });

  it('finds the starting point version by name', () => {
    const version = { id: 'v', name: DRAFT_BASE_VERSION_NAME, createdAt: '', nodes: [], edges: [] };
    expect(findDraftBase([{ ...version, id: 'x', name: 'Other' }, version])).toBe(version);
    expect(findDraftBase([])).toBeNull();
  });
});
