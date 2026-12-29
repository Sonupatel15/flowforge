import { type ConnectionEdge, EDGE_TYPE_META, type RoleNode, type Story } from '@flowforge/shared';

/**
 * Story → sequence diagram (Mermaid / PlantUML). Participants are the nodes a story touches, in
 * first-seen order, aliased p1, p2, … so aliases never clash with either syntax's keywords. An
 * edge step is a message from the edge's source to its target (two-way edges too); a node step is
 * a note over that node. Steps whose node or edge (or an edge endpoint) is gone are skipped.
 *
 * Arrow rule: an `async-event` edge gets an asynchronous arrow head, and a dashed or dotted edge
 * (or a `feedback` edge, which reads as a reply) gets a dashed line.
 */

type Message = { kind: 'message'; from: string; to: string; text: string; edge: ConnectionEdge };
type Note = { kind: 'note'; over: string; title: string; caption: string };
type SequenceItem = Message | Note;

interface Sequence {
  participants: Array<{ alias: string; title: string }>;
  items: SequenceItem[];
}

function buildSequence(story: Story, nodes: RoleNode[], edges: ConnectionEdge[]): Sequence {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  const aliases = new Map<string, string>();
  const participants: Sequence['participants'] = [];
  const items: SequenceItem[] = [];

  const aliasOf = (node: RoleNode): string => {
    let alias = aliases.get(node.id);
    if (!alias) {
      alias = `p${aliases.size + 1}`;
      aliases.set(node.id, alias);
      participants.push({ alias, title: node.title });
    }
    return alias;
  };

  for (const step of story.steps) {
    if (step.targetType === 'node') {
      const node = nodeById.get(step.targetId);
      if (!node) continue;
      items.push({
        kind: 'note',
        over: aliasOf(node),
        title: step.title || node.title,
        caption: step.caption,
      });
      continue;
    }
    const edge = edgeById.get(step.targetId);
    const source = edge ? nodeById.get(edge.source) : undefined;
    const target = edge ? nodeById.get(edge.target) : undefined;
    if (!edge || !source || !target) continue;
    const text =
      step.title || edge.label || edge.whatFlows || (EDGE_TYPE_META[edge.type]?.label ?? edge.type);
    items.push({ kind: 'message', from: aliasOf(source), to: aliasOf(target), text, edge });
  }
  return { participants, items };
}

function isAsync(edge: ConnectionEdge): boolean {
  return edge.type === 'async-event';
}

function isDashed(edge: ConnectionEdge): boolean {
  return edge.style === 'dashed' || edge.style === 'dotted' || edge.type === 'feedback';
}

/* ---------- Mermaid ---------- */

/** Newlines become <br/>; `#`, `;` and `%` (entity, statement and comment markers) become entity codes. */
function mermaidText(text: string): string {
  const codes: Record<string, string> = { '#': '#35;', ';': '#59;', '%': '#37;' };
  return text
    .trim()
    .replace(/[#;%]/g, (char) => codes[char] ?? char)
    .replace(/\s*(\r\n|\r|\n)\s*/g, '<br/>');
}

function mermaidArrow(edge: ConnectionEdge): string {
  const dashed = isDashed(edge);
  if (isAsync(edge)) return dashed ? '--)' : '-)';
  return dashed ? '-->>' : '->>';
}

export function storyToMermaidSequence(
  story: Story,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): string {
  const { participants, items } = buildSequence(story, nodes, edges);
  // Mermaid takes everything after "as" as the display name, so titles are escaped, not quoted.
  const lines = ['sequenceDiagram', `  title ${mermaidText(story.name)}`];
  for (const { alias, title } of participants) {
    lines.push(`  participant ${alias} as ${mermaidText(title)}`);
  }
  for (const item of items) {
    if (item.kind === 'note') {
      const text = item.caption ? `${item.title}\n${item.caption}` : item.title;
      lines.push(`  Note over ${item.over}: ${mermaidText(text)}`);
    } else {
      lines.push(`  ${item.from}${mermaidArrow(item.edge)}${item.to}: ${mermaidText(item.text)}`);
    }
  }
  return lines.join('\n');
}

/* ---------- PlantUML ---------- */

/** Newlines become PlantUML's `\n` line break. */
function plantUmlText(text: string): string {
  return text.trim().replace(/\s*(\r\n|\r|\n)\s*/g, '\\n');
}

function plantUmlQuoted(text: string): string {
  return `"${plantUmlText(text).replace(/"/g, "'")}"`;
}

function plantUmlArrow(edge: ConnectionEdge): string {
  const line = isDashed(edge) ? '--' : '-';
  return isAsync(edge) ? `${line}>>` : `${line}>`;
}

export function storyToPlantUmlSequence(
  story: Story,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): string {
  const { participants, items } = buildSequence(story, nodes, edges);
  const lines = ['@startuml', `title ${plantUmlText(story.name)}`];
  for (const { alias, title } of participants) {
    lines.push(`participant ${plantUmlQuoted(title)} as ${alias}`);
  }
  for (const item of items) {
    if (item.kind === 'note') {
      const text = item.caption ? `${item.title}\n${item.caption}` : item.title;
      lines.push(`note over ${item.over} : ${plantUmlText(text)}`);
    } else {
      lines.push(
        `${item.from} ${plantUmlArrow(item.edge)} ${item.to} : ${plantUmlText(item.text)}`,
      );
    }
  }
  lines.push('@enduml');
  return lines.join('\n');
}
