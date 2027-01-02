import type {
  BoardComment,
  ConnectionEdge,
  NodeCategory,
  NodeShape,
  RoleNode,
} from '@flowforge/shared';

/**
 * Full-text search over a sheet: card text, connection text and comments, with filters by element
 * type, card category / shape and tag. Every whitespace-separated term must match some field.
 */

export type SearchKind = 'node' | 'edge' | 'comment';

export const SEARCH_KINDS: SearchKind[] = ['node', 'edge', 'comment'];

export interface SearchFilters {
  /** Empty means every kind. */
  kinds: SearchKind[];
  categories: NodeCategory[];
  shapes: NodeShape[];
  /** Cards must carry every listed tag (case-insensitive). */
  tags: string[];
}

export const EMPTY_SEARCH_FILTERS: SearchFilters = {
  kinds: [],
  categories: [],
  shapes: [],
  tags: [],
};

export interface SearchHit {
  kind: SearchKind;
  /** Id of the card, connection or comment. */
  id: string;
  title: string;
  /** Which field matched first, e.g. "Description" (empty when only filters apply). */
  field: string;
  snippet: string;
  score: number;
  /** For comments: what the comment is attached to. */
  target?: { type: BoardComment['targetType']; id: string | null };
}

export interface SearchResults {
  node: SearchHit[];
  edge: SearchHit[];
  comment: SearchHit[];
  total: number;
}

export interface SearchSource {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
  comments: BoardComment[];
}

interface Field {
  label: string;
  text: string;
  /** Matches in more important fields rank higher. */
  weight: number;
}

const SNIPPET_RADIUS = 36;

function nodeFields(node: RoleNode): Field[] {
  return [
    { label: 'Title', text: node.title, weight: 5 },
    { label: 'Summary', text: node.oneLiner, weight: 3 },
    { label: 'Tags', text: node.tags.join(', '), weight: 3 },
    { label: 'Description', text: node.description, weight: 2 },
    { label: 'Inputs', text: node.inputs.join(', '), weight: 2 },
    { label: 'Outputs', text: node.outputs.join(', '), weight: 2 },
    { label: 'Value', text: node.outcome, weight: 1 },
    {
      label: 'Columns',
      text: (node.tableColumns ?? []).map((column) => column.name).join(', '),
      weight: 1,
    },
    { label: 'Language', text: node.shape === 'code' ? (node.codeLang ?? 'json') : '', weight: 1 },
  ];
}

function edgeFields(edge: ConnectionEdge): Field[] {
  return [
    { label: 'Label', text: edge.label, weight: 5 },
    { label: 'What flows', text: edge.whatFlows, weight: 3 },
    { label: 'Description', text: edge.description, weight: 2 },
    { label: 'Outcome', text: edge.outcome, weight: 1 },
  ];
}

function commentFields(comment: BoardComment): Field[] {
  return [
    { label: 'Comment', text: comment.text, weight: 3 },
    { label: 'Author', text: comment.author, weight: 1 },
  ];
}

export function searchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 0);
}

/** A short excerpt around the first match, with ellipses where text was cut. */
export function makeSnippet(text: string, term: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const index = flat.toLowerCase().indexOf(term);
  if (index < 0) {
    return flat.slice(0, SNIPPET_RADIUS * 2);
  }
  const start = Math.max(0, index - SNIPPET_RADIUS);
  const end = Math.min(flat.length, index + term.length + SNIPPET_RADIUS);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < flat.length ? '…' : '';
  return `${prefix}${flat.slice(start, end)}${suffix}`;
}

interface FieldMatch {
  score: number;
  field: string;
  snippet: string;
}

/** Null unless every term is found in at least one field. */
export function matchFields(fields: Field[], terms: string[]): FieldMatch | null {
  if (terms.length === 0) {
    return { score: 0, field: '', snippet: '' };
  }
  const lowered = fields.map((field) => field.text.toLowerCase());
  let score = 0;
  let firstIndex = -1;
  for (const term of terms) {
    let found = false;
    for (let index = 0; index < fields.length; index += 1) {
      if (!lowered[index].includes(term)) {
        continue;
      }
      found = true;
      score += fields[index].weight;
      if (lowered[index].startsWith(term)) {
        score += 1;
      }
      if (firstIndex < 0) {
        firstIndex = index;
      }
    }
    if (!found) {
      return null;
    }
  }
  const matched = fields[firstIndex];
  return { score, field: matched.label, snippet: makeSnippet(matched.text, terms[0]) };
}

function hasCardFilters(filters: SearchFilters): boolean {
  return filters.categories.length > 0 || filters.shapes.length > 0 || filters.tags.length > 0;
}

export function nodePassesFilters(node: RoleNode, filters: SearchFilters): boolean {
  if (filters.categories.length > 0 && !filters.categories.includes(node.category)) {
    return false;
  }
  if (filters.shapes.length > 0 && !filters.shapes.includes(node.shape ?? 'card')) {
    return false;
  }
  if (filters.tags.length > 0) {
    const tags = new Set(node.tags.map((tag) => tag.toLowerCase()));
    return filters.tags.every((tag) => tags.has(tag.toLowerCase()));
  }
  return true;
}

function kindEnabled(filters: SearchFilters, kind: SearchKind): boolean {
  return filters.kinds.length === 0 || filters.kinds.includes(kind);
}

function byScore(a: SearchHit, b: SearchHit): number {
  return b.score - a.score || a.title.localeCompare(b.title);
}

/**
 * Searches the sheet. Card filters (category, shape, tag) narrow cards directly; a connection
 * passes when either end passes, and a comment when its card or connection passes. An empty query
 * with active filters lists everything the filters allow.
 */
export function searchBoard(
  query: string,
  source: SearchSource,
  filters: SearchFilters = EMPTY_SEARCH_FILTERS,
  limitPerKind = 6,
): SearchResults {
  const terms = searchTerms(query);
  const results: SearchResults = { node: [], edge: [], comment: [], total: 0 };
  const filtersActive = hasCardFilters(filters) || filters.kinds.length > 0;
  if (terms.length === 0 && !filtersActive) {
    return results;
  }

  const nodeById = new Map(source.nodes.map((node) => [node.id, node]));
  const passingNodeIds = new Set(
    source.nodes.filter((node) => nodePassesFilters(node, filters)).map((node) => node.id),
  );
  const passingEdgeIds = new Set(
    source.edges
      .filter((edge) => passingNodeIds.has(edge.source) || passingNodeIds.has(edge.target))
      .map((edge) => edge.id),
  );
  const edgeById = new Map(source.edges.map((edge) => [edge.id, edge]));

  if (kindEnabled(filters, 'node')) {
    for (const node of source.nodes) {
      const match = passingNodeIds.has(node.id) ? matchFields(nodeFields(node), terms) : null;
      if (match) {
        results.node.push({
          kind: 'node',
          id: node.id,
          title: node.title || 'Untitled',
          field: match.field,
          snippet: match.snippet || node.oneLiner,
          score: match.score,
        });
      }
    }
  }

  if (kindEnabled(filters, 'edge')) {
    for (const edge of source.edges) {
      const match = passingEdgeIds.has(edge.id) ? matchFields(edgeFields(edge), terms) : null;
      if (match) {
        results.edge.push({
          kind: 'edge',
          id: edge.id,
          title: edgeTitle(edge, nodeById),
          field: match.field,
          snippet: match.snippet || edge.label || edge.whatFlows,
          score: match.score,
        });
      }
    }
  }

  if (kindEnabled(filters, 'comment')) {
    for (const comment of source.comments) {
      if (!commentPasses(comment, filters, passingNodeIds, passingEdgeIds)) {
        continue;
      }
      const match = matchFields(commentFields(comment), terms);
      if (match) {
        results.comment.push({
          kind: 'comment',
          id: comment.id,
          title: commentTitle(comment, nodeById, edgeById),
          field: match.field,
          snippet: match.snippet || makeSnippet(comment.text, ''),
          score: match.score,
          target: { type: comment.targetType, id: comment.targetId },
        });
      }
    }
  }

  for (const kind of SEARCH_KINDS) {
    results[kind].sort(byScore);
    results.total += results[kind].length;
    results[kind] = results[kind].slice(0, limitPerKind);
  }
  return results;
}

function commentPasses(
  comment: BoardComment,
  filters: SearchFilters,
  passingNodeIds: Set<string>,
  passingEdgeIds: Set<string>,
): boolean {
  if (!hasCardFilters(filters)) {
    return true;
  }
  if (comment.targetType === 'node' && comment.targetId) {
    return passingNodeIds.has(comment.targetId);
  }
  if (comment.targetType === 'edge' && comment.targetId) {
    return passingEdgeIds.has(comment.targetId);
  }
  return false;
}

export function edgeTitle(edge: ConnectionEdge, nodeById: Map<string, RoleNode>): string {
  const source = nodeById.get(edge.source)?.title || 'Untitled';
  const target = nodeById.get(edge.target)?.title || 'Untitled';
  const route = `${source} → ${target}`;
  return edge.label ? `${edge.label} (${route})` : route;
}

function commentTitle(
  comment: BoardComment,
  nodeById: Map<string, RoleNode>,
  edgeById: Map<string, ConnectionEdge>,
): string {
  const author = comment.author || 'Someone';
  if (comment.targetType === 'node' && comment.targetId) {
    return `${author} on ${nodeById.get(comment.targetId)?.title || 'a card'}`;
  }
  if (comment.targetType === 'edge' && comment.targetId) {
    const edge = edgeById.get(comment.targetId);
    return `${author} on ${edge ? edgeTitle(edge, nodeById) : 'a connection'}`;
  }
  return `${author} on the sheet`;
}

/** Tags used on the sheet, most frequent first. */
export function collectTags(nodes: RoleNode[], limit = 16): string[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const node of nodes) {
    for (const tag of node.tags) {
      const key = tag.toLowerCase();
      const entry = counts.get(key);
      if (entry) {
        entry.count += 1;
      } else {
        counts.set(key, { label: tag, count: 1 });
      }
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map((entry) => entry.label);
}

export function toggleFilterValue<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}
