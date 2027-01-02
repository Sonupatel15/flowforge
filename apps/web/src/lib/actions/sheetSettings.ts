/** Per-sheet settings: custom types, health rules and comments. */
import {
  type BoardComment,
  type CreateCommentInput,
  type CustomEdgeType,
  type CustomNodeType,
  type HealthRule,
  withoutCommentThread,
} from '@flowforge/shared';
import { toast } from 'sonner';

import { useCommentReadStore } from '@/store/commentReadStore';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { api } from '../api';
import { mergeTypes, syncElementsToTypes } from '../customTypes';
import { errorMessage } from './shared';

/* ---------- Sheet custom types & health rules ---------- */

/**
 * Saves the sheet's custom node / connection types and re-applies them to the nodes and
 * edges that use them (colour, icon, base category); elements of deleted types are detached.
 */
export async function saveCustomTypes(
  nodeTypes: CustomNodeType[],
  edgeTypes: CustomEdgeType[],
): Promise<boolean> {
  const state = useGraphStore.getState();
  if (!state.boardId) return false;
  try {
    const board = await api.updateBoard(state.boardId, {
      customNodeTypes: nodeTypes,
      customEdgeTypes: edgeTypes,
    });
    const graph = useGraphStore.getState();
    graph.setCustomTypes({
      nodeTypes: board.customNodeTypes ?? nodeTypes,
      edgeTypes: board.customEdgeTypes ?? edgeTypes,
    });
    const patches = syncElementsToTypes(graph.nodes, graph.edges, nodeTypes, edgeTypes);
    for (const { id, patch } of patches.nodes) graph.updateNode(id, patch, 'custom-types');
    for (const { id, patch } of patches.edges) graph.updateEdge(id, patch, 'custom-types');
    return true;
  } catch (error) {
    toast.error('Could not save custom types', { description: errorMessage(error) });
    return false;
  }
}

/** Adds this sheet's custom types to every other sheet (existing ids there are kept). */
export async function copyCustomTypesToAllSheets(): Promise<void> {
  const { boardId, customNodeTypes, customEdgeTypes } = useGraphStore.getState();
  if (!boardId) return;
  try {
    const boards = (await api.listFullBoards()).filter((board) => board.id !== boardId);
    for (const board of boards) {
      await api.updateBoard(board.id, {
        customNodeTypes: mergeTypes(board.customNodeTypes ?? [], customNodeTypes),
        customEdgeTypes: mergeTypes(board.customEdgeTypes ?? [], customEdgeTypes),
      });
    }
    toast.success(
      `Custom types copied to ${boards.length} other sheet${boards.length === 1 ? '' : 's'}`,
    );
  } catch (error) {
    toast.error('Could not copy custom types', { description: errorMessage(error) });
  }
}

/** Merges another sheet's custom types into this sheet. */
export async function importCustomTypesFromSheet(sourceBoardId: string): Promise<void> {
  try {
    const source = await api.getBoard(sourceBoardId);
    const { customNodeTypes, customEdgeTypes } = useGraphStore.getState();
    const ok = await saveCustomTypes(
      mergeTypes(customNodeTypes, source.customNodeTypes ?? []),
      mergeTypes(customEdgeTypes, source.customEdgeTypes ?? []),
    );
    if (ok) toast.success(`Added custom types from “${source.name}”`);
  } catch (error) {
    toast.error('Could not load custom types', { description: errorMessage(error) });
  }
}

export async function saveHealthRules(rules: HealthRule[]): Promise<boolean> {
  const { boardId } = useGraphStore.getState();
  if (!boardId) return false;
  try {
    const board = await api.updateBoard(boardId, { healthRules: rules });
    useGraphStore.getState().setHealthRules(board.healthRules ?? rules);
    return true;
  } catch (error) {
    toast.error('Could not save health rules', { description: errorMessage(error) });
    return false;
  }
}

/* ---------- Comments (available to editors, viewers & reviewers) ---------- */

export async function addBoardComment(input: CreateCommentInput): Promise<boolean> {
  const { boardId, setComments } = useGraphStore.getState();
  if (!boardId) {
    return false;
  }
  try {
    const created = await api.addComment(boardId, input);
    useCommentReadStore.getState().markOwn(created.id);
    setComments([...useGraphStore.getState().comments, created]);
    toast.success(input.parentId ? 'Reply added' : 'Comment added');
    return true;
  } catch (error) {
    toast.error(input.parentId ? 'Could not add reply' : 'Could not add comment', {
      description: errorMessage(error),
    });
    return false;
  }
}

/** Replies in the thread of `parent`, under the person's display name. */
export async function replyToComment(parent: BoardComment, text: string): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return addBoardComment({
    targetType: parent.targetType,
    targetId: parent.targetId,
    x: parent.x,
    y: parent.y,
    parentId: parent.parentId ?? parent.id,
    author: useUiStore.getState().userName.trim() || 'Reviewer',
    text: trimmed,
  });
}

export async function toggleResolveComment(commentId: string, resolved: boolean): Promise<void> {
  const { boardId, setComments } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  try {
    const updated = await api.updateComment(boardId, commentId, { resolved });
    setComments(useGraphStore.getState().comments.map((c) => (c.id === commentId ? updated : c)));
  } catch (error) {
    toast.error('Could not update comment', { description: errorMessage(error) });
  }
}

export async function deleteBoardComment(commentId: string): Promise<void> {
  const { boardId, setComments } = useGraphStore.getState();
  if (!boardId) {
    return;
  }
  try {
    await api.deleteComment(boardId, commentId);
    setComments(withoutCommentThread(useGraphStore.getState().comments, commentId));
    toast.success('Comment deleted');
  } catch (error) {
    toast.error('Could not delete comment', { description: errorMessage(error) });
  }
}
