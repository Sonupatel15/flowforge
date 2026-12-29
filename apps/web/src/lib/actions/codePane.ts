/** Live code pane: applies edits of the sheet's code (lib/codeSync/flowCode.ts) to the canvas. */
import type { ConnectionEdge, Position, RoleNode } from '@flowforge/shared';
import { DEFAULT_NODE_ICON, NODE_SHAPE_META } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { type CodeChanges, NEW_NODE_REF_PREFIX } from '../codeSync/flowCode';
import { defaultSizeOf } from '../swimlanes';
import { createId, defaultZIndexForShape, nowIso } from '../utils';

const NEW_NODE_GAP = 80;

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function hasCodeChanges(changes: CodeChanges): boolean {
  return (
    changes.addNodes.length +
      changes.updateNodes.length +
      changes.removeNodeIds.length +
      changes.addEdges.length +
      changes.updateEdges.length +
      changes.removeEdgeIds.length >
    0
  );
}

/** "+2 nodes, 1 renamed, −1 connection"; "No changes" when there is nothing to apply. */
export function summarizeCodeChanges(changes: CodeChanges): string {
  const renamed = changes.updateNodes.filter((update) => update.title !== undefined).length;
  const reshaped = changes.updateNodes.filter((update) => update.shape !== undefined).length;
  const parts: string[] = [];
  if (changes.addNodes.length > 0) parts.push(`+${plural(changes.addNodes.length, 'node')}`);
  if (renamed > 0) parts.push(`${renamed} renamed`);
  if (reshaped > 0) parts.push(`${reshaped} reshaped`);
  if (changes.removeNodeIds.length > 0) {
    parts.push(`−${plural(changes.removeNodeIds.length, 'node')}`);
  }
  if (changes.addEdges.length > 0) {
    parts.push(`+${plural(changes.addEdges.length, 'connection')}`);
  }
  if (changes.updateEdges.length > 0) {
    parts.push(`${plural(changes.updateEdges.length, 'connection')} changed`);
  }
  if (changes.removeEdgeIds.length > 0) {
    parts.push(`−${plural(changes.removeEdgeIds.length, 'connection')}`);
  }
  return parts.length > 0 ? parts.join(', ') : 'No changes';
}

export interface CodePlanContext {
  boardId: string;
  createdBy: string;
  /** Overridable for tests. */
  newId?: () => string;
  now?: string;
}

export interface CodeApplicationPlan {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
  /** Alias in the code → id of the node created for it. */
  createdIds: Record<string, string>;
  removedNodeIds: string[];
  /** Locked nodes / connections the change would have edited or removed; they are kept as is. */
  skippedLocked: number;
  changed: boolean;
}

/** Top-left corners for `count` new nodes in a grid to the right of the existing content. */
function gridPositions(existing: RoleNode[], count: number, cell: Position): Position[] {
  const right = Math.max(...existing.map((node) => node.position.x + defaultSizeOf(node).width));
  const top = Math.min(...existing.map((node) => node.position.y));
  const originX = existing.length > 0 ? right + NEW_NODE_GAP * 2 : 0;
  const originY = existing.length > 0 ? top : 0;
  const columns = Math.max(1, Math.ceil(Math.sqrt(count)));
  return Array.from({ length: count }, (_, index) => ({
    x: Math.round(originX + (index % columns) * cell.x),
    y: Math.round(originY + Math.floor(index / columns) * cell.y),
  }));
}

function newNode(
  change: CodeChanges['addNodes'][number],
  position: Position,
  context: CodePlanContext,
  id: string,
  now: string,
): RoleNode {
  return {
    id,
    boardId: context.boardId,
    title: change.title,
    oneLiner: '',
    description: '',
    inputs: [],
    outputs: [],
    metrics: [],
    outcome: '',
    category: 'custom',
    color: null,
    icon: DEFAULT_NODE_ICON,
    position,
    tags: [],
    shape: change.shape,
    width: null,
    height: null,
    fillStyle: 'solid',
    strokeStyle: 'solid',
    strokeWidth: 1,
    opacity: 100,
    fontFamily: 'sans',
    fontSize: 'md',
    textAlign: 'left',
    zIndex: defaultZIndexForShape(change.shape),
    locked: false,
    groupId: null,
    imageUrl: null,
    codeLang: null,
    tableColumns: [],
    reactions: {},
    reactors: {},
    sysMeta: null,
    customType: null,
    linkedBoardId: null,
    createdBy: context.createdBy,
    updatedAt: now,
  };
}

function newEdge(
  change: CodeChanges['addEdges'][number],
  source: string,
  target: string,
  context: CodePlanContext,
  id: string,
  now: string,
): ConnectionEdge {
  return {
    id,
    boardId: context.boardId,
    source,
    target,
    label: change.label,
    whatFlows: '',
    description: '',
    outcome: '',
    type: 'custom',
    direction: change.direction,
    style: change.style,
    color: null,
    controlPoint: null,
    sourceAnchor: null,
    targetAnchor: null,
    routing: null,
    waypoints: null,
    customType: null,
    createdBy: context.createdBy,
    updatedAt: now,
  };
}

/**
 * The full next graph for `changes` (pure). Locked nodes and connections are never changed or
 * removed; connections of a locked node the code removed stay with it.
 */
export function planCodeApplication(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  changes: CodeChanges,
  context: CodePlanContext,
): CodeApplicationPlan {
  const makeId = context.newId ?? createId;
  const now = context.now ?? nowIso();
  const lockedNodeIds = new Set(nodes.filter((node) => node.locked).map((node) => node.id));
  let skippedLocked = 0;

  const removedNodeIds = new Set<string>();
  const keptLockedIds = new Set<string>();
  for (const id of changes.removeNodeIds) {
    if (lockedNodeIds.has(id)) {
      keptLockedIds.add(id);
      skippedLocked += 1;
    } else if (nodes.some((node) => node.id === id)) {
      removedNodeIds.add(id);
    }
  }
  const nodeUpdates = new Map<string, CodeChanges['updateNodes'][number]>();
  for (const update of changes.updateNodes) {
    if (lockedNodeIds.has(update.id)) skippedLocked += 1;
    else nodeUpdates.set(update.id, update);
  }

  const keptNodes = nodes
    .filter((node) => !removedNodeIds.has(node.id))
    .map((node) => {
      const update = nodeUpdates.get(node.id);
      if (!update) return node;
      return {
        ...node,
        title: update.title ?? node.title,
        shape: update.shape ?? node.shape,
        updatedAt: now,
      };
    });

  const sizes = changes.addNodes.map((change) => NODE_SHAPE_META[change.shape]);
  const cell = {
    x: Math.max(0, ...sizes.map((size) => size.defaultWidth)) + NEW_NODE_GAP,
    y: Math.max(0, ...sizes.map((size) => size.defaultHeight)) + NEW_NODE_GAP,
  };
  const positions = gridPositions(keptNodes, changes.addNodes.length, cell);
  const createdIds: Record<string, string> = {};
  const addedNodes = changes.addNodes.map((change, index) => {
    const id = makeId();
    createdIds[change.alias] = id;
    return newNode(change, positions[index] as Position, context, id, now);
  });
  const nextNodes = [...keptNodes, ...addedNodes];

  const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  const removedEdgeIds = new Set<string>();
  for (const id of changes.removeEdgeIds) {
    const edge = edgeById.get(id);
    if (!edge) continue;
    const touchesKeptLocked = keptLockedIds.has(edge.source) || keptLockedIds.has(edge.target);
    if (edge.locked) skippedLocked += 1;
    else if (!touchesKeptLocked) removedEdgeIds.add(id);
  }
  const edgeUpdates = new Map<string, CodeChanges['updateEdges'][number]>();
  for (const update of changes.updateEdges) {
    if (edgeById.get(update.id)?.locked) skippedLocked += 1;
    else edgeUpdates.set(update.id, update);
  }
  let removedEdgeCount = 0;
  const keptEdges = edges
    .filter((edge) => {
      // Like deleting on the canvas: a removed node takes all its connections along.
      const keep =
        !removedEdgeIds.has(edge.id) &&
        !removedNodeIds.has(edge.source) &&
        !removedNodeIds.has(edge.target);
      if (!keep) removedEdgeCount += 1;
      return keep;
    })
    .map((edge) => {
      const update = edgeUpdates.get(edge.id);
      if (!update) return edge;
      return {
        ...edge,
        label: update.label ?? edge.label,
        style: update.style ?? edge.style,
        direction: update.direction ?? edge.direction,
        updatedAt: now,
      };
    });

  const nodeIds = new Set(nextNodes.map((node) => node.id));
  const resolve = (ref: string): string | undefined => {
    if (ref.startsWith(NEW_NODE_REF_PREFIX)) {
      return createdIds[ref.slice(NEW_NODE_REF_PREFIX.length)];
    }
    return nodeIds.has(ref) ? ref : undefined;
  };
  const addedEdges: ConnectionEdge[] = [];
  for (const change of changes.addEdges) {
    const source = resolve(change.source);
    const target = resolve(change.target);
    if (!source || !target || source === target) continue;
    addedEdges.push(newEdge(change, source, target, context, makeId(), now));
  }

  const changed =
    removedNodeIds.size + nodeUpdates.size + addedNodes.length > 0 ||
    removedEdgeCount + edgeUpdates.size + addedEdges.length > 0;
  return {
    nodes: nextNodes,
    edges: [...keptEdges, ...addedEdges],
    createdIds,
    removedNodeIds: [...removedNodeIds],
    skippedLocked,
    changed,
  };
}

export interface CodeApplyResult {
  createdIds: Record<string, string>;
  removedNodeIds: string[];
  changed: boolean;
}

/**
 * Applies the changes to the open sheet as ONE undo step. The store's add / delete functions
 * each record their own history entry, so the whole next graph is computed here and handed to
 * restoreSnapshot, which records a single entry for it.
 */
export function applyCodeChanges(changes: CodeChanges): CodeApplyResult | null {
  const state = useGraphStore.getState();
  if (!state.boardId) return null;
  if (state.boardLocked) {
    toast.error('This sheet is locked', { description: 'Unlock it to edit it from code.' });
    return null;
  }
  const plan = planCodeApplication(state.nodes, state.edges, changes, {
    boardId: state.boardId,
    createdBy: useUiStore.getState().userName,
  });
  if (plan.skippedLocked > 0) {
    toast.info(`${plural(plan.skippedLocked, 'locked item')} left unchanged`);
  }
  if (plan.changed) {
    state.restoreSnapshot(plan.nodes, plan.edges, 'Edited from code');
  }
  return {
    createdIds: plan.createdIds,
    removedNodeIds: plan.removedNodeIds,
    changed: plan.changed,
  };
}
