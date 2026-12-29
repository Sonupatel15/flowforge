import type { Board, ConnectionEdge, RoleNode } from '@flowforge/shared';

import { containerMembers } from '../containers';
import { defaultSizeOf, type SizeOf } from '../swimlanes';
import { modelKeyOf } from './modelElements';

/**
 * Implied ("roll-up") connections on the open sheet, drawn as hints rather than real edges:
 * - frame roll-up: an edge between items of two different frames implies frame → frame;
 * - model roll-up: an edge between two model elements on another sheet implies the same link
 *   between their nodes on this sheet when this sheet does not draw it.
 */

export interface ImpliedConnection {
  source: string;
  target: string;
  /** Underlying edges that imply it. */
  count: number;
  /** Human-readable origin of each underlying edge. */
  reasons: string[];
}

type OtherBoard = Pick<Board, 'id' | 'name' | 'nodes' | 'edges'> & { draftOf?: string | null };

const pairKey = (source: string, target: string): string => `${source}->${target}`;

function hasDirectEdge(edges: ConnectionEdge[], source: string, target: string): boolean {
  return edges.some(
    (edge) =>
      (edge.source === source && edge.target === target) ||
      (edge.direction === 'two-way' && edge.source === target && edge.target === source),
  );
}

class ImpliedCollector {
  private readonly byPair = new Map<string, ImpliedConnection>();

  add(source: string, target: string, reason: string): void {
    const key = pairKey(source, target);
    const existing = this.byPair.get(key);
    if (existing) {
      existing.count += 1;
      if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
      return;
    }
    this.byPair.set(key, { source, target, count: 1, reasons: [reason] });
  }

  list(): ImpliedConnection[] {
    return [...this.byPair.values()];
  }
}

/** Frames holding each node (directly or nested), plus the node itself when it is a frame. */
function frameChains(nodes: RoleNode[], sizeOf: SizeOf): Map<string, Set<string>> {
  const chains = new Map<string, Set<string>>(nodes.map((node) => [node.id, new Set<string>()]));
  for (const frame of nodes) {
    if (frame.shape !== 'frame') continue;
    chains.get(frame.id)?.add(frame.id);
    for (const member of containerMembers(frame, nodes, sizeOf)) {
      chains.get(member.id)?.add(frame.id);
    }
  }
  return chains;
}

/** The outermost (largest) frame of a set: the roll-up shows the most zoomed-out link. */
function outermost(frameIds: string[], byId: Map<string, RoleNode>, sizeOf: SizeOf): string | null {
  let best: string | null = null;
  let bestArea = -1;
  for (const id of frameIds) {
    const frame = byId.get(id);
    if (!frame) continue;
    const size = sizeOf(frame);
    const area = size.width * size.height;
    if (area > bestArea) {
      best = id;
      bestArea = area;
    }
  }
  return best;
}

export function frameRollupConnections(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  sizeOf: SizeOf = defaultSizeOf,
): ImpliedConnection[] {
  if (!nodes.some((node) => node.shape === 'frame')) return [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const chains = frameChains(nodes, sizeOf);
  const collector = new ImpliedCollector();
  for (const edge of edges) {
    const sourceChain = chains.get(edge.source);
    const targetChain = chains.get(edge.target);
    if (!sourceChain || !targetChain) continue;
    // Frames that hold one end but not the other: the edge leaves one frame and enters another.
    const sourceFrame = outermost(
      [...sourceChain].filter((id) => !targetChain.has(id)),
      byId,
      sizeOf,
    );
    const targetFrame = outermost(
      [...targetChain].filter((id) => !sourceChain.has(id)),
      byId,
      sizeOf,
    );
    if (!sourceFrame || !targetFrame || sourceFrame === targetFrame) continue;
    if (hasDirectEdge(edges, sourceFrame, targetFrame)) continue;
    const from = byId.get(edge.source)?.title || 'Untitled';
    const to = byId.get(edge.target)?.title || 'Untitled';
    collector.add(sourceFrame, targetFrame, `${from} → ${to}`);
  }
  return collector.list();
}

export function modelRollupConnections(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  otherBoards: OtherBoard[],
): ImpliedConnection[] {
  // First node per model element on this sheet stands for the element.
  const localByModel = new Map<string, string>();
  for (const node of nodes) {
    const key = modelKeyOf(node);
    if (key && !localByModel.has(key)) localByModel.set(key, node.id);
  }
  if (localByModel.size < 2) return [];
  const currentBoardId = nodes[0]?.boardId;
  const collector = new ImpliedCollector();
  for (const board of otherBoards) {
    if (board.id === currentBoardId || board.draftOf) continue;
    const modelOf = new Map(board.nodes.map((node) => [node.id, modelKeyOf(node)]));
    for (const edge of board.edges) {
      const sourceModel = modelOf.get(edge.source);
      const targetModel = modelOf.get(edge.target);
      if (!sourceModel || !targetModel || sourceModel === targetModel) continue;
      const source = localByModel.get(sourceModel);
      const target = localByModel.get(targetModel);
      if (!source || !target || source === target) continue;
      if (hasDirectEdge(edges, source, target)) continue;
      const label = edge.label ? `: ${edge.label}` : '';
      collector.add(source, target, `on “${board.name}”${label}`);
    }
  }
  return collector.list();
}

/** Both roll-ups, merged per source → target pair. */
export function impliedConnections(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  otherBoards: OtherBoard[],
  sizeOf: SizeOf = defaultSizeOf,
): ImpliedConnection[] {
  const merged = new Map<string, ImpliedConnection>();
  const all = [
    ...frameRollupConnections(nodes, edges, sizeOf),
    ...modelRollupConnections(nodes, edges, otherBoards),
  ];
  for (const item of all) {
    const key = pairKey(item.source, item.target);
    const existing = merged.get(key);
    if (existing) {
      existing.count += item.count;
      existing.reasons.push(...item.reasons.filter((reason) => !existing.reasons.includes(reason)));
    } else {
      merged.set(key, { ...item, reasons: [...item.reasons] });
    }
  }
  return [...merged.values()];
}
