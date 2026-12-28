import { type PresenceMessage, PresenceMessageSchema } from '@flowforge/shared';

import { api, isLocalStorageMode } from './api';
import { openVisibleEventSource } from './visibleEventSource';

/**
 * Carries live presence (cursors, viewports, follow mode) between people on one board.
 * Nothing sent here is stored.
 */
export interface PresenceTransport {
  /** `'server'` reaches other people; `'tabs'` only reaches other tabs of this browser. */
  readonly reach: 'server' | 'tabs' | 'none';
  send: (message: PresenceMessage) => void;
  /** Best-effort send while the page is closing. */
  sendOnUnload: (message: PresenceMessage) => void;
  subscribe: (listener: (message: PresenceMessage) => void) => () => void;
  close: () => void;
}

const PRESENCE_CHANNEL_NAME = 'flowforge:presence';

function parseMessage(raw: unknown): PresenceMessage | null {
  const result = PresenceMessageSchema.safeParse(raw);
  return result.success ? result.data : null;
}

/** Static/local mode: everything lives in this browser, so tabs talk over a BroadcastChannel. */
function createTabsTransport(): PresenceTransport {
  const channel = new BroadcastChannel(PRESENCE_CHANNEL_NAME);
  const listeners = new Set<(message: PresenceMessage) => void>();
  channel.onmessage = (event: MessageEvent<unknown>) => {
    const message = parseMessage(event.data);
    if (message) {
      listeners.forEach((listener) => listener(message));
    }
  };
  function send(message: PresenceMessage): void {
    try {
      channel.postMessage(message);
    } catch (error) {
      console.warn('[flowforge] Could not share presence with other tabs.', error);
    }
  }
  return {
    reach: 'tabs',
    send,
    sendOnUnload: send,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      listeners.clear();
      channel.close();
    },
  };
}

/** Server mode: POST to the relay endpoint, receive named `presence` events on the board stream. */
function createServerTransport(boardId: string): PresenceTransport {
  const listeners = new Set<(message: PresenceMessage) => void>();
  let warned = false;

  // Closed while the tab is hidden (cursors are live-only, nothing to catch up on when reopened).
  const source = openVisibleEventSource(api.boardEventsUrl(boardId), (stream) => {
    stream.addEventListener('presence', (event: MessageEvent<string>) => {
      let raw: unknown;
      try {
        raw = JSON.parse(event.data);
      } catch (error) {
        console.warn('[flowforge] Ignored a malformed presence event.', error);
        return;
      }
      const message = parseMessage(raw);
      if (message) {
        listeners.forEach((listener) => listener(message));
      }
    });
  });

  function send(message: PresenceMessage): void {
    api
      .sendPresence(message)
      .then(() => {
        warned = false;
      })
      .catch((error: unknown) => {
        // Presence is optional; warn once per outage instead of on every cursor move.
        if (!warned) {
          warned = true;
          console.warn('[flowforge] Live presence is unavailable right now.', error);
        }
      });
  }

  return {
    reach: 'server',
    send,
    sendOnUnload(message) {
      const body = new Blob([JSON.stringify(message)], { type: 'application/json' });
      const queued = navigator.sendBeacon?.(`/api/boards/${boardId}/presence`, body) ?? false;
      if (!queued) {
        send(message);
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      listeners.clear();
      source.close();
    },
  };
}

function createNoopTransport(): PresenceTransport {
  return {
    reach: 'none',
    send: () => undefined,
    sendOnUnload: () => undefined,
    subscribe: () => () => undefined,
    close: () => undefined,
  };
}

/** Picks the channel that matches the storage mode (server relay, or browser tabs). */
export function createPresenceTransport(boardId: string): PresenceTransport {
  if (isLocalStorageMode()) {
    return typeof BroadcastChannel === 'undefined' ? createNoopTransport() : createTabsTransport();
  }
  return typeof EventSource === 'undefined'
    ? createNoopTransport()
    : createServerTransport(boardId);
}
