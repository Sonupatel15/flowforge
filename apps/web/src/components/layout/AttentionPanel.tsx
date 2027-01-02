import { MentionText } from '@/components/details/MentionText';
import { useAttentionComments, useKnownNames } from '@/hooks/useMentions';
import { commentTargetLabel, revealComment } from '@/lib/commentNavigation';
import { formatRelativeTime } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

/** "Needs my attention": open comments that mention you or are on cards/connections you made. */
export function AttentionPanel({
  onOpenComment,
}: {
  onOpenComment?: () => void;
}): React.JSX.Element {
  const userName = useUiStore((state) => state.userName);
  const items = useAttentionComments();
  const knownNames = useKnownNames();
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);

  if (!userName.trim()) {
    return (
      <p className="text-xs text-muted-foreground">
        Set your display name (More menu) to see comments that mention you.
      </p>
    );
  }
  if (items.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        You are all caught up. Comments that mention @{userName.trim()} or are on things you created
        show up here.
      </p>
    );
  }
  return (
    <ul className="max-h-80 space-y-1 overflow-y-auto">
      {items.map((comment) => (
        <li key={comment.id}>
          <button
            type="button"
            onClick={() => {
              revealComment(comment);
              onOpenComment?.();
            }}
            className="w-full space-y-0.5 rounded-md p-2 text-left text-xs hover:bg-accent"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold">{comment.author || 'Reviewer'}</span>
              <span className="shrink-0 text-[10px] text-muted-foreground">
                {formatRelativeTime(comment.createdAt)}
              </span>
            </div>
            <div className="truncate text-[10px] text-muted-foreground">
              on {commentTargetLabel(comment, nodes, edges)}
            </div>
            <p className="line-clamp-2 break-words text-foreground/90">
              <MentionText text={comment.text} knownNames={knownNames} currentUser={userName} />
            </p>
          </button>
        </li>
      ))}
    </ul>
  );
}
