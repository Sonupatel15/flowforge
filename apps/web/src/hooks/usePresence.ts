import { useEffect } from 'react';
import { toast } from 'sonner';

import { displayPeerName } from '@/lib/presence';
import { startPresence, updateLocalPresence } from '@/lib/presenceSession';
import { useGraphStore } from '@/store/graphStore';
import { usePresenceStore } from '@/store/presenceStore';
import { useUiStore } from '@/store/uiStore';

/** Only real stories can be mirrored; generated cycle previews live in the presenter's tab. */
function mirrorPresentation(
  presenting: { storyId: string; stepIndex: number } | null,
  startedByFollow: { current: boolean },
): void {
  const ui = useUiStore.getState();
  if (!presenting) {
    if (startedByFollow.current && ui.presentation) {
      ui.stopPresentation();
    }
    startedByFollow.current = false;
    return;
  }
  const storyExists = useGraphStore
    .getState()
    .stories.some((story) => story.id === presenting.storyId && story.steps.length > 0);
  if (!storyExists) {
    return;
  }
  if (ui.presentation?.storyId !== presenting.storyId) {
    useGraphStore.getState().clearSelection();
    ui.startPresentation(presenting.storyId);
    startedByFollow.current = true;
  }
  if (useUiStore.getState().presentation?.stepIndex !== presenting.stepIndex) {
    useUiStore.getState().setPresentationStep(presenting.stepIndex);
  }
}

/**
 * Shares this tab's presence on the open board (name, presenting, follow mode) and applies
 * follow mode: joining a leader, mirroring their presentation, and stopping when they leave.
 * Cursor and viewport are published by the 2D canvas.
 */
export function usePresence(boardId: string | null): void {
  useEffect(() => {
    if (!boardId) {
      return;
    }
    return startPresence(boardId);
  }, [boardId]);

  useEffect(() => {
    function publishUiState(): void {
      const { userName, presentation } = useUiStore.getState();
      updateLocalPresence({
        name: userName.trim(),
        presenting: presentation
          ? { storyId: presentation.storyId, stepIndex: presentation.stepIndex }
          : null,
      });
    }
    publishUiState();
    return useUiStore.subscribe((state, previous) => {
      if (state.userName !== previous.userName || state.presentation !== previous.presentation) {
        publishUiState();
      }
    });
  }, []);

  useEffect(() => {
    const startedByFollow = { current: false };
    let lastPresenting: string | null = null;

    const unsubscribe = usePresenceStore.subscribe((state, previous) => {
      if (state.leading !== previous.leading) {
        updateLocalPresence({ leading: state.leading });
      }

      if (!state.following && !state.leading) {
        const leader = Object.values(state.peers).find(
          (peer) => peer.leading && !state.dismissedLeaders.includes(peer.clientId),
        );
        if (leader) {
          state.follow(leader.clientId, 'leader');
          toast.info(`${displayPeerName(leader.name)} started follow mode`, {
            description: 'Your view now follows theirs. Pan or zoom to stop following.',
          });
          return;
        }
      }

      // A leader who stops leading can pull you in again next time.
      const endedLeaders = state.dismissedLeaders.filter((id) => !state.peers[id]?.leading);
      if (endedLeaders.length > 0) {
        usePresenceStore.setState({
          dismissedLeaders: state.dismissedLeaders.filter((id) => !endedLeaders.includes(id)),
        });
      }

      const following = state.following;
      if (!following) {
        if (previous.following) {
          mirrorPresentation(null, startedByFollow);
          lastPresenting = null;
        }
        return;
      }
      const target = state.peers[following.clientId];
      const name = displayPeerName(target?.name ?? previous.peers[following.clientId]?.name ?? '');
      if (!target) {
        state.stopFollowing();
        toast.info(`${name} left — stopped following`);
        return;
      }
      if (following.reason === 'leader' && !target.leading) {
        state.stopFollowing();
        toast.info(`${name} ended follow mode`);
        return;
      }
      const presentingKey = target.presenting
        ? `${target.presenting.storyId}:${target.presenting.stepIndex}`
        : null;
      if (presentingKey !== lastPresenting) {
        lastPresenting = presentingKey;
        mirrorPresentation(target.presenting, startedByFollow);
      }
    });
    return unsubscribe;
  }, []);
}
