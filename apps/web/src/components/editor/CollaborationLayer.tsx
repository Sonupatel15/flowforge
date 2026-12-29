import {
  Panel,
  useOnViewportChange,
  useReactFlow,
  useStoreApi,
  useViewport,
  type Viewport,
  ViewportPortal,
} from '@xyflow/react';
import { Eye, X } from 'lucide-react';
import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { colorForName, displayPeerName, viewCenter } from '@/lib/presence';
import { updateLocalPresence } from '@/lib/presenceSession';
import { usePresenceStore } from '@/store/presenceStore';

import { VotingCanvasOverlay } from './VotingCanvasOverlay';

/** A drag on the empty canvas longer than this counts as the follower panning away. */
const MANUAL_PAN_DISTANCE_PX = 4;
const FOLLOW_ANIMATION_MS = 120;

function RemoteCursors(): React.JSX.Element {
  const peers = usePresenceStore((state) => state.peers);
  const { zoom } = useViewport();
  const withCursor = Object.values(peers).filter((peer) => peer.cursor);

  return (
    <ViewportPortal>
      <div data-export-ignore="true">
      {withCursor.map((peer) => {
        const color = colorForName(peer.name);
        const cursor = peer.cursor ?? { x: 0, y: 0 };
        return (
          <div
            key={peer.clientId}
            aria-hidden
            className="pointer-events-none absolute left-0 top-0 transition-transform duration-75 ease-linear"
            style={{
              transform: `translate(${cursor.x}px, ${cursor.y}px) scale(${1 / zoom})`,
              transformOrigin: '0 0',
              zIndex: 2000,
            }}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" className="drop-shadow">
              <path
                d="M1 1 L1 15 L5 11 L8 17 L10.5 16 L7.6 10 L13 10 Z"
                fill={color}
                stroke="white"
                strokeWidth="1.2"
              />
            </svg>
            <span
              className="ml-3 inline-block max-w-[160px] truncate whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow"
              style={{ backgroundColor: color }}
            >
              {displayPeerName(peer.name)}
            </span>
          </div>
        );
      })}
      </div>
    </ViewportPortal>
  );
}

function FollowBanner(): React.JSX.Element | null {
  const following = usePresenceStore((state) => state.following);
  const leaderName = usePresenceStore((state) =>
    state.following ? state.peers[state.following.clientId]?.name : undefined,
  );
  if (!following) {
    return null;
  }
  return (
    <Panel position="top-center" className="!mt-14">
      <div
        role="status"
        className="flex items-center gap-2 rounded-full border border-primary/40 bg-card/95 py-1 pl-3 pr-1 text-xs font-medium shadow-md backdrop-blur"
      >
        <Eye className="size-3.5 text-primary" />
        <span>Following {displayPeerName(leaderName ?? '')}</span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 gap-1 rounded-full px-2 text-xs"
          onClick={() => usePresenceStore.getState().stopFollowing()}
        >
          <X className="size-3" /> Stop
        </Button>
      </div>
    </Panel>
  );
}

/**
 * Live collaboration on the 2D canvas: publishes your cursor and view, draws other people's
 * cursors, mirrors the person you follow, and shows dot-voting badges.
 */
export function CollaborationLayer({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const reactFlow = useReactFlow();
  const store = useStoreApi();

  function publishView(viewport: Viewport): void {
    const { width, height } = store.getState();
    if (width > 0 && height > 0) {
      updateLocalPresence({ view: viewCenter(viewport, width, height) });
    }
  }

  useOnViewportChange({ onChange: publishView, onEnd: publishView });

  // Initial view, and clear cursor/view when the canvas closes (e.g. switching to 3D).
  useEffect(() => {
    publishView(reactFlow.getViewport());
    return () => updateLocalPresence({ cursor: null, view: null });
    // Runs once per mounted canvas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cursor tracking, and "you moved the canvas yourself" detection while following.
  useEffect(() => {
    const domNode = store.getState().domNode;
    if (!domNode) {
      return;
    }
    const root = domNode;
    let panStart: { x: number; y: number } | null = null;

    function stopFollowingIfActive(): void {
      if (usePresenceStore.getState().following) {
        usePresenceStore.getState().stopFollowing();
      }
    }
    function handlePointerMove(event: PointerEvent): void {
      updateLocalPresence({
        cursor: reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
      });
      if (panStart && event.buttons !== 0) {
        const distance = Math.hypot(event.clientX - panStart.x, event.clientY - panStart.y);
        if (distance > MANUAL_PAN_DISTANCE_PX) {
          panStart = null;
          stopFollowingIfActive();
        }
      }
    }
    function handlePointerDown(event: PointerEvent): void {
      const onPane =
        event.target instanceof Element && event.target.closest('.react-flow__pane') !== null;
      panStart = onPane ? { x: event.clientX, y: event.clientY } : null;
    }
    function handlePointerUp(): void {
      panStart = null;
    }
    function handlePointerLeave(): void {
      updateLocalPresence({ cursor: null });
    }

    root.addEventListener('pointermove', handlePointerMove);
    root.addEventListener('pointerdown', handlePointerDown, true);
    root.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('pointerup', handlePointerUp);
    root.addEventListener('wheel', stopFollowingIfActive, { passive: true });
    return () => {
      root.removeEventListener('pointermove', handlePointerMove);
      root.removeEventListener('pointerdown', handlePointerDown, true);
      root.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('pointerup', handlePointerUp);
      root.removeEventListener('wheel', stopFollowingIfActive);
    };
  }, [reactFlow, store]);

  // Mirror the followed person's view.
  useEffect(() => {
    let lastApplied = '';
    return usePresenceStore.subscribe((state) => {
      const view = state.following ? state.peers[state.following.clientId]?.view : null;
      if (!view) {
        lastApplied = '';
        return;
      }
      const key = `${view.x.toFixed(1)}:${view.y.toFixed(1)}:${view.zoom.toFixed(3)}`;
      if (key === lastApplied) {
        return;
      }
      lastApplied = key;
      void reactFlow.setCenter(view.x, view.y, { zoom: view.zoom, duration: FOLLOW_ANIMATION_MS });
    });
  }, [reactFlow]);

  return (
    <>
      <RemoteCursors />
      <VotingCanvasOverlay readOnly={readOnly} />
      <FollowBanner />
    </>
  );
}
