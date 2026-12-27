import { Eye, EyeOff, Radio, Users } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip } from '@/components/ui/tooltip';
import { colorForName, displayPeerName, initialsOf } from '@/lib/presence';
import { cn } from '@/lib/utils';
import { usePresenceStore } from '@/store/presenceStore';

const MAX_VISIBLE_AVATARS = 4;

/** "Who is here" avatars; click one to follow that person, or lead follow mode yourself. */
export function PresenceAvatars(): React.JSX.Element | null {
  const peers = usePresenceStore((state) => state.peers);
  const following = usePresenceStore((state) => state.following);
  const leading = usePresenceStore((state) => state.leading);
  const reach = usePresenceStore((state) => state.reach);

  const list = Object.values(peers).sort((a, b) =>
    displayPeerName(a.name).localeCompare(displayPeerName(b.name)),
  );
  if (reach === 'none') {
    return null;
  }
  const visible = list.slice(0, MAX_VISIBLE_AVATARS);
  const hidden = list.length - visible.length;
  const peopleWord = list.length === 1 ? 'person' : 'people';
  const summary = list.length > 0 ? `${list.length} other ${peopleWord} here` : 'Only you here';
  const reachNote =
    reach === 'tabs'
      ? 'Browser-only mode: you see other tabs of this browser.'
      : 'People with this sheet open.';

  return (
    <DropdownMenu>
      <Tooltip content={summary} description={reachNote}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="People on this sheet"
            className={cn(
              'flex h-8 shrink-0 items-center rounded-full px-1 hover:bg-accent',
              leading && 'ring-2 ring-primary',
            )}
          >
            {list.length === 0 && <Users className="mx-1 size-4 text-muted-foreground" />}
            <span className="flex -space-x-1.5">
              {visible.map((peer) => (
                <span
                  key={peer.clientId}
                  className={cn(
                    'flex size-6 items-center justify-center rounded-full border-2 border-background text-[10px] font-bold text-white',
                    following?.clientId === peer.clientId && 'ring-2 ring-primary',
                  )}
                  style={{ backgroundColor: colorForName(peer.name) }}
                >
                  {initialsOf(displayPeerName(peer.name))}
                </span>
              ))}
            </span>
            {hidden > 0 && (
              <span className="ml-1 text-[11px] font-semibold text-muted-foreground">
                +{hidden}
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="text-xs">Here now</DropdownMenuLabel>
        {list.length === 0 && (
          <p className="px-2 pb-2 text-xs text-muted-foreground">No one else yet. {reachNote}</p>
        )}
        {list.map((peer) => {
          const isFollowed = following?.clientId === peer.clientId;
          return (
            <DropdownMenuItem
              key={peer.clientId}
              onSelect={() => {
                if (isFollowed) {
                  usePresenceStore.getState().stopFollowing();
                } else {
                  usePresenceStore.getState().follow(peer.clientId, 'manual');
                }
              }}
              className="gap-2 text-xs"
            >
              <span
                className="flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                style={{ backgroundColor: colorForName(peer.name) }}
              >
                {initialsOf(displayPeerName(peer.name))}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {displayPeerName(peer.name)}
                {peer.leading && <span className="ml-1 text-primary">(leading)</span>}
              </span>
              {isFollowed ? (
                <EyeOff className="size-3.5 text-muted-foreground" aria-label="Stop following" />
              ) : (
                <Eye className="size-3.5 text-muted-foreground" aria-label="Follow" />
              )}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => usePresenceStore.getState().setLeading(!leading)}
          className="gap-2 text-xs"
        >
          <Radio className={cn('size-3.5', leading && 'text-primary')} />
          {leading ? 'Stop follow mode' : 'Start follow mode (everyone follows me)'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
