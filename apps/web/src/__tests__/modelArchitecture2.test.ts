import type { DecisionRecord, TagStyle } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { hasCodeChanges, planCodeApplication, summarizeCodeChanges } from '@/lib/actions/codePane';
import { type CodeChanges, diffCode, graphToCode } from '@/lib/codeSync/flowCode';
import {
  decisionFileName,
  decisionsForElement,
  decisionsForElements,
  decisionsToMarkdown,
  decisionToMarkdown,
  elementLabel,
  formatDecisionNumber,
  isoDateOf,
  linkElements,
  nextDecisionNumber,
} from '@/lib/model/decisions';
import { computeDependencies, dependenciesToMarkdown } from '@/lib/model/dependencies';
import {
  duplicateTags,
  parseTagStyles,
  serializeTagStyleTheme,
  tagStylePatches,
} from '@/lib/model/tagStyles';

import { edge, node } from './testFixtures';

describe('computeDependencies', () => {
  const nodes = ['a', 'b', 'c', 'd', 'gw'].map((id) => node(id, { title: id.toUpperCase() }));

  it('lists direct and transitive dependencies up to the depth', () => {
    const edges = [edge('e1', 'a', 'b'), edge('e2', 'b', 'c'), edge('e3', 'c', 'd')];
    const depth1 = computeDependencies(nodes, edges, 'a', 1);
    expect(depth1.downstream.map((item) => item.nodeId)).toEqual(['b']);
    expect(depth1.upstream).toEqual([]);

    const depth3 = computeDependencies(nodes, edges, 'a', 3);
    expect(depth3.downstream.map((item) => [item.nodeId, item.depth])).toEqual([
      ['b', 1],
      ['c', 2],
      ['d', 3],
    ]);
    expect(computeDependencies(nodes, edges, 'd', 2).upstream.map((item) => item.nodeId)).toEqual([
      'c',
      'b',
    ]);
  });

  it('terminates on cycles and lists each node once at its shortest depth', () => {
    const edges = [
      edge('e1', 'a', 'b'),
      edge('e2', 'b', 'c'),
      edge('e3', 'c', 'a'),
      edge('e4', 'a', 'c'),
    ];
    const report = computeDependencies(nodes, edges, 'a', 3);
    expect(report.downstream.map((item) => [item.nodeId, item.depth])).toEqual([
      ['b', 1],
      ['c', 1],
    ]);
    expect(report.upstream.map((item) => item.nodeId)).toEqual(['c', 'b']);
  });

  it('follows two-way connections both ways and clamps the depth', () => {
    const edges = [edge('e1', 'b', 'a', { direction: 'two-way' })];
    const report = computeDependencies(nodes, edges, 'a', 99);
    expect(report.depth).toBe(3);
    expect(report.downstream[0]).toMatchObject({ nodeId: 'b', fromId: 'a', toId: 'b' });
    expect(report.upstream[0]).toMatchObject({ nodeId: 'b', fromId: 'b', toId: 'a' });
    expect(computeDependencies(nodes, edges, 'a', 0).depth).toBe(1);
  });

  it('keeps the intermediary of a connection and lists what passes through a node', () => {
    const edges = [edge('e1', 'a', 'b', { via: 'gw' }), edge('e2', 'c', 'a', { via: 'gw' })];
    const report = computeDependencies(nodes, edges, 'a', 1);
    expect(report.downstream[0]).toMatchObject({ nodeId: 'b', viaId: 'gw' });

    const gateway = computeDependencies(nodes, edges, 'gw', 1);
    expect(gateway.passesThrough).toEqual([
      { edgeId: 'e1', fromId: 'a', toId: 'b' },
      { edgeId: 'e2', fromId: 'c', toId: 'a' },
    ]);

    const titleOf = (id: string): string => id.toUpperCase();
    const markdown = dependenciesToMarkdown(report, titleOf);
    expect(markdown).toContain('# Dependencies of A');
    expect(markdown).toContain('- **B** (direct): A → B via GW');
    expect(dependenciesToMarkdown(gateway, titleOf)).toContain('- A → B');
  });

  it('ignores connections to missing nodes and unknown start nodes', () => {
    const edges = [edge('e1', 'a', 'ghost')];
    expect(computeDependencies(nodes, edges, 'a', 2).downstream).toEqual([]);
    expect(computeDependencies(nodes, edges, 'nope', 2).upstream).toEqual([]);
  });
});

function decision(number: number, overrides: Partial<DecisionRecord> = {}): DecisionRecord {
  return {
    id: `d${number}`,
    number,
    title: `Decision ${number}`,
    status: 'accepted',
    date: '2026-12-01',
    context: '',
    decision: '',
    consequences: '',
    elementIds: [],
    ...overrides,
  };
}

describe('decision records', () => {
  it('numbers new records after the highest number', () => {
    expect(nextDecisionNumber([])).toBe(1);
    expect(nextDecisionNumber([decision(3), decision(1)])).toBe(4);
    expect(formatDecisionNumber(7)).toBe('ADR-0007');
  });

  it('finds the decisions about an element or a selection, by number', () => {
    const decisions = [
      decision(2, { elementIds: ['n1', 'e1'] }),
      decision(1, { elementIds: ['n1'] }),
      decision(3, { elementIds: ['n2'] }),
    ];
    expect(decisionsForElement(decisions, 'n1').map((d) => d.number)).toEqual([1, 2]);
    expect(decisionsForElement(decisions, 'zzz')).toEqual([]);
    expect(decisionsForElements(decisions, ['e1', 'n2']).map((d) => d.number)).toEqual([2, 3]);
  });

  it('links elements without duplicates', () => {
    expect(linkElements(['a', 'b'], ['b', 'c', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('formats local dates as YYYY-MM-DD', () => {
    expect(isoDateOf(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('renders the ADR template with related elements', () => {
    const nodes = [node('n1', { title: 'Order API' }), node('n2', { title: 'Orders DB' })];
    const edges = [edge('e1', 'n1', 'n2', { label: 'SQL' })];
    const labelOf = (id: string): ReturnType<typeof elementLabel> => elementLabel(id, nodes, edges);
    const record = decision(3, {
      title: 'Use PostgreSQL',
      context: 'We need transactions.',
      elementIds: ['n2', 'e1', 'gone'],
    });
    const markdown = decisionToMarkdown(record, labelOf);
    expect(markdown).toContain('# ADR-0003: Use PostgreSQL');
    expect(markdown).toContain('- Status: Accepted');
    expect(markdown).toContain('## Context\n\nWe need transactions.');
    expect(markdown).toContain('## Decision\n\n_None._');
    expect(markdown).toContain('- Orders DB (node)');
    expect(markdown).toContain('- Order API → Orders DB (SQL) (connection)');
    expect(markdown).toContain('- Removed element (missing)');
    expect(decisionFileName(record)).toBe('ADR-0003-use-postgresql.md');

    const all = decisionsToMarkdown([record, decision(1)], labelOf, 'Shop');
    expect(all.startsWith('# Architecture decisions: Shop')).toBe(true);
    expect(all.indexOf('## ADR-0001')).toBeLessThan(all.indexOf('## ADR-0003'));
    expect(all).toContain('### Context');
  });
});

describe('tag styles', () => {
  const styles: TagStyle[] = [
    { tag: 'external', color: '#ef4444', shape: 'hexagon', strokeStyle: 'dashed' },
    { tag: 'db', shape: 'cylinder', icon: 'Database' },
  ];

  it('patches nodes with the first matching style, only changed fields', () => {
    const nodes = [
      node('n1', { tags: ['db', 'external'] }),
      node('n2', { tags: ['db'], shape: 'cylinder', icon: 'Database' }),
      node('n3', { tags: ['other'] }),
      node('n4', { tags: ['db'], locked: true }),
      node('n5', { tags: ['external'], shape: 'lane' }),
    ];
    const { patches, skippedLocked } = tagStylePatches(nodes, styles);
    expect(skippedLocked).toBe(1);
    expect(patches).toEqual([
      { id: 'n1', patch: { color: '#ef4444', strokeStyle: 'dashed', shape: 'hexagon' } },
      // Containers keep their shape.
      { id: 'n5', patch: { color: '#ef4444', strokeStyle: 'dashed' } },
    ]);
  });

  it('round-trips the theme file and accepts a bare list', () => {
    const text = serializeTagStyleTheme(styles);
    expect(JSON.parse(text)).toEqual({ flowforgeTagStyles: 1, styles });
    expect(parseTagStyles(text)).toEqual({ ok: true, styles });
    expect(parseTagStyles(JSON.stringify(styles))).toEqual({ ok: true, styles });
  });

  it('reports JSON and schema errors readably', () => {
    const notJson = parseTagStyles('{ nope');
    expect(notJson.ok).toBe(false);
    const bad = parseTagStyles(
      JSON.stringify({ flowforgeTagStyles: 1, styles: [{ tag: 'x', color: 'red' }] }),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toMatch(/^styles\[0\]\.color: /);
    const version = parseTagStyles(JSON.stringify({ flowforgeTagStyles: 2, styles: [] }));
    expect(version).toEqual({ ok: false, errors: ['Unsupported theme version 2.'] });
    expect(parseTagStyles('{"a":1}').ok).toBe(false);
  });

  it('finds duplicate tags', () => {
    expect(duplicateTags([...styles, { tag: 'db ' }])).toEqual(['db']);
  });
});

describe('code pane application', () => {
  function sample(): { nodes: ReturnType<typeof node>[]; edges: ReturnType<typeof edge>[] } {
    return {
      nodes: [
        node('n1', { title: 'Web App', shape: 'card', position: { x: 0, y: 0 } }),
        node('n2', { title: 'Order API', shape: 'hexagon', position: { x: 400, y: 0 } }),
        node('n3', { title: 'Orders DB', shape: 'cylinder', position: { x: 800, y: 0 } }),
      ],
      edges: [edge('e1', 'n1', 'n2'), edge('e2', 'n2', 'n3')],
    };
  }
  let counter = 0;
  const context = { boardId: 'b1', createdBy: 'me', newId: () => `new${++counter}`, now: 'T' };

  it('summarises changes', () => {
    const changes: CodeChanges = {
      addNodes: [
        { alias: 'x', title: 'X', shape: 'rectangle' },
        { alias: 'y', title: 'Y', shape: 'rectangle' },
      ],
      updateNodes: [{ id: 'n1', title: 'Web' }],
      removeNodeIds: [],
      addEdges: [],
      updateEdges: [],
      removeEdgeIds: ['e1'],
    };
    expect(summarizeCodeChanges(changes)).toBe('+2 nodes, 1 renamed, −1 connection');
    expect(hasCodeChanges(changes)).toBe(true);
    const none = { ...changes, addNodes: [], updateNodes: [], removeEdgeIds: [] };
    expect(summarizeCodeChanges(none)).toBe('No changes');
    expect(hasCodeChanges(none)).toBe(false);
  });

  it('builds the next graph from an edited code view', () => {
    counter = 0;
    const { nodes, edges } = sample();
    const view = graphToCode(nodes, edges);
    const edited = view.code
      .replace('Web App', 'Storefront')
      .split('\n')
      .filter((line) => !line.includes('orders_db'))
      .concat('    order_api --> cache(("Cache"))')
      .join('\n');
    const { changes, errors } = diffCode(edited, nodes, edges, view.aliasToId);
    expect(errors).toEqual([]);

    const plan = planCodeApplication(nodes, edges, changes, context);
    expect(plan.changed).toBe(true);
    expect(plan.nodes.map((n) => n.title)).toEqual(['Storefront', 'Order API', 'Cache']);
    expect(plan.removedNodeIds).toEqual(['n3']);
    const cache = plan.nodes.find((n) => n.title === 'Cache');
    expect(cache).toMatchObject({ id: 'new1', shape: 'circle', boardId: 'b1', createdBy: 'me' });
    // Placed to the right of the existing content.
    expect(cache?.position.x).toBeGreaterThan(400 + 196);
    expect(plan.createdIds).toEqual({ cache: 'new1' });
    expect(plan.edges.map((e) => [e.source, e.target])).toEqual([
      ['n1', 'n2'],
      ['n2', 'new1'],
    ]);
  });

  it('never changes locked nodes or connections', () => {
    const { nodes, edges } = sample();
    nodes[2] = { ...nodes[2], locked: true } as (typeof nodes)[number];
    edges[0] = { ...edges[0], locked: true } as (typeof edges)[number];
    const changes: CodeChanges = {
      addNodes: [],
      updateNodes: [{ id: 'n3', title: 'Renamed' }],
      removeNodeIds: ['n3'],
      addEdges: [],
      updateEdges: [{ id: 'e1', label: 'x' }],
      removeEdgeIds: ['e2'],
    };
    const plan = planCodeApplication(nodes, edges, changes, context);
    expect(plan.changed).toBe(false);
    expect(plan.skippedLocked).toBe(3);
    expect(plan.nodes).toEqual(nodes);
    // e2 belongs to the kept locked node n3, so it stays too.
    expect(plan.edges).toEqual(edges);
  });

  it('removes every connection of a removed node and skips invalid new connections', () => {
    const { nodes, edges } = sample();
    const extra = edge('e3', 'n2', 'sticky');
    const changes: CodeChanges = {
      addNodes: [],
      updateNodes: [],
      removeNodeIds: ['n2'],
      addEdges: [
        { source: 'n1', target: 'n1', label: '', style: 'solid', direction: 'one-way' },
        { source: 'n1', target: 'alias:missing', label: '', style: 'solid', direction: 'one-way' },
        { source: 'n1', target: 'n3', label: 'direct', style: 'dashed', direction: 'one-way' },
      ],
      updateEdges: [],
      removeEdgeIds: ['e1', 'e2'],
    };
    const plan = planCodeApplication(nodes, [...edges, extra], changes, context);
    expect(plan.edges.map((e) => [e.source, e.target, e.label, e.style])).toEqual([
      ['n1', 'n3', 'direct', 'dashed'],
    ]);
  });
});
