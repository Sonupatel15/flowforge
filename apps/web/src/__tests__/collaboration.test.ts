import type { BoardComment, VotingSession } from '@flowforge/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  activeMentionQuery,
  applyMention,
  collectKnownNames,
  commentsNeedingAttention,
  extractMentions,
  splitMentions,
  suggestMentionNames,
} from '@/lib/mentions';
import {
  colorForName,
  createThrottle,
  initialsOf,
  type PresencePeerEntry,
  prunePeers,
  viewCenter,
} from '@/lib/presence';
import {
  createVotingSession,
  remainingVotingSeconds,
  tallyVotes,
  topVoteResults,
  VOTE_EMOJI,
  votesCastBy,
  votingStatus,
  withoutVotes,
} from '@/lib/voting';

import { edge, node } from './testFixtures';

function comment(id: string, overrides: Partial<BoardComment> = {}): BoardComment {
  return {
    id,
    targetType: 'board',
    targetId: null,
    author: 'Bob',
    text: 'Hello',
    resolved: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('mentions', () => {
  const names = ['Ada', 'Ada Lovelace', 'Grace'];

  it('matches the longest known name, including names with spaces', () => {
    expect(splitMentions('Hi @Ada Lovelace, see this', names)).toEqual([
      { kind: 'text', value: 'Hi ' },
      { kind: 'mention', value: '@Ada Lovelace', name: 'Ada Lovelace' },
      { kind: 'text', value: ', see this' },
    ]);
  });

  it('falls back to a single word for unknown names and ignores e-mail addresses', () => {
    expect(extractMentions('ping @newbie. mail me at ada@example.com', names)).toEqual(['newbie']);
  });

  it('is case-insensitive and de-duplicates', () => {
    expect(extractMentions('@grace and @Grace again', names)).toEqual(['Grace']);
  });

  it('finds the mention being typed at the caret', () => {
    expect(activeMentionQuery('Hello @Ad', 9)).toEqual({ start: 6, query: 'Ad' });
    expect(activeMentionQuery('mail a@b', 8)).toBeNull();
    expect(activeMentionQuery('@Ada\nnext', 9)).toBeNull();
  });

  it('suggests prefix matches first, then word-start matches', () => {
    expect(suggestMentionNames(['Bob Ada', 'Ada', 'Zed'], 'ad')).toEqual(['Ada', 'Bob Ada']);
    expect(suggestMentionNames(names, '')).toEqual(names);
  });

  it('inserts the chosen name and places the caret after it', () => {
    const result = applyMention('Hi @Ad thanks', { start: 3, query: 'Ad' }, 6, 'Ada Lovelace');
    expect(result).toEqual({ text: 'Hi @Ada Lovelace thanks', caret: 17 });
  });

  it('collects known names from authors, creators, reactors and the current user', () => {
    const known = collectKnownNames({
      comments: [comment('c1', { author: 'Reviewer' }), comment('c2', { author: 'Bob' })],
      nodes: [node('n1', { createdBy: 'Cara', reactors: { '👍': ['Dan', 'dan'] } })],
      edges: [edge('e1', 'n1', 'n1', { createdBy: 'Eve' })],
      currentUser: 'Ada',
    });
    expect(known).toEqual(['Ada', 'Bob', 'Cara', 'Dan', 'Eve']);
  });

  it('lists open comments by others that mention me or are on my items', () => {
    const nodes = [node('mine', { createdBy: 'Ada' }), node('theirs', { createdBy: 'Bob' })];
    const comments = [
      comment('mention', { text: 'Can @ada check?' }),
      comment('on-mine', { targetType: 'node', targetId: 'mine', text: 'Why?' }),
      comment('on-theirs', { targetType: 'node', targetId: 'theirs', text: 'Fine' }),
      comment('resolved', { text: '@Ada done', resolved: true }),
      comment('by-me', { author: 'Ada', targetType: 'node', targetId: 'mine', text: '@Ada note' }),
    ];
    const ids = commentsNeedingAttention(comments, 'Ada', nodes, [], ['Ada', 'Bob']).map(
      (item) => item.id,
    );
    expect(ids).toEqual(['mention', 'on-mine']);
    expect(commentsNeedingAttention(comments, '  ', nodes, [], [])).toEqual([]);
  });
});

describe('voting', () => {
  const start = Date.parse('2026-01-01T10:00:00.000Z');

  function session(overrides: Partial<VotingSession> = {}): VotingSession {
    return {
      ...createVotingSession({
        id: 'v1',
        votesPerPerson: 3,
        durationMinutes: 5,
        startedBy: 'Ada',
        nowMs: start,
      }),
      ...overrides,
    };
  }

  it('is active until the timer runs out or someone ends it', () => {
    expect(votingStatus(null, start)).toBe('none');
    expect(votingStatus(session(), start + 60_000)).toBe('active');
    expect(remainingVotingSeconds(session(), start + 60_000)).toBe(240);
    expect(votingStatus(session(), start + 5 * 60_000)).toBe('ended');
    expect(votingStatus(session({ endedAt: '2026-01-01T10:01:00.000Z' }), start)).toBe('ended');
    const untimed = session({ endsAt: null });
    expect(votingStatus(untimed, start + 10 * 60 * 60_000)).toBe('active');
    expect(remainingVotingSeconds(untimed, start)).toBeNull();
  });

  it('clamps votes per person', () => {
    expect(session({}).votesPerPerson).toBe(3);
    const big = createVotingSession({
      id: 'x',
      votesPerPerson: 500,
      durationMinutes: null,
      startedBy: '',
      nowMs: start,
    });
    expect(big.votesPerPerson).toBe(50);
    expect(big.endsAt).toBeNull();
  });

  it('counts votes per person and ranks results with shared ranks for ties', () => {
    const nodes = [
      node('a', {
        title: 'Alpha',
        reactions: { [VOTE_EMOJI]: 3 },
        reactors: { [VOTE_EMOJI]: ['Ada', 'Ada', 'Bob'] },
      }),
      node('b', {
        title: 'Beta',
        reactions: { [VOTE_EMOJI]: 3 },
        reactors: { [VOTE_EMOJI]: ['Bob', 'Cy', 'Cy'] },
      }),
      node('c', {
        title: 'Gamma',
        reactions: { [VOTE_EMOJI]: 1 },
        reactors: { [VOTE_EMOJI]: ['Ada'] },
      }),
      node('d', { title: 'Delta', reactions: { '👍': 4 } }),
      node('e', { title: 'Eps', reactions: { [VOTE_EMOJI]: 1 } }),
    ];
    expect(votesCastBy(nodes, VOTE_EMOJI, 'Ada')).toBe(3);
    expect(votesCastBy(nodes, VOTE_EMOJI, '')).toBe(0);
    const results = tallyVotes(nodes, VOTE_EMOJI);
    expect(results.map((result) => [result.title, result.rank])).toEqual([
      ['Alpha', 1],
      ['Beta', 1],
      ['Eps', 3],
      ['Gamma', 3],
    ]);
    expect(topVoteResults(results, 1).map((result) => result.nodeId)).toEqual(['a', 'b']);
  });

  it('clears votes without touching other reactions or other nodes', () => {
    const plain = node('p');
    const voted = node('v', {
      reactions: { [VOTE_EMOJI]: 2, '👍': 1 },
      reactors: { [VOTE_EMOJI]: ['Ada', 'Bob'], '👍': ['Ada'] },
    });
    const [keptPlain, cleared] = withoutVotes([plain, voted], VOTE_EMOJI);
    expect(keptPlain).toBe(plain);
    expect(cleared.reactions).toEqual({ '👍': 1 });
    expect(cleared.reactors).toEqual({ '👍': ['Ada'] });
  });
});

describe('presence helpers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives a stable colour per name and readable initials', () => {
    expect(colorForName('Ada')).toBe(colorForName(' ada '));
    expect(initialsOf('Ada Byron Lovelace')).toBe('AL');
    expect(initialsOf('grace')).toBe('G');
    expect(initialsOf('   ')).toBe('?');
  });

  it('drops peers that have not been heard from within the TTL', () => {
    const peer = (clientId: string, lastSeen: number): PresencePeerEntry => ({
      clientId,
      name: clientId,
      cursor: null,
      view: null,
      presenting: null,
      leading: false,
      lastSeen,
    });
    const peers = { a: peer('a', 1000), b: peer('b', 9000) };
    expect(prunePeers(peers, 10_000, 5000)).toEqual({ b: peers.b });
    expect(prunePeers(peers, 5000, 5000)).toBe(peers);
  });

  it('throttles bursts to one leading and one trailing run per interval', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const run = vi.fn();
    const throttle = createThrottle(run, 100);
    throttle.request();
    throttle.request();
    throttle.request();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(500);
    expect(run).toHaveBeenCalledTimes(2);
    throttle.request();
    throttle.request();
    throttle.cancel();
    vi.advanceTimersByTime(200);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('converts a viewport to the visible centre in flow coordinates', () => {
    expect(viewCenter({ x: -100, y: 50, zoom: 2 }, 800, 600)).toEqual({ x: 250, y: 125, zoom: 2 });
  });
});
