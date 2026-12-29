import type { ConnectionEdge, RoleNode, UpdateEdgeInput, UpdateNodeInput } from '@flowforge/shared';

/** Text fields searched on nodes and connections (lists are searched item by item). */
const NODE_TEXT_FIELDS = ['title', 'oneLiner', 'description', 'outcome'] as const;
const NODE_LIST_FIELDS = ['inputs', 'outputs', 'tags'] as const;
const EDGE_TEXT_FIELDS = ['label', 'whatFlows', 'description', 'outcome'] as const;

type NodeTextField = (typeof NODE_TEXT_FIELDS)[number];
type NodeListField = (typeof NODE_LIST_FIELDS)[number];
type EdgeTextField = (typeof EDGE_TEXT_FIELDS)[number];

export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  /** Treat the query as a regular expression. */
  regex: boolean;
}

export interface FindMatch {
  kind: 'node' | 'edge';
  id: string;
  /** Node title, or "Source → Target" for a connection. */
  name: string;
  field: string;
  /** Short excerpt around the first match. */
  snippet: string;
  count: number;
}

const FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  oneLiner: 'One-liner',
  description: 'Description',
  outcome: 'Value',
  inputs: 'Inputs',
  outputs: 'Outputs',
  tags: 'Tags',
  label: 'Label',
  whatFlows: 'What flows',
};

/** Max length of a title / label after replacement (schema limit). */
const SHORT_TEXT_MAX = 200;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A global RegExp for the query, or null when the query is empty or an invalid pattern. */
export function buildMatcher(query: string, options: FindOptions): RegExp | null {
  if (!query) return null;
  let source = options.regex ? query : escapeRegExp(query);
  if (options.wholeWord) source = `\\b(?:${source})\\b`;
  try {
    const matcher = new RegExp(source, options.caseSensitive ? 'g' : 'gi');
    // A pattern that matches the empty string would loop forever and replace everywhere.
    return matcher.test('') ? null : new RegExp(source, matcher.flags);
  } catch {
    return null;
  }
}

function countMatches(text: string, matcher: RegExp): number {
  matcher.lastIndex = 0;
  return text.match(matcher)?.length ?? 0;
}

function snippetOf(text: string, matcher: RegExp): string {
  matcher.lastIndex = 0;
  const found = matcher.exec(text);
  if (!found) return text.slice(0, 80);
  const start = Math.max(0, found.index - 30);
  const end = Math.min(text.length, found.index + found[0].length + 30);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`.replace(/\s+/g, ' ');
}

function replaceText(text: string, matcher: RegExp, replacement: string): string {
  matcher.lastIndex = 0;
  return text.replace(matcher, replacement);
}

/** Every field of every node and connection that contains the query. */
export function findInGraph(nodes: RoleNode[], edges: ConnectionEdge[], matcher: RegExp): FindMatch[] {
  const matches: FindMatch[] = [];
  const titles = new Map(nodes.map((node) => [node.id, node.title]));
  for (const node of nodes) {
    for (const field of NODE_TEXT_FIELDS) {
      const text = node[field] ?? '';
      const count = countMatches(text, matcher);
      if (count > 0) {
        matches.push({ kind: 'node', id: node.id, name: node.title, field: FIELD_LABELS[field], snippet: snippetOf(text, matcher), count });
      }
    }
    for (const field of NODE_LIST_FIELDS) {
      const items = node[field] ?? [];
      const count = items.reduce((sum, item) => sum + countMatches(item, matcher), 0);
      if (count > 0) {
        const first = items.find((item) => countMatches(item, matcher) > 0) ?? '';
        matches.push({ kind: 'node', id: node.id, name: node.title, field: FIELD_LABELS[field], snippet: snippetOf(first, matcher), count });
      }
    }
  }
  for (const edge of edges) {
    const name = `${titles.get(edge.source) ?? '?'} → ${titles.get(edge.target) ?? '?'}`;
    for (const field of EDGE_TEXT_FIELDS) {
      const text = edge[field] ?? '';
      const count = countMatches(text, matcher);
      if (count > 0) {
        matches.push({ kind: 'edge', id: edge.id, name, field: FIELD_LABELS[field], snippet: snippetOf(text, matcher), count });
      }
    }
  }
  return matches;
}

/** The changes replacing the query makes to a node, or null when nothing changes. */
export function nodeReplacementPatch(node: RoleNode, matcher: RegExp, replacement: string): UpdateNodeInput | null {
  const patch: Partial<Record<NodeTextField | NodeListField, string | string[]>> = {};
  for (const field of NODE_TEXT_FIELDS) {
    const text = node[field] ?? '';
    let next = replaceText(text, matcher, replacement);
    if (field === 'title') {
      // A title cannot become empty or exceed its limit.
      next = next.trim().slice(0, SHORT_TEXT_MAX) || text;
    }
    if (next !== text) patch[field] = next;
  }
  for (const field of NODE_LIST_FIELDS) {
    const items = node[field] ?? [];
    const next = items.map((item) => replaceText(item, matcher, replacement)).filter((item) => item.trim().length > 0);
    if (next.length !== items.length || next.some((item, index) => item !== items[index])) {
      patch[field] = next;
    }
  }
  return Object.keys(patch).length > 0 ? (patch as UpdateNodeInput) : null;
}

/** The changes replacing the query makes to a connection, or null when nothing changes. */
export function edgeReplacementPatch(edge: ConnectionEdge, matcher: RegExp, replacement: string): UpdateEdgeInput | null {
  const patch: Partial<Record<EdgeTextField, string>> = {};
  for (const field of EDGE_TEXT_FIELDS) {
    const text = edge[field] ?? '';
    let next = replaceText(text, matcher, replacement);
    if (field === 'label') next = next.slice(0, SHORT_TEXT_MAX);
    if (next !== text) patch[field] = next;
  }
  return Object.keys(patch).length > 0 ? (patch as UpdateEdgeInput) : null;
}

/** The fields a patch changes, with the values `original` held before it was applied. */
export function revertPatch(original: object, patch: object): Record<string, unknown> {
  const source = original as Record<string, unknown>;
  return Object.fromEntries(Object.keys(patch).map((key) => [key, source[key]]));
}
