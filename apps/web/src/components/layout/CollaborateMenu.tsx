import { AtSign, Timer, Users, Vote } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip } from '@/components/ui/tooltip';
import { useAttentionComments } from '@/hooks/useMentions';
import { useVotingState } from '@/hooks/useVoting';
import { colorForName, displayPeerName, initialsOf } from '@/lib/presence';
import { cn } from '@/lib/utils';
import { usePresenceStore } from '@/store/presenceStore';
import { useUiStore } from '@/store/uiStore';
import { isTimerInUse, useWorkshopTimerStore } from '@/store/workshopTimerStore';

import { AttentionPanel } from './AttentionPanel';
import { PresencePanel } from './PresencePanel';
import { VotingSessionPanel } from './VotingSessionControl';
import { WorkshopTimerPanel } from './WorkshopTimer';

type CollaborateTab = 'people' | 'attention' | 'vote' | 'timer';

const MAX_TRIGGER_AVATARS = 3;

/**
 * One top-bar entry for working together: who is here (follow mode), comments that need you,
 * dot voting and the workshop timer. A running vote or timer also shows its own chip in the bar.
 */
export function CollaborateMenu({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<CollaborateTab>('people');
  const peers = usePresenceStore((state) => state.peers);
  const leading = usePresenceStore((state) => state.leading);
  const hasUserName = useUiStore((state) => state.userName.trim() !== '');
  const attentionCount = useAttentionComments().length;
  const { status: voteStatus } = useVotingState();
  const timerInUse = useWorkshopTimerStore(isTimerInUse);

  const peerList = Object.values(peers);
  const visiblePeers = peerList.slice(0, MAX_TRIGGER_AVATARS);
  const shownAttention = hasUserName ? attentionCount : 0;
  const liveActivity = voteStatus === 'active' || timerInUse;
  const summaryParts = [
    peerList.length > 0 ? `${peerList.length} here` : '',
    shownAttention > 0 ? `${shownAttention} need you` : '',
    voteStatus === 'active' ? 'vote running' : '',
    timerInUse ? 'timer on' : '',
  ].filter(Boolean);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip
        content="Collaborate"
        description={
          summaryParts.length > 0
            ? summaryParts.join(' · ')
            : 'People here, comments that need you, dot voting and the workshop timer.'
        }
      >
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className={cn('relative shrink-0 gap-1.5 px-2', leading && 'ring-2 ring-primary')}
            aria-label={`Collaborate${summaryParts.length > 0 ? `: ${summaryParts.join(', ')}` : ''}`}
          >
            {visiblePeers.length > 0 ? (
              <span className="flex -space-x-1.5" aria-hidden>
                {visiblePeers.map((peer) => (
                  <span
                    key={peer.clientId}
                    className="flex size-5 items-center justify-center rounded-full border-2 border-background text-[9px] font-bold text-white"
                    style={{ backgroundColor: colorForName(peer.name) }}
                  >
                    {initialsOf(displayPeerName(peer.name))}
                  </span>
                ))}
              </span>
            ) : (
              <Users className="size-4" />
            )}
            <span className="hidden text-xs xl:inline">Collaborate</span>
            {shownAttention > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-bold text-amber-950 ring-2 ring-background"
              >
                {shownAttention > 99 ? '99+' : shownAttention}
              </span>
            )}
            {shownAttention === 0 && liveActivity && (
              <span className="absolute right-0 top-0 size-2 rounded-full bg-primary" aria-hidden />
            )}
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="w-80 p-2.5">
        <Tabs value={tab} onValueChange={(value) => setTab(value as CollaborateTab)}>
          <TabsList aria-label="Collaboration tools">
            <TabsTrigger value="people" className="gap-1">
              <Users className="size-3.5" /> People
            </TabsTrigger>
            <TabsTrigger value="attention" className="gap-1">
              <AtSign className="size-3.5" />
              {shownAttention > 0 ? shownAttention : ''}
              <span className="sr-only">Needs my attention</span>
            </TabsTrigger>
            <TabsTrigger value="vote" className="gap-1">
              <Vote className="size-3.5" /> Vote
            </TabsTrigger>
            <TabsTrigger value="timer" className="gap-1">
              <Timer className="size-3.5" /> Timer
            </TabsTrigger>
          </TabsList>
          <TabsContent value="people" className="pt-2.5">
            <SectionTitle>People on this sheet</SectionTitle>
            <PresencePanel />
          </TabsContent>
          <TabsContent value="attention" className="pt-2.5">
            <SectionTitle>Needs my attention</SectionTitle>
            <AttentionPanel onOpenComment={() => setOpen(false)} />
          </TabsContent>
          <TabsContent value="vote" className="pt-2.5">
            <SectionTitle>Dot voting</SectionTitle>
            <VotingSessionPanel readOnly={readOnly} />
          </TabsContent>
          <TabsContent value="timer" className="pt-2.5">
            <SectionTitle>Workshop &amp; interview timer</SectionTitle>
            <WorkshopTimerPanel />
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <h3 className="pb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </h3>
  );
}
