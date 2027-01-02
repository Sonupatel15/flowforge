import type { BoardComment, ConnectionEdge, RoleNode } from '@flowforge/shared';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { getViewCommands } from './viewCommands';

/** What a comment is attached to, in words: a card title, "A → B", "Canvas" or "Sheet". */
export function commentTargetLabel(
  comment: BoardComment,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): string {
  if (comment.targetType === 'node') {
    return nodes.find((node) => node.id === comment.targetId)?.title ?? 'Deleted card';
  }
  if (comment.targetType === 'edge') {
    const edge = edges.find((candidate) => candidate.id === comment.targetId);
    if (!edge) {
      return 'Deleted connection';
    }
    const from = nodes.find((node) => node.id === edge.source)?.title ?? '?';
    const to = nodes.find((node) => node.id === edge.target)?.title ?? '?';
    return `${from} → ${to}`;
  }
  if (comment.targetType === 'canvas') {
    return 'Pinned on the canvas';
  }
  return 'Sheet';
}

/**
 * Shows a comment where it lives: selects its card or connection and opens the details panel
 * (where the thread is), pans to a canvas pin, or opens the sheet overview for sheet comments.
 * Comments are switched on first if they were hidden (on the canvas for a canvas pin, otherwise
 * at least in the lists).
 */
export function revealComment(comment: BoardComment): void {
  const graph = useGraphStore.getState();
  const ui = useUiStore.getState();
  if (comment.targetType === 'canvas') {
    ui.setCommentsMode('canvas');
  } else if (ui.commentsMode === 'hidden') {
    ui.setCommentsMode('panel');
  }
  if (comment.targetType === 'node' && comment.targetId) {
    graph.selectNode(comment.targetId);
    getViewCommands().focusNodes([comment.targetId]);
    ui.setDetailsOpen(true);
    return;
  }
  if (comment.targetType === 'edge' && comment.targetId) {
    const edge = graph.edges.find((candidate) => candidate.id === comment.targetId);
    graph.selectEdge(comment.targetId);
    if (edge) {
      getViewCommands().focusNodes([edge.source, edge.target]);
    }
    ui.setDetailsOpen(true);
    return;
  }
  if (comment.targetType === 'canvas' && comment.x !== undefined && comment.y !== undefined) {
    graph.clearSelection();
    getViewCommands().centerOn?.({ x: comment.x, y: comment.y });
    return;
  }
  graph.clearSelection();
  ui.setDetailsOpen(true);
}
