import type { ConnectionEdge, CreateBoardInput, RoleNode, Story } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { parsePlantUml, parseStructurizr } from '@/lib/iacImport';
import { buildC4PlantUml, buildStructurizrDsl } from '@/lib/interop/c4Export';
import { storyToMermaidSequence, storyToPlantUmlSequence } from '@/lib/interop/sequenceExport';

import { edge, node } from './testFixtures';

function titles(sheet: CreateBoardInput): string[] {
  return (sheet.nodes ?? []).map((item) => item.title).sort();
}

function shopSheet(): { name: string; nodes: RoleNode[]; edges: ConnectionEdge[] } {
  const nodes = [
    node('alice', { title: 'Shopper', category: 'customer', position: { x: 0, y: 0 } }),
    node('web', { title: 'Web App', category: 'client', position: { x: 0, y: 300 } }),
    node('shop', {
      title: 'Shop Platform',
      shape: 'frame',
      position: { x: 400, y: 0 },
      width: 800,
      height: 600,
    }),
    node('api', {
      title: 'Orders API',
      tags: ['tech:Go'],
      oneLiner: 'Takes orders',
      position: { x: 450, y: 50 },
    }),
    node('db', {
      title: 'Orders DB',
      shape: 'cylinder',
      category: 'database',
      position: { x: 450, y: 300 },
    }),
    node('queue', { title: 'Order Events', category: 'messaging', position: { x: 800, y: 300 } }),
    node('note', { title: 'Remember PCI', shape: 'sticky', position: { x: 500, y: 500 } }),
  ];
  const edges = [
    edge('e1', 'alice', 'web', { label: 'Browses' }),
    edge('e2', 'web', 'api', { whatFlows: 'Order JSON' }),
    edge('e3', 'api', 'db', { type: 'data-flow', label: 'Writes' }),
    edge('e4', 'api', 'queue', { type: 'async-event', label: 'Publishes' }),
    edge('e5', 'note', 'api'),
  ];
  return { name: 'Shop', nodes, edges };
}

describe('buildStructurizrDsl', () => {
  it('maps people, systems, frames and containers and reads back through the importer', () => {
    const sheet = shopSheet();
    const dsl = buildStructurizrDsl([sheet]);

    expect(dsl).toContain('shopper = person "Shopper"');
    expect(dsl).toContain('web_app = softwareSystem "Web App"');
    expect(dsl).toContain('shop_platform = softwareSystem "Shop Platform" {');
    expect(dsl).toContain('orders_api = container "Orders API" "Takes orders" "Go"');
    expect(dsl).toContain('orders_db = container "Orders DB" "" "Data & Storage" "Database"');
    expect(dsl).toContain('order_events = container "Order Events" "" "Messaging & Queue" "Queue"');
    expect(dsl).toContain('// sticky: Remember PCI');
    expect(dsl).toContain('web_app -> orders_api "Order JSON" "HTTP / REST"');
    expect(dsl).toContain('orders_api -> order_events "Publishes" "Async Event / Queue"');
    expect(dsl).toContain('include *');
    expect(dsl).toContain('container shop_platform');

    const imported = parseStructurizr(dsl);
    expect(titles(imported)).toEqual(
      ['Order Events', 'Orders API', 'Orders DB', 'Shop Platform', 'Shopper', 'Web App'].sort(),
    );
    expect(imported.edges).toHaveLength(4);
  });

  it('gives duplicate and keyword titles unique, valid identifiers', () => {
    const nodes = [
      node('a', { title: 'API', position: { x: 0, y: 0 } }),
      node('b', { title: 'API', position: { x: 300, y: 0 } }),
      node('c', { title: 'Person', position: { x: 600, y: 0 } }),
      node('d', { title: '3rd-party Ñandú', position: { x: 900, y: 0 } }),
    ];
    const edges = [edge('e1', 'a', 'b'), edge('e2', 'b', 'c'), edge('e3', 'c', 'd')];
    const dsl = buildStructurizrDsl([{ name: 'Dupes', nodes, edges }]);

    expect(dsl).toContain('api = softwareSystem "API"');
    expect(dsl).toContain('api_2 = softwareSystem "API"');
    expect(dsl).toContain('person_1 = softwareSystem "Person"');
    expect(dsl).toContain('n_3rd_party_nandu = softwareSystem "3rd-party Ñandú"');
    for (const [, id] of dsl.matchAll(/^\s*(\S+) = /gm)) expect(id).toMatch(/^[a-z_][a-z0-9_]*$/);

    const imported = parseStructurizr(dsl);
    expect(titles(imported)).toEqual(['3rd-party Ñandú', 'API', 'API', 'Person']);
    expect(imported.edges).toHaveLength(3);
  });

  it('escapes quotes and flattens newlines in strings', () => {
    const nodes = [node('a', { title: 'Say "hi"', oneLiner: 'line one\nline two' })];
    const dsl = buildStructurizrDsl([{ name: 'Escapes', nodes, edges: [] }]);
    expect(dsl).toContain('say_hi = softwareSystem "Say \\"hi\\"" "line one line two"');
  });

  it('keeps identifiers unique across sheets and lists each sheet in its own view', () => {
    const first = { name: 'One', nodes: [node('a', { title: 'API' })], edges: [] };
    const second = { name: 'Two', nodes: [node('a', { title: 'API' })], edges: [] };
    const dsl = buildStructurizrDsl([first, second]);
    expect(dsl).toContain('workspace "FlowForge workspace" {');
    expect(dsl).toContain('systemLandscape "one_landscape"');
    expect(dsl).toContain('systemLandscape "two_landscape"');
    expect(dsl).toContain('include api\n');
    expect(dsl).toContain('include api_2\n');
    expect(dsl).not.toContain('include *');
  });

  it('drops self-loops and parent/child relationships', () => {
    const nodes = [
      node('frame', { title: 'System', shape: 'frame', width: 600, height: 400 }),
      node('svc', { title: 'Service', position: { x: 20, y: 20 } }),
    ];
    const edges = [edge('e1', 'svc', 'svc'), edge('e2', 'frame', 'svc')];
    const dsl = buildStructurizrDsl([{ name: 'Loops', nodes, edges }]);
    expect(dsl).not.toMatch(/^\s*service -> service/m);
    expect(dsl).toContain('// skipped system -> service');
  });
});

describe('buildC4PlantUml', () => {
  it('emits C4 macros with boundaries and reads back through the importer', () => {
    const sheet = shopSheet();
    const puml = buildC4PlantUml(sheet);

    expect(puml.startsWith('@startuml\n!include <C4/C4_Container>')).toBe(true);
    expect(puml.endsWith('@enduml')).toBe(true);
    expect(puml).toContain('Person(shopper, "Shopper")');
    expect(puml).toContain('System(web_app, "Web App")');
    expect(puml).toContain('System_Boundary(shop_platform, "Shop Platform") {');
    expect(puml).toContain('  Container(orders_api, "Orders API", "Go", "Takes orders")');
    expect(puml).toContain('  ContainerDb(orders_db, "Orders DB", "Data & Storage")');
    expect(puml).toContain('  ContainerQueue(order_events, "Order Events", "Messaging & Queue")');
    expect(puml).toContain('Rel(orders_api, orders_db, "Writes", "SQL / Data Query")');
    expect(puml).toContain("' sticky: Remember PCI");

    // Boundaries are not elements, so the frame does not come back as a node.
    const imported = parsePlantUml(puml);
    const expected = sheet.nodes
      .filter((item) => item.shape !== 'frame' && item.shape !== 'sticky')
      .map((item) => item.title)
      .sort();
    expect(titles(imported)).toEqual(expected);
    expect(imported.edges).toHaveLength(4);
  });

  it('uses BiRel for two-way edges and replaces double quotes', () => {
    const nodes = [node('a', { title: 'A "quoted"' }), node('b', { title: 'B' })];
    const puml = buildC4PlantUml({
      name: 'Two way',
      nodes,
      edges: [edge('e1', 'a', 'b', { direction: 'two-way', label: 'Syncs' })],
    });
    expect(puml).toContain(`System(a_quoted, "A 'quoted'")`);
    expect(puml).toContain('BiRel(a_quoted, b, "Syncs", "HTTP / REST")');
  });
});

describe('story → sequence diagrams', () => {
  const nodes = [
    node('client', { title: 'Client' }),
    node('api', { title: 'API; v2' }),
    node('bus', { title: 'Event Bus', category: 'messaging' }),
  ];
  const edges = [
    edge('e1', 'client', 'api', { label: 'POST /orders' }),
    edge('e2', 'api', 'bus', { type: 'async-event', label: 'order.created' }),
    edge('e3', 'api', 'client', { style: 'dashed', direction: 'two-way' }),
    edge('dangling', 'api', 'ghost'),
  ];
  const story: Story = {
    id: 's1',
    name: 'Place #1 order',
    steps: [
      {
        id: '1',
        targetType: 'node',
        targetId: 'client',
        title: 'User clicks buy',
        caption: 'Cart is full',
      },
      { id: '2', targetType: 'edge', targetId: 'e1', title: '', caption: '' },
      { id: '3', targetType: 'edge', targetId: 'e2', title: 'Emit event', caption: '' },
      { id: '4', targetType: 'node', targetId: 'missing', title: 'Gone', caption: '' },
      { id: '5', targetType: 'edge', targetId: 'dangling', title: 'Nowhere', caption: '' },
      { id: '6', targetType: 'edge', targetId: 'e3', title: '', caption: '' },
    ],
  };

  it('builds a Mermaid sequence with notes, messages and escaped text', () => {
    expect(storyToMermaidSequence(story, nodes, edges)).toBe(
      [
        'sequenceDiagram',
        '  title Place #35;1 order',
        '  participant p1 as Client',
        '  participant p2 as API#59; v2',
        '  participant p3 as Event Bus',
        '  Note over p1: User clicks buy<br/>Cart is full',
        '  p1->>p2: POST /orders',
        '  p2-)p3: Emit event',
        '  p2-->>p1: HTTP / REST',
      ].join('\n'),
    );
  });

  it('builds a PlantUML sequence with quoted participants', () => {
    expect(storyToPlantUmlSequence(story, nodes, edges)).toBe(
      [
        '@startuml',
        'title Place #1 order',
        'participant "Client" as p1',
        'participant "API; v2" as p2',
        'participant "Event Bus" as p3',
        'note over p1 : User clicks buy\\nCart is full',
        'p1 -> p2 : POST /orders',
        'p2 ->> p3 : Emit event',
        'p2 --> p1 : HTTP / REST',
        '@enduml',
      ].join('\n'),
    );
  });

  it('skips every step whose target is missing', () => {
    const onlyMissing: Story = {
      ...story,
      steps: story.steps.filter((step) => ['4', '5'].includes(step.id)),
    };
    const mermaid = storyToMermaidSequence(onlyMissing, nodes, edges);
    expect(mermaid).not.toContain('participant');
    expect(mermaid).not.toContain('Gone');
    expect(mermaid).not.toContain('Nowhere');
    expect(storyToPlantUmlSequence(onlyMissing, nodes, edges)).not.toContain('participant');
  });
});
