import { createHash } from 'node:crypto';

import type { Plugin } from 'vite';

/** Files from `public/` that the app shell needs offline (not part of Rollup's bundle). */
const PUBLIC_SHELL_FILES = [
  '/',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
];

const CACHEABLE_ASSET = /\.(?:js|css|svg|png|jpe?g|webp|woff2?|ttf)$/;

/** The precache list for a build: the app shell plus every hashed asset Rollup emitted. */
export function buildPrecacheList(bundleFileNames: string[]): string[] {
  const assets = bundleFileNames
    .filter((fileName) => CACHEABLE_ASSET.test(fileName))
    .map((fileName) => `/${fileName}`)
    .sort();
  return [...new Set([...PUBLIC_SHELL_FILES, ...assets])];
}

/**
 * Source of the hand-written service worker:
 *  - install: precache the app shell and built assets into a versioned cache
 *  - activate: delete caches from older versions
 *  - /assets/* (content-hashed): cache-first, filling the cache at runtime
 *  - navigations: network-first, falling back to the cached app shell when offline
 *  - /api/* and other origins are never touched, so live sync and SSE behave as without it.
 */
export function buildServiceWorkerSource(precache: string[]): string {
  const version = createHash('sha256').update(precache.join('\n')).digest('hex').slice(0, 12);
  return `/* FlowForge service worker (generated at build time). */
const CACHE_PREFIX = 'flowforge-shell-';
const CACHE_NAME = CACHE_PREFIX + ${JSON.stringify(version)};
const PRECACHE = ${JSON.stringify(precache, null, 2)};
const SHELL_URL = '/';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    const type = response.headers.get('content-type') || '';
    if (response.ok && type.includes('text/html')) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(SHELL_URL, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await caches.match(SHELL_URL);
    if (cached) return cached;
    return new Response('FlowForge is offline and has not been cached on this device yet.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function networkWithCacheFallback(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(networkWithCacheFallback(request));
});
`;
}

/** Emits `sw.js` next to the build output with the precache list for that build. */
export function serviceWorkerPlugin(): Plugin {
  return {
    name: 'flowforge-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const precache = buildPrecacheList(Object.keys(bundle));
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerSource(precache),
      });
    },
  };
}
