import type { FreehandStroke } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { buildDrawioExport } from '@/lib/drawioExport';
import { buildExcalidrawExport, parseExcalidrawFile } from '@/lib/excalidrawInterop';

import { edge, node } from './testFixtures';

const frame = node('frame', {
  title: 'VPC',
  shape: 'frame',
  position: { x: 0, y: 0 },
  width: 600,
  height: 400,
});
const inside = node('inside', { title: 'API', position: { x: 40, y: 60 } });
const outside = node('outside', { title: 'Client', position: { x: 900, y: 60 } });
const table = node('users', {
  title: 'users',
  shape: 'table',
  position: { x: 900, y: 400 },
  width: 240,
  tableColumns: [
    { name: 'id', type: 'uuid', pk: true, fk: false },
    { name: 'org_id', type: 'uuid', pk: false, fk: true },
    { name: 'email', type: 'text', pk: false, fk: false },
  ],
});
const code = node('snippet', {
  title: 'Handler',
  shape: 'code',
  position: { x: 1300, y: 400 },
  codeLang: 'ts',
  description: 'function handle() {\n  return 42;\n}',
});

const pen: FreehandStroke = {
  id: 's1',
  color: '#ef4444',
  width: 4,
  opacity: 0.95,
  highlighter: false,
  points: [
    [10, 20],
    [30, 50],
    [40, 25],
  ],
};
const highlighter: FreehandStroke = {
  id: 's2',
  color: '#f59e0b',
  width: 14,
  opacity: 1,
  highlighter: true,
  points: [
    [0, 0],
    [100, 0],
  ],
};

const nodes = [frame, inside, outside, table, code];

describe('Excalidraw export fidelity', () => {
  it('exports freehand strokes as freedraw elements with relative points', () => {
    const file = buildExcalidrawExport({
      name: 'S',
      nodes: [],
      edges: [],
      freehandStrokes: [pen, highlighter],
    });
    const [penEl, highlighterEl] = file.elements.filter((el) => el.type === 'freedraw');

    expect(penEl).toMatchObject({
      x: 10,
      y: 20,
      width: 30,
      height: 30,
      strokeColor: '#ef4444',
      strokeWidth: 4,
      opacity: 95,
    });
    expect(penEl.points).toEqual([
      [0, 0],
      [20, 30],
      [30, 5],
    ]);
    expect(highlighterEl.opacity).toBeLessThanOrEqual(40);
  });

  it('routes arrows through waypoints and draws orthogonal routings with right angles', () => {
    const file = buildExcalidrawExport({
      name: 'S',
      nodes: [inside, outside],
      edges: [
        edge('w', 'inside', 'outside', { waypoints: [{ x: 500, y: 600 }] }),
        edge('o', 'inside', 'outside', { routing: 'smart' }),
      ],
    });
    const waypointArrow = file.elements.find((el) => el.id === 'arrow-w');
    const orthogonalArrow = file.elements.find((el) => el.id === 'arrow-o');

    const points = waypointArrow?.points ?? [];
    expect(points).toHaveLength(3);
    expect([waypointArrow!.x + points[1][0], waypointArrow!.y + points[1][1]]).toEqual([500, 600]);

    const bends = orthogonalArrow?.points ?? [];
    expect(bends.length).toBeGreaterThan(2);
    expect(orthogonalArrow?.roundness).toBeNull();
    for (let i = 1; i < bends.length; i++) {
      const sameX = bends[i][0] === bends[i - 1][0];
      const sameY = bends[i][1] === bends[i - 1][1];
      expect(sameX || sameY).toBe(true);
    }
  });

  it('lists ER table columns and shows code in a monospace block', () => {
    const file = buildExcalidrawExport({ name: 'S', nodes: [table, code], edges: [] });
    const tableText = file.elements.find((el) => el.containerId === 'users');
    const codeText = file.elements.find((el) => el.containerId === 'snippet');
    const codeBox = file.elements.find((el) => el.id === 'snippet');

    expect(file.elements.find((el) => el.id === 'users')?.type).toBe('rectangle');
    expect(tableText?.text).toBe('users\nid uuid PK\norg_id uuid FK\nemail text');
    expect(codeText?.text).toBe(code.description);
    expect(codeText?.fontFamily).toBe(3);
    expect(codeText?.textAlign).toBe('left');
    expect(codeBox?.backgroundColor).toBe('#0f172a');
  });

  it('exports frames as frame elements and sets frameId on their contents', () => {
    const file = buildExcalidrawExport({ name: 'S', nodes, edges: [] });
    const byId = new Map(file.elements.map((el) => [el.id, el]));

    expect(byId.get('frame')?.type).toBe('frame');
    expect(byId.get('frame')?.name).toBe('VPC');
    expect(byId.get('inside')?.frameId).toBe('frame');
    expect(byId.get('text-inside')?.frameId).toBe('frame');
    expect(byId.get('outside')?.frameId).toBeNull();
  });

  it('re-imports its own output, restoring tables, code, frames and strokes', () => {
    const file = buildExcalidrawExport({
      name: 'S',
      nodes,
      edges: [edge('e1', 'inside', 'users', { label: 'writes', waypoints: [{ x: 700, y: 500 }] })],
      freehandStrokes: [pen, highlighter],
    });
    const parsed = parseExcalidrawFile(JSON.stringify(file), 'Roundtrip');
    const byId = new Map((parsed.nodes ?? []).map((n) => [n.id, n]));

    expect(parsed.nodes).toHaveLength(nodes.length);
    expect(parsed.edges).toHaveLength(1);
    expect(parsed.edges?.[0]?.label).toBe('writes');
    expect(byId.get('frame')?.shape).toBe('frame');
    expect(byId.get('users')).toMatchObject({
      shape: 'table',
      title: 'users',
      tableColumns: table.tableColumns,
    });
    expect(byId.get('snippet')).toMatchObject({
      shape: 'code',
      title: 'Handler',
      codeLang: 'ts',
      description: code.description,
    });

    expect(parsed.freehandStrokes).toHaveLength(2);
    expect(parsed.freehandStrokes?.[0]).toMatchObject({
      color: '#ef4444',
      width: 4,
      highlighter: false,
    });
    expect(parsed.freehandStrokes?.[0]?.points).toEqual(pen.points);
    expect(parsed.freehandStrokes?.[1]?.highlighter).toBe(true);
  });
});

interface Cell {
  attrs: Record<string, string>;
  body: string;
}

/** Minimal mxCell reader: the vitest environment has no DOMParser. */
function readCells(xml: string): Cell[] {
  const cells: Cell[] = [];
  for (const match of xml.matchAll(/<mxCell\s([^>]*?)\s*(?:\/>|>([\s\S]*?)<\/mxCell>)/g)) {
    const attrs: Record<string, string> = {};
    for (const [, key, value] of match[1].matchAll(/(\w+)="([^"]*)"/g)) {
      attrs[key] = value;
    }
    cells.push({ attrs, body: match[2] ?? '' });
  }
  return cells;
}

function pointsOf(body: string): Array<[number, number]> {
  const array = /<Array as="points">([\s\S]*?)<\/Array>/.exec(body)?.[1] ?? '';
  return [...array.matchAll(/<mxPoint x="(-?\d+)" y="(-?\d+)" \/>/g)].map(([, x, y]) => [
    Number(x),
    Number(y),
  ]);
}

describe('draw.io export fidelity', () => {
  const xml = buildDrawioExport(
    {
      name: 'S',
      nodes,
      edges: [
        edge('w', 'inside', 'outside', {
          waypoints: [
            { x: 500, y: 600 },
            { x: 700, y: 600 },
          ],
        }),
        edge('s', 'inside', 'users', { routing: 'straight' }),
        edge('o', 'outside', 'users', { routing: 'smart' }),
      ],
      freehandStrokes: [pen],
    },
    {},
  );
  const cells = readCells(xml);
  const cellByValue = (value: string): Cell | undefined =>
    cells.find((cell) => cell.attrs.value === value);
  const vertexGeometry = (cell: Cell | undefined): RegExpExecArray | null =>
    /<mxGeometry x="(-?\d+)" y="(-?\d+)"/.exec(cell?.body ?? '');
  const edgeCells = cells.filter((cell) => cell.attrs.edge === '1');

  it('writes edge waypoints as mxPoint arrays and maps routings to edge styles', () => {
    const insideId = cellByValue('API')?.attrs.id;
    const outsideId = cellByValue('Client')?.attrs.id;
    const waypointEdge = edgeCells.find(
      (cell) => cell.attrs.source === insideId && cell.attrs.target === outsideId,
    );
    expect(pointsOf(waypointEdge?.body ?? '')).toEqual([
      [500, 600],
      [700, 600],
    ]);

    const usersId = cellByValue('users')?.attrs.id;
    const straight = edgeCells.find(
      (cell) => cell.attrs.source === insideId && cell.attrs.target === usersId,
    );
    const smart = edgeCells.find(
      (cell) => cell.attrs.source === outsideId && cell.attrs.target === usersId,
    );
    expect(straight?.attrs.style).toContain('edgeStyle=none');
    expect(smart?.attrs.style).toContain('edgeStyle=orthogonalEdgeStyle');
  });

  it('turns frames into containers with children positioned relative to them', () => {
    const frameCell = cellByValue('VPC');
    const child = cellByValue('API');
    expect(frameCell?.attrs.style).toContain('container=1');
    expect(child?.attrs.parent).toBe(frameCell?.attrs.id);
    expect(vertexGeometry(child)?.slice(1, 3)).toEqual(['40', '60']);
    expect(cellByValue('Client')?.attrs.parent).toBe('1');
    // The container cell comes before its children.
    expect(cells.indexOf(frameCell!)).toBeLessThan(cells.indexOf(child!));
  });

  it('exports ER tables as an entity list with one row per column', () => {
    const tableCell = cellByValue('users');
    expect(tableCell?.attrs.style).toContain('swimlane');
    expect(tableCell?.attrs.style).toContain('childLayout=stackLayout');
    const rows = cells.filter(
      (cell) => cell.attrs.parent === tableCell?.attrs.id && cell.attrs.vertex === '1',
    );
    expect(rows.map((row) => row.attrs.value)).toEqual([
      'id uuid PK',
      'org_id uuid FK',
      'email text',
    ]);
  });

  it('exports code cards as monospace text with preserved line breaks', () => {
    const codeCell = cells.find((cell) =>
      cell.attrs.style?.includes('fontFamily=Courier New;align=left'),
    );
    expect(codeCell?.attrs.style).toContain('verticalAlign=top');
    expect(codeCell?.attrs.value).toContain('&lt;br&gt;');
    expect(codeCell?.attrs.value).toContain('&amp;nbsp;&amp;nbsp;return');
  });

  it('exports freehand strokes as unattached lines through their points', () => {
    const strokeCell = edgeCells.find((cell) => cell.attrs.style?.includes('strokeColor=#ef4444'));
    expect(strokeCell?.attrs.source).toBeUndefined();
    expect(strokeCell?.attrs.target).toBeUndefined();
    expect(strokeCell?.body).toContain('<mxPoint x="10" y="20" as="sourcePoint" />');
    expect(strokeCell?.body).toContain('<mxPoint x="40" y="25" as="targetPoint" />');
    expect(pointsOf(strokeCell?.body ?? '')).toEqual([[30, 50]]);
    expect(strokeCell?.attrs.style).toContain('opacity=95');
  });

  it('keeps the right-angled default style for edges without a routing', () => {
    const plain = buildDrawioExport({
      name: 'S',
      nodes: [inside, outside],
      edges: [edge('p', 'inside', 'outside')],
    });
    expect(plain).toContain(
      'edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;',
    );
  });
});
