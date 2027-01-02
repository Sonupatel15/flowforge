import type { BoardComment, CreateCommentInput } from './types.js';

/**
 * Comment threads, shared by the browser store and the server so both save comments the same way.
 * A reply points at the comment that starts its thread (threads are one level deep) and takes the
 * thread's place: the same card, connection or canvas spot.
 */

/** The comment a reply belongs under: the thread's first comment, or null for a new thread. */
function threadRoot(
  comments: BoardComment[],
  parentId: string | null | undefined,
): BoardComment | null {
  if (!parentId) return null;
  const parent = comments.find((comment) => comment.id === parentId);
  if (!parent) return null;
  if (!parent.parentId) return parent;
  return comments.find((comment) => comment.id === parent.parentId) ?? parent;
}

/**
 * The comment to save for `input`. A reply to a comment that no longer exists becomes a new
 * thread on the target given in `input`, so nothing the person wrote is lost.
 */
export function buildBoardComment(
  existing: BoardComment[],
  input: CreateCommentInput,
  meta: { id: string; author: string; createdAt: string },
): BoardComment {
  const root = threadRoot(existing, input.parentId);
  const place = root ?? input;
  const comment: BoardComment = {
    id: meta.id,
    targetType: place.targetType ?? 'board',
    targetId: place.targetId ?? null,
    author: meta.author,
    text: input.text.trim(),
    resolved: false,
    createdAt: meta.createdAt,
  };
  if (place.x !== undefined && place.y !== undefined) {
    comment.x = place.x;
    comment.y = place.y;
  }
  if (root) {
    comment.parentId = root.id;
  }
  return comment;
}

/** The comments left after deleting one; deleting a thread's first comment deletes its replies. */
export function withoutCommentThread(comments: BoardComment[], commentId: string): BoardComment[] {
  return comments.filter((comment) => comment.id !== commentId && comment.parentId !== commentId);
}
