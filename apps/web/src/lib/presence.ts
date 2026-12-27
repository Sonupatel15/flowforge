import type { PresencePeer } from '@flowforge/shared';

/** Cursor and viewport updates are sent at most this often (~15 per second). */
export const PRESENCE_SEND_INTERVAL_MS = 1000 / 15;
/** Each tab re-announces itself this often so others know it is still here. */
export const PRESENCE_HEARTBEAT_MS = 3000;
/** Peers that have not been heard from for this long are dropped. */
export const PRESENCE_PEER_TTL_MS = 10_000;

export interface PresencePeerEntry extends PresencePeer {
  lastSeen: number;
}

/** Distinct, readable on light and dark backgrounds. */
const PEER_COLORS = [
  '#e11d48',
  '#2563eb',
  '#16a34a',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#65a30d',
  '#ea580c',
  '#4f46e5',
];

/** The same name always gets the same colour, in every browser. */
export function colorForName(name: string): string {
  let hash = 0;
  for (const char of name.trim().toLowerCase()) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length];
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return '?';
  }
  const first = [...words[0]][0] ?? '';
  const last = words.length > 1 ? ([...words[words.length - 1]][0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function displayPeerName(name: string): string {
  return name.trim() || 'Guest';
}

/** Drops peers not heard from within `ttlMs`; returns the same object when nothing changed. */
export function prunePeers(
  peers: Record<string, PresencePeerEntry>,
  nowMs: number,
  ttlMs = PRESENCE_PEER_TTL_MS,
): Record<string, PresencePeerEntry> {
  const stale = Object.values(peers).filter((peer) => nowMs - peer.lastSeen > ttlMs);
  if (stale.length === 0) {
    return peers;
  }
  const next = { ...peers };
  stale.forEach((peer) => delete next[peer.clientId]);
  return next;
}

export interface Throttle {
  /** Runs now if the interval has passed, otherwise once at the end of the interval. */
  request: () => void;
  cancel: () => void;
}

/** Leading + trailing throttle: bursts of requests become at most one run per interval. */
export function createThrottle(run: () => void, intervalMs: number, now = Date.now): Throttle {
  let lastRun = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    request() {
      if (timer !== null) {
        return;
      }
      const elapsed = now() - lastRun;
      if (elapsed >= intervalMs) {
        lastRun = now();
        run();
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        lastRun = now();
        run();
      }, intervalMs - elapsed);
    },
    cancel() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

/** Centre of the visible canvas in flow coordinates, so followers with other screen sizes match. */
export function viewCenter(
  viewport: { x: number; y: number; zoom: number },
  width: number,
  height: number,
): { x: number; y: number; zoom: number } {
  return {
    x: (width / 2 - viewport.x) / viewport.zoom,
    y: (height / 2 - viewport.y) / viewport.zoom,
    zoom: viewport.zoom,
  };
}
