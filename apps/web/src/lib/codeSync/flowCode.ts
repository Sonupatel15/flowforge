import type { ConnectionEdge, NodeShape, RoleNode } from '@flowforge/shared';

import { defaultSizeOf } from '../swimlanes';

/**
 * Two-way "diagram as code": the canvas as Mermaid-flowchart text, and the minimal graph changes
 * that turn the canvas into what the edited text describes.
 *
 * What the text covers:
 * - Boxes (card, rectangle, diamond, cylinder, pill, hexagon, circle, code, table) are node lines.
 *   Code and table nodes are written as plain `["…"]` boxes.
 * - Frames are `subgraph … end` blocks holding the items inside them (same membership rule as
 *   containers.ts). Renaming a subgraph renames the frame. Frames are never created or deleted from
 *   text, because membership is spatial; a new subgraph only groups lines.
 * - Sticky notes, text labels, images, swimlanes and freehand drawings are not written and are never
 *   removed by a text edit. Edges that touch them (or touch a frame) are left alone too.
 */

type EdgeStyle = ConnectionEdge['style'];
type EdgeDirection = ConnectionEdge['direction'];

export interface CodeView {
  code: string;
  /** Mermaid id → graph node id, for every node and frame written into `code`. */
  aliasToId: Record<string, string>;
}

/** Prefix for edge endpoints that refer to a node added in the same change. */
export const NEW_NODE_REF_PREFIX = 'alias:';

export interface CodeChanges {
  addNodes: Array<{ alias: string; title: string; shape: NodeShape }>;
  updateNodes: Array<{ id: string; title?: string; shape?: NodeShape }>;
  removeNodeIds: string[];
  /** `source` / `target` are an existing node id or `alias:<alias>` for a node in `addNodes`. */
  addEdges: Array<{
    source: string;
    target: string;
    label: string;
    style: EdgeStyle;
    direction: EdgeDirection;
  }>;
  updateEdges: Array<{ id: string; label?: string; style?: EdgeStyle; direction?: EdgeDirection }>;
  /** Every written edge missing from the text, including edges of removed nodes. */
  removeEdgeIds: string[];
}

export interface CodeParseResult {
  changes: CodeChanges;
  errors: Array<{ line: number; message: string }>;
}

const CODE_NODE_SHAPES: ReadonlySet<NodeShape> = new Set<NodeShape>([
  'card',
  'rectangle',
  'diamond',
  'cylinder',
  'pill',
  'hexagon',
  'circle',
  'code',
  'table',
]);

function isCodeNode(node: RoleNode): boolean {
  return CODE_NODE_SHAPES.has(node.shape);
}

function isFrame(node: RoleNode): boolean {
  return node.shape === 'frame';
}

// ---------------------------------------------------------------------------------------------
// Shapes and labels
// ---------------------------------------------------------------------------------------------

type Bracket = 'box' | 'pill' | 'circle' | 'diamond' | 'hexagon' | 'cylinder';

/** Longest openers first. The first entry of each kind is the form graphToCode writes. */
const BRACKETS: Array<{ kind: Bracket; open: string; close: string }> = [
  { kind: 'cylinder', open: '[(', close: ')]' },
  { kind: 'pill', open: '([', close: '])' },
  { kind: 'circle', open: '((', close: '))' },
  { kind: 'hexagon', open: '{{', close: '}}' },
  { kind: 'box', open: '[', close: ']' },
  { kind: 'diamond', open: '{', close: '}' },
  // Mermaid's rounded box reads as a pill.
  { kind: 'pill', open: '(', close: ')' },
];

function bracketOf(shape: NodeShape): Bracket {
  switch (shape) {
    case 'pill':
    case 'circle':
    case 'diamond':
    case 'hexagon':
    case 'cylinder':
      return shape;
    default:
      return 'box';
  }
}

function shapeOf(bracket: Bracket): NodeShape {
  return bracket === 'box' ? 'rectangle' : bracket;
}

function encodeLabel(text: string): string {
  return text.replace(/#/g, '#35;').replace(/"/g, '#quot;').replace(/\r?\n/g, '#10;');
}

const NAMED_ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ' };

function decodeLabel(text: string): string {
  return text.replace(/#(quot|amp|lt|gt|nbsp|\d+);/g, (whole, entity: string) => {
    if (/^\d+$/.test(entity)) return String.fromCodePoint(Number(entity));
    return NAMED_ENTITIES[entity] ?? whole;
  });
}

function labelled(alias: string, label: string, bracket: Bracket): string {
  const form = BRACKETS.find((entry) => entry.kind === bracket) ?? BRACKETS[4];
  return `${alias}${form.open}"${encodeLabel(label)}"${form.close}`;
}

function arrowFor(style: EdgeStyle, direction: EdgeDirection): string {
  let body = '--';
  if (style === 'dashed' || style === 'dotted') body = '-.-';
  if (style === 'animated') body = '==';
  return direction === 'two-way' ? `<${body}>` : `${body}>`;
}

/** Dotted and dashed edges share Mermaid's `-.->`, so they count as the same style. */
function styleFamily(style: EdgeStyle): EdgeStyle {
  return style === 'dotted' ? 'dashed' : style;
}

// ---------------------------------------------------------------------------------------------
// Aliases
// ---------------------------------------------------------------------------------------------

/** Words Mermaid treats specially; never used as ids. */
const RESERVED_IDS = new Set([
  'end',
  'graph',
  'flowchart',
  'subgraph',
  'direction',
  'style',
  'classdef',
  'class',
  'click',
  'linkstyle',
  'default',
  'call',
  'href',
  'callback',
  'interpolate',
  'tb',
  'td',
  'bt',
  'rl',
  'lr',
]);

function isReserved(id: string): boolean {
  return RESERVED_IDS.has(id.toLowerCase());
}

function aliasBase(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 32)
    .replace(/^_+|_+$/g, '');
  let base = slug || 'node';
  if (/^[0-9]/.test(base)) base = `n_${base}`;
  if (isReserved(base)) base = `${base}_node`;
  return base;
}

function uniqueAlias(base: string, used: Set<string>): string {
  let alias = base;
  for (let n = 2; used.has(alias); n += 1) alias = `${base}_${n}`;
  used.add(alias);
  return alias;
}

// ---------------------------------------------------------------------------------------------
// Graph → code
// ---------------------------------------------------------------------------------------------

/** The smallest frame holding `item`: its centre is inside and it is smaller than the frame. */
function enclosingFrame(item: RoleNode, frames: RoleNode[]): RoleNode | null {
  const size = defaultSizeOf(item);
  const area = size.width * size.height;
  const cx = item.position.x + size.width / 2;
  const cy = item.position.y + size.height / 2;
  let best: RoleNode | null = null;
  let bestArea = Infinity;
  for (const frame of frames) {
    if (frame.id === item.id) continue;
    const frameSize = defaultSizeOf(frame);
    const frameArea = frameSize.width * frameSize.height;
    const inside =
      cx >= frame.position.x &&
      cy >= frame.position.y &&
      cx <= frame.position.x + frameSize.width &&
      cy <= frame.position.y + frameSize.height;
    if (inside && area < frameArea && frameArea < bestArea) {
      best = frame;
      bestArea = frameArea;
    }
  }
  return best;
}

export function graphToCode(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  direction: 'TB' | 'LR' = 'TB',
): CodeView {
  const written = nodes.filter((node) => isCodeNode(node) || isFrame(node));
  const frames = written.filter(isFrame);
  const aliasToId: Record<string, string> = {};
  const aliasOf = new Map<string, string>();
  const used = new Set<string>();
  for (const node of written) {
    const alias = uniqueAlias(aliasBase(node.title), used);
    aliasToId[alias] = node.id;
    aliasOf.set(node.id, alias);
  }

  const childrenOf = new Map<string | null, RoleNode[]>();
  for (const node of written) {
    const parentId = enclosingFrame(node, frames)?.id ?? null;
    const siblings = childrenOf.get(parentId) ?? [];
    siblings.push(node);
    childrenOf.set(parentId, siblings);
  }

  const lines = [`flowchart ${direction}`];
  const writeChildren = (parentId: string | null, depth: number): void => {
    const indent = '    '.repeat(depth);
    for (const child of childrenOf.get(parentId) ?? []) {
      const alias = aliasOf.get(child.id) as string;
      if (isFrame(child)) {
        lines.push(`${indent}subgraph ${labelled(alias, child.title, 'box')}`);
        writeChildren(child.id, depth + 1);
        lines.push(`${indent}end`);
      } else {
        lines.push(`${indent}${labelled(alias, child.title, bracketOf(child.shape))}`);
      }
    }
  };
  writeChildren(null, 1);

  const nodeById = new Map(written.map((node) => [node.id, node]));
  for (const edge of edges) {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    if (!source || !target || isFrame(source) || isFrame(target)) continue;
    const arrow = arrowFor(edge.style, edge.direction);
    const label = edge.label ? `|"${encodeLabel(edge.label)}"|` : '';
    lines.push(`    ${aliasOf.get(source.id)} ${arrow}${label} ${aliasOf.get(target.id)}`);
  }

  return { code: lines.join('\n'), aliasToId };
}

// ---------------------------------------------------------------------------------------------
// Code → parsed statements
// ---------------------------------------------------------------------------------------------

class CodeSyntaxError extends Error {}

interface NodeRef {
  alias: string;
  label?: string;
  bracket?: Bracket;
}

interface ParsedEdge {
  source: string;
  target: string;
  label: string;
  style: EdgeStyle;
  direction: EdgeDirection;
}

interface Cursor {
  text: string;
  pos: number;
}

function skipSpaces(cursor: Cursor): void {
  while (cursor.pos < cursor.text.length && /\s/.test(cursor.text[cursor.pos])) cursor.pos += 1;
}

function readMatch(cursor: Cursor, pattern: RegExp): RegExpExecArray | null {
  const sticky = new RegExp(pattern.source, 'y');
  sticky.lastIndex = cursor.pos;
  const match = sticky.exec(cursor.text);
  if (match) cursor.pos += match[0].length;
  return match;
}

/** Reads `"quoted"` (entities decoded, kept as typed) or bare text up to `close` (trimmed). */
function readLabelUntil(cursor: Cursor, close: string): string | null {
  const { text } = cursor;
  let pos = cursor.pos;
  while (text[pos] === ' ') pos += 1;
  if (text[pos] === '"') {
    const end = text.indexOf('"', pos + 1);
    if (end < 0) return null;
    let after = end + 1;
    while (text[after] === ' ') after += 1;
    if (!text.startsWith(close, after)) return null;
    cursor.pos = after + close.length;
    return decodeLabel(text.slice(pos + 1, end));
  }
  const end = text.indexOf(close, pos);
  if (end < 0) return null;
  cursor.pos = end + close.length;
  return decodeLabel(text.slice(pos, end).trim());
}

function readShape(cursor: Cursor): { label: string; bracket: Bracket } | null {
  for (const form of BRACKETS) {
    if (!cursor.text.startsWith(form.open, cursor.pos)) continue;
    const attempt: Cursor = { text: cursor.text, pos: cursor.pos + form.open.length };
    const label = readLabelUntil(attempt, form.close);
    if (label !== null) {
      cursor.pos = attempt.pos;
      return { label, bracket: form.kind };
    }
  }
  if ('[({'.includes(cursor.text[cursor.pos] ?? ' ')) {
    throw new CodeSyntaxError('Unclosed shape brackets');
  }
  return null;
}

function readNodeRef(cursor: Cursor): NodeRef {
  skipSpaces(cursor);
  const id = readMatch(cursor, /[A-Za-z0-9_]+/);
  if (!id) {
    const found = cursor.text.slice(cursor.pos, cursor.pos + 12) || 'end of line';
    throw new CodeSyntaxError(`Expected a node id but found "${found}"`);
  }
  const alias = id[0];
  if (isReserved(alias)) {
    throw new CodeSyntaxError(`"${alias}" is a reserved Mermaid word and can't be a node id`);
  }
  const shape = readShape(cursor);
  readMatch(cursor, /:::[A-Za-z0-9_-]+/);
  return shape ? { alias, ...shape } : { alias };
}

function readNodeGroup(cursor: Cursor): NodeRef[] {
  const group = [readNodeRef(cursor)];
  skipSpaces(cursor);
  while (cursor.text[cursor.pos] === '&') {
    cursor.pos += 1;
    group.push(readNodeRef(cursor));
    skipSpaces(cursor);
  }
  return group;
}

function readArrow(cursor: Cursor): { style: EdgeStyle; direction: EdgeDirection } {
  skipSpaces(cursor);
  const match = readMatch(cursor, /(<)?(-{2,}|-\.+-|={2,})(>)?/);
  if (!match) {
    const found = cursor.text.slice(cursor.pos, cursor.pos + 12);
    throw new CodeSyntaxError(`Expected an arrow such as --> but found "${found}"`);
  }
  const [, opens, body, closes] = match;
  if (opens && !closes) throw new CodeSyntaxError('Arrows must point right, e.g. --> or <-->');
  if (!closes && (body === '--' || body === '==')) {
    throw new CodeSyntaxError('Write link text as -->|"text"| instead of -- text -->');
  }
  let style: EdgeStyle = 'solid';
  if (body.includes('.')) style = 'dashed';
  if (body.includes('=')) style = 'animated';
  return { style, direction: opens && closes ? 'two-way' : 'one-way' };
}

function readLinkLabel(cursor: Cursor): string {
  skipSpaces(cursor);
  if (cursor.text[cursor.pos] !== '|') return '';
  cursor.pos += 1;
  const label = readLabelUntil(cursor, '|');
  if (label === null) throw new CodeSyntaxError('Unclosed link text: expected a closing |');
  return label;
}

/** A node statement or an edge chain: `a["A"] --> b & c -.->|"x"| d`. */
function parseStatement(text: string): { refs: NodeRef[]; edges: ParsedEdge[] } {
  const cursor: Cursor = { text, pos: 0 };
  let group = readNodeGroup(cursor);
  const refs = [...group];
  const edges: ParsedEdge[] = [];
  skipSpaces(cursor);
  while (cursor.pos < text.length) {
    const arrow = readArrow(cursor);
    const label = readLinkLabel(cursor);
    const next = readNodeGroup(cursor);
    for (const source of group) {
      for (const target of next) {
        edges.push({ source: source.alias, target: target.alias, label, ...arrow });
      }
    }
    refs.push(...next);
    group = next;
    skipSpaces(cursor);
  }
  return { refs, edges };
}

function parseSubgraphHeader(rest: string): NodeRef | null {
  if (!rest) throw new CodeSyntaxError('A subgraph needs a name, e.g. subgraph api["API"]');
  const cursor: Cursor = { text: rest, pos: 0 };
  const id = readMatch(cursor, /[A-Za-z0-9_]+/);
  if (!id) return null;
  const shape = readShape(cursor);
  skipSpaces(cursor);
  // `subgraph Free text title` has no usable id.
  if (cursor.pos < rest.length) return null;
  return shape ? { alias: id[0], ...shape } : { alias: id[0] };
}

/** Splits a line on `;` outside quotes, brackets and |link text|. */
function splitStatements(line: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuote = false;
  let inPipe = false;
  let start = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    if (inQuote) continue;
    if (ch === '|') inPipe = !inPipe;
    if ('[({'.includes(ch)) depth += 1;
    if ('])}'.includes(ch)) depth -= 1;
    if (ch === ';' && depth <= 0 && !inPipe) {
      parts.push(line.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(line.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

const HEADER = /^(flowchart|graph)(\s+(TB|TD|BT|RL|LR))?$/i;
const DIRECTIVE = /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr)(\s|:|$)/;

interface ParsedCode {
  refs: Map<string, NodeRef & { line: number }>;
  edges: ParsedEdge[];
  subgraphs: Array<NodeRef & { line: number }>;
  errors: CodeParseResult['errors'];
}

function parseCode(code: string): ParsedCode {
  const parsed: ParsedCode = { refs: new Map(), edges: [], subgraphs: [], errors: [] };
  const openSubgraphs: number[] = [];
  let sawHeader = false;

  const addRef = (ref: NodeRef, line: number): void => {
    const known = parsed.refs.get(ref.alias) ?? { alias: ref.alias, line };
    // Like Mermaid, the last label / shape given for an id wins.
    if (ref.label !== undefined) known.label = ref.label;
    if (ref.bracket !== undefined) known.bracket = ref.bracket;
    parsed.refs.set(ref.alias, known);
  };

  code.split(/\r?\n/).forEach((rawLine, index) => {
    const line = index + 1;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('%%')) return;
    for (const statement of splitStatements(trimmed)) {
      try {
        if (!sawHeader) {
          // Reported once; later lines are still checked.
          sawHeader = true;
          if (HEADER.test(statement)) continue;
          throw new CodeSyntaxError('Start the code with a header such as "flowchart TB"');
        }
        if (HEADER.test(statement))
          throw new CodeSyntaxError('Only one flowchart header is allowed');
        if (DIRECTIVE.test(statement)) continue;
        if (statement === 'end') {
          if (openSubgraphs.pop() === undefined) {
            throw new CodeSyntaxError('"end" without a matching subgraph');
          }
          continue;
        }
        const subgraph = /^subgraph(?:\s+(.*))?$/.exec(statement);
        if (subgraph) {
          openSubgraphs.push(line);
          const header = parseSubgraphHeader((subgraph[1] ?? '').trim());
          if (header) parsed.subgraphs.push({ ...header, line });
          continue;
        }
        const { refs, edges } = parseStatement(statement);
        for (const ref of refs) addRef(ref, line);
        parsed.edges.push(...edges);
      } catch (error) {
        if (!(error instanceof CodeSyntaxError)) throw error;
        parsed.errors.push({ line, message: error.message });
      }
    }
  });

  for (const line of openSubgraphs) {
    parsed.errors.push({ line, message: 'This subgraph is missing its "end"' });
  }
  if (!sawHeader) {
    parsed.errors.push({ line: 1, message: 'Start the code with a header such as "flowchart TB"' });
  }
  return parsed;
}

// ---------------------------------------------------------------------------------------------
// Parsed code → graph changes
// ---------------------------------------------------------------------------------------------

function emptyChanges(): CodeChanges {
  return {
    addNodes: [],
    updateNodes: [],
    removeNodeIds: [],
    addEdges: [],
    updateEdges: [],
    removeEdgeIds: [],
  };
}

function sameEdge(edge: ConnectionEdge, parsed: ParsedEdge): boolean {
  return (
    edge.label === parsed.label &&
    styleFamily(edge.style) === styleFamily(parsed.style) &&
    edge.direction === parsed.direction
  );
}

function edgeUpdate(edge: ConnectionEdge, parsed: ParsedEdge): CodeChanges['updateEdges'][number] {
  const update: CodeChanges['updateEdges'][number] = { id: edge.id };
  if (edge.label !== parsed.label) update.label = parsed.label;
  if (styleFamily(edge.style) !== styleFamily(parsed.style)) update.style = parsed.style;
  if (edge.direction !== parsed.direction) update.direction = parsed.direction;
  return update;
}

function diffEdges(
  parsedEdges: ParsedEdge[],
  writtenEdges: ConnectionEdge[],
  resolve: (alias: string) => string,
  changes: CodeChanges,
): void {
  const keyOf = (source: string, target: string): string => `${source}\u0000${target}`;
  const wanted = new Map<string, ParsedEdge[]>();
  for (const parsed of parsedEdges) {
    const resolved = { ...parsed, source: resolve(parsed.source), target: resolve(parsed.target) };
    const key = keyOf(resolved.source, resolved.target);
    wanted.set(key, [...(wanted.get(key) ?? []), resolved]);
  }
  const existing = new Map<string, ConnectionEdge[]>();
  for (const edge of writtenEdges) {
    const key = keyOf(edge.source, edge.target);
    existing.set(key, [...(existing.get(key) ?? []), edge]);
  }

  for (const key of new Set([...wanted.keys(), ...existing.keys()])) {
    const remaining = [...(existing.get(key) ?? [])];
    const unmatched: ParsedEdge[] = [];
    for (const parsed of wanted.get(key) ?? []) {
      const index = remaining.findIndex((edge) => sameEdge(edge, parsed));
      if (index >= 0) remaining.splice(index, 1);
      else unmatched.push(parsed);
    }
    // Leftovers between the same two nodes are edits of each other, paired in order.
    unmatched.forEach((parsed, i) => {
      const edge = remaining[i];
      if (edge) changes.updateEdges.push(edgeUpdate(edge, parsed));
      else changes.addEdges.push(parsed);
    });
    for (const edge of remaining.slice(unmatched.length)) changes.removeEdgeIds.push(edge.id);
  }
}

export function diffCode(
  code: string,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  aliasToId: Record<string, string>,
): CodeParseResult {
  const parsed = parseCode(code);
  const errors = [...parsed.errors];

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  // Only items that were written into the text (and still exist) can be edited or removed by it.
  const writtenNodes = new Map<string, RoleNode>();
  const writtenFrames = new Map<string, RoleNode>();
  for (const [alias, id] of Object.entries(aliasToId)) {
    const node = nodeById.get(id);
    if (node && isCodeNode(node)) writtenNodes.set(alias, node);
    if (node && isFrame(node)) writtenFrames.set(alias, node);
  }
  const subgraphAliases = new Set(parsed.subgraphs.map((subgraph) => subgraph.alias));

  for (const ref of parsed.refs.values()) {
    if (writtenFrames.has(ref.alias) || subgraphAliases.has(ref.alias)) {
      errors.push({
        line: ref.line,
        message: `"${ref.alias}" is a frame (subgraph); connect the items inside it instead`,
      });
    }
  }
  for (const subgraph of parsed.subgraphs) {
    if (writtenNodes.has(subgraph.alias)) {
      errors.push({
        line: subgraph.line,
        message: `"${subgraph.alias}" is a node, not a frame; pick another subgraph id`,
      });
    }
  }
  if (errors.length > 0) {
    errors.sort((a, b) => a.line - b.line);
    return { changes: emptyChanges(), errors };
  }

  const changes = emptyChanges();
  for (const ref of parsed.refs.values()) {
    const node = writtenNodes.get(ref.alias);
    if (!node) {
      const shape = ref.bracket ? shapeOf(ref.bracket) : 'rectangle';
      changes.addNodes.push({ alias: ref.alias, title: ref.label ?? ref.alias, shape });
      continue;
    }
    const update: CodeChanges['updateNodes'][number] = { id: node.id };
    if (ref.label !== undefined && ref.label !== node.title) update.title = ref.label;
    if (ref.bracket && ref.bracket !== bracketOf(node.shape)) update.shape = shapeOf(ref.bracket);
    if (update.title !== undefined || update.shape !== undefined) changes.updateNodes.push(update);
  }
  for (const subgraph of parsed.subgraphs) {
    const frame = writtenFrames.get(subgraph.alias);
    if (frame && subgraph.label !== undefined && subgraph.label !== frame.title) {
      changes.updateNodes.push({ id: frame.id, title: subgraph.label });
    }
  }
  for (const [alias, node] of writtenNodes) {
    if (!parsed.refs.has(alias)) changes.removeNodeIds.push(node.id);
  }

  const writtenIds = new Set([...writtenNodes.values()].map((node) => node.id));
  const writtenEdges = edges.filter(
    (edge) => writtenIds.has(edge.source) && writtenIds.has(edge.target),
  );
  const resolve = (alias: string): string =>
    writtenNodes.get(alias)?.id ?? `${NEW_NODE_REF_PREFIX}${alias}`;
  diffEdges(parsed.edges, writtenEdges, resolve, changes);

  return { changes, errors: [] };
}
