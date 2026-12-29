import type { ConnectionEdge, RoleNode } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { type CodeChanges, diffCode, graphToCode } from '@/lib/codeSync/flowCode';

import { edge, node } from './testFixtures';

const NO_CHANGES: CodeChanges = {
  addNodes: [],
  updateNodes: [],
  removeNodeIds: [],
  addEdges: [],
  updateEdges: [],
  removeEdgeIds: [],
};

function sample(): { nodes: RoleNode[]; edges: ConnectionEdge[] } {
  const nodes = [
    node('n1', { title: 'Web App', shape: 'card', position: { x: 0, y: 0 } }),
    node('n2', { title: 'Order API', shape: 'hexagon', position: { x: 400, y: 0 } }),
    node('n3', { title: 'Orders DB', shape: 'cylinder', position: { x: 800, y: 0 } }),
    node('n4', { title: 'Valid?', shape: 'diamond', position: { x: 0, y: 400 } }),
    node('n5', { title: 'Start', shape: 'pill', position: { x: 400, y: 400 } }),
    node('n6', { title: 'Cache', shape: 'circle', position: { x: 800, y: 400 } }),
  ];
  const edges = [
    edge('e1', 'n1', 'n2', { label: 'HTTPS' }),
    edge('e2', 'n2', 'n3', { style: 'dashed' }),
    edge('e3', 'n2', 'n6', { style: 'animated', direction: 'two-way' }),
    edge('e4', 'n4', 'n5', { style: 'dotted' }),
  ];
  return { nodes, edges };
}

/** Applies a text edit to the code generated for `nodes` / `edges` and returns the diff. */
function editCode(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  edit: (code: string) => string,
): ReturnType<typeof diffCode> {
  const view = graphToCode(nodes, edges);
  return diffCode(edit(view.code), nodes, edges, view.aliasToId);
}

describe('graphToCode', () => {
  it('writes a Mermaid flowchart with shapes, labels, styles and directions', () => {
    const { nodes, edges } = sample();
    const { code, aliasToId } = graphToCode(nodes, edges, 'LR');
    expect(code.split('\n')).toEqual([
      'flowchart LR',
      '    web_app["Web App"]',
      '    order_api{{"Order API"}}',
      '    orders_db[("Orders DB")]',
      '    valid{"Valid?"}',
      '    start(["Start"])',
      '    cache(("Cache"))',
      '    web_app -->|"HTTPS"| order_api',
      '    order_api -.-> orders_db',
      '    order_api <==> cache',
      '    valid -.-> start',
    ]);
    expect(aliasToId).toEqual({
      web_app: 'n1',
      order_api: 'n2',
      orders_db: 'n3',
      valid: 'n4',
      start: 'n5',
      cache: 'n6',
    });
  });

  it('gives duplicate titles unique aliases', () => {
    const { aliasToId } = graphToCode(
      [
        node('a', { title: 'Order API' }),
        node('b', { title: 'Order API' }),
        node('c', { title: 'order-api' }),
      ],
      [],
    );
    expect(aliasToId).toEqual({ order_api: 'a', order_api_2: 'b', order_api_3: 'c' });
  });

  it('never uses Mermaid keywords or invalid ids as aliases', () => {
    const { aliasToId } = graphToCode(
      [
        node('a', { title: 'End' }),
        node('b', { title: 'graph' }),
        node('c', { title: '123 Go' }),
        node('d', { title: '' }),
        node('e', { title: 'Café ☕' }),
      ],
      [],
    );
    expect(Object.keys(aliasToId)).toEqual(['end_node', 'graph_node', 'n_123_go', 'node', 'cafe']);
  });

  it('escapes quotes, hashes and line breaks in titles and labels', () => {
    const nodes = [node('a', { title: 'Say "hi" #1\nnow' }), node('b', { title: 'B' })];
    const edges = [edge('e', 'a', 'b', { label: 'a "b"' })];
    const { code } = graphToCode(nodes, edges);
    expect(code).toContain('say_hi_1_now["Say #quot;hi#quot; #35;1#10;now"]');
    expect(code).toContain('say_hi_1_now -->|"a #quot;b#quot;"| b');
  });

  it('writes frames as subgraphs and skips notes, text, images and lanes', () => {
    const nodes = [
      node('f', {
        title: 'Backend',
        shape: 'frame',
        position: { x: 0, y: 0 },
        width: 1000,
        height: 600,
      }),
      node('inner', { title: 'API', position: { x: 100, y: 100 } }),
      node('outer', { title: 'Client', position: { x: 2000, y: 0 } }),
      node('s', { title: 'Note', shape: 'sticky' }),
      node('t', { title: 'Label', shape: 'text' }),
      node('i', { title: 'Logo', shape: 'image' }),
      node('l', { title: 'Team', shape: 'lane', position: { x: 0, y: 2000 } }),
    ];
    const edges = [
      edge('e1', 'outer', 'inner'),
      edge('e2', 's', 'inner'),
      edge('e3', 'outer', 'f'),
    ];
    const { code, aliasToId } = graphToCode(nodes, edges);
    expect(code.split('\n')).toEqual([
      'flowchart TB',
      '    subgraph backend["Backend"]',
      '        api["API"]',
      '    end',
      '    client["Client"]',
      '    client --> api',
    ]);
    expect(Object.values(aliasToId).sort()).toEqual(['f', 'inner', 'outer']);
  });
});

describe('diffCode', () => {
  it('round-trips with no changes', () => {
    const { nodes, edges } = sample();
    nodes.push(
      node('f', {
        title: 'Zone',
        shape: 'frame',
        position: { x: -50, y: -50 },
        width: 2000,
        height: 300,
      }),
      node('dup', { title: 'Web App', shape: 'table', position: { x: 0, y: 900 } }),
      node('q', { title: 'He said "#1"', shape: 'code', position: { x: 300, y: 900 } }),
      node('s', { title: 'Sticky', shape: 'sticky' }),
    );
    edges.push(
      edge('e5', 'dup', 'q', { label: 'x | y' }),
      edge('e6', 'n1', 'n2', { label: 'retry' }),
    );
    expect(editCode(nodes, edges, (code) => code)).toEqual({ changes: NO_CHANGES, errors: [] });
  });

  it('renames a node', () => {
    const { nodes, edges } = sample();
    const result = editCode(nodes, edges, (code) =>
      code.replace('web_app["Web App"]', 'web_app["Storefront"]'),
    );
    expect(result.changes).toEqual({
      ...NO_CHANGES,
      updateNodes: [{ id: 'n1', title: 'Storefront' }],
    });
  });

  it('changes a shape and treats card as the same box as rectangle', () => {
    const { nodes, edges } = sample();
    const result = editCode(nodes, edges, (code) =>
      code
        .replace('web_app["Web App"]', 'web_app[("Web App")]')
        .replace('valid{"Valid?"}', 'valid["Valid?"]'),
    );
    expect(result.changes.updateNodes).toEqual([
      { id: 'n1', shape: 'cylinder' },
      { id: 'n4', shape: 'rectangle' },
    ]);
  });

  it('adds a node and an edge to it by alias', () => {
    const { nodes, edges } = sample();
    const result = editCode(
      nodes,
      edges,
      (code) => `${code}\n    order_api -->|"publish"| queue[("Queue")]`,
    );
    expect(result.changes).toEqual({
      ...NO_CHANGES,
      addNodes: [{ alias: 'queue', title: 'Queue', shape: 'cylinder' }],
      addEdges: [
        {
          source: 'n2',
          target: 'alias:queue',
          label: 'publish',
          style: 'solid',
          direction: 'one-way',
        },
      ],
    });
  });

  it('removes a deleted node and its edges', () => {
    const { nodes, edges } = sample();
    const result = editCode(nodes, edges, (code) =>
      code
        .split('\n')
        .filter((line) => !line.includes('cache'))
        .join('\n'),
    );
    expect(result.changes).toEqual({ ...NO_CHANGES, removeNodeIds: ['n6'], removeEdgeIds: ['e3'] });
  });

  it('removes a deleted edge', () => {
    const { nodes, edges } = sample();
    const result = editCode(nodes, edges, (code) =>
      code.replace('    order_api -.-> orders_db\n', ''),
    );
    expect(result.changes).toEqual({ ...NO_CHANGES, removeEdgeIds: ['e2'] });
  });

  it('edits an edge label', () => {
    const { nodes, edges } = sample();
    const result = editCode(nodes, edges, (code) => code.replace('|"HTTPS"|', '|"gRPC"|'));
    expect(result.changes).toEqual({ ...NO_CHANGES, updateEdges: [{ id: 'e1', label: 'gRPC' }] });
  });

  it('changes edge style and direction', () => {
    const { nodes, edges } = sample();
    const result = editCode(nodes, edges, (code) =>
      code
        .replace('order_api -.-> orders_db', 'order_api ==> orders_db')
        .replace('web_app -->|"HTTPS"|', 'web_app <-.->|"HTTPS"|')
        .replace('order_api <==> cache', 'order_api --> cache'),
    );
    expect(result.changes.updateEdges).toEqual([
      { id: 'e1', style: 'dashed', direction: 'two-way' },
      { id: 'e2', style: 'animated' },
      { id: 'e3', style: 'solid', direction: 'one-way' },
    ]);
    expect(result.changes.addEdges).toEqual([]);
    expect(result.changes.removeEdgeIds).toEqual([]);
  });

  it('parses chained edges, fan-out and inline declarations', () => {
    const result = diffCode(
      'flowchart LR\n  a["A"] --> b --> c(("C"))\n  c -.-> d & e',
      [],
      [],
      {},
    );
    expect(result.errors).toEqual([]);
    expect(result.changes.addNodes).toEqual([
      { alias: 'a', title: 'A', shape: 'rectangle' },
      { alias: 'b', title: 'b', shape: 'rectangle' },
      { alias: 'c', title: 'C', shape: 'circle' },
      { alias: 'd', title: 'd', shape: 'rectangle' },
      { alias: 'e', title: 'e', shape: 'rectangle' },
    ]);
    expect(result.changes.addEdges.map((e) => `${e.source}>${e.target}:${e.style}`)).toEqual([
      'alias:a>alias:b:solid',
      'alias:b>alias:c:solid',
      'alias:c>alias:d:dashed',
      'alias:c>alias:e:dashed',
    ]);
  });

  it('tolerates comments, blank lines, semicolons and directives', () => {
    const nodes = [node('n1', { title: 'A' }), node('n2', { title: 'B' })];
    const edges = [edge('e1', 'n1', 'n2')];
    const code = [
      '%% generated',
      'graph TD;',
      '',
      '  a["A"]; b["B"]',
      '  %% the call',
      '  a --> b;',
      '  classDef hot fill:#f00',
      '  style a fill:#f9f',
    ].join('\n');
    expect(diffCode(code, nodes, edges, { a: 'n1', b: 'n2' })).toEqual({
      changes: NO_CHANGES,
      errors: [],
    });
  });

  it('decodes entities and accepts unquoted labels', () => {
    const nodes = [node('n1', { title: 'Old' })];
    const result = diffCode('flowchart TB\n  a[Say #quot;hi#quot;]', nodes, [], { a: 'n1' });
    expect(result.changes.updateNodes).toEqual([{ id: 'n1', title: 'Say "hi"' }]);
  });

  it('reports syntax errors with line numbers and applies nothing', () => {
    const { nodes, edges } = sample();
    const result = editCode(nodes, edges, (code) =>
      code
        .replace('web_app["Web App"]', 'web_app["Renamed"]')
        .concat('\n    order_api --> \n    x["unclosed'),
    );
    expect(result.changes).toEqual(NO_CHANGES);
    expect(result.errors.map((error) => error.line)).toEqual([12, 13]);
  });

  it('requires a header and balanced subgraphs', () => {
    expect(diffCode('', [], [], {}).errors).toEqual([
      { line: 1, message: 'Start the code with a header such as "flowchart TB"' },
    ]);
    expect(diffCode('a --> b', [], [], {}).errors[0].line).toBe(1);
    expect(diffCode('flowchart TB\nsubgraph g["G"]\n  a', [], [], {}).errors).toEqual([
      { line: 2, message: 'This subgraph is missing its "end"' },
    ]);
    expect(diffCode('flowchart TB\n  a\nend', [], [], {}).errors[0].line).toBe(3);
  });

  it('rejects text-on-link arrows, reserved ids and edges to frames', () => {
    expect(diffCode('flowchart TB\n  a -- text --> b', [], [], {}).errors[0].message).toMatch(
      /-->\|/,
    );
    expect(diffCode('flowchart TB\n  a --> end', [], [], {}).errors[0].message).toMatch(/reserved/);
    const frame = node('f', { title: 'Zone', shape: 'frame' });
    const result = diffCode(
      'flowchart TB\n  subgraph zone["Zone"]\n  end\n  a --> zone',
      [frame],
      [],
      {
        zone: 'f',
      },
    );
    expect(result.errors[0]).toMatchObject({ line: 4 });
    expect(result.changes).toEqual(NO_CHANGES);
  });

  it('renames frames from subgraph titles but never removes them', () => {
    const nodes = [
      node('f', {
        title: 'Zone',
        shape: 'frame',
        position: { x: 0, y: 0 },
        width: 1000,
        height: 600,
      }),
      node('n1', { title: 'API', position: { x: 100, y: 100 } }),
    ];
    const renamed = editCode(nodes, [], (code) => code.replace('zone["Zone"]', 'zone["Backend"]'));
    expect(renamed.changes).toEqual({
      ...NO_CHANGES,
      updateNodes: [{ id: 'f', title: 'Backend' }],
    });

    const dropped = editCode(nodes, [], () => 'flowchart TB\n  api["API"]');
    expect(dropped.changes).toEqual(NO_CHANGES);
  });

  it('never removes skipped kinds or nodes the text never listed', () => {
    const nodes = [
      node('n1', { title: 'A' }),
      node('s', { title: 'Note', shape: 'sticky' }),
      node('i', { title: 'Logo', shape: 'image' }),
    ];
    const edges = [edge('e1', 's', 'n1')];
    const view = graphToCode(nodes, edges);
    const later = [...nodes, node('n2', { title: 'Added on canvas' })];
    const result = diffCode('flowchart TB', later, edges, view.aliasToId);
    expect(result.changes).toEqual({ ...NO_CHANGES, removeNodeIds: ['n1'] });
  });

  it('pairs parallel edges between the same nodes by label', () => {
    const nodes = [node('n1', { title: 'A' }), node('n2', { title: 'B' })];
    const edges = [
      edge('e1', 'n1', 'n2', { label: 'read' }),
      edge('e2', 'n1', 'n2', { label: 'write' }),
    ];
    const result = editCode(nodes, edges, (code) =>
      code.replace('|"read"| b\n', '|"read"| b\n    a --> b\n'),
    );
    expect(result.changes).toEqual({
      ...NO_CHANGES,
      addEdges: [{ source: 'n1', target: 'n2', label: '', style: 'solid', direction: 'one-way' }],
    });
    const relabelled = editCode(nodes, edges, (code) => code.replace('"write"', '"sync"'));
    expect(relabelled.changes).toEqual({
      ...NO_CHANGES,
      updateEdges: [{ id: 'e2', label: 'sync' }],
    });
  });
});
