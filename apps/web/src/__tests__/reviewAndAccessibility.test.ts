import type { BoardComment } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { nextIndexForKey } from '@/lib/a11y';
import { analyzeArchitecture } from '@/lib/architectureLint';
import { collectTags, makeSnippet, searchBoard } from '@/lib/boardSearch';
import { COLOR_BLIND_EDGE_COLORS, displayEdgeColor, edgeTypeColor } from '@/lib/edgePalette';
import { evaluateHealthRules, normalizeRule } from '@/lib/healthRules';
import { buildLintMarkers, describeMarker, findingTargets } from '@/lib/lintMarkers';
import { diffGraphs, isEmptyDiff } from '@/lib/versionDiff';

import { edge, node } from './testFixtures';

function comment(id: string, overrides: Partial<BoardComment> = {}): BoardComment {
  return {
    id,
    targetType: 'board',
    targetId: null,
    author: 'Ana',
    text: '',
    resolved: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('diffGraphs', () => {
  const before = {
    nodes: [
      node('same', { position: { x: 0, y: 0 } }),
      node('nudged', { position: { x: 100, y: 0 } }),
      node('moved', { position: { x: 200, y: 0 } }),
      node('edited', { position: { x: 300, y: 0 }, description: 'old' }),
      node('gone'),
    ],
    edges: [
      edge('e-same', 'same', 'moved'),
      edge('e-gone', 'same', 'gone'),
      edge('e-edit', 'same', 'edited'),
    ],
  };
  const after = {
    nodes: [
      node('same', { position: { x: 0, y: 0 }, updatedAt: '2027-01-01T00:00:00.000Z' }),
      node('nudged', { position: { x: 101, y: 1 } }),
      node('moved', { position: { x: 260, y: 40 } }),
      node('edited', { position: { x: 340, y: 0 }, description: 'new' }),
      node('new'),
    ],
    edges: [
      edge('e-same', 'same', 'moved'),
      edge('e-edit', 'same', 'edited', { label: 'calls' }),
      edge('e-new', 'same', 'new'),
    ],
  };
  const diff = diffGraphs(before, after);
  const kindOf = (id: string): string | undefined =>
    diff.nodes.find((item) => item.id === id)?.kind;

  it('classifies added, removed, moved and changed cards by id', () => {
    expect(kindOf('new')).toBe('added');
    expect(kindOf('gone')).toBe('removed');
    expect(kindOf('moved')).toBe('moved');
    expect(kindOf('edited')).toBe('changed');
  });

  it('ignores tiny nudges and bookkeeping fields', () => {
    expect(kindOf('nudged')).toBeUndefined();
    expect(kindOf('same')).toBeUndefined();
  });

  it('records which fields changed and whether a changed card also moved', () => {
    const edited = diff.nodes.find((item) => item.id === 'edited');
    expect(edited?.changedFields).toEqual(['description']);
    expect(edited?.moved).toBe(true);
  });

  it('diffs connections and counts every kind', () => {
    const kinds = Object.fromEntries(diff.edges.map((item) => [item.id, item.kind]));
    expect(kinds).toEqual({ 'e-edit': 'changed', 'e-new': 'added', 'e-gone': 'removed' });
    expect(diff.counts).toEqual({ added: 2, removed: 2, moved: 1, changed: 2 });
  });

  it('treats missing optional fields like null', () => {
    const a = node('x', { customType: undefined });
    const b = node('x', { customType: null });
    expect(isEmptyDiff(diffGraphs({ nodes: [a], edges: [] }, { nodes: [b], edges: [] }))).toBe(
      true,
    );
  });
});

describe('searchBoard', () => {
  const nodes = [
    node('api', {
      title: 'Orders API',
      description: 'Handles checkout requests',
      tags: ['team:payments'],
    }),
    node('db', {
      title: 'Orders DB',
      category: 'database',
      shape: 'cylinder',
      inputs: ['order rows'],
    }),
    node('web', { title: 'Web app', category: 'client', tags: ['team:web'] }),
  ];
  const edges = [
    edge('e1', 'web', 'api', { label: 'POST /checkout', whatFlows: 'cart payload' }),
    edge('e2', 'api', 'db', { label: 'insert', description: 'writes order rows' }),
  ];
  const comments = [
    comment('c1', { targetType: 'node', targetId: 'db', text: 'Needs a replica for checkout' }),
    comment('c2', { text: 'Overall looks good' }),
  ];
  const source = { nodes, edges, comments };

  it('matches card text beyond the title, connection text and comments', () => {
    const results = searchBoard('checkout', source);
    expect(results.node.map((hit) => hit.id)).toEqual(['api']);
    expect(results.node[0].field).toBe('Description');
    expect(results.edge.map((hit) => hit.id)).toEqual(['e1']);
    expect(results.comment.map((hit) => hit.id)).toEqual(['c1']);
    expect(results.total).toBe(3);
  });

  it('requires every term and ranks cards matching in more fields first', () => {
    expect(searchBoard('orders rows', source).node.map((hit) => hit.id)).toEqual(['db']);
    expect(searchBoard('order', source).node.map((hit) => hit.id)).toEqual(['db', 'api']);
  });

  it('filters by element type', () => {
    const results = searchBoard('checkout', source, {
      kinds: ['comment'],
      categories: [],
      shapes: [],
      tags: [],
    });
    expect(results.node).toHaveLength(0);
    expect(results.comment).toHaveLength(1);
  });

  it('applies card filters to cards, connection ends and comment targets', () => {
    const filters = { kinds: [], categories: [], shapes: [], tags: ['TEAM:WEB'] };
    const results = searchBoard('', source, filters);
    expect(results.node.map((hit) => hit.id)).toEqual(['web']);
    expect(results.edge.map((hit) => hit.id)).toEqual(['e1']);
    expect(results.comment).toHaveLength(0);

    const dbOnly = searchBoard('', source, {
      kinds: [],
      categories: ['database'],
      shapes: ['cylinder'],
      tags: [],
    });
    expect(dbOnly.node.map((hit) => hit.id)).toEqual(['db']);
    expect(dbOnly.comment.map((hit) => hit.id)).toEqual(['c1']);
  });

  it('returns nothing for an empty query without filters', () => {
    expect(searchBoard('   ', source).total).toBe(0);
  });

  it('builds short snippets around the match and lists tags by frequency', () => {
    const long = `${'a'.repeat(80)} needle ${'b'.repeat(80)}`;
    const snippet = makeSnippet(long, 'needle');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippet).toContain('needle');
    expect(collectTags([...nodes, node('x', { tags: ['Team:Web'] })])).toEqual([
      'team:web',
      'team:payments',
    ]);
  });
});

describe('lint markers', () => {
  it('groups errors and warnings per card and connection, skipping info findings', () => {
    const markers = buildLintMarkers([
      { id: 'w', severity: 'warning', title: 'Warn', detail: '', nodeIds: ['a'] },
      {
        id: 'e',
        severity: 'error',
        title: 'Err',
        detail: '',
        nodeIds: ['a', 'b'],
        edgeIds: ['ab'],
        itemNotes: { a: '1 replica' },
      },
      { id: 'i', severity: 'info', title: 'Info', detail: '', nodeIds: ['c'] },
    ]);
    const a = markers.nodes.get('a');
    expect(a?.severity).toBe('error');
    expect(a?.messages.map((message) => message.findingId)).toEqual(['e', 'w']);
    expect(a?.messages[0].note).toBe('1 replica');
    expect(markers.nodes.has('c')).toBe(false);
    expect(markers.edges.get('ab')?.severity).toBe('error');
    expect(a && describeMarker(a)).toBe('1 error, 1 warning: Err — 1 replica; Warn');
  });

  it('marks the connection for client-to-database links and forbidden-connection rules', () => {
    const nodes = [node('client', { category: 'client' }), node('db', { category: 'database' })];
    const edges = [edge('cd', 'client', 'db')];
    const report = analyzeArchitecture(nodes, edges);
    const finding = report.findings.find((candidate) => candidate.id === 'client-db-cd');
    expect(finding?.edgeIds).toEqual(['cd']);
    expect(finding !== undefined && findingTargets(finding, 'cd')).toBe(true);

    const [ruleFinding] = evaluateHealthRules(
      [
        normalizeRule({
          id: 'r',
          name: 'No client to DB',
          kind: 'forbidden-connection',
          categories: ['client'],
          targetCategories: ['database'],
        }),
      ],
      nodes,
      edges,
    );
    expect(ruleFinding.edgeIds).toEqual(['cd']);
    expect(ruleFinding.itemNotes?.client).toContain('connects to');
  });
});

describe('edge palette', () => {
  it('swaps type colours for the colour-blind-safe palette but keeps hand-picked colours', () => {
    expect(edgeTypeColor('http', false)).toBe('#3b82f6');
    expect(edgeTypeColor('http', true)).toBe(COLOR_BLIND_EDGE_COLORS.http);
    expect(displayEdgeColor('auth', '#123456', true)).toBe('#123456');
    expect(displayEdgeColor('auth', null, true)).toBe(COLOR_BLIND_EDGE_COLORS.auth);
  });

  it('gives the system connection types distinct colours', () => {
    const system = [
      'http',
      'grpc',
      'async-event',
      'data-flow',
      'cache',
      'replication',
      'auth',
    ] as const;
    const colors = new Set(system.map((type) => COLOR_BLIND_EDGE_COLORS[type]));
    expect(colors.size).toBe(system.length);
  });
});

describe('toolbar keyboard navigation', () => {
  it('wraps arrow keys and supports Home / End', () => {
    expect(nextIndexForKey('ArrowRight', 2, 3, 'horizontal')).toBe(0);
    expect(nextIndexForKey('ArrowLeft', 0, 3, 'horizontal')).toBe(2);
    expect(nextIndexForKey('ArrowDown', 0, 3, 'horizontal')).toBeNull();
    expect(nextIndexForKey('ArrowDown', 0, 3, 'both')).toBe(1);
    expect(nextIndexForKey('Home', 2, 3, 'horizontal')).toBe(0);
    expect(nextIndexForKey('End', 0, 3, 'horizontal')).toBe(2);
    expect(nextIndexForKey('a', 0, 3, 'both')).toBeNull();
  });
});
