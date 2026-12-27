import type { VotingSession } from '@flowforge/shared';
import { useEffect, useState } from 'react';

import { votingEndMs, type VotingStatus,votingStatus } from '@/lib/voting';
import { useGraphStore } from '@/store/graphStore';

export interface VotingState {
  session: VotingSession | null;
  status: VotingStatus;
}

/** The board's vote and whether it is running; re-renders when the timer runs out. */
export function useVotingState(): VotingState {
  const session = useGraphStore((state) => state.votingSession);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const status = votingStatus(session, nowMs);
  const endMs = session ? votingEndMs(session) : null;

  useEffect(() => {
    if (status !== 'active' || endMs === null) {
      return;
    }
    const timer = window.setTimeout(
      () => setNowMs(Date.now()),
      Math.max(0, endMs - Date.now()) + 50,
    );
    return () => window.clearTimeout(timer);
  }, [status, endMs]);

  // A new or changed session is evaluated against the current time.
  useEffect(() => {
    setNowMs(Date.now());
  }, [session]);

  return { session, status };
}

/** The vote emoji whose counts must stay hidden right now, if any. */
export function useHiddenVoteEmoji(): string | null {
  const { session, status } = useVotingState();
  return status === 'active' && session ? session.emoji : null;
}

/** Ticks every second while `enabled`, for countdowns. */
export function useNow(enabled: boolean, intervalMs = 1000): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) {
      return;
    }
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, intervalMs]);
  return nowMs;
}
