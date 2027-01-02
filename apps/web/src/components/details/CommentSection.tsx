import { AtSign, CheckCircle2, Circle, MessageSquare, Send, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAttentionComments, useKnownNames } from '@/hooks/useMentions';
import { useSheetAccess } from '@/hooks/useSheetAccess';
import { addBoardComment, deleteBoardComment, toggleResolveComment } from '@/lib/actions';
import { groupThreads } from '@/lib/commentThreads';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { CommentReplies } from './CommentReplies';
import { MentionText } from './MentionText';
import { MentionTextarea } from './MentionTextarea';

interface CommentSectionProps {
  targetType: 'board' | 'node' | 'edge';
  targetId: string | null;
  title?: string;
}

/**
 * Reviewer & viewer comment thread. Intentionally enabled even in read-only mode
 * so reviewers can leave feedback, and hidden when comments are set to "Hidden" (but not for "List only").
 */
export function CommentSection({
  targetType,
  targetId,
  title = 'Reviewer comments',
}: CommentSectionProps): React.JSX.Element | null {
  // Shown unless comments are hidden; "list only" hides them on the canvas but not here.
  const commentsHidden = useUiStore((state) => state.commentsMode === 'hidden');
  const userName = useUiStore((state) => state.userName);
  const setUserName = useUiStore((state) => state.setUserName);
  const allComments = useGraphStore((state) => state.comments);
  // A "view" share link shows comments but does not allow adding or changing them.
  const { canComment } = useSheetAccess();

  const [authorDraft, setAuthorDraft] = useState(userName);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [onlyForMe, setOnlyForMe] = useState(false);
  const knownNames = useKnownNames();
  const attentionIds = new Set(useAttentionComments().map((comment) => comment.id));

  if (commentsHidden) {
    return null;
  }

  const threadComments = allComments.filter(
    (comment) => comment.targetType === targetType && comment.targetId === targetId,
  );
  const threads = groupThreads(threadComments);
  const openCount = threads.filter((thread) => !thread.root.resolved).length;
  const attentionCount = threadComments.filter((c) => attentionIds.has(c.id)).length;
  const showOnlyForMe = onlyForMe && attentionCount > 0;
  // "Needs my attention" keeps whole threads in which something is for me.
  const shownThreads = showOnlyForMe
    ? threads.filter((thread) =>
        [thread.root, ...thread.replies].some((comment) => attentionIds.has(comment.id)),
      )
    : threads;

  async function handleSubmit(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || submitting) {
      return;
    }
    const author = authorDraft.trim() || userName || 'Reviewer';
    if (authorDraft.trim() && authorDraft.trim() !== userName) {
      setUserName(authorDraft.trim());
    }
    setSubmitting(true);
    const ok = await addBoardComment({
      targetType,
      targetId,
      author,
      text: trimmed,
    });
    setSubmitting(false);
    if (ok) {
      setText('');
    }
  }

  return (
    <section className="space-y-3 border-t pt-4" aria-label={title}>
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <MessageSquare className="size-3.5 text-primary" /> {title}
          {openCount > 0 && (
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary">
              {openCount}
            </span>
          )}
        </h3>
        {attentionCount > 0 && (
          <button
            type="button"
            aria-pressed={showOnlyForMe}
            title="Show only open comments that mention you or are on something you created"
            onClick={() => setOnlyForMe((value) => !value)}
            className={cn(
              'flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
              showOnlyForMe
                ? 'border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-400/20 dark:text-amber-100'
                : 'text-muted-foreground hover:bg-accent',
            )}
          >
            <AtSign className="size-3" /> Needs my attention ({attentionCount})
          </button>
        )}
      </div>

      {shownThreads.length === 0 ? (
        <p className="text-xs italic text-muted-foreground">
          No comments yet. Viewers and reviewers can leave feedback below.
        </p>
      ) : (
        <ul className="space-y-2">
          {shownThreads.map(({ root: comment, replies }) => (
            <li
              key={comment.id}
              className={cn(
                'space-y-1 rounded-lg border bg-card p-2.5 text-xs',
                comment.resolved && 'opacity-60',
                attentionIds.has(comment.id) && 'border-amber-400/70',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-semibold text-foreground">
                  {comment.author || 'Reviewer'}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="text-[10px] text-muted-foreground">
                    {formatRelativeTime(comment.createdAt)}
                  </span>
                  {canComment && (
                    <>
                      <button
                        type="button"
                        title={comment.resolved ? 'Reopen comment' : 'Mark resolved'}
                        aria-label={comment.resolved ? 'Reopen comment' : 'Mark resolved'}
                        onClick={() => void toggleResolveComment(comment.id, !comment.resolved)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        {comment.resolved ? (
                          <CheckCircle2 className="size-3.5 text-emerald-600" />
                        ) : (
                          <Circle className="size-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        title={
                          replies.length > 0 ? 'Delete comment and its replies' : 'Delete comment'
                        }
                        aria-label={
                          replies.length > 0 ? 'Delete comment and its replies' : 'Delete comment'
                        }
                        onClick={() => void deleteBoardComment(comment.id)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
              <p
                className={cn(
                  'whitespace-pre-wrap break-words text-foreground/90',
                  comment.resolved && 'line-through',
                )}
              >
                <MentionText text={comment.text} knownNames={knownNames} currentUser={userName} />
              </p>
              <CommentReplies
                thread={{ root: comment, replies }}
                knownNames={knownNames}
                userName={userName}
                canComment={canComment}
              />
            </li>
          ))}
        </ul>
      )}

      {!canComment && (
        <p className="text-xs text-muted-foreground">This share link allows viewing only.</p>
      )}
      {canComment && (
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-2">
          {!userName && (
            <Input
              value={authorDraft}
              aria-label="Your name"
              maxLength={80}
              placeholder="Your name (optional, defaults to Reviewer)"
              onChange={(event) => setAuthorDraft(event.target.value)}
              className="h-8 text-xs"
            />
          )}
          <MentionTextarea
            value={text}
            ariaLabel="Comment"
            maxLength={2000}
            knownNames={knownNames}
            placeholder="Add a comment… type @ to mention someone (Ctrl+Enter to post)"
            onChange={setText}
            onSubmitShortcut={() => void handleSubmit()}
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={submitting || !text.trim()}
            className="w-full gap-1.5 text-xs"
          >
            <Send className="size-3.5" /> Post comment
          </Button>
        </form>
      )}
    </section>
  );
}
