import type { RoleNode, VotingSession } from '@flowforge/shared';

/** Dedicated emoji so votes never mix with ordinary 👍 reactions. */
export const VOTE_EMOJI = '🗳️';

export type VotingStatus = 'none' | 'active' | 'ended';

export interface VoteResult {
  nodeId: string;
  title: string;
  votes: number;
  /** 1-based; ties share a rank (1, 1, 3). */
  rank: number;
}

/** Containers are backgrounds, not ideas, so they cannot receive votes. */
export function canReceiveVotes(node: Pick<RoleNode, 'shape'>): boolean {
  return node.shape !== 'frame' && node.shape !== 'lane';
}

/** When the vote stopped (or will stop): early end wins over the timer. */
export function votingEndMs(session: VotingSession): number | null {
  const end = session.endedAt ?? session.endsAt;
  if (!end) {
    return null;
  }
  const ms = Date.parse(end);
  return Number.isNaN(ms) ? null : ms;
}

export function votingStatus(
  session: VotingSession | null | undefined,
  nowMs: number,
): VotingStatus {
  if (!session) {
    return 'none';
  }
  if (session.endedAt) {
    return 'ended';
  }
  const end = votingEndMs(session);
  if (end !== null && nowMs >= end) {
    return 'ended';
  }
  return 'active';
}

/** Whole seconds left on the timer, or null when the vote has no timer. */
export function remainingVotingSeconds(session: VotingSession, nowMs: number): number | null {
  const end = votingEndMs(session);
  if (end === null) {
    return null;
  }
  return Math.max(0, Math.ceil((end - nowMs) / 1000));
}

export function votesOnNodeBy(node: RoleNode, emoji: string, name: string): number {
  const who = name.trim();
  if (!who) {
    return 0;
  }
  return (node.reactors?.[emoji] ?? []).filter((reactor) => reactor === who).length;
}

export function votesCastBy(nodes: readonly RoleNode[], emoji: string, name: string): number {
  return nodes.reduce((total, node) => total + votesOnNodeBy(node, emoji, name), 0);
}

/** Every voted item, most votes first. */
export function tallyVotes(nodes: readonly RoleNode[], emoji: string): VoteResult[] {
  const voted = nodes
    .map((node) => ({ nodeId: node.id, title: node.title, votes: node.reactions?.[emoji] ?? 0 }))
    .filter((entry) => entry.votes > 0)
    .sort((a, b) => b.votes - a.votes || a.title.localeCompare(b.title));
  return voted.map((entry, index) => {
    const firstWithSameVotes = voted.findIndex((other) => other.votes === entry.votes);
    return { ...entry, rank: index === firstWithSameVotes ? index + 1 : firstWithSameVotes + 1 };
  });
}

/** The winners: everything ranked in the top `places` (ties can make this longer). */
export function topVoteResults(results: readonly VoteResult[], places = 3): VoteResult[] {
  return results.filter((result) => result.rank <= places);
}

export function createVotingSession(input: {
  id: string;
  votesPerPerson: number;
  durationMinutes: number | null;
  startedBy: string;
  nowMs: number;
}): VotingSession {
  const endsAt =
    input.durationMinutes && input.durationMinutes > 0
      ? new Date(input.nowMs + input.durationMinutes * 60_000).toISOString()
      : null;
  return {
    id: input.id,
    emoji: VOTE_EMOJI,
    votesPerPerson: Math.max(1, Math.min(50, Math.round(input.votesPerPerson))),
    startedBy: input.startedBy,
    startedAt: new Date(input.nowMs).toISOString(),
    endsAt,
    endedAt: null,
  };
}

/** Removes every `emoji` vote, keeping untouched nodes as the same objects. */
export function withoutVotes(nodes: readonly RoleNode[], emoji: string): RoleNode[] {
  return nodes.map((node) => {
    if (node.reactions?.[emoji] === undefined && node.reactors?.[emoji] === undefined) {
      return node;
    }
    const reactions = { ...node.reactions };
    delete reactions[emoji];
    const reactors = { ...(node.reactors ?? {}) };
    delete reactors[emoji];
    return { ...node, reactions, reactors };
  });
}
