import type { PresenceMessage, PresencePeer } from '@flowforge/shared';

import { usePresenceStore } from '@/store/presenceStore';

import { CLIENT_ID } from './identity';
import {
  createThrottle,
  PRESENCE_HEARTBEAT_MS,
  PRESENCE_PEER_TTL_MS,
  PRESENCE_SEND_INTERVAL_MS,
} from './presence';
import { createPresenceTransport, type PresenceTransport } from './presenceTransport';

type LocalPresencePatch = Partial<Omit<PresencePeer, 'clientId'>>;

let localPeer: PresencePeer = {
  clientId: CLIENT_ID,
  name: '',
  cursor: null,
  view: null,
  presenting: null,
  leading: false,
};
let activeBoardId: string | null = null;
let transport: PresenceTransport | null = null;

const throttle = createThrottle(sendLocalState, PRESENCE_SEND_INTERVAL_MS);

function sendLocalState(): void {
  if (transport && activeBoardId) {
    transport.send({ kind: 'state', boardId: activeBoardId, peer: localPeer });
  }
}

/** Merges into what this tab shares and sends it (throttled to ~15 messages per second). */
export function updateLocalPresence(patch: LocalPresencePatch): void {
  localPeer = { ...localPeer, ...patch };
  if (transport) {
    throttle.request();
  }
}

function handleMessage(message: PresenceMessage): void {
  if (message.boardId !== activeBoardId) {
    return;
  }
  const store = usePresenceStore.getState();
  if (message.kind === 'leave') {
    store.removePeer(message.clientId);
    return;
  }
  if (message.peer.clientId === CLIENT_ID) {
    return;
  }
  const isNewPeer = !store.peers[message.peer.clientId];
  store.receivePeer(message.peer, Date.now());
  if (isNewPeer) {
    // Introduce ourselves right away instead of waiting for the next heartbeat.
    throttle.request();
  }
}

/** Joins the board's presence channel; returns a function that leaves it. */
export function startPresence(boardId: string): () => void {
  activeBoardId = boardId;
  const current = createPresenceTransport(boardId);
  transport = current;
  usePresenceStore.getState().reset();
  usePresenceStore.getState().setReach(current.reach);
  const unsubscribe = current.subscribe(handleMessage);
  throttle.request();

  const heartbeat = window.setInterval(() => throttle.request(), PRESENCE_HEARTBEAT_MS);
  const pruneTimer = window.setInterval(
    () => usePresenceStore.getState().prune(Date.now()),
    Math.min(2000, PRESENCE_PEER_TTL_MS / 2),
  );
  const leaveMessage: PresenceMessage = { kind: 'leave', boardId, clientId: CLIENT_ID };
  function handlePageHide(): void {
    current.sendOnUnload(leaveMessage);
  }
  window.addEventListener('pagehide', handlePageHide);

  return () => {
    window.removeEventListener('pagehide', handlePageHide);
    window.clearInterval(heartbeat);
    window.clearInterval(pruneTimer);
    throttle.cancel();
    current.send(leaveMessage);
    unsubscribe();
    current.close();
    if (transport === current) {
      transport = null;
      activeBoardId = null;
    }
    localPeer = { ...localPeer, cursor: null, view: null, presenting: null, leading: false };
    usePresenceStore.getState().reset();
  };
}
