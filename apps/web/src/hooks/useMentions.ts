import type { BoardComment } from '@flowforge/shared';
import { useMemo } from 'react';

import { collectKnownNames, commentsNeedingAttention } from '@/lib/mentions';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

/** Names that can be @mentioned on this sheet. */
export function useKnownNames(): string[] {
  const comments = useGraphStore((state) => state.comments);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const userName = useUiStore((state) => state.userName);
  return useMemo(
    () => collectKnownNames({ comments, nodes, edges, currentUser: userName }),
    [comments, nodes, edges, userName],
  );
}

/** Open comments by others that mention you or sit on something you created. */
export function useAttentionComments(): BoardComment[] {
  const comments = useGraphStore((state) => state.comments);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const userName = useUiStore((state) => state.userName);
  const knownNames = useKnownNames();
  return useMemo(
    () => commentsNeedingAttention(comments, userName, nodes, edges, knownNames),
    [comments, userName, nodes, edges, knownNames],
  );
}
