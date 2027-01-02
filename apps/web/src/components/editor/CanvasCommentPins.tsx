import type { BoardComment } from '@flowforge/shared';
import { useViewport, ViewportPortal, type XYPosition } from '@xyflow/react';
import { CheckCircle2, Circle, MessageSquare, Send, Trash2, X } from 'lucide-react';
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useSheetAccess } from '@/hooks/useSheetAccess';
import {
  addBoardComment,
  deleteBoardComment,
  replyToComment,
  toggleResolveComment,
} from '@/lib/actions';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

/** Comments pinned to the same canvas spot form one thread (replies reuse the spot). */
interface PinThread {
  key: string;
  x: number;
  y: number;
  comments: BoardComment[];
}

function canvasThreads(comments: BoardComment[]): PinThread[] {
  const threads = new Map<string, PinThread>();
  for (const comment of comments) {
    if (comment.targetType !== 'canvas' || comment.x === undefined || comment.y === undefined) {
      continue;
    }
    const key = `${comment.x}:${comment.y}`;
    const thread = threads.get(key);
    if (thread) {
      thread.comments.push(comment);
    } else {
      threads.set(key, { key, x: comment.x, y: comment.y, comments: [comment] });
    }
  }
  return [...threads.values()];
}

/** Posts a canvas comment at `position`; resolves true when it was saved. */
async function postCanvasComment(position: XYPosition, text: string): Promise<boolean> {
  const author = useUiStore.getState().userName.trim() || 'Reviewer';
  return addBoardComment({
    targetType: 'canvas',
    targetId: null,
    x: Math.round(position.x),
    y: Math.round(position.y),
    author,
    text,
  });
}

/** Deleting a thread's first comment also deletes its replies; say so on the button. */
function deleteLabel(comment: BoardComment, comments: BoardComment[]): string {
  return comments.some((other) => other.parentId === comment.id)
    ? 'Delete comment and its replies'
    : 'Delete comment';
}

interface CommentFormProps {
  placeholder: string;
  onSubmit: (text: string) => Promise<boolean>;
  onCancel: () => void;
  autoFocus?: boolean;
}

function CommentForm({
  placeholder,
  onSubmit,
  onCancel,
  autoFocus,
}: CommentFormProps): React.JSX.Element {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || submitting) {
      return;
    }
    setSubmitting(true);
    const ok = await onSubmit(trimmed);
    setSubmitting(false);
    if (ok) {
      setText('');
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex items-end gap-1">
      <textarea
        value={text}
        rows={2}
        maxLength={2000}
        aria-label="Comment"
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
        className="min-h-[2.5rem] flex-1 resize-none rounded-md border bg-background px-2 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <button
        type="submit"
        aria-label="Post comment"
        disabled={!text.trim() || submitting}
        className="rounded-md bg-primary p-1.5 text-primary-foreground disabled:opacity-50"
      >
        <Send className="size-3.5" />
      </button>
    </form>
  );
}

interface PinProps {
  thread: PinThread;
  zoom: number;
  open: boolean;
  canComment: boolean;
  onToggle: () => void;
  onClose: () => void;
}

function CommentPin({
  thread,
  zoom,
  open,
  canComment,
  onToggle,
  onClose,
}: PinProps): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const openCount = thread.comments.filter((comment) => !comment.resolved).length;
  const first = thread.comments[0];

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent): void {
      if (!rootRef.current?.contains(event.target as Node)) {
        onClose();
      }
    }
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [open, onClose]);

  return (
    <div
      ref={rootRef}
      className="absolute left-0 top-0"
      // Constant on-screen size whatever the zoom.
      style={{
        transform: `translate(${thread.x}px, ${thread.y}px) scale(${1 / zoom})`,
        transformOrigin: '0 0',
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <button
        type="button"
        aria-label={`Canvas comment by ${first.author || 'Reviewer'}${openCount === 0 ? ' (resolved)' : ''}`}
        aria-expanded={open}
        onClick={onToggle}
        className={cn(
          'nodrag nopan pointer-events-auto absolute -left-3 -top-3 inline-flex size-6 items-center justify-center rounded-full rounded-bl-none border-2 border-background bg-primary text-[10px] font-bold text-primary-foreground shadow-md',
          openCount === 0 && 'bg-muted-foreground opacity-60',
        )}
      >
        {thread.comments.length > 1 ? thread.comments.length : <MessageSquare className="size-3" />}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Canvas comment thread"
          className="nodrag nopan nowheel pointer-events-auto absolute left-5 top-0 w-64 space-y-2 rounded-lg border bg-popover p-2.5 text-xs text-popover-foreground shadow-xl"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-muted-foreground">Comment</span>
            <button
              type="button"
              aria-label="Close comment"
              onClick={onClose}
              className="rounded p-0.5 text-muted-foreground hover:bg-accent"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <ul className="max-h-60 space-y-2 overflow-y-auto">
            {thread.comments.map((comment) => (
              <li key={comment.id} className={cn('space-y-0.5', comment.resolved && 'opacity-60')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-semibold">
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
                          title={deleteLabel(comment, thread.comments)}
                          aria-label={deleteLabel(comment, thread.comments)}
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
                    'whitespace-pre-wrap break-words',
                    comment.resolved && 'line-through',
                  )}
                >
                  {comment.text}
                </p>
              </li>
            ))}
          </ul>
          {canComment && (
            <CommentForm
              placeholder="Reply… (Enter to post)"
              onSubmit={(text) => replyToComment(first, text)}
              onCancel={onClose}
            />
          )}
        </div>
      )}
    </div>
  );
}

interface DraftPinProps {
  position: XYPosition;
  zoom: number;
  onDone: () => void;
}

function DraftCommentPin({ position, zoom, onDone }: DraftPinProps): React.JSX.Element {
  return (
    <div
      className="absolute left-0 top-0"
      style={{
        transform: `translate(${position.x}px, ${position.y}px) scale(${1 / zoom})`,
        transformOrigin: '0 0',
      }}
    >
      <span className="absolute -left-3 -top-3 inline-flex size-6 items-center justify-center rounded-full rounded-bl-none border-2 border-background bg-primary text-primary-foreground shadow-md">
        <MessageSquare className="size-3" aria-hidden />
      </span>
      <div className="nodrag nopan nowheel pointer-events-auto absolute left-5 top-0 w-64 rounded-lg border bg-popover p-2 shadow-xl">
        <CommentForm
          autoFocus
          placeholder="Comment on this spot… (Enter to post, Esc to cancel)"
          onSubmit={async (text) => {
            const ok = await postCanvasComment(position, text);
            if (ok) onDone();
            return ok;
          }}
          onCancel={onDone}
        />
      </div>
    </div>
  );
}

interface CanvasCommentPinsProps {
  /** Canvas position of a comment being written (from "Comment here"), or null. */
  draft: XYPosition | null;
  onDraftDone: () => void;
}

/**
 * Comments pinned to a spot on the canvas. Hidden with "Hide all comments" and never exported;
 * viewers and reviewers can add, resolve and delete them unless the share link is view-only.
 */
export function CanvasCommentPins({
  draft,
  onDraftDone,
}: CanvasCommentPinsProps): React.JSX.Element | null {
  const showComments = useUiStore((state) => state.showComments);
  const comments = useGraphStore((state) => state.comments);
  const { zoom } = useViewport();
  const { canComment } = useSheetAccess();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const threads = useMemo(() => canvasThreads(comments), [comments]);
  const closeThread = useCallback(() => setOpenKey(null), []);

  if (!showComments || (threads.length === 0 && !draft)) {
    return null;
  }
  return (
    <ViewportPortal>
      <div
        className="pointer-events-none absolute left-0 top-0"
        style={{ zIndex: 1600 }}
        data-export-ignore="true"
      >
        {threads.map((thread) => (
          <CommentPin
            key={thread.key}
            thread={thread}
            zoom={zoom}
            open={openKey === thread.key}
            canComment={canComment}
            onToggle={() => setOpenKey((current) => (current === thread.key ? null : thread.key))}
            onClose={closeThread}
          />
        ))}
        {draft && canComment && (
          <DraftCommentPin position={draft} zoom={zoom} onDone={onDraftDone} />
        )}
      </div>
    </ViewportPortal>
  );
}
