/**
 * An EventSource that closes after its tab has been hidden for a while and reopens when the tab
 * is shown again. Every open stream keeps a server connection (on Cloudflare a Durable Object,
 * billed while connected), so background tabs should not hold one all day.
 */

/** How long a hidden tab keeps its live connections. */
export const HIDDEN_DISCONNECT_MS = 60_000;

export interface VisibleEventSource {
  close: () => void;
}

/**
 * @param attach  wires listeners onto each new EventSource (called on open and on every reopen)
 * @param onReopen called after a reopen, since events sent while closed were missed
 */
export function openVisibleEventSource(
  url: string,
  attach: (source: EventSource) => void,
  onReopen?: () => void,
): VisibleEventSource {
  let source: EventSource | null = null;
  let hiddenTimer: number | null = null;
  let closed = false;

  const open = (): void => {
    source = new EventSource(url);
    attach(source);
  };

  const clearHiddenTimer = (): void => {
    if (hiddenTimer !== null) {
      window.clearTimeout(hiddenTimer);
      hiddenTimer = null;
    }
  };

  const handleVisibilityChange = (): void => {
    if (closed) return;
    if (document.visibilityState === 'hidden') {
      if (hiddenTimer === null) {
        hiddenTimer = window.setTimeout(() => {
          hiddenTimer = null;
          source?.close();
          source = null;
        }, HIDDEN_DISCONNECT_MS);
      }
      return;
    }
    clearHiddenTimer();
    if (!source) {
      open();
      onReopen?.();
    }
  };

  open();
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return {
    close() {
      closed = true;
      clearHiddenTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      source?.close();
      source = null;
    },
  };
}
