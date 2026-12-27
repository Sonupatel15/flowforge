import {
  type ConnectionEdge,
  NODE_SHAPE_META,
  type NodeShape,
  resolveEdgeColor,
  resolveNodeColor,
  type RoleNode,
} from '@flowforge/shared';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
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
      return `swimlane;horizontal=0;startSize=40;${base}`;
    case 'frame':
      return `rounded=1;arcSize=6;dashed=1;verticalAlign=top;align=left;spacingLeft=10;spacingTop=6;${base}`;
    default:
      return `rounded=1;arcSize=12;${base}`;
  }
}

/** Exports a sheet as a valid .drawio (diagrams.net mxGraph) XML file. */
export function buildDrawioExport(board: {
  name: string;
  nodes: RoleNode[];
  edges: ConnectionEdge[];
}): string {
  const cells: string[] = [
    '      <mxCell id="0" />',
    '      <mxCell id="1" parent="0" />',
  ];

  const idMap = new Map<string, string>();
  let nextId = 2;

  for (const node of board.nodes) {
    const cid = String(nextId++);
    idMap.set(node.id, cid);
    const shape = node.shape ?? 'card';
    const meta = NODE_SHAPE_META[shape];
    const w = node.width ?? meta.defaultWidth;
    const h = node.height ?? meta.defaultHeight;
    const color = resolveNodeColor(node.category, node.color);
    const label = node.oneLiner ? `${node.title}\n${node.oneLiner}` : node.title;
    cells.push(
      `      <mxCell id="${cid}" value="${escapeXml(label)}" style="${escapeXml(drawioStyleFor(node, color))}" vertex="1" parent="1">`,
      `        <mxGeometry x="${Math.round(node.position.x)}" y="${Math.round(node.position.y)}" width="${Math.round(w)}" height="${Math.round(h)}" as="geometry" />`,
      '      </mxCell>',
    );
  }

  for (const edge of board.edges) {
    const src = idMap.get(edge.source);
    const tgt = idMap.get(edge.target);
    if (!src || !tgt) continue;
    const cid = String(nextId++);
    const color = resolveEdgeColor(edge.type, edge.color);
    const dashed = edge.style === 'dashed' || edge.style === 'dotted' || edge.style === 'animated' ? 'dashed=1;' : '';
    const startArrow = edge.direction === 'two-way' ? 'startArrow=classic;' : 'startArrow=none;';
    const style = `edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=${color};strokeWidth=2;${dashed}${startArrow}endArrow=classic;`;
    const label = edge.label || edge.whatFlows;
    cells.push(
      `      <mxCell id="${cid}" value="${escapeXml(label)}" style="${escapeXml(style)}" edge="1" parent="1" source="${src}" target="${tgt}">`,
      '        <mxGeometry relative="1" as="geometry" />',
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
