import { Eye, EyeOff, Radio } from 'lucide-react';

import { colorForName, displayPeerName, initialsOf } from '@/lib/presence';
import { cn } from '@/lib/utils';
import { usePresenceStore } from '@/store/presenceStore';

/** "Who is here": click a person to follow them, or lead follow mode yourself. */
export function PresencePanel(): React.JSX.Element {
  const peers = usePresenceStore((state) => state.peers);
  const list = Object.values(peers).sort((a, b) =>
    displayPeerName(a.name).localeCompare(displayPeerName(b.name)),
  );
  const following = usePresenceStore((state) => state.following);
  const leading = usePresenceStore((state) => state.leading);
  const reach = usePresenceStore((state) => state.reach);

  if (reach === 'none') {
    return (
      <p className="text-xs text-muted-foreground">
        Live presence is not available for this sheet.
      </p>
    );
  }
  const reachNote =
    reach === 'tabs'
      ? 'Browser-only mode: you see other tabs of this browser.'
      : 'People with this sheet open.';

  return (
    <div className="space-y-2">
      {list.length === 0 && (
        <p className="text-xs text-muted-foreground">No one else yet. {reachNote}</p>
      )}
      {list.length > 0 && (
        <ul className="max-h-60 space-y-0.5 overflow-y-auto">
          {list.map((peer) => {
            const isFollowed = following?.clientId === peer.clientId;
            return (
              <li key={peer.clientId}>
                <button
                  type="button"
                  onClick={() => {
                    if (isFollowed) {
                      usePresenceStore.getState().stopFollowing();
                    } else {
                      usePresenceStore.getState().follow(peer.clientId, 'manual');
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
                  title={isFollowed ? 'Stop following' : 'Follow'}
                >
                  <span
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white',
                      isFollowed && 'ring-2 ring-primary',
                    )}
                    style={{ backgroundColor: colorForName(peer.name) }}
                  >
                    {initialsOf(displayPeerName(peer.name))}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {displayPeerName(peer.name)}
                    {peer.leading && <span className="ml-1 text-primary">(leading)</span>}
                  </span>
                  {isFollowed ? (
                    <EyeOff
                      className="size-3.5 text-muted-foreground"
                      aria-label="Stop following"
                    />
                  ) : (
                    <Eye className="size-3.5 text-muted-foreground" aria-label="Follow" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={() => usePresenceStore.getState().setLeading(!leading)}
        className="flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs hover:bg-accent"
      >
        <Radio className={cn('size-3.5', leading && 'text-primary')} />
        {leading ? 'Stop follow mode' : 'Start follow mode (everyone follows me)'}
      </button>
    </div>
  );
}
