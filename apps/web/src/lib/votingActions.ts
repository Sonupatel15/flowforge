import type { VotingSession } from '@flowforge/shared';
import { toast } from 'sonner';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { api } from './api';
import { createId } from './utils';
import {
  canReceiveVotes,
  createVotingSession,
  votesCastBy,
  votesOnNodeBy,
  votingStatus,
  withoutVotes,
} from './voting';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

/** Saves the session on the board so everyone on it sees the same vote. */
async function saveVotingSession(session: VotingSession | null): Promise<boolean> {
  const { boardId, setVotingSession } = useGraphStore.getState();
  if (!boardId) {
    return false;
  }
  try {
    const board = await api.updateBoard(boardId, { votingSession: session });
    setVotingSession(board.votingSession ?? null);
    return true;
  } catch (error) {
    toast.error('Could not update the vote', { description: errorMessage(error) });
    return false;
  }
}

function voterName(): string {
  return useUiStore.getState().userName.trim();
}

/** Starts a fresh dot-vote; votes from any earlier round are cleared first. */
export async function startVotingSession(options: {
  votesPerPerson: number;
  durationMinutes: number | null;
}): Promise<boolean> {
  const graph = useGraphStore.getState();
  const previousEmoji = graph.votingSession?.emoji;
  const session = createVotingSession({
    id: createId(),
    votesPerPerson: options.votesPerPerson,
    durationMinutes: options.durationMinutes,
    startedBy: voterName(),
    nowMs: Date.now(),
  });
  const cleared = withoutVotes(
    withoutVotes(graph.nodes, session.emoji),
    previousEmoji ?? session.emoji,
  );
  if (cleared.some((node, index) => node !== graph.nodes[index])) {
    useGraphStore.setState({ nodes: cleared });
  }
  const ok = await saveVotingSession(session);
  if (ok) {
    toast.success(`Vote started — ${session.votesPerPerson} votes each`, {
      description: 'Click the vote button on cards. Counts stay hidden until the vote ends.',
    });
  }
  return ok;
}

export async function endVotingSession(): Promise<boolean> {
  const session = useGraphStore.getState().votingSession;
  if (!session || session.endedAt) {
    return false;
  }
  return saveVotingSession({ ...session, endedAt: new Date().toISOString() });
}

/** Removes the session (results highlight and vote counts on cards are cleared too). */
export async function clearVotingSession(): Promise<boolean> {
  const graph = useGraphStore.getState();
  const session = graph.votingSession;
  if (!session) {
    return false;
  }
  const cleared = withoutVotes(graph.nodes, session.emoji);
  if (cleared.some((node, index) => node !== graph.nodes[index])) {
    useGraphStore.setState({ nodes: cleared });
  }
  return saveVotingSession(null);
}

export function remainingVotesForMe(): number | null {
  const { votingSession, nodes } = useGraphStore.getState();
  const name = voterName();
  if (!votingSession || !name) {
    return null;
  }
  return Math.max(0, votingSession.votesPerPerson - votesCastBy(nodes, votingSession.emoji, name));
}

function activeSessionOrWarn(): VotingSession | null {
  const session = useGraphStore.getState().votingSession;
  if (votingStatus(session, Date.now()) !== 'active' || !session) {
    toast.info('Voting has ended.');
    return null;
  }
  return session;
}

/** Adds one of your votes to a card (enforced per display name). */
export function castVote(nodeId: string): void {
  const session = activeSessionOrWarn();
  if (!session) {
    return;
  }
  const name = voterName();
  if (!name) {
    toast.info('Set your name first (top-right) so your votes can be counted.');
    return;
  }
  const graph = useGraphStore.getState();
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node || !canReceiveVotes(node)) {
    return;
  }
  if (votesCastBy(graph.nodes, session.emoji, name) >= session.votesPerPerson) {
    toast.info(`You have used all ${session.votesPerPerson} votes`, {
      description: 'Take a vote back from a card to move it.',
    });
    return;
  }
  graph.toggleReaction(nodeId, session.emoji, name);
}

/** Takes one of your votes back off a card. */
export function retractVote(nodeId: string): void {
  const session = activeSessionOrWarn();
  if (!session) {
    return;
  }
  const name = voterName();
  const graph = useGraphStore.getState();
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  if (!node || votesOnNodeBy(node, session.emoji, name) === 0) {
    return;
  }
  graph.removeReaction(nodeId, session.emoji, name);
}
