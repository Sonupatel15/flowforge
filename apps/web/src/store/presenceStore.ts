import type { PresencePeer } from '@flowforge/shared';
import { create } from 'zustand';

import { type PresencePeerEntry, prunePeers } from '@/lib/presence';

export interface FollowTarget {
  clientId: string;
  /** `leader`: they started follow mode for everyone; `manual`: you clicked their avatar. */
  reason: 'leader' | 'manual';
}

interface PresenceState {
  peers: Record<string, PresencePeerEntry>;
  /** True while you ask everyone to follow your view. */
  leading: boolean;
  following: FollowTarget | null;
  /** Leaders you stopped following; their follow mode will not pull you back in. */
  dismissedLeaders: string[];
  reach: 'server' | 'tabs' | 'none';

  receivePeer: (peer: PresencePeer, nowMs: number) => void;
  removePeer: (clientId: string) => void;
  prune: (nowMs: number) => void;
  setLeading: (leading: boolean) => void;
  follow: (clientId: string, reason: FollowTarget['reason']) => void;
  stopFollowing: () => void;
  setReach: (reach: PresenceState['reach']) => void;
  reset: () => void;
}

export const usePresenceStore = create<PresenceState>()((set) => ({
  peers: {},
  leading: false,
  following: null,
  dismissedLeaders: [],
  reach: 'none',

  receivePeer: (peer, nowMs) =>
    set((state) => ({ peers: { ...state.peers, [peer.clientId]: { ...peer, lastSeen: nowMs } } })),

  removePeer: (clientId) =>
    set((state) => {
      if (!state.peers[clientId]) {
        return {};
      }
      const peers = { ...state.peers };
      delete peers[clientId];
      return { peers };
    }),

  prune: (nowMs) =>
    set((state) => {
      const peers = prunePeers(state.peers, nowMs);
      return peers === state.peers ? {} : { peers };
    }),

  setLeading: (leading) =>
    set((state) => ({ leading, following: leading ? null : state.following })),

  follow: (clientId, reason) =>
    set((state) => ({
      following: { clientId, reason },
      leading: false,
      dismissedLeaders: state.dismissedLeaders.filter((id) => id !== clientId),
    })),

  stopFollowing: () =>
    set((state) => {
      if (!state.following) {
        return {};
      }
      const leader = state.peers[state.following.clientId];
      const dismissedLeaders =
        leader?.leading && !state.dismissedLeaders.includes(leader.clientId)
          ? [...state.dismissedLeaders, leader.clientId]
          : state.dismissedLeaders;
      return { following: null, dismissedLeaders };
    }),

  setReach: (reach) => set({ reach }),

  reset: () => set({ peers: {}, leading: false, following: null, dismissedLeaders: [] }),
}));
