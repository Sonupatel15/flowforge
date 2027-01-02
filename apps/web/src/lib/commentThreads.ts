import type { BoardComment } from '@flowforge/shared';

/**
 * Grouping comments into threads (a first comment plus its replies) and working out which ones
 * are new since the person last looked.
 */

export interface CommentThread {
  root: BoardComment;
  /** Oldest first. */
  replies: BoardComment[];
}

/**
 * Threads in the order their first comments appear. A reply whose first comment is gone (e.g.
 * deleted by an older version of the app) is shown as a thread of its own.
 */
export function groupThreads(comments: BoardComment[]): CommentThread[] {
  const ids = new Set(comments.map((comment) => comment.id));
  const threads = new Map<string, CommentThread>();
  for (const comment of comments) {
    if (!comment.parentId || !ids.has(comment.parentId)) {
      threads.set(comment.id, { root: comment, replies: [] });
    }
  }
  for (const comment of comments) {
    if (comment.parentId && ids.has(comment.parentId)) {
      threads.get(comment.parentId)?.replies.push(comment);
    }
  }
  for (const thread of threads.values()) {
    thread.replies.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  return [...threads.values()];
}

/** When the thread last had activity (its newest comment). */
export function threadActivity(thread: CommentThread): string {
  const last = thread.replies[thread.replies.length - 1];
  return last ? last.createdAt : thread.root.createdAt;
}

/**
 * Comments added since `lastSeen` by someone else: not written under your name and not posted
 * from this browser in this session (`ownIds`).
 */
export function unreadComments(
  comments: BoardComment[],
  lastSeen: string | undefined,
  userName: string,
  ownIds: ReadonlySet<string>,
): BoardComment[] {
  if (!lastSeen) return [];
  const me = userName.trim().toLowerCase();
  return comments.filter(
    (comment) =>
      comment.createdAt > lastSeen &&
      !ownIds.has(comment.id) &&
      !(me && comment.author.trim().toLowerCase() === me),
  );
}
