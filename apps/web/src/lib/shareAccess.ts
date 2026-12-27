import { type CreateBoardInput, CreateBoardInputSchema } from '@flowforge/shared';
import { z } from 'zod';

/**
 * Share-link permissions and expiry.
 *
 * FlowForge has no accounts, so these limits are enforced by the app that opens the link, not by
 * a server: someone who edits the link (or the browser storage) can remove them. The UI says so.
 */

export const SHARE_PERMISSIONS = ['view', 'comment', 'edit'] as const;
export type SharePermission = (typeof SHARE_PERMISSIONS)[number];

export const SHARE_PERMISSION_LABELS: Record<SharePermission, string> = {
  view: 'Can view',
  comment: 'Can comment',
  edit: 'Can edit',
};

export const SHARE_PERMISSION_HINTS: Record<SharePermission, string> = {
  view: 'Read-only canvas. Comments are visible but cannot be added.',
  comment: 'Read-only canvas, but people can add and resolve comments.',
  edit: 'Opens as a normal, editable sheet (same as links before permissions existed).',
};

export const EXPIRY_PRESETS = ['never', '1d', '7d', '30d', 'custom'] as const;
export type ExpiryPreset = (typeof EXPIRY_PRESETS)[number];

export const EXPIRY_PRESET_LABELS: Record<ExpiryPreset, string> = {
  never: 'Never expires',
  '1d': '1 day',
  '7d': '7 days',
  '30d': '30 days',
  custom: 'Custom date…',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const PRESET_DAYS: Record<Exclude<ExpiryPreset, 'never' | 'custom'>, number> = {
  '1d': 1,
  '7d': 7,
  '30d': 30,
};

const ShareGrantSchema = z.object({
  permission: z.enum(SHARE_PERMISSIONS),
  /** ISO timestamp after which the link no longer opens; null = never. */
  expiresAt: z.string().datetime().nullable(),
});
export type ShareGrant = z.infer<typeof ShareGrantSchema>;

/**
 * Turns an expiry choice into an ISO timestamp. A custom date (`YYYY-MM-DD`) expires at the end
 * of that day in the sharer's time zone. Returns null for "never" and throws for a bad date.
 */
export function expiryFromPreset(
  preset: ExpiryPreset,
  now: Date,
  customDate?: string,
): string | null {
  if (preset === 'never') return null;
  if (preset === 'custom') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(customDate ?? '');
    if (!match) throw new Error('Pick an expiry date.');
    const end = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999);
    if (Number.isNaN(end.getTime())) throw new Error('Pick a valid expiry date.');
    if (end.getTime() <= now.getTime()) throw new Error('The expiry date must be in the future.');
    return end.toISOString();
  }
  return new Date(now.getTime() + PRESET_DAYS[preset] * DAY_MS).toISOString();
}

export function isGrantExpired(grant: ShareGrant | null, now: number): boolean {
  if (!grant?.expiresAt) return false;
  const expires = Date.parse(grant.expiresAt);
  return Number.isNaN(expires) || expires <= now;
}

export function isCanvasReadOnlyFor(permission: SharePermission): boolean {
  return permission !== 'edit';
}

export function canCommentWith(permission: SharePermission): boolean {
  return permission !== 'view';
}

/* ---------- Static (no-backend) links: the grant travels inside the compressed payload ---------- */

export interface SharePayloadV2 {
  v: 2;
  sharedAt: string;
  grant: ShareGrant;
  board: CreateBoardInput;
}

const SharePayloadV2Schema = z.object({
  v: z.literal(2),
  sharedAt: z.string(),
  grant: ShareGrantSchema,
  board: z.unknown(),
});

export function wrapSharePayload(
  board: CreateBoardInput,
  grant: ShareGrant,
  now: Date,
): SharePayloadV2 {
  return { v: 2, sharedAt: now.toISOString(), grant, board };
}

export interface SharedLink {
  board: CreateBoardInput;
  /** null for links made before permissions existed: they open as an editable copy, as before. */
  grant: ShareGrant | null;
}

/** Reads either a legacy payload (the board itself) or a v2 payload with a grant. */
export function unwrapSharePayload(raw: unknown): SharedLink {
  const wrapped = SharePayloadV2Schema.safeParse(raw);
  if (wrapped.success) {
    return { board: wrapped.data.board as CreateBoardInput, grant: wrapped.data.grant };
  }
  if (raw && typeof raw === 'object' && 'v' in raw) {
    throw new Error('This share link was made by a newer or damaged version of FlowForge.');
  }
  // Legacy links were never validated here; keep that so old links keep opening exactly as before.
  const legacy = CreateBoardInputSchema.pick({ name: true }).safeParse(raw);
  if (!legacy.success) throw new Error('The share link does not contain a sheet.');
  return { board: raw as CreateBoardInput, grant: null };
}

/* ---------- Server-mode links: the grant travels in the query string ---------- */

const ACCESS_PARAM = 'access';
const EXPIRES_PARAM = 'exp';

/** Query parameters for a server-mode share link (`?mode=view&access=comment&exp=…`). */
export function buildShareQuery(grant: ShareGrant): string {
  const params = new URLSearchParams();
  if (isCanvasReadOnlyFor(grant.permission)) params.set('mode', 'view');
  params.set(ACCESS_PARAM, grant.permission);
  if (grant.expiresAt) params.set(EXPIRES_PARAM, grant.expiresAt);
  return params.toString();
}

/**
 * Reads a grant from the query string. Links without `access` (including legacy `?mode=view`
 * links, which keep allowing comments) return null so they behave exactly as before.
 */
export function parseShareQuery(params: URLSearchParams): ShareGrant | null {
  const permission = params.get(ACCESS_PARAM);
  if (!permission) return null;
  const parsed = ShareGrantSchema.safeParse({
    permission,
    expiresAt: params.get(EXPIRES_PARAM) || null,
  });
  // A tampered/unknown value falls back to the most restrictive access rather than full edit.
  if (!parsed.success) return { permission: 'view', expiresAt: null };
  return parsed.data;
}

/* ---------- Browser-stored grants for shared copies, and per-sheet sharing defaults ---------- */

const SHEET_GRANTS_KEY = 'flowforge:sheetShareGrants';
const SHARE_DEFAULTS_KEY = 'flowforge:sheetShareDefaults';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function readJsonRecord(storage: StorageLike, key: string): Record<string, unknown> {
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch (error) {
    console.warn(`Ignoring unreadable ${key}`, error);
    return {};
  }
}

function writeJsonRecord(storage: StorageLike, key: string, value: Record<string, unknown>): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn(`Could not save ${key}`, error);
  }
}

/** Grants for sheets that were opened from a share link, keyed by the local copy's id. */
export function readSheetGrants(storage: StorageLike): Record<string, ShareGrant> {
  const grants: Record<string, ShareGrant> = {};
  for (const [boardId, value] of Object.entries(readJsonRecord(storage, SHEET_GRANTS_KEY))) {
    const parsed = ShareGrantSchema.safeParse(value);
    if (parsed.success) grants[boardId] = parsed.data;
  }
  return grants;
}

export function writeSheetGrants(storage: StorageLike, grants: Record<string, ShareGrant>): void {
  writeJsonRecord(storage, SHEET_GRANTS_KEY, grants);
}

const ShareDefaultSchema = z.object({
  permission: z.enum(SHARE_PERMISSIONS),
  expiry: z.enum(EXPIRY_PRESETS),
});
export type ShareDefault = z.infer<typeof ShareDefaultSchema>;

export const FALLBACK_SHARE_DEFAULT: ShareDefault = { permission: 'view', expiry: 'never' };

export function readShareDefault(storage: StorageLike, boardId: string): ShareDefault {
  const parsed = ShareDefaultSchema.safeParse(readJsonRecord(storage, SHARE_DEFAULTS_KEY)[boardId]);
  return parsed.success ? parsed.data : FALLBACK_SHARE_DEFAULT;
}

export function writeShareDefault(
  storage: StorageLike,
  boardId: string,
  value: ShareDefault,
): void {
  const all = readJsonRecord(storage, SHARE_DEFAULTS_KEY);
  writeJsonRecord(storage, SHARE_DEFAULTS_KEY, { ...all, [boardId]: value });
}

export function formatExpiry(expiresAt: string | null): string {
  if (!expiresAt) return 'never';
  return new Date(expiresAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
