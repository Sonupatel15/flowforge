import type { BoardComment } from '@flowforge/shared';
import { CornerDownRight, MessageSquareReply, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { deleteBoardComment, replyToComment } from '@/lib/actions';
import type { CommentThread } from '@/lib/commentThreads';
import { formatRelativeTime } from '@/lib/utils';

import { MentionText } from './MentionText';
import { MentionTextarea } from './MentionTextarea';

interface CommentRepliesProps {
  thread: CommentThread;
  knownNames: readonly string[];
  userName: string;
  canComment: boolean;
  /** Ids of comments that are new since the person last looked. */
  unreadIds?: ReadonlySet<string>;
}

/** The replies under a comment and a "Reply" box (type @ to mention someone). */
export function CommentReplies({
  thread,
  knownNames,
  userName,
  canComment,
  unreadIds,
}: CommentRepliesProps): React.JSX.Element | null {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { root, replies } = thread;
  const rootAuthor = root.author || 'Reviewer';

  async function submit(): Promise<void> {
    if (!text.trim() || submitting) return;
    setSubmitting(true);
    const ok = await replyToComment(root, text);
    setSubmitting(false);
    if (ok) {
      setText('');
      setReplying(false);
    }
  }

  if (replies.length === 0 && !canComment) return null;

  return (
    <div className="space-y-1.5">
      {replies.length > 0 && (
        <ul
          className="space-y-1.5 border-l-2 border-muted pl-2.5"
          aria-label={`Replies to ${rootAuthor}`}
        >
          {replies.map((reply: BoardComment) => (
            <li key={reply.id} className="space-y-0.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1 font-semibold">
                  <CornerDownRight
                    className="size-3 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="truncate">{reply.author || 'Reviewer'}</span>
                  {unreadIds?.has(reply.id) && (
                    <span className="rounded bg-primary px-1 text-[9px] font-bold uppercase text-primary-foreground">
                      New
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <span className="text-[10px] text-muted-foreground">
                    {formatRelativeTime(reply.createdAt)}
                  </span>
                  {canComment && (
                    <button
                      type="button"
                      aria-label={`Delete reply by ${reply.author || 'Reviewer'}`}
                      title="Delete reply"
                      onClick={() => void deleteBoardComment(reply.id)}
                      className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  )}
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words pl-4 text-foreground/90">
                <MentionText text={reply.text} knownNames={knownNames} currentUser={userName} />
              </p>
            </li>
          ))}
        </ul>
      )}
      {canComment && !replying && (
        <button
          type="button"
          onClick={() => setReplying(true)}
          aria-label={`Reply to ${rootAuthor}`}
          className="flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MessageSquareReply className="size-3" aria-hidden="true" />
          Reply{replies.length > 0 ? ` (${replies.length})` : ''}
        </button>
      )}
      {canComment && replying && (
        <form
          className="space-y-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <MentionTextarea
            value={text}
            ariaLabel={`Reply to ${rootAuthor}`}
            maxLength={2000}
            knownNames={knownNames}
            placeholder="Reply… type @ to mention someone (Ctrl+Enter to post)"
            onChange={setText}
            onSubmitShortcut={() => void submit()}
            autoFocus
          />
          <div className="flex justify-end gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() => {
                setReplying(false);
                setText('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              className="h-7 gap-1 text-xs"
              disabled={submitting || !text.trim()}
            >
              <Send className="size-3" aria-hidden="true" /> Reply
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
