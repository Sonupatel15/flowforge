import type { ConnectionEdge, CreateBoardInput, NodeShape, RoleNode } from '@flowforge/shared';

function sanitizeId(id: string, index: number): string {
  const clean = id.replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[a-zA-Z]/.test(clean) ? clean : `n_${index}_${clean}`;
}

function escapeMermaidLabel(text: string): string {
  return text.replace(/"/g, "'").replace(/\r?\n/g, ' ').trim();
}

function wrapShape(id: string, label: string, shape: NodeShape | undefined): string {
  const safe = `"${escapeMermaidLabel(label)}"`;
  switch (shape) {
    case 'diamond':
      return `${id}{${safe}}`;
    case 'cylinder':
      return `${id}[(${safe})]`;
    case 'pill':
      return `${id}([${safe}])`;
    case 'hexagon':
      return `${id}{{${safe}}}`;
    case 'circle':
      return `${id}((${safe}))`;
    default:
      return `${id}[${safe}]`;
  }
}

export function buildMermaidExport(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  direction: 'LR' | 'TB' = 'LR',
): string {
  const lines: string[] = [`flowchart ${direction}`];
  const idMap = new Map<string, string>();

  nodes.forEach((node, idx) => {
    const mid = sanitizeId(node.id, idx);
    idMap.set(node.id, mid);
    const label = node.oneLiner ? `${node.title} - ${node.oneLiner}` : node.title;
    lines.push(`  ${wrapShape(mid, label, node.shape)}`);
  });

  for (const edge of edges) {
    const src = idMap.get(edge.source);
    const tgt = idMap.get(edge.target);
    if (!src || !tgt) continue;
    const label = escapeMermaidLabel(edge.label || edge.whatFlows);
    const dashed = edge.style === 'dashed' || edge.style === 'dotted';
    const twoWay = edge.direction === 'two-way';
    let arrow = dashed ? '-.->' : '-->';
    if (twoWay) {
      arrow = dashed ? '<-.->' : '<-->';
    }
    if (label) {
      lines.push(`  ${src} ${arrow}|"${label}"| ${tgt}`);
    } else {
      lines.push(`  ${src} ${arrow} ${tgt}`);
    }
  }

  return lines.join('\n');
}

interface ParsedNodeToken {
  id: string;
  label?: string;
  shape?: NodeShape;
}

function parseNodeToken(token: string): ParsedNodeToken | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const patterns: Array<{ regex: RegExp; shape: NodeShape }> = [
    { regex: /^([a-zA-Z0-9_-]+)\[\((.+)\)\]$/, shape: 'cylinder' },
    { regex: /^([a-zA-Z0-9_-]+)\(\[(.+)\]\)$/, shape: 'pill' },
    { regex: /^([a-zA-Z0-9_-]+)\(\((.+)\)\)$/, shape: 'circle' },
    { regex: /^([a-zA-Z0-9_-]+)\{\{(.+)\}\}$/, shape: 'hexagon' },
    { regex: /^([a-zA-Z0-9_-]+)\{(.+)\}$/, shape: 'diamond' },
    { regex: /^([a-zA-Z0-9_-]+)\[(.+)\]$/, shape: 'rectangle' },
    { regex: /^([a-zA-Z0-9_-]+)\((.+)\)$/, shape: 'pill' },
  ];

  for (const { regex, shape } of patterns) {
    const m = regex.exec(trimmed);
    if (m) {
      return { id: m[1], label: m[2].replace(/^["']|["']$/g, '').trim(), shape };
    }
  }

  const bare = /^([a-zA-Z0-9_-]+)$/.exec(trimmed);
  if (bare) {
    return { id: bare[1] };
  }
  return null;
}

/** Parses Mermaid `flowchart` / `graph` text into a CreateBoardInput with automatic grid layout. */
const MERMAID_DIRECTIVE = /^(classDef|class|style|linkStyle|click|direction)\s/;

function edgeStyleForArrow(arrow: string): 'dashed' | 'animated' | 'solid' {
  if (arrow.includes('.')) return 'dashed';
  if (arrow.includes('=')) return 'animated';
  return 'solid';
}

function importMetaForShape(shape: NodeShape): {
  category: 'database' | 'compute' | 'custom';
  icon: string;
} {
  if (shape === 'cylinder') return { category: 'database', icon: 'sd:postgres' };
  if (shape === 'hexagon') return { category: 'compute', icon: 'sd:microservice' };
  return { category: 'custom', icon: 'Box' };
}

export function parseMermaidFlowchart(
  text: string,
  boardName = 'Mermaid Diagram',
): CreateBoardInput {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/;$/, '').trim())
    .filter(
      (l) =>
        l &&
        !l.startsWith('%%') &&
        !l.startsWith('subgraph') &&
        l !== 'end' &&
        !MERMAID_DIRECTIVE.test(l),
    );

  const nodeMap = new Map<string, { id: string; title: string; shape: NodeShape }>();
  const edges: NonNullable<CreateBoardInput['edges']> = [];

  const ensureNode = (tok: ParsedNodeToken): void => {
    const existing = nodeMap.get(tok.id);
    if (!existing) {
      nodeMap.set(tok.id, {
        id: tok.id,
        title: tok.label || tok.id,
        shape: tok.shape ?? 'rectangle',
      });
    } else {
      if (tok.label) existing.title = tok.label;
      if (tok.shape) existing.shape = tok.shape;
    }
  };

  const edgeRegex = /^(.+?)\s*(<-->|<-?\.->|-->|---|-\.-|==>)\s*(?:\|([^|]+)\|)?\s*(.+)$/;

  for (const line of lines) {
    if (/^(flowchart|graph)(\s|$)/i.test(line)) {
      continue;
    }
    const edgeMatch = edgeRegex.exec(line);
    if (edgeMatch) {
      const left = parseNodeToken(edgeMatch[1]);
      const arrow = edgeMatch[2];
      const rawLabel = (edgeMatch[3] ?? '').replace(/^["']|["']$/g, '').trim();
      const right = parseNodeToken(edgeMatch[4]);
      if (left && right) {
        ensureNode(left);
        ensureNode(right);
        edges.push({
          source: left.id,
          target: right.id,
          label: rawLabel.slice(0, 200),
          whatFlows: rawLabel.slice(0, 200),
          type: 'http',
          direction: arrow.startsWith('<') ? 'two-way' : 'one-way',
          style: edgeStyleForArrow(arrow),
        });
      }
      continue;
    }

    const solo = parseNodeToken(line);
    if (solo) {
      ensureNode(solo);
    }
  }

  if (nodeMap.size === 0) {
    throw new Error(
      'Could not find any Mermaid nodes. Example: A[Client] -->|HTTPS| B[(Postgres)]',
    );
  }

  const cols = Math.max(2, Math.ceil(Math.sqrt(nodeMap.size)));
  const nodes: NonNullable<CreateBoardInput['nodes']> = [...nodeMap.values()].map((n, index) => ({
    id: n.id,
    title: n.title.slice(0, 200),
    ...importMetaForShape(n.shape),
    shape: n.shape,
    position: {
      x: 60 + (index % cols) * 280,
      y: 60 + Math.floor(index / cols) * 180,
    },
  }));

  return {
    name: boardName,
    description: `Imported from Mermaid (${nodes.length} nodes, ${edges.length} connections).`,
    nodes,
    edges,
  };
}
