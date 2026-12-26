import type { ConnectionEdge, RoleNode } from '@flowforge/shared';
import { describe, expect, it } from 'vitest';

import { analyzeArchitecture, buildSequenceDiagram } from '@/lib/architectureLint';
import { buildBoardExport, buildWorkbookExport, parseImportFile } from '@/lib/boardFile';
import { buildDrawioExport } from '@/lib/drawioExport';
import { buildExcalidrawExport, parseExcalidrawFile } from '@/lib/excalidrawInterop';
import { parseDockerCompose, parseOpenApiJson } from '@/lib/infraImport';
import { buildMermaidExport, parseMermaidFlowchart } from '@/lib/mermaidInterop';

const sampleNodes: RoleNode[] = [
  {
    id: 'n1',
    boardId: 'b1',
    title: 'API Gateway',
    oneLiner: 'Routing & JWT',
    description: '',
    inputs: ['HTTPS'],
    outputs: ['gRPC'],
    metrics: [],
    outcome: '',
    category: 'network',
    color: '#0284c7',
    icon: 'sd:api-gateway',
    position: { x: 100, y: 120 },
    tags: [],
    shape: 'hexagon',
    width: 200,
    height: 110,
    fillStyle: 'tinted',
    strokeStyle: 'solid',
    strokeWidth: 2,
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
    createdBy: 'tester',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'n2',
    boardId: 'b1',
    title: 'PostgreSQL',
    oneLiner: 'Primary DB',
    description: '',
    inputs: ['SQL'],
    outputs: [],
    metrics: [],
    outcome: '',
    category: 'database',
    color: '#336791',
    icon: 'sd:postgres',
    position: { x: 420, y: 120 },
    tags: [],
    shape: 'cylinder',
    width: 180,
    height: 112,
    fillStyle: 'solid',
    strokeStyle: 'solid',
    strokeWidth: 2,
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
    createdBy: 'tester',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const sampleEdges: ConnectionEdge[] = [
  {
    id: 'e1',
    boardId: 'b1',
    source: 'n1',
    target: 'n2',
    label: 'SQL Query',
    whatFlows: 'Read/Write',
    description: '',
    outcome: '',
    type: 'data-flow',
    direction: 'two-way',
    style: 'dashed',
    color: null,
    controlPoint: null,
    createdBy: 'tester',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('Excalidraw, Mermaid, Draw.io & Workbook interop', () => {
  it('round-trips a sheet through .excalidraw format', () => {
    const exported = buildExcalidrawExport({
      name: 'System Design',
      nodes: sampleNodes,
      edges: sampleEdges,
    });
    expect(exported.type).toBe('excalidraw');
    expect(exported.version).toBe(2);
    expect(exported.elements.length).toBeGreaterThanOrEqual(5);

    const parsed = parseExcalidrawFile(JSON.stringify(exported), 'Roundtrip');
    expect(parsed.nodes?.length).toBe(2);
    expect(parsed.edges?.length).toBe(1);
    expect(parsed.edges?.[0]?.direction).toBe('two-way');
    expect(parsed.edges?.[0]?.label).toBe('SQL Query');
  });

  it('exports and parses Mermaid flowcharts with shapes and edge labels', () => {
    const mmd = buildMermaidExport(sampleNodes, sampleEdges);
    expect(mmd).toContain('flowchart LR');
    expect(mmd).toContain('<-.->|"SQL Query"|');

    const imported = parseMermaidFlowchart(mmd, 'From Mermaid');
    expect(imported.nodes?.length).toBe(2);
    expect(imported.edges?.length).toBe(1);
    expect(imported.nodes?.some((n) => n.shape === 'cylinder')).toBe(true);
    expect(imported.nodes?.some((n) => n.shape === 'hexagon')).toBe(true);
  });

  it('exports valid Draw.io mxGraph XML', () => {
    const xml = buildDrawioExport({
      name: 'Core System',
      nodes: sampleNodes,
      edges: sampleEdges,
    });
    expect(xml).toContain('<mxfile');
    expect(xml).toContain('shape=cylinder3');
    expect(xml).toContain('shape=hexagon');
    expect(xml).toContain('SQL Query');
  });

  it('supports single sheet, multi-sheet workbook, and .excalidraw in parseImportFile', () => {
    const single = buildBoardExport({
      name: 'Sheet 1',
      description: '',
      stories: [],
      comments: [],
      nodes: sampleNodes,
      edges: sampleEdges,
    });
    expect(parseImportFile(JSON.stringify(single))).toHaveLength(1);

    const workbook = buildWorkbookExport([
      {
        id: 'b1',
        name: 'Sheet 1',
        description: '',
        tabColor: null,
        folder: null,
        freehandStrokes: [],
        versions: [],
        stories: [],
        comments: [],
        nodes: sampleNodes,
        edges: sampleEdges,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'b2',
        name: 'Sheet 2',
        description: '',
        tabColor: null,
        folder: null,
        freehandStrokes: [],
        versions: [],
        stories: [],
        comments: [],
        nodes: [],
        edges: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(parseImportFile(JSON.stringify(workbook))).toHaveLength(2);
  });

  it('analyzes architecture health, detects direct client-to-DB, and generates sequence diagrams', () => {
    const clientNode: RoleNode = { ...sampleNodes[0], id: 'c1', title: 'Web App', category: 'client' };
    const report = analyzeArchitecture(
      [clientNode, sampleNodes[1]],
      [{ ...sampleEdges[0], source: 'c1', target: 'n2' }],
    );
    expect(report.findings.some((f) => f.severity === 'error')).toBe(true);
    expect(report.score).toBeLessThan(100);

    const seq = buildSequenceDiagram(sampleNodes, sampleEdges);
    expect(seq).toContain('sequenceDiagram');
    expect(seq).toContain('SQL Query');
  });

  it('imports docker-compose.yml and OpenAPI JSON into diagrams', () => {
    const compose = parseDockerCompose(`services:
  api:
    image: node:20
    depends_on:
      - db
  db:
    image: postgres:16`);
    expect(compose.nodes).toHaveLength(2);
    expect(compose.edges).toHaveLength(1);
    expect(compose.nodes?.find((n) => n.id === 'db')?.shape).toBe('cylinder');

    const openapi = parseOpenApiJson(
      JSON.stringify({
        info: { title: 'Billing API' },
        paths: { '/invoices': { get: { tags: ['Invoices'] } } },
      }),
    );
    expect(openapi.nodes?.length).toBeGreaterThanOrEqual(3);
    expect(openapi.edges?.length).toBeGreaterThanOrEqual(2);
  });
});
