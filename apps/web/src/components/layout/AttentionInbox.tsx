import type { BoardComment } from '@flowforge/shared';
import { AtSign } from 'lucide-react';
import { useState } from 'react';

import { MentionText } from '@/components/details/MentionText';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { useAttentionComments, useKnownNames } from '@/hooks/useMentions';
import { formatRelativeTime } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

function targetLabel(comment: BoardComment): string {
  const { nodes, edges } = useGraphStore.getState();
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
  return 'Sheet';
}

function openComment(comment: BoardComment): void {
  const graph = useGraphStore.getState();
  const ui = useUiStore.getState();
  if (comment.targetType === 'node' && comment.targetId) {
    graph.selectNode(comment.targetId);
    getViewCommands().focusNodes([comment.targetId]);
  } else if (comment.targetType === 'edge' && comment.targetId) {
    const edge = graph.edges.find((candidate) => candidate.id === comment.targetId);
    graph.selectEdge(comment.targetId);
    if (edge) {
      getViewCommands().focusNodes([edge.source, edge.target]);
    }
  } else {
    graph.clearSelection();
  }
  ui.setShowComments(true);
  ui.setDetailsOpen(true);
}

/** "Needs my attention": open comments that mention you or are on cards/connections you made. */
export function AttentionInbox(): React.JSX.Element | null {
  const userName = useUiStore((state) => state.userName);
  const items = useAttentionComments();
  const knownNames = useKnownNames();
  const [open, setOpen] = useState(false);

  if (!userName.trim()) {
    return null;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip
        content="Needs my attention"
        description="Open comments that @mention you or are on something you created."
      >
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="relative size-8 shrink-0"
            aria-label={`Needs my attention: ${items.length} comment${items.length === 1 ? '' : 's'}`}
          >
            <AtSign className="size-4" />
            {items.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
                {items.length > 99 ? '99+' : items.length}
              </span>
            )}
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="w-80 p-2">
        <h3 className="px-1 pb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Needs my attention
        </h3>
        {items.length === 0 ? (
          <p className="px-1 pb-1 text-xs text-muted-foreground">
            You are all caught up. Comments that mention @{userName.trim()} or are on things you
            created show up here.
          </p>
        ) : (
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {items.map((comment) => (
              <li key={comment.id}>
                <button
                  type="button"
                  onClick={() => {
                    openComment(comment);
                    setOpen(false);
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
                    on {targetLabel(comment)}
                  </div>
                  <p className="line-clamp-2 break-words text-foreground/90">
                    <MentionText
                      text={comment.text}
                      knownNames={knownNames}
                      currentUser={userName}
                    />
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
