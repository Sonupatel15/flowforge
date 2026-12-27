import { describe, expect, it } from 'vitest';

import { analyzeArchitecture } from '@/lib/architectureLint';
import { buildCyclePreviewStory } from '@/lib/flowAnalysis';
import { evaluateHealthRules, normalizeRule, ruleViolations } from '@/lib/healthRules';
import { analyzeFailure } from '@/lib/whatIf';

import { edge, lane, node, sysMeta } from './testFixtures';

describe('failure what-if', () => {
  // client → lb → api-a → db
  //            ↘ api-b ↗      (api-b is slower)
  const nodes = [
    node('client', { category: 'client', sysMeta: sysMeta({ latencyMs: 1 }) }),
    node('lb', { sysMeta: sysMeta({ latencyMs: 2 }) }),
    node('api-a', { sysMeta: sysMeta({ latencyMs: 10 }) }),
    node('api-b', { sysMeta: sysMeta({ latencyMs: 40 }) }),
    node('db', { category: 'database', sysMeta: sysMeta({ latencyMs: 5 }) }),
    node('report', { sysMeta: sysMeta({ latencyMs: 3 }) }),
    node('note', { shape: 'sticky' }),
  ];
  const edges = [
    edge('e1', 'client', 'lb'),
    edge('e2', 'lb', 'api-a'),
    edge('e3', 'lb', 'api-b'),
    edge('e4', 'api-a', 'db'),
    edge('e5', 'api-b', 'db'),
    edge('e6', 'api-a', 'report'),
  ];

  it('marks what is cut off and what reroutes more slowly', () => {
    const impact = analyzeFailure(nodes, edges, ['api-a']);
    expect(impact.entryIds).toEqual(['client']);
    expect(impact.unreachableIds).toEqual(['report']);
    expect(impact.slower).toEqual([{ nodeId: 'db', beforeMs: 18, afterMs: 48 }]);
    expect(impact.states.get('api-a')).toBe('down');
    expect(impact.states.get('report')).toBe('unreachable');
    expect(impact.states.get('db')).toBe('slower');
    expect(impact.brokenEdgeIds.sort()).toEqual(['e2', 'e4', 'e6']);
    expect(impact.worstLatencyBeforeMs).toBe(43);
    expect(impact.worstLatencyAfterMs).toBe(48);
  });

  it('cuts off everything downstream when the only path fails, and ignores annotations', () => {
    const impact = analyzeFailure(nodes, edges, ['lb', 'note', 'missing']);
    expect(impact.failedIds).toEqual(['lb']);
    expect(impact.unreachableIds.sort()).toEqual(['api-a', 'api-b', 'db', 'report']);
    expect(impact.states.has('note')).toBe(false);
  });

  it('treats the declared source of a two-way link as the caller and travels it both ways', () => {
    const graph = [node('client'), node('lb'), node('batch'), node('cache')];
    const links = [
      edge('a', 'client', 'lb', { direction: 'two-way' }),
      edge('b', 'lb', 'batch'),
      edge('c', 'batch', 'cache'),
      edge('d', 'cache', 'lb', { direction: 'two-way' }),
    ];
    const impact = analyzeFailure(graph, links, ['batch']);
    expect(impact.entryIds).toEqual(['client']);
    // cache stays reachable from lb through the two-way link, against its declared direction.
    expect(impact.unreachableIds).toEqual([]);
  });
});

describe('custom health rules', () => {
  const nodes = [
    node('orders-db', {
      category: 'database',
      sysMeta: sysMeta({ replicas: 1, latencyMs: 4, costMonthly: 900 }),
    }),
    node('users-db', { category: 'database', sysMeta: sysMeta({ replicas: 3 }) }),
    node('cache', { category: 'database', customType: 'cache', sysMeta: null }),
    node('api', {
      category: 'compute',
      tags: ['owner:payments'],
      sysMeta: sysMeta({ latencyMs: 450 }),
    }),
    node('worker', { category: 'compute', tags: [] }),
    node('web', { category: 'client' }),
    lane('lane', 0, 0),
  ];
  const edges = [edge('e1', 'web', 'orders-db'), edge('e2', 'web', 'api')];

  it('checks each rule kind', () => {
    const names = (rule: Parameters<typeof normalizeRule>[0]): string[] =>
      ruleViolations(normalizeRule(rule), nodes, edges).map((violation) => violation.node.id);

    expect(
      names({ id: 'r', name: 'r', kind: 'min-replicas', categories: ['database'], value: 2 }),
    ).toEqual(['orders-db', 'cache']);
    expect(names({ id: 'r', name: 'r', kind: 'max-latency', value: 200 })).toEqual(['api']);
    expect(names({ id: 'r', name: 'r', kind: 'max-cost', value: 500 })).toEqual(['orders-db']);
    expect(
      names({
        id: 'r',
        name: 'r',
        kind: 'required-tag-prefix',
        categories: ['compute'],
        text: 'Owner:',
      }),
    ).toEqual(['worker']);
    expect(
      names({
        id: 'r',
        name: 'r',
        kind: 'required-field',
        field: 'oneLiner',
        shapes: ['rectangle'],
      }),
    ).toHaveLength(6);
    expect(
      names({
        id: 'r',
        name: 'r',
        kind: 'forbidden-connection',
        categories: ['client'],
        targetCategories: ['database'],
      }),
    ).toEqual(['web']);
    expect(
      names({ id: 'r', name: 'r', kind: 'min-replicas', customTypes: ['cache'], value: 1 }),
    ).toEqual(['cache']);
  });

  it('reports one finding per broken, enabled rule and feeds the architecture score', () => {
    const rules = [
      normalizeRule({
        id: 'a',
        name: 'DB replicas',
        kind: 'min-replicas',
        categories: ['database'],
        value: 2,
        severity: 'error',
      }),
      normalizeRule({ id: 'b', name: 'Off', kind: 'max-latency', value: 1, enabled: false }),
      normalizeRule({ id: 'c', name: 'Fine', kind: 'max-cost', value: 10_000 }),
    ];
    const findings = evaluateHealthRules(rules, nodes, edges);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      id: 'rule:a',
      severity: 'error',
      nodeIds: ['orders-db', 'cache'],
    });
    expect(findings[0].detail).toContain('orders-db (1 replicas)');

    const withRules = analyzeArchitecture(nodes, edges, rules);
    const without = analyzeArchitecture(nodes, edges);
    expect(withRules.findings.length).toBe(without.findings.length + 1);
    expect(withRules.findings.some((finding) => finding.id === 'rule:a')).toBe(true);
    expect(withRules.score).toBeLessThanOrEqual(without.score);
  });
});

describe('preview with swimlanes', () => {
  it('skips lanes as steps and names the lane in captions', () => {
    const nodes = [
      lane('sales-lane', 0, 0),
      node('lead', { title: 'Qualify lead', position: { x: 100, y: 50 }, oneLiner: 'Score it' }),
      node('deal', { title: 'Close deal', position: { x: 400, y: 50 } }),
    ];
    nodes[0].title = 'Sales';
    const story = buildCyclePreviewStory(nodes, [edge('e', 'lead', 'deal')], 'complete');
    expect(story.steps.map((step) => step.targetId)).toEqual(['lead', 'e', 'deal']);
    expect(story.steps[0].caption).toBe('Lane: Sales · Score it');
  });
});
