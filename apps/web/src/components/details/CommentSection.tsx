import { CheckCircle2, Circle, MessageSquare, Send, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { addBoardComment, deleteBoardComment, toggleResolveComment } from '@/lib/actions';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

interface CommentSectionProps {
  targetType: 'board' | 'node' | 'edge';
  targetId: string | null;
  title?: string;
}

/**
 * Reviewer & viewer comment thread. Intentionally enabled even in read-only mode
 * so reviewers can leave feedback, and completely hidden when "Hide all comments" is active.
 */
export function CommentSection({
  targetType,
  targetId,
  title = 'Reviewer comments',
}: CommentSectionProps): React.JSX.Element | null {
  const showComments = useUiStore((state) => state.showComments);
  const userName = useUiStore((state) => state.userName);
  const setUserName = useUiStore((state) => state.setUserName);
  const allComments = useGraphStore((state) => state.comments);

  const [authorDraft, setAuthorDraft] = useState(userName);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!showComments) {
    return null;
  }

  const comments = allComments.filter(
    (comment) => comment.targetType === targetType && comment.targetId === targetId,
  );
  const openCount = comments.filter((c) => !c.resolved).length;

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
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
      </div>

      {comments.length === 0 ? (
        <p className="text-xs italic text-muted-foreground">
          No comments yet. Viewers and reviewers can leave feedback below.
        </p>
      ) : (
        <ul className="space-y-2">
          {comments.map((comment) => (
            <li
              key={comment.id}
              className={cn(
                'space-y-1 rounded-lg border bg-card p-2.5 text-xs',
                comment.resolved && 'opacity-60',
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
                    title="Delete comment"
                    aria-label="Delete comment"
                    onClick={() => void deleteBoardComment(comment.id)}
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
              <p
                className={cn(
                  'whitespace-pre-wrap break-words text-foreground/90',
                  comment.resolved && 'line-through',
                )}
              >
                {comment.text}
              </p>
            </li>
          ))}
        </ul>
      )}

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
        <Textarea
          value={text}
          aria-label="Comment"
          rows={2}
          maxLength={2000}
          placeholder="Add a review comment or question… (Ctrl+Enter to post)"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className="text-xs"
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
    </section>
  );
}
