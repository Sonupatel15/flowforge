import {
  type ConnectionEdge,
  type EdgeRouting,
  type FreehandStroke,
  NODE_SHAPE_META,
  type NodeShape,
  type Position,
  resolveEdgeColor,
  resolveNodeColor,
  type RoleNode,
  type TableColumn,
} from '@flowforge/shared';

import { defaultSizeOf } from './swimlanes';

/* ------------------------------------------------------------------ */
/* Helpers shared with the Excalidraw exporter                         */
/* ------------------------------------------------------------------ */

const ORTHOGONAL_ROUTINGS: ReadonlySet<EdgeRouting> = new Set([
  'smoothstep',
  'l-shape',
  'z-shape',
  'smart',
]);

/** Starter columns an empty ER table shows on the canvas. */
const DEFAULT_TABLE_COLUMNS: TableColumn[] = [
  { name: 'id', type: 'uuid', pk: true, fk: false },
  { name: 'created_at', type: 'timestamptz', pk: false, fk: false },
];

const HIGHLIGHTER_MAX_OPACITY = 40;

/** Routings drawn with right-angled segments. */
export function isOrthogonalRouting(routing: EdgeRouting | null | undefined): boolean {
  return routing != null && ORTHOGONAL_ROUTINGS.has(routing);
}

export function tableColumnsOf(node: RoleNode): TableColumn[] {
  return node.tableColumns && node.tableColumns.length > 0 ? node.tableColumns : DEFAULT_TABLE_COLUMNS;
}

/** One ER column as text, e.g. `user_id uuid FK`. */
export function formatTableColumn(column: TableColumn): string {
  return [column.name, column.type, column.pk ? 'PK' : '', column.fk ? 'FK' : '']
    .filter(Boolean)
    .join(' ');
}

/** The snippet a code card shows. */
export function codeTextOf(node: RoleNode): string {
  return node.description || node.oneLiner || '// code snippet';
}

/** Stroke opacity in percent; highlighter strokes stay translucent. */
export function strokeOpacityPercent(stroke: FreehandStroke): number {
  const percent = Math.round(stroke.opacity * 100);
  return stroke.highlighter ? Math.min(percent, HIGHLIGHTER_MAX_OPACITY) : percent;
}

/**
 * Item id → id of the container that holds it: the smallest node with one of `containerShapes`
 * whose rectangle contains the item's top-left corner (the rule dragging uses). Frames and lanes
 * are never placed inside another container.
 */
export function containerParentIds(
  nodes: RoleNode[],
  containerShapes: ReadonlySet<NodeShape>,
): Map<string, string> {
  const containers = nodes.filter((node) => containerShapes.has(node.shape ?? 'card'));
  const parents = new Map<string, string>();
  if (containers.length === 0) return parents;

  for (const node of nodes) {
    if (node.shape === 'frame' || node.shape === 'lane') continue;
    let bestId: string | null = null;
    let bestArea = Infinity;
    for (const container of containers) {
      const size = defaultSizeOf(container);
      const inside =
        node.position.x >= container.position.x &&
        node.position.y >= container.position.y &&
        node.position.x <= container.position.x + size.width &&
        node.position.y <= container.position.y + size.height;
      const area = size.width * size.height;
      if (inside && area < bestArea) {
        bestId = container.id;
        bestArea = area;
      }
    }
    if (bestId) parents.set(node.id, bestId);
  }
  return parents;
}

/* ------------------------------------------------------------------ */
/* draw.io export                                                      */
/* ------------------------------------------------------------------ */

export interface DrawioExportOptions {
  /** Line shape for connections without their own routing (the canvas-wide connector style). */
  defaultRouting?: EdgeRouting;
}

const CONTAINER_SHAPES: ReadonlySet<NodeShape> = new Set(['frame', 'lane']);
const TABLE_HEADER_HEIGHT = 32;
const TABLE_ROW_HEIGHT = 28;
/** Long pen strokes are thinned to keep the file small; draw.io smooths the rest. */
const MAX_STROKE_POINTS = 400;
const TABLE_ROW_STYLE =
  'text;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;spacingLeft=8;spacingRight=4;overflow=hidden;rotatable=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;fontFamily=Courier New;';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\n/g, '&#xa;');
}

/** Code as an HTML label: line breaks and indentation survive HTML whitespace collapsing. */
function codeLabelHtml(code: string): string {
  return code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/ /g, '&nbsp;')
    .replace(/\r?\n/g, '<br>');
}

function drawioStyleFor(node: RoleNode, color: string): string {
  const shape: NodeShape = node.shape ?? 'card';
  const dashed = node.strokeStyle === 'dashed' || node.strokeStyle === 'dotted' ? 'dashed=1;' : '';
  const strokeWidth = Math.max(1, node.strokeWidth ?? 2);
  const fill = node.fillStyle === 'outline' ? 'none' : `${color}1f`;
  const base = `whiteSpace=wrap;html=1;strokeColor=${color};fillColor=${fill};strokeWidth=${strokeWidth};${dashed}`;

  switch (shape) {
    case 'cylinder':
      return `shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=14;${base}`;
    case 'diamond':
      return `rhombus;${base}`;
    case 'hexagon':
      return `shape=hexagon;perimeter=hexagonPerimeter2;size=0.14;${base}`;
    case 'circle':
      return `ellipse;${base}`;
    case 'pill':
      return `rounded=1;arcSize=50;${base}`;
    case 'sticky':
      return `shape=note;size=18;${base}`;
    case 'text':
      return `text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;`;
    case 'lane':
      return `swimlane;horizontal=0;startSize=40;container=1;${base}`;
    case 'frame':
      return `rounded=1;arcSize=6;dashed=1;verticalAlign=top;align=left;spacingLeft=10;spacingTop=6;container=1;collapsible=0;${base}`;
    case 'table':
      // draw.io's ER "list" entity: a header with one stacked child cell per column.
      return `swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=${TABLE_HEADER_HEIGHT};horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;whiteSpace=wrap;strokeColor=${color};fillColor=${fill};strokeWidth=${strokeWidth};${dashed}`;
    case 'code':
      // The code block is dark in both themes, as on the canvas.
      return 'text;html=1;fontFamily=Courier New;align=left;verticalAlign=top;whiteSpace=wrap;overflow=hidden;spacing=8;rounded=1;arcSize=4;fillColor=#0f172a;fontColor=#e2e8f0;strokeColor=#334155;';
    default:
      return `rounded=1;arcSize=12;${base}`;
  }
}

function edgeShapeStyle(routing: EdgeRouting | undefined): string {
  // No routing known: keep the right-angled look this exporter has always used.
  if (routing === undefined || isOrthogonalRouting(routing)) {
    return 'edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;';
  }
  if (routing === 'bezier') return 'edgeStyle=none;curved=1;';
  return 'edgeStyle=none;rounded=0;';
}

function vertexCell(
  id: string,
  value: string,
  style: string,
  parent: string,
  box: { x: number; y: number; width: number; height: number },
): string[] {
  return [
    `      <mxCell id="${id}" value="${escapeXml(value)}" style="${escapeXml(style)}" vertex="1" parent="${parent}">`,
    `        <mxGeometry x="${Math.round(box.x)}" y="${Math.round(box.y)}" width="${Math.round(box.width)}" height="${Math.round(box.height)}" as="geometry" />`,
    '      </mxCell>',
  ];
}

function mxPoint(point: Position, as?: string): string {
  const asAttr = as ? ` as="${as}"` : '';
  return `<mxPoint x="${Math.round(point.x)}" y="${Math.round(point.y)}"${asAttr} />`;
}

/** Edge geometry with optional free end points (for unattached lines) and bend points. */
function edgeGeometry(points: Position[], ends?: { source: Position; target: Position }): string[] {
  if (points.length === 0 && !ends) {
    return ['        <mxGeometry relative="1" as="geometry" />'];
  }
  const lines = ['        <mxGeometry relative="1" as="geometry">'];
  if (ends) {
    lines.push(`          ${mxPoint(ends.source, 'sourcePoint')}`, `          ${mxPoint(ends.target, 'targetPoint')}`);
  }
  if (points.length > 0) {
    lines.push(
      '          <Array as="points">',
      ...points.map((point) => `            ${mxPoint(point)}`),
      '          </Array>',
    );
  }
  lines.push('        </mxGeometry>');
  return lines;
}

function thinPoints(points: Array<[number, number]>, max: number): Array<[number, number]> {
  if (points.length <= max) return points;
  const step = Math.ceil(points.length / max);
  const thinned = points.filter((_, index) => index % step === 0);
  const last = points[points.length - 1];
  if (thinned[thinned.length - 1] !== last) thinned.push(last);
  return thinned;
}

/**
 * Exports a sheet as a valid .drawio (diagrams.net mxGraph) XML file. Frames and lanes become
 * containers holding their items, ER tables become entity lists, and freehand strokes become
 * unattached curved lines.
 */
export function buildDrawioExport(
  board: {
    name: string;
    nodes: RoleNode[];
    edges: ConnectionEdge[];
    freehandStrokes?: FreehandStroke[];
  },
  options: DrawioExportOptions = {},
): string {
  const cells: string[] = [
    '      <mxCell id="0" />',
    '      <mxCell id="1" parent="0" />',
  ];

  const idMap = new Map<string, string>();
  let nextId = 2;
  const newCellId = (): string => String(nextId++);
  const nodesById = new Map(board.nodes.map((node) => [node.id, node]));
  const parentIds = containerParentIds(board.nodes, CONTAINER_SHAPES);
  // Containers first, so each sits behind the items placed inside it.
  const ordered = [
    ...board.nodes.filter((node) => CONTAINER_SHAPES.has(node.shape ?? 'card')),
    ...board.nodes.filter((node) => !CONTAINER_SHAPES.has(node.shape ?? 'card')),
  ];

  for (const node of ordered) {
    const cid = newCellId();
    idMap.set(node.id, cid);
    const shape = node.shape ?? 'card';
    const meta = NODE_SHAPE_META[shape];
    const w = node.width ?? meta.defaultWidth;
    const h = node.height ?? meta.defaultHeight;
    const color = resolveNodeColor(node.category, node.color);
    const style = drawioStyleFor(node, color);

    // Child geometry is relative to its container.
    const container = nodesById.get(parentIds.get(node.id) ?? '');
    const parent = (container && idMap.get(container.id)) ?? '1';
    const x = node.position.x - (container?.position.x ?? 0);
    const y = node.position.y - (container?.position.y ?? 0);

    if (shape === 'table') {
      const columns = tableColumnsOf(node);
      const height = TABLE_HEADER_HEIGHT + columns.length * TABLE_ROW_HEIGHT;
      cells.push(...vertexCell(cid, node.title, style, parent, { x, y, width: w, height }));
      columns.forEach((column, index) => {
        const row = { x: 0, y: TABLE_HEADER_HEIGHT + index * TABLE_ROW_HEIGHT, width: w, height: TABLE_ROW_HEIGHT };
        cells.push(...vertexCell(newCellId(), formatTableColumn(column), TABLE_ROW_STYLE, cid, row));
      });
      continue;
    }

    let label = node.oneLiner ? `${node.title}\n${node.oneLiner}` : node.title;
    if (shape === 'code') label = codeLabelHtml(codeTextOf(node));
    cells.push(...vertexCell(cid, label, style, parent, { x, y, width: w, height: h }));
  }

  for (const edge of board.edges) {
    const src = idMap.get(edge.source);
    const tgt = idMap.get(edge.target);
    if (!src || !tgt) continue;
    const cid = newCellId();
    const color = resolveEdgeColor(edge.type, edge.color);
    const dashed = edge.style === 'dashed' || edge.style === 'dotted' || edge.style === 'animated' ? 'dashed=1;' : '';
    const startArrow = edge.direction === 'two-way' ? 'startArrow=classic;' : 'startArrow=none;';
    const shapeStyle = edgeShapeStyle(edge.routing ?? options.defaultRouting);
    const style = `${shapeStyle}html=1;strokeColor=${color};strokeWidth=2;${dashed}${startArrow}endArrow=classic;`;
    const label = edge.label || edge.whatFlows;
    cells.push(
      `      <mxCell id="${cid}" value="${escapeXml(label)}" style="${escapeXml(style)}" edge="1" parent="1" source="${src}" target="${tgt}">`,
      ...edgeGeometry(edge.waypoints ?? []),
      '      </mxCell>',
    );
  }

  // draw.io has no freehand primitive: a pen stroke becomes an unattached curved line.
  for (const stroke of board.freehandStrokes ?? []) {
    const points = thinPoints(stroke.points, MAX_STROKE_POINTS).map(([x, y]) => ({ x, y }));
    if (points.length < 2) continue;
    const style = `endArrow=none;startArrow=none;html=1;edgeStyle=none;curved=1;strokeColor=${stroke.color};strokeWidth=${stroke.width};opacity=${strokeOpacityPercent(stroke)};`;
    cells.push(
      `      <mxCell id="${newCellId()}" value="" style="${escapeXml(style)}" edge="1" parent="1">`,
      ...edgeGeometry(points.slice(1, -1), { source: points[0], target: points[points.length - 1] }),
      '      </mxCell>',
    );
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<mxfile host="FlowForge" modified="${new Date().toISOString()}" version="24.0.0">`,
    `  <diagram name="${escapeXml(board.name)}" id="flowforge-sheet">`,
    '    <mxGraphModel dx="1200" dy="800" grid="1" gridSize="16" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1600" pageHeight="900">',
    '      <root>',
    ...cells,
    '      </root>',
    '    </mxGraphModel>',
    '  </diagram>',
    '</mxfile>',
  ].join('\n');
}
