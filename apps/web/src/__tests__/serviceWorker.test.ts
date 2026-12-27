import { describe, expect, it } from 'vitest';

import { buildPrecacheList, buildServiceWorkerSource } from '../../serviceWorkerPlugin';

describe('service worker generation', () => {
  it('precaches the app shell and built assets, but not source maps or html', () => {
    const list = buildPrecacheList([
      'assets/index-abc.js',
      'assets/index-abc.js.map',
      'assets/index-def.css',
      'index.html',
      'sw.js',
    ]);
    expect(list).toContain('/');
    expect(list).toContain('/manifest.webmanifest');
    expect(list).toContain('/assets/index-abc.js');
    expect(list).toContain('/assets/index-def.css');
    expect(list).not.toContain('/assets/index-abc.js.map');
    expect(list).not.toContain('/index.html');
  });

  it('produces valid JavaScript whose cache name changes with the build', () => {
    const first = buildServiceWorkerSource(['/', '/assets/a.js']);
    const second = buildServiceWorkerSource(['/', '/assets/b.js']);
    expect(() => new Function(first)).not.toThrow();
    const cacheName = (source: string) => /CACHE_PREFIX \+ "([0-9a-f]+)"/.exec(source)?.[1];
    expect(cacheName(first)).toBeTruthy();
    expect(cacheName(first)).not.toBe(cacheName(second));
    expect(first).toContain("url.pathname.startsWith('/api/')");
  });
});
