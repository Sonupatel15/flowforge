import type {
  BoardVersion,
  ConnectionEdge,
  CreateEdgeInput,
  CreateNodeInput,
  RoleNode,
  UpdateEdgeInput,
  UpdateNodeInput,
} from '@flowforge/shared';

import { changedFields, hasMoved } from '../versionDiff';
import { DRAFT_LINK_PREFIX, isDraftLink, MAX_MODEL_ID_LENGTH, modelKeyOf } from './modelElements';

/**
 * Drafts (future-state branches) of a sheet.
 *
 * Creating a sheet re-generates node ids, so a draft remembers where each copy came from in the
 * copy's `modelId`: a node that already is a model element keeps its modelId (both copies are the
 * same element); any other node gets `draft:<original node id>`. The original sheet is never
 * touched by drafting, so even a locked sheet can be drafted.
 *
 * Right after creation the draft saves its starting content as a version ("draft starting
 * point"). Compare and merge then use a three-way diff: only what changed in the draft since that
 * point is applied to the original, so edits made on the original in the meantime survive. When
 * the starting point is missing (e.g. deleted from Version History) the draft is compared with
 * the original as it is now (two-way), and merging makes the original match the draft.
 *
 * Connections carry no link of their own: they are matched by their (linked) end points, and
 * several connections between the same two items are paired in order.
 */

export const DRAFT_BASE_VERSION_NAME = 'Draft starting point';

export interface Snapshot {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
}

/** The modelId a draft copy of `node` gets; null when the id is too long to link. */
export function draftLinkFor(node: Pick<RoleNode, 'id' | 'modelId'>): string | null {
  const key = modelKeyOf(node);
  if (key) return key;
  const link = `${DRAFT_LINK_PREFIX}${node.id}`;
  return link.length <= MAX_MODEL_ID_LENGTH ? link : null;
}

/** Nodes/edges for api.createBoard: copies of the sheet, each node linked to its original. */
export function draftContent(snapshot: Snapshot): {
  nodes: Array<CreateNodeInput & { id: string }>;
  edges: CreateEdgeInput[];
} {
  return {
    nodes: snapshot.nodes.map(({ boardId: _b, updatedAt: _u, ...rest }) => ({
      ...rest,
      modelId: draftLinkFor(rest),
    })),
    edges: snapshot.edges.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
  };
}

export function findDraftBase(versions: BoardVersion[]): BoardVersion | null {
  return versions.find((version) => version.name === DRAFT_BASE_VERSION_NAME) ?? null;
}

/** Draft node id → original node id, by draft link or shared modelId (each original used once). */
export function correlateDraftNodes(original: RoleNode[], draft: RoleNode[]): Map<string, string> {
  const originalIds = new Set(original.map((node) => node.id));
  const byModel = new Map<string, string>();
  for (const node of original) {
    const key = modelKeyOf(node);
    if (key && !byModel.has(key)) byModel.set(key, node.id);
  }
  const used = new Set<string>();
  const result = new Map<string, string>();
  for (const node of draft) {
    if (!node.modelId) continue;
    const originalId = isDraftLink(node.modelId)
      ? node.modelId.slice(DRAFT_LINK_PREFIX.length)
      : byModel.get(node.modelId);
    if (originalId && originalIds.has(originalId) && !used.has(originalId)) {
      used.add(originalId);
      result.set(node.id, originalId);
    }
  }
  return result;
}

const pairKey = (source: string, target: string): string => `${source}->${target}`;

/** Pairs edges of two lists that join the same two (mapped) items, in list order. */
function pairEdges(
  left: ConnectionEdge[],
  right: ConnectionEdge[],
  mapLeft: (id: string) => string,
): Map<string, string> {
  const queues = new Map<string, string[]>();
  for (const edge of right) {
    const key = pairKey(edge.source, edge.target);
    queues.set(key, [...(queues.get(key) ?? []), edge.id]);
  }
  const result = new Map<string, string>();
  for (const edge of left) {
    const queue = queues.get(pairKey(mapLeft(edge.source), mapLeft(edge.target)));
    const match = queue?.shift();
    if (match) result.set(edge.id, match);
  }
  return result;
}

const IGNORED_NODE_FIELDS = new Set([
  'id',
  'boardId',
  'updatedAt',
  'createdBy',
  'modelId',
  'position',
]);
const IGNORED_EDGE_FIELDS = new Set([
  'id',
  'boardId',
  'updatedAt',
  'createdBy',
  'source',
  'target',
]);

export type ChangeKind = 'added' | 'removed' | 'changed';

export interface NodeChange {
  kind: ChangeKind;
  /** Draft-side item (null when removed in the draft). */
  draft: RoleNode | null;
  /** Item before the draft changed it (null when added in the draft). */
  base: RoleNode | null;
  /** Counterpart on the original sheet, if it still exists. */
  originalId: string | null;
  fields: string[];
}

export interface EdgeChange {
  kind: ChangeKind;
  draft: ConnectionEdge | null;
  base: ConnectionEdge | null;
  originalId: string | null;
  fields: string[];
}

export interface DraftChanges {
  nodes: NodeChange[];
  edges: EdgeChange[];
  /** True when the draft's starting point was used (three-way); false = compared with the original. */
  usedBase: boolean;
  /** Draft-side node id → original node id. */
  nodeToOriginal: Map<string, string>;
}

function nodeFields(before: RoleNode, after: RoleNode): string[] {
  const fields = changedFields(before, after, IGNORED_NODE_FIELDS);
  return hasMoved(before, after) ? [...fields, 'position'] : fields;
}

/**
 * What the draft changed: against its starting point when `base` is given, otherwise against the
 * original sheet as it is now. All ids in the result are draft-side ids except `originalId`.
 */
export function draftChanges(
  original: Snapshot,
  draft: Snapshot,
  base: Snapshot | null,
): DraftChanges {
  const draftIds = new Set(draft.nodes.map((node) => node.id));
  const originalNodeIds = new Set(original.nodes.map((node) => node.id));
  const originalEdgeIds = new Set(original.edges.map((edge) => edge.id));
  let baseSnap: Snapshot;
  let nodeToOriginal: Map<string, string>;
  let edgeToOriginal: Map<string, string>;

  if (base) {
    const removedInDraft = base.nodes.filter((node) => !draftIds.has(node.id));
    nodeToOriginal = correlateDraftNodes(original.nodes, [...draft.nodes, ...removedInDraft]);
    const toOriginal = (id: string): string => nodeToOriginal.get(id) ?? id;
    edgeToOriginal = pairEdges(base.edges, original.edges, toOriginal);
    baseSnap = base;
  } else {
    // Two-way: the original, re-keyed to draft ids, plays the starting point.
    nodeToOriginal = correlateDraftNodes(original.nodes, draft.nodes);
    const fromOriginal = new Map([...nodeToOriginal].map(([d, o]) => [o, d]));
    const toDraft = (id: string): string => fromOriginal.get(id) ?? id;
    for (const node of original.nodes) {
      if (!fromOriginal.has(node.id)) nodeToOriginal.set(node.id, node.id);
    }
    const reKeyed: ConnectionEdge[] = original.edges.map((edge) => ({
      ...edge,
      source: toDraft(edge.source),
      target: toDraft(edge.target),
      via: edge.via ? toDraft(edge.via) : edge.via,
    }));
    const edgeToDraft = pairEdges(reKeyed, draft.edges, (id) => id);
    edgeToOriginal = new Map();
    baseSnap = {
      nodes: original.nodes.map((node) => ({ ...node, id: toDraft(node.id) })),
      edges: reKeyed.map((edge) => {
        const id = edgeToDraft.get(edge.id) ?? edge.id;
        edgeToOriginal.set(id, edge.id);
        return { ...edge, id };
      }),
    };
  }

  const originalOfNode = (id: string): string | null => {
    const originalId = nodeToOriginal.get(id);
    return originalId && originalNodeIds.has(originalId) ? originalId : null;
  };
  const originalOfEdge = (id: string): string | null => {
    const originalId = edgeToOriginal.get(id);
    return originalId && originalEdgeIds.has(originalId) ? originalId : null;
  };

  const nodes: NodeChange[] = [];
  const baseNodes = new Map(baseSnap.nodes.map((node) => [node.id, node]));
  for (const node of draft.nodes) {
    const before = baseNodes.get(node.id);
    if (!before) {
      nodes.push({ kind: 'added', draft: node, base: null, originalId: null, fields: [] });
      continue;
    }
    const fields = nodeFields(before, node);
    if (fields.length > 0) {
      const originalId = originalOfNode(node.id);
      nodes.push({ kind: 'changed', draft: node, base: before, originalId, fields });
    }
  }
  for (const node of baseSnap.nodes) {
    if (!draftIds.has(node.id)) {
      const originalId = originalOfNode(node.id);
      nodes.push({ kind: 'removed', draft: null, base: node, originalId, fields: [] });
    }
  }

  const edges: EdgeChange[] = [];
  const baseEdges = new Map(baseSnap.edges.map((edge) => [edge.id, edge]));
  const draftEdgeIds = new Set(draft.edges.map((edge) => edge.id));
  for (const edge of draft.edges) {
    const before = baseEdges.get(edge.id);
    if (!before) {
      edges.push({ kind: 'added', draft: edge, base: null, originalId: null, fields: [] });
      continue;
    }
    const fields = changedFields(before, edge, IGNORED_EDGE_FIELDS);
    if (fields.length > 0) {
      const originalId = originalOfEdge(edge.id);
      edges.push({ kind: 'changed', draft: edge, base: before, originalId, fields });
    }
  }
  for (const edge of baseSnap.edges) {
    if (!draftEdgeIds.has(edge.id)) {
      const originalId = originalOfEdge(edge.id);
      edges.push({ kind: 'removed', draft: null, base: edge, originalId, fields: [] });
    }
  }

  return { nodes, edges, usedBase: base !== null, nodeToOriginal };
}

/* ---------- Merge planning ---------- */

/** An end point of a merged connection: an item on the original, or one the merge creates. */
export type NodeRef = { kind: 'existing'; id: string } | { kind: 'new'; draftId: string };

export interface SkippedItem {
  type: 'node' | 'edge';
  title: string;
  reason: string;
}

export interface MergePlan {
  createNodes: Array<{ draftId: string; input: CreateNodeInput }>;
  updateNodes: Array<{ id: string; patch: UpdateNodeInput }>;
  deleteNodes: string[];
  deleteEdges: string[];
  createEdges: Array<{
    source: NodeRef;
    target: NodeRef;
    via: NodeRef | null;
    input: Omit<CreateEdgeInput, 'source' | 'target' | 'via'>;
  }>;
  updateEdges: Array<{ id: string; patch: UpdateEdgeInput; via?: NodeRef | null }>;
  skipped: SkippedItem[];
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a == null && b == null) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Fields of `draft` (among `fields`) whose value differs on `current`; undefined values are left out. */
function patchFrom<T extends object>(fields: string[], draft: T, current: T): Partial<T> {
  const patch: Partial<T> = {};
  for (const field of fields) {
    const key = field as keyof T;
    const value = draft[key];
    if (value !== undefined && !sameValue(value, current[key])) patch[key] = value;
  }
  return patch;
}

function edgeTitle(edge: ConnectionEdge, titles: Map<string, string>): string {
  const from = titles.get(edge.source) ?? 'Unknown';
  const to = titles.get(edge.target) ?? 'Unknown';
  return edge.label ? `${from} → ${to} (${edge.label})` : `${from} → ${to}`;
}

/** Turns the draft's changes into api calls on the original; locked items are skipped. */
export function planDraftMerge(
  original: Snapshot,
  draft: Snapshot,
  changes: DraftChanges,
): MergePlan {
  const plan: MergePlan = {
    createNodes: [],
    updateNodes: [],
    deleteNodes: [],
    deleteEdges: [],
    createEdges: [],
    updateEdges: [],
    skipped: [],
  };
  const originalNodes = new Map(original.nodes.map((node) => [node.id, node]));
  const originalEdges = new Map(original.edges.map((edge) => [edge.id, edge]));
  const titles = new Map<string, string>([
    ...draft.nodes.map((node): [string, string] => [node.id, node.title]),
    ...original.nodes.map((node): [string, string] => [node.id, node.title]),
  ]);
  const created = new Set<string>();
  const deletedNodes = new Set<string>();

  for (const change of changes.nodes) {
    if (change.kind === 'added' && change.draft) {
      const { id, boardId: _b, updatedAt: _u, ...rest } = change.draft;
      plan.createNodes.push({
        draftId: id,
        input: { ...rest, modelId: modelKeyOf(rest) },
      });
      created.add(id);
      continue;
    }
    const current = change.originalId ? originalNodes.get(change.originalId) : undefined;
    const title = (change.draft ?? change.base)?.title ?? 'Untitled';
    if (!current) {
      // Gone from the original already: nothing to delete, nothing to update.
      if (change.kind === 'changed') {
        plan.skipped.push({ type: 'node', title, reason: 'no longer on the original' });
      }
      continue;
    }
    if (current.locked) {
      plan.skipped.push({ type: 'node', title, reason: 'locked on the original' });
      continue;
    }
    if (change.kind === 'removed') {
      const lockedEdge = original.edges.some(
        (edge) => edge.locked && (edge.source === current.id || edge.target === current.id),
      );
      if (lockedEdge) {
        plan.skipped.push({ type: 'node', title, reason: 'has a locked connection' });
        continue;
      }
      plan.deleteNodes.push(current.id);
      deletedNodes.add(current.id);
      continue;
    }
    if (change.draft) {
      const patch = patchFrom(change.fields, change.draft, current) as UpdateNodeInput;
      if (Object.keys(patch).length > 0) plan.updateNodes.push({ id: current.id, patch });
    }
  }

  const refOf = (draftNodeId: string): NodeRef | null => {
    if (created.has(draftNodeId)) return { kind: 'new', draftId: draftNodeId };
    const originalId = changes.nodeToOriginal.get(draftNodeId);
    if (originalId && originalNodes.has(originalId) && !deletedNodes.has(originalId)) {
      return { kind: 'existing', id: originalId };
    }
    return null;
  };
  const viaRefOf = (via: string | null | undefined): NodeRef | null => (via ? refOf(via) : null);
  const isLockedRef = (ref: NodeRef): boolean =>
    ref.kind === 'existing' && Boolean(originalNodes.get(ref.id)?.locked);

  for (const change of changes.edges) {
    if (change.kind === 'added' && change.draft) {
      const { id: _id, boardId: _b, updatedAt: _u, source, target, via, ...input } = change.draft;
      const title = edgeTitle(change.draft, titles);
      const sourceRef = refOf(source);
      const targetRef = refOf(target);
      if (!sourceRef || !targetRef) {
        plan.skipped.push({ type: 'edge', title, reason: 'an end is not on the original' });
        continue;
      }
      if (isLockedRef(sourceRef) || isLockedRef(targetRef)) {
        plan.skipped.push({ type: 'edge', title, reason: 'an end is locked on the original' });
        continue;
      }
      plan.createEdges.push({ source: sourceRef, target: targetRef, via: viaRefOf(via), input });
      continue;
    }
    const current = change.originalId ? originalEdges.get(change.originalId) : undefined;
    const edge = change.draft ?? change.base;
    const title = edge ? edgeTitle(edge, titles) : 'Connection';
    if (!current) {
      if (change.kind === 'changed') {
        plan.skipped.push({ type: 'edge', title, reason: 'no longer on the original' });
      }
      continue;
    }
    if (current.locked) {
      plan.skipped.push({ type: 'edge', title, reason: 'locked on the original' });
      continue;
    }
    if (change.kind === 'removed') {
      plan.deleteEdges.push(current.id);
      continue;
    }
    if (change.draft) {
      const fields = change.fields.filter((field) => field !== 'via');
      const patch = patchFrom(fields, change.draft, current) as UpdateEdgeInput;
      const entry: MergePlan['updateEdges'][number] = { id: current.id, patch };
      if (change.fields.includes('via')) entry.via = viaRefOf(change.draft.via);
      if (Object.keys(patch).length > 0 || entry.via !== undefined) plan.updateEdges.push(entry);
    }
  }
  return plan;
}

export interface MergeCounts {
  added: number;
  changed: number;
  removed: number;
  skipped: number;
}

export function mergePlanCounts(plan: MergePlan): MergeCounts {
  return {
    added: plan.createNodes.length + plan.createEdges.length,
    changed: plan.updateNodes.length + plan.updateEdges.length,
    removed: plan.deleteNodes.length + plan.deleteEdges.length,
    skipped: plan.skipped.length,
  };
}

/** Resolves a planned end point once the merge's new nodes exist. */
export function resolveNodeRef(ref: NodeRef, createdIds: Map<string, string>): string | null {
  return ref.kind === 'existing' ? ref.id : (createdIds.get(ref.draftId) ?? null);
}
