import { useSyncExternalStore } from 'react';

import { parseShareQuery, type ShareGrant } from './shareAccess';

export interface Route {
  boardId: string | null;
  readOnly: boolean;
  /** Permission and expiry carried by a server-mode share link (null for ordinary URLs). */
  share: ShareGrant | null;
}

const NAVIGATE_EVENT = 'flowforge:navigate';

function parseRoute(): Route {
  const match = /^\/board\/([^/]+)\/?$/.exec(window.location.pathname);
  const params = new URLSearchParams(window.location.search);
  return {
    boardId: match ? decodeURIComponent(match[1]) : null,
    readOnly: params.get('mode') === 'view',
    share: parseShareQuery(params),
  };
}

let cachedRoute: Route = parseRoute();

function subscribe(onChange: () => void): () => void {
  function handleChange(): void {
    cachedRoute = parseRoute();
    onChange();
  }
  window.addEventListener('popstate', handleChange);
  window.addEventListener(NAVIGATE_EVENT, handleChange);
  return () => {
    window.removeEventListener('popstate', handleChange);
    window.removeEventListener(NAVIGATE_EVENT, handleChange);
  };
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, () => cachedRoute);
}

export function buildBoardUrl(boardId: string, readOnly: boolean): string {
  const path = `/board/${encodeURIComponent(boardId)}`;
  return readOnly ? `${path}?mode=view` : path;
}

export function navigateToBoard(
  boardId: string,
  options: { replace?: boolean; readOnly?: boolean } = {},
): void {
  // View mode only sticks while the current URL is itself a view link; sheets that are read-only
  // because of a share grant must not turn the person's other sheets into view-only URLs.
  const url = buildBoardUrl(boardId, (options.readOnly ?? false) && cachedRoute.readOnly);
  if (options.replace) {
    window.history.replaceState(null, '', url);
  } else {
    window.history.pushState(null, '', url);
  }
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

export function navigateHome(): void {
  window.history.pushState(null, '', '/');
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}
