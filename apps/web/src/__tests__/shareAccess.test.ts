import type { CreateBoardInput } from '@flowforge/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildShareQuery,
  expiryFromPreset,
  isGrantExpired,
  parseShareQuery,
  readShareDefault,
  readSheetGrants,
  unwrapSharePayload,
  wrapSharePayload,
  writeShareDefault,
  writeSheetGrants,
} from '@/lib/shareAccess';
import {
  buildCompressedShareUrl,
  parseSharedLinkFromHash,
  parseSharedStateFromHash,
} from '@/lib/shareUrl';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const NOW = new Date('2026-03-10T12:00:00.000Z');
const sheet: CreateBoardInput = { name: 'Payments', nodes: [], edges: [] };

describe('share expiry', () => {
  it('turns presets into timestamps', () => {
    expect(expiryFromPreset('never', NOW)).toBeNull();
    expect(expiryFromPreset('1d', NOW)).toBe('2026-03-11T12:00:00.000Z');
    expect(expiryFromPreset('7d', NOW)).toBe('2026-03-17T12:00:00.000Z');
    expect(expiryFromPreset('30d', NOW)).toBe('2026-04-09T12:00:00.000Z');
  });

  it('ends a custom date at the end of that local day and rejects past or missing dates', () => {
    const expires = new Date(expiryFromPreset('custom', NOW, '2026-04-01') ?? '');
    expect([expires.getFullYear(), expires.getMonth(), expires.getDate()]).toEqual([2026, 3, 1]);
    expect(expires.getHours()).toBe(23);
    expect(() => expiryFromPreset('custom', NOW, '')).toThrow(/expiry date/);
    expect(() => expiryFromPreset('custom', NOW, '2020-01-01')).toThrow(/future/);
  });

  it('knows when a grant has expired', () => {
    const grant = { permission: 'view' as const, expiresAt: '2026-03-10T12:00:00.000Z' };
    expect(isGrantExpired(grant, NOW.getTime() - 1)).toBe(false);
    expect(isGrantExpired(grant, NOW.getTime())).toBe(true);
    expect(isGrantExpired({ permission: 'edit', expiresAt: null }, NOW.getTime())).toBe(false);
    expect(isGrantExpired(null, NOW.getTime())).toBe(false);
  });
});

describe('share payloads', () => {
  it('wraps a sheet with its grant and reads it back', () => {
    const grant = { permission: 'comment' as const, expiresAt: '2026-03-17T12:00:00.000Z' };
    const wrapped = JSON.parse(JSON.stringify(wrapSharePayload(sheet, grant, NOW)));
    expect(unwrapSharePayload(wrapped)).toEqual({ board: sheet, grant });
  });

  it('keeps old links (a bare sheet) working as editable copies', () => {
    expect(unwrapSharePayload(sheet)).toEqual({ board: sheet, grant: null });
  });

  it('rejects damaged payloads', () => {
    expect(() => unwrapSharePayload({ v: 2, board: sheet })).toThrow(/newer or damaged/);
    expect(() => unwrapSharePayload({ nodes: [] })).toThrow(/does not contain a sheet/);
  });

  it('round-trips through a compressed #state link', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://app.test' } });
    const grant = { permission: 'view' as const, expiresAt: null };
    const url = await buildCompressedShareUrl(sheet, grant);
    const hash = url.slice('https://app.test/'.length);
    const link = await parseSharedLinkFromHash(hash);
    expect(link?.grant).toEqual(grant);
    expect(link?.board).toMatchObject({ name: 'Payments' });
    expect(await parseSharedStateFromHash(hash)).toMatchObject({ name: 'Payments' });
    const legacy = await parseSharedLinkFromHash(
      (await buildCompressedShareUrl(sheet)).slice('https://app.test/'.length),
    );
    expect(legacy?.grant).toBeNull();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
});

describe('server-mode share query', () => {
  it('round-trips permission and expiry', () => {
    const grant = { permission: 'comment' as const, expiresAt: '2026-03-17T12:00:00.000Z' };
    const query = buildShareQuery(grant);
    expect(query).toContain('mode=view');
    expect(parseShareQuery(new URLSearchParams(query))).toEqual(grant);
    expect(buildShareQuery({ permission: 'edit', expiresAt: null })).toBe('access=edit');
  });

  it('leaves legacy view links alone and treats tampered values as view-only', () => {
    expect(parseShareQuery(new URLSearchParams('mode=view'))).toBeNull();
    expect(parseShareQuery(new URLSearchParams('access=owner'))).toEqual({
      permission: 'view',
      expiresAt: null,
    });
  });
});

describe('stored grants and defaults', () => {
  it('stores grants per sheet and ignores invalid entries', () => {
    const storage = memoryStorage();
    writeSheetGrants(storage, { a: { permission: 'view', expiresAt: null } });
    storage.setItem(
      'flowforge:sheetShareGrants',
      JSON.stringify({ a: { permission: 'view', expiresAt: null }, b: { permission: 'admin' } }),
    );
    expect(readSheetGrants(storage)).toEqual({ a: { permission: 'view', expiresAt: null } });
  });

  it('remembers a per-sheet default permission', () => {
    const storage = memoryStorage();
    expect(readShareDefault(storage, 'sheet-1')).toEqual({ permission: 'view', expiry: 'never' });
    writeShareDefault(storage, 'sheet-1', { permission: 'comment', expiry: '7d' });
    expect(readShareDefault(storage, 'sheet-1')).toEqual({ permission: 'comment', expiry: '7d' });
    expect(readShareDefault(storage, 'sheet-2')).toEqual({ permission: 'view', expiry: 'never' });
  });
});
