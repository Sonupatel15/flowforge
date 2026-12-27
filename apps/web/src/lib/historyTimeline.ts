import type { ConnectionEdge, FreehandStroke, RoleNode } from '@flowforge/shared';

/** The parts of an undo step this module needs (graphStore's HistoryEntry satisfies it). */
export interface TimelineState {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
  freehandStrokes: FreehandStroke[];
  /** Optional explicit description of the change that follows/precedes this state. */
  label?: string;
}

/**
 * Moves through the undo history in one step.
 *
 * The history is a line of states `past[0] … past[n-1], current, future[0] …`. A past entry's
 * label describes the change *after* it; a future entry's label the change *before* it (that is
 * how undo/redo hand labels over). `target` is the index of the state to land on in that line.
 * Returns null when the target is out of range or already current.
 */
export function jumpHistory<T extends TimelineState>(
  past: T[],
  current: T,
  future: T[],
  target: number,
): { past: T[]; current: T; future: T[] } | null {
  const position = past.length;
  const states = [...past, current, ...future];
  if (!Number.isInteger(target) || target < 0 || target >= states.length || target === position) {
    return null;
  }
  // transitionLabels[i] describes the change from states[i] to states[i + 1].
  const transitionLabels = states
    .slice(0, -1)
    .map((state, index) => (index < position ? state.label : states[index + 1].label));
  const withLabel = (state: T, label: string | undefined): T => {
    const { label: _old, ...rest } = state;
    return (label === undefined ? rest : { ...rest, label }) as T;
  };
  return {
    past: states.slice(0, target).map((state, index) => withLabel(state, transitionLabels[index])),
    current: withLabel(states[target], undefined),
    future: states
      .slice(target + 1)
      .map((state, offset) => withLabel(state, transitionLabels[target + offset])),
  };
}

/* ---------- Human-readable descriptions of a change ---------- */

function quote(text: string): string {
  const trimmed = text.trim() || 'Untitled';
  return `“${trimmed.length > 32 ? `${trimmed.slice(0, 31)}…` : trimmed}”`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function nodeSubject(nodes: RoleNode[]): string {
  return nodes.length === 1 ? quote(nodes[0].title) : plural(nodes.length, 'card');
}

function edgeSubject(edges: ConnectionEdge[], nodeTitles: Map<string, string>): string {
  if (edges.length !== 1) return plural(edges.length, 'line');
  const edge = edges[0];
  if (edge.label.trim()) return `line ${quote(edge.label)}`;
  const from = nodeTitles.get(edge.source);
  const to = nodeTitles.get(edge.target);
  return from && to ? `line ${quote(from)} → ${quote(to)}` : 'a line';
}

function changedKeys<T extends object>(before: T, after: T): Set<string> {
  const keys = new Set<string>();
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === 'updatedAt') continue;
    const a = (before as Record<string, unknown>)[key];
    const b = (after as Record<string, unknown>)[key];
    if (a !== b && JSON.stringify(a) !== JSON.stringify(b)) keys.add(key);
  }
  return keys;
}

const NODE_STYLE_KEYS = [
  'color',
  'fillStyle',
  'strokeStyle',
  'strokeWidth',
  'opacity',
  'shape',
  'icon',
  'fontFamily',
  'fontSize',
  'textAlign',
  'imageUrl',
];

function onlyKeys(keys: Set<string>, allowed: string[]): boolean {
  return [...keys].every((key) => allowed.includes(key));
}

function describeNodeEdit(keys: Set<string>, nodes: RoleNode[], before: RoleNode[]): string {
  const subject = nodeSubject(nodes);
  if (onlyKeys(keys, ['position'])) return `Moved ${subject}`;
  if (onlyKeys(keys, ['position', 'width', 'height'])) return `Resized ${subject}`;
  if (keys.has('title') && nodes.length === 1 && keys.size === 1) {
    return `Renamed ${quote(before[0].title)} to ${quote(nodes[0].title)}`;
  }
  if (onlyKeys(keys, ['reactions', 'reactors'])) return `Changed reactions on ${subject}`;
  if (onlyKeys(keys, ['locked'])) return `${nodes[0].locked ? 'Locked' : 'Unlocked'} ${subject}`;
  if (onlyKeys(keys, ['zIndex'])) return `Changed layer order of ${subject}`;
  if (onlyKeys(keys, ['groupId']))
    return `${nodes[0].groupId ? 'Grouped' : 'Ungrouped'} ${subject}`;
  if (onlyKeys(keys, NODE_STYLE_KEYS)) return `Changed style of ${subject}`;
  if (onlyKeys(keys, ['description'])) return `Edited description of ${subject}`;
  return `Edited ${subject}`;
}

const EDGE_PATH_KEYS = ['controlPoint', 'sourceAnchor', 'targetAnchor', 'waypoints', 'bend'];

function describeEdgeEdit(keys: Set<string>, subject: string): string {
  if (onlyKeys(keys, ['routing'])) return `Changed line shape of ${subject}`;
  if (onlyKeys(keys, ['style'])) return `Changed line style of ${subject}`;
  if (onlyKeys(keys, ['color'])) return `Changed line colour of ${subject}`;
  if (onlyKeys(keys, ['direction'])) return `Changed direction of ${subject}`;
  if (onlyKeys(keys, ['label'])) return `Renamed ${subject}`;
  if (onlyKeys(keys, ['type', 'customType'])) return `Changed connection type of ${subject}`;
  if (onlyKeys(keys, ['source', 'target', ...EDGE_PATH_KEYS])) {
    return keys.has('source') || keys.has('target')
      ? `Reconnected ${subject}`
      : `Adjusted path of ${subject}`;
  }
  return `Edited ${subject}`;
}

/** Groups changed items by the set of fields that changed, so "Moved 3 cards" stays one phrase. */
function groupByKeys<T extends { id: string }>(
  pairs: Array<{ before: T; after: T }>,
): Array<{ keys: Set<string>; before: T[]; after: T[] }> {
  const groups = new Map<string, { keys: Set<string>; before: T[]; after: T[] }>();
  for (const pair of pairs) {
    const keys = changedKeys(pair.before, pair.after);
    if (keys.size === 0) continue;
    const signature = [...keys].sort().join(',');
    const group = groups.get(signature) ?? { keys, before: [], after: [] };
    group.before.push(pair.before);
    group.after.push(pair.after);
    groups.set(signature, group);
  }
  return [...groups.values()];
}

function changedPairs<T extends { id: string }>(
  before: T[],
  after: T[],
): Array<{ before: T; after: T }> {
  const beforeById = new Map(before.map((item) => [item.id, item]));
  const pairs: Array<{ before: T; after: T }> = [];
  for (const item of after) {
    const previous = beforeById.get(item.id);
    if (previous && previous !== item) pairs.push({ before: previous, after: item });
  }
  return pairs;
}

/** A short sentence for what changed between two undo states, e.g. "Moved 3 cards". */
export function describeChange(before: TimelineState, after: TimelineState): string {
  const parts: string[] = [];
  const beforeNodeIds = new Set(before.nodes.map((node) => node.id));
  const afterNodeIds = new Set(after.nodes.map((node) => node.id));
  const beforeEdgeIds = new Set(before.edges.map((edge) => edge.id));
  const afterEdgeIds = new Set(after.edges.map((edge) => edge.id));
  const titles = new Map([...before.nodes, ...after.nodes].map((node) => [node.id, node.title]));

  const addedNodes = after.nodes.filter((node) => !beforeNodeIds.has(node.id));
  const removedNodes = before.nodes.filter((node) => !afterNodeIds.has(node.id));
  const addedEdges = after.edges.filter((edge) => !beforeEdgeIds.has(edge.id));
  // Lines removed together with their cards are implied by "Deleted …".
  const removedEdges = before.edges.filter(
    (edge) =>
      !afterEdgeIds.has(edge.id) && afterNodeIds.has(edge.source) && afterNodeIds.has(edge.target),
  );

  if (addedNodes.length > 0) parts.push(`Added ${nodeSubject(addedNodes)}`);
  if (removedNodes.length > 0) parts.push(`Deleted ${nodeSubject(removedNodes)}`);
  if (addedEdges.length > 0) {
    parts.push(
      addedNodes.length === 0 && addedEdges.length === 1
        ? `Connected ${quote(titles.get(addedEdges[0].source) ?? '')} → ${quote(titles.get(addedEdges[0].target) ?? '')}`
        : `Added ${plural(addedEdges.length, 'line')}`,
    );
  }
  if (removedEdges.length > 0) parts.push(`Deleted ${edgeSubject(removedEdges, titles)}`);

  for (const group of groupByKeys(changedPairs(before.nodes, after.nodes))) {
    parts.push(describeNodeEdit(group.keys, group.after, group.before));
  }
  for (const group of groupByKeys(changedPairs(before.edges, after.edges))) {
    parts.push(describeEdgeEdit(group.keys, edgeSubject(group.after, titles)));
  }

  if (before.freehandStrokes !== after.freehandStrokes) {
    const delta = after.freehandStrokes.length - before.freehandStrokes.length;
    if (after.freehandStrokes.length === 0 && before.freehandStrokes.length > 0) {
      parts.push('Cleared drawings');
    } else if (delta > 0) {
      parts.push('Drew on the canvas');
    } else if (delta < 0) {
      parts.push(`Erased ${plural(-delta, 'stroke')}`);
    }
  }

  if (parts.length === 0) return 'Edited the sheet';
  const [first, ...rest] = parts;
  // Keep the sentence short: lower-case follow-up clauses, cap at three.
  const tail = rest.slice(0, 2).map((part) => part.charAt(0).toLowerCase() + part.slice(1));
  const extra = rest.length > 2 ? ` (+${rest.length - 2} more)` : '';
  return [first, ...tail].join(', ') + extra;
}

export interface HistoryListItem {
  /** Index of the state this item lands on (pass to jumpToHistory). */
  target: number;
  label: string;
  /** "undo" items are applied changes; "redo" items were undone and can be re-applied. */
  kind: 'undo' | 'redo';
}

/**
 * Applied and undone changes, newest first. Clicking an applied change undoes it (and everything
 * after it); clicking an undone change re-applies up to and including it.
 */
export function buildHistoryList<T extends TimelineState>(
  past: T[],
  current: T,
  future: T[],
): HistoryListItem[] {
  const position = past.length;
  const states = [...past, current, ...future];
  const items: HistoryListItem[] = [];
  for (let index = 0; index < states.length - 1; index++) {
    const explicit = index < position ? states[index].label : states[index + 1].label;
    const label = explicit ?? describeChange(states[index], states[index + 1]);
    if (index < position) {
      items.push({ target: index, label, kind: 'undo' });
    } else {
      items.push({ target: index + 1, label, kind: 'redo' });
    }
  }
  return items.reverse();
}
