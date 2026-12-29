import { useNodes, ViewportPortal } from '@xyflow/react';
import { Minus, Plus } from 'lucide-react';

import { useVotingState } from '@/hooks/useVoting';
import { cn } from '@/lib/utils';
import {
  canReceiveVotes,
  tallyVotes,
  topVoteResults,
  votesCastBy,
  votesOnNodeBy,
} from '@/lib/voting';
import { castVote, retractVote } from '@/lib/votingActions';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import type { RoleFlowNode } from './flowTypes';

const RANK_MEDALS = ['🥇', '🥈', '🥉'];
const RING_PADDING = 6;

function myVotesLabel(mine: number): string {
  if (mine === 0) {
    return '';
  }
  return mine === 1 ? ' voted' : ` voted ×${mine}`;
}

/** Stops the canvas from treating clicks on the vote buttons as a drag, pan or selection. */
function stopCanvasGesture(event: React.SyntheticEvent): void {
  event.stopPropagation();
}

/**
 * Dot-voting on the canvas: while a vote runs every card gets a vote button (only your own votes
 * are shown); once it ends the top three are ringed and ranked.
 */
export function VotingCanvasOverlay({ readOnly }: { readOnly: boolean }): React.JSX.Element | null {
  const { session, status } = useVotingState();
  const flowNodes = useNodes<RoleFlowNode>();
  const roles = useGraphStore((state) => state.nodes);
  const userName = useUiStore((state) => state.userName.trim());

  if (!session || status === 'none') {
    return null;
  }

  if (status === 'ended') {
    const winners = topVoteResults(tallyVotes(roles, session.emoji));
    const rankById = new Map(winners.map((winner) => [winner.nodeId, winner]));
    return (
      <ViewportPortal>
        <div data-export-ignore="true">
        {flowNodes
          .filter((node) => rankById.has(node.id))
          .map((node) => {
            const result = rankById.get(node.id);
            const width = node.measured?.width ?? node.width ?? 0;
            const height = node.measured?.height ?? node.height ?? 0;
            if (!result) {
              return null;
            }
            return (
              <div
                key={node.id}
                className="pointer-events-none absolute left-0 top-0 rounded-xl border-[3px] border-amber-400 shadow-[0_0_0_4px_rgba(251,191,36,0.25)]"
                style={{
                  transform: `translate(${node.position.x - RING_PADDING}px, ${node.position.y - RING_PADDING}px)`,
                  width: width + RING_PADDING * 2,
                  height: height + RING_PADDING * 2,
                  zIndex: 1500,
                }}
              >
                <span className="absolute -top-3.5 right-2 whitespace-nowrap rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-amber-950 shadow">
                  {RANK_MEDALS[result.rank - 1] ?? ''} #{result.rank} · {result.votes} vote
                  {result.votes === 1 ? '' : 's'}
                </span>
              </div>
            );
          })}
        </div>
      </ViewportPortal>
    );
  }

  if (readOnly) {
    return null;
  }

  const remaining = Math.max(
    0,
    session.votesPerPerson - votesCastBy(roles, session.emoji, userName),
  );
  const roleById = new Map(roles.map((role) => [role.id, role]));

  return (
    <ViewportPortal>
        <div data-export-ignore="true">
      {flowNodes.map((node) => {
        const role = roleById.get(node.id);
        if (!role || !canReceiveVotes(role)) {
          return null;
        }
        const width = node.measured?.width ?? node.width ?? 0;
        const mine = votesOnNodeBy(role, session.emoji, userName);
        return (
          <div
            key={node.id}
            className="nodrag nopan nowheel pointer-events-auto absolute left-0 top-0 flex items-center gap-0.5 rounded-full border bg-card px-1 py-0.5 text-[11px] font-semibold shadow-md"
            style={{
              transform: `translate(${node.position.x + width - 8}px, ${node.position.y}px) translate(-100%, -50%)`,
              zIndex: 1600,
            }}
            onPointerDown={stopCanvasGesture}
            onMouseDown={stopCanvasGesture}
            onDoubleClick={stopCanvasGesture}
          >
            {mine > 0 && (
              <button
                type="button"
                aria-label={`Take one vote back from ${role.title}`}
                title="Take one vote back"
                onClick={(event) => {
                  event.stopPropagation();
                  retractVote(node.id);
                }}
                className="rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Minus className="size-3" />
              </button>
            )}
            <span
              className={cn('px-0.5', mine > 0 && 'text-primary')}
              title={mine > 0 ? `You voted ${mine}× here` : 'Not voted yet'}
            >
              {session.emoji}
              {myVotesLabel(mine)}
            </span>
            <button
              type="button"
              aria-label={`Vote for ${role.title}`}
              title={remaining > 0 ? `Vote (${remaining} left)` : 'No votes left'}
              disabled={remaining === 0}
              onClick={(event) => {
                event.stopPropagation();
                castVote(node.id);
              }}
              className="rounded-full p-0.5 text-primary hover:bg-primary/10 disabled:opacity-40"
            >
              <Plus className="size-3" />
            </button>
          </div>
        );
      })}
      </div>
      </ViewportPortal>
  );
}
