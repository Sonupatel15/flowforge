import { CheckCircle2, Circle, MessageSquare, MessageSquareOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { CommentReplies } from '@/components/details/CommentReplies';
import { MentionText } from '@/components/details/MentionText';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { useKnownNames } from '@/hooks/useMentions';
import { useSheetAccess } from '@/hooks/useSheetAccess';
import { toggleResolveComment } from '@/lib/actions';
import { commentTargetLabel, revealComment } from '@/lib/commentNavigation';
import {
  type CommentThread,
  groupThreads,
  threadActivity,
  unreadComments,
} from '@/lib/commentThreads';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useCommentReadStore } from '@/store/commentReadStore';
import { useGraphStore } from '@/store/graphStore';
import { type CommentsMode, useUiStore } from '@/store/uiStore';

type CommentFilter = 'open' | 'resolved' | 'all';

const FILTERS: Array<{ value: CommentFilter; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'all', label: 'All' },
];

function mostRecentFirst(a: CommentThread, b: CommentThread): number {
  return threadActivity(b).localeCompare(threadActivity(a));
}

const NO_IDS: ReadonlySet<string> = new Set();

const MODES: Array<{ value: CommentsMode; label: string; description: string }> = [
  {
    value: 'canvas',
    label: 'On canvas',
    description: 'Pins and card badges on the canvas, and in the lists',
  },
  {
    value: 'panel',
    label: 'List only',
    description: 'Only here and in the details panel; nothing on the canvas',
  },
  { value: 'hidden', label: 'Hidden', description: 'Hidden everywhere except this list' },
];

const SEGMENT_CLASS =
  'flex-1 rounded px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Every comment thread on the sheet in one list (cards, connections, canvas pins and the sheet
 * itself), with replies, a choice of where comments show (canvas, lists only, hidden), and a count of comments that
 * are new since you last opened it. Clicking a comment jumps to it.
 */
export function CommentsPanel(): React.JSX.Element {
  const commentsMode = useUiStore((state) => state.commentsMode);
  const setCommentsMode = useUiStore((state) => state.setCommentsMode);
  const commentsShown = commentsMode !== 'hidden';
  const userName = useUiStore((state) => state.userName);
  const comments = useGraphStore((state) => state.comments);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const knownNames = useKnownNames();
  const { canComment } = useSheetAccess();
  const boardId = useGraphStore((state) => state.boardId);
  const lastSeen = useCommentReadStore((state) => (boardId ? state.seen[boardId] : undefined));
  const ownIds = useCommentReadStore((state) => state.ownIds);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<CommentFilter>('open');
  /** What was new when the panel opened; stays marked while it is open. */
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(NO_IDS);

  useEffect(() => {
    if (boardId) useCommentReadStore.getState().ensureBoard(boardId);
  }, [boardId]);

  const threads = useMemo(() => groupThreads(comments), [comments]);
  const unread = useMemo(
    () => unreadComments(comments, lastSeen, userName, ownIds),
    [comments, lastSeen, userName, ownIds],
  );
  const openCount = threads.filter((thread) => !thread.root.resolved).length;
  const listed = useMemo(() => {
    const matching = threads.filter((thread) => {
      if (filter === 'open') return !thread.root.resolved;
      if (filter === 'resolved') return thread.root.resolved;
      return true;
    });
    return [...matching].sort(mostRecentFirst);
  }, [threads, filter]);

  function handleOpenChange(next: boolean): void {
    if (next) {
      setNewIds(new Set(unread.map((comment) => comment.id)));
      if (boardId) useCommentReadStore.getState().markSeen(boardId);
    }
    setOpen(next);
  }

  const unreadCount = open ? 0 : unread.length;
  let buttonLabel = `Comments: ${openCount} open`;
  if (unreadCount > 0) buttonLabel += `, ${unreadCount} new`;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Tooltip
        content="Comments"
        description={`See every comment on this sheet, reply, and choose whether they show on the canvas, only in the lists, or not at all (${openCount} open${unreadCount > 0 ? `, ${unreadCount} new` : ''}).`}
        side="right"
      >
        <PopoverTrigger asChild>
          <Button
            variant={commentsShown ? 'secondary' : 'ghost'}
            size="icon"
            aria-label={buttonLabel}
            className={cn('relative size-10 shrink-0 sm:size-11', commentsShown && 'text-primary')}
          >
            {commentsShown ? (
              <MessageSquare className="size-5" />
            ) : (
              <MessageSquareOff className="size-5" />
            )}
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground ring-2 ring-background"
              >
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
            {unreadCount === 0 && openCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground"
              >
                {openCount > 9 ? '9+' : openCount}
              </span>
            )}
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent side="right" align="start" className="w-80 max-w-[calc(100vw-5rem)] p-0">
        <div className="space-y-2 border-b p-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              Comments
              {newIds.size > 0 && (
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  ({newIds.size} new)
                </span>
              )}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span id="comments-mode-label" className="shrink-0 text-xs text-muted-foreground">
              Show
            </span>
            <div
              className="flex flex-1 rounded-md bg-muted p-0.5"
              role="group"
              aria-labelledby="comments-mode-label"
            >
              {MODES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={commentsMode === option.value}
                  title={option.description}
                  onClick={() => setCommentsMode(option.value)}
                  className={cn(
                    SEGMENT_CLASS,
                    commentsMode === option.value && 'bg-background text-foreground shadow-sm',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex rounded-md bg-muted p-0.5" role="group" aria-label="Which comments">
            {FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={filter === option.value}
                onClick={() => setFilter(option.value)}
                className={cn(
                  SEGMENT_CLASS,
                  filter === option.value && 'bg-background text-foreground shadow-sm',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        {listed.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">
            {comments.length === 0
              ? 'No comments yet. Select a card or connection and write one in the details panel, or right-click the canvas to pin one.'
              : 'Nothing here with this filter.'}
          </p>
        ) : (
          <ul
            className="max-h-[60dvh] space-y-0.5 overflow-y-auto p-1.5"
            aria-label="Comments on this sheet"
          >
            {listed.map((thread) => {
              const comment = thread.root;
              const newInThread = [comment, ...thread.replies].filter((item) =>
                newIds.has(item.id),
              ).length;
              return (
                <li key={comment.id} className="space-y-1 rounded-md pb-1.5 hover:bg-accent/60">
                  <div className="flex items-start gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        revealComment(comment);
                        setOpen(false);
                      }}
                      className="min-w-0 flex-1 space-y-0.5 rounded-md p-2 pb-0 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1">
                          <span
                            className={cn(
                              'truncate font-semibold',
                              comment.resolved && 'text-muted-foreground',
                            )}
                          >
                            {comment.author || 'Reviewer'}
                          </span>
                          {newInThread > 0 && (
                            <span className="shrink-0 rounded bg-primary px-1 text-[9px] font-bold uppercase text-primary-foreground">
                              {newInThread} new
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          {formatRelativeTime(comment.createdAt)}
                        </span>
                      </div>
                      <div className="truncate text-[10px] text-muted-foreground">
                        on {commentTargetLabel(comment, nodes, edges)}
                      </div>
                      <p
                        className={cn(
                          'line-clamp-3 break-words text-foreground/90',
                          comment.resolved && 'text-muted-foreground line-through',
                        )}
                      >
                        <MentionText
                          text={comment.text}
                          knownNames={knownNames}
                          currentUser={userName}
                        />
                      </p>
                    </button>
                    {canComment && (
                      <Tooltip content={comment.resolved ? 'Reopen' : 'Resolve'}>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="mt-1.5 shrink-0"
                          aria-label={comment.resolved ? 'Reopen comment' : 'Resolve comment'}
                          onClick={() => void toggleResolveComment(comment.id, !comment.resolved)}
                        >
                          {comment.resolved ? (
                            <CheckCircle2 className="size-4 text-emerald-600" />
                          ) : (
                            <Circle className="size-4 text-muted-foreground" />
                          )}
                        </Button>
                      </Tooltip>
                    )}
                  </div>
                  <div className="pl-2 pr-9">
                    <CommentReplies
                      thread={thread}
                      knownNames={knownNames}
                      userName={userName}
                      canComment={canComment}
                      unreadIds={newIds}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
