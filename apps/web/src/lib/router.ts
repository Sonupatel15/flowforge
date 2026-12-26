import { useSyncExternalStore } from 'react';

export interface Route {
  boardId: string | null;
  readOnly: boolean;
}

const NAVIGATE_EVENT = 'flowforge:navigate';

function parseRoute(): Route {
  const match = /^\/board\/([^/]+)\/?$/.exec(window.location.pathname);
  const params = new URLSearchParams(window.location.search);
  return {
    boardId: match ? decodeURIComponent(match[1]) : null,
    readOnly: params.get('mode') === 'view',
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
  const url = buildBoardUrl(boardId, options.readOnly ?? false);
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
