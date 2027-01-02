import { Square, Trophy, Vote } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip } from '@/components/ui/tooltip';
import { useNow, useVotingState } from '@/hooks/useVoting';
import { cn } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { remainingVotingSeconds, tallyVotes, votesCastBy } from '@/lib/voting';
import { clearVotingSession, endVotingSession, startVotingSession } from '@/lib/votingActions';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const DURATION_PRESETS = [
  { label: '3m', minutes: 3 },
  { label: '5m', minutes: 5 },
  { label: '10m', minutes: 10 },
  { label: 'No timer', minutes: null },
];

function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function StartVoteForm({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const [votes, setVotes] = useState('3');
  const [minutes, setMinutes] = useState<number | null>(5);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const votesPerPerson = Number(votes);
    if (!Number.isInteger(votesPerPerson) || votesPerPerson < 1 || votesPerPerson > 50) {
      toast.error('Votes per person must be a whole number from 1 to 50.');
      return;
    }
    setBusy(true);
    await startVotingSession({ votesPerPerson, durationMinutes: minutes });
    setBusy(false);
  }

  if (readOnly) {
    return <p className="text-xs text-muted-foreground">No vote is running on this sheet.</p>;
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Everyone gets the same number of votes to spread over cards. Counts stay hidden until the
        vote ends; then the top 3 are highlighted.
      </p>
      <div className="space-y-1">
        <label htmlFor="votes-per-person" className="text-[11px] font-medium text-muted-foreground">
          Votes per person
        </label>
        <Input
          id="votes-per-person"
          type="number"
          min={1}
          max={50}
          value={votes}
          onChange={(event) => setVotes(event.target.value)}
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1">
        <span className="text-[11px] font-medium text-muted-foreground">Timer</span>
        <div className="grid grid-cols-4 gap-1">
          {DURATION_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              aria-pressed={minutes === preset.minutes}
              onClick={() => setMinutes(preset.minutes)}
              className={cn(
                'rounded border py-1 text-[11px] font-medium hover:bg-accent',
                minutes === preset.minutes && 'border-primary bg-primary/10 text-primary',
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
      <Button type="submit" size="sm" className="w-full gap-1.5" disabled={busy}>
        <Vote className="size-3.5" /> Start vote
      </Button>
    </form>
  );
}

/** Vote controls: start form, live countdown and your votes left, or the results. */
export function VotingSessionPanel({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const { session, status } = useVotingState();
  const nodes = useGraphStore((state) => state.nodes);
  const userName = useUiStore((state) => state.userName.trim());
  const nowMs = useNow(status === 'active');

  const secondsLeft =
    session && status === 'active' ? remainingVotingSeconds(session, nowMs) : null;
  const used = session ? votesCastBy(nodes, session.emoji, userName) : 0;
  const remaining = session ? Math.max(0, session.votesPerPerson - used) : 0;
  const results = session && status === 'ended' ? tallyVotes(nodes, session.emoji) : [];

  return (
    <div className="space-y-3">
      {status === 'none' && <StartVoteForm readOnly={readOnly} />}

      {status === 'active' && session && (
        <div className="space-y-3">
          <div className="text-center">
            <div className="font-mono text-2xl font-bold tabular-nums">
              {secondsLeft === null ? 'No timer' : formatCountdown(secondsLeft)}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Started by {session.startedBy || 'someone'} · {session.votesPerPerson} votes each
            </p>
          </div>
          {readOnly && (
            <p className="text-xs text-muted-foreground">View-only links cannot vote.</p>
          )}
          {!readOnly && userName && (
            <div className="rounded-lg border bg-muted/40 p-2 text-center text-xs">
              You have <strong>{remaining}</strong> of {session.votesPerPerson} votes left.
              <br />
              Use {session.emoji} + on cards to vote.
            </div>
          )}
          {!readOnly && !userName && (
            <div className="rounded-lg border bg-muted/40 p-2 text-center text-xs">
              Set your name (top-right) to vote.
            </div>
          )}
          {!readOnly && (
            <Button
              size="sm"
              variant="outline"
              className="w-full gap-1.5"
              onClick={() => void endVotingSession()}
            >
              <Square className="size-3.5" /> End vote now
            </Button>
          )}
        </div>
      )}

      {status === 'ended' && session && (
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <Trophy className="size-3.5 text-amber-500" /> Results
          </h3>
          {results.length === 0 ? (
            <p className="text-xs text-muted-foreground">No votes were cast.</p>
          ) : (
            <ol className="max-h-64 space-y-1 overflow-y-auto">
              {results.map((result) => (
                <li key={result.nodeId}>
                  <button
                    type="button"
                    onClick={() => {
                      useGraphStore.getState().selectNode(result.nodeId);
                      getViewCommands().focusNodes([result.nodeId]);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-accent',
                      result.rank <= 3 && 'font-semibold',
                    )}
                  >
                    <span className="w-6 shrink-0 text-muted-foreground">#{result.rank}</span>
                    <span className="min-w-0 flex-1 truncate">{result.title}</span>
                    <span className="shrink-0 tabular-nums">{result.votes}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          {!readOnly && (
            <Button
              size="sm"
              variant="outline"
              className="w-full text-xs"
              onClick={() => void clearVotingSession()}
              title="Removes the votes and highlights so you can start a new vote"
            >
              Clear results
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Dot-vote chip for the top bar: shown while a vote runs (countdown / votes left) or has results.
 * A vote is started from the Collaborate menu. Stays mounted so the end is always announced.
 */
export function VotingSessionControl({
  readOnly,
}: {
  readOnly: boolean;
}): React.JSX.Element | null {
  const { session, status } = useVotingState();
  const nodes = useGraphStore((state) => state.nodes);
  const userName = useUiStore((state) => state.userName.trim());
  const nowMs = useNow(status === 'active');
  const [open, setOpen] = useState(false);
  const previousStatus = useRef(status);

  // Announce the end once, whether the timer ran out or someone ended it.
  useEffect(() => {
    if (previousStatus.current === 'active' && status === 'ended') {
      toast.success('Voting has ended', {
        description: 'Results are revealed and the top items are highlighted.',
      });
    }
    previousStatus.current = status;
  }, [status]);

  if (status === 'none') {
    return null;
  }

  const secondsLeft =
    session && status === 'active' ? remainingVotingSeconds(session, nowMs) : null;
  const used = session ? votesCastBy(nodes, session.emoji, userName) : 0;
  const remaining = session ? Math.max(0, session.votesPerPerson - used) : 0;

  let triggerLabel = 'Results';
  if (status === 'active') {
    triggerLabel = secondsLeft === null ? `${remaining} left` : formatCountdown(secondsLeft);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip
        content="Dot voting"
        description="Give everyone N votes and a timer; reveal and highlight the top items at the end."
      >
        <PopoverTrigger asChild>
          <Button
            variant={status === 'active' ? 'secondary' : 'ghost'}
            size="sm"
            className={cn(
              'shrink-0 gap-1.5 px-2 font-mono text-xs',
              secondsLeft !== null && secondsLeft <= 30 && 'text-destructive',
            )}
            aria-label={`Dot voting: ${triggerLabel}`}
          >
            {status === 'ended' ? (
              <Trophy className="size-3.5 text-amber-500" />
            ) : (
              <Vote className="size-3.5" />
            )}
            <span className="hidden md:inline">{triggerLabel}</span>
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="w-72 p-3.5">
        <VotingSessionPanel readOnly={readOnly} />
      </PopoverContent>
    </Popover>
  );
}
