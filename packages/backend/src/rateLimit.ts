import { APP_CONFIG, type RateLimitName, type RateLimitRule } from '@flowforge/shared';
import type { Context } from 'hono';

import type { SqlDatabase } from './db/types.js';
import { HttpError } from './errors.js';

/** Share of requests that also delete expired counters (keeps the table small without a cron). */
const PRUNE_CHANCE = 0.02;

export type RateLimitRules = Record<RateLimitName, RateLimitRule>;

function describeWait(seconds: number): string {
  if (seconds < 90) {
    return 'a minute';
  }
  return `${Math.ceil(seconds / 60)} minutes`;
}

/**
 * Fixed-window counters stored in the database, so every Worker instance shares them (an
 * in-memory counter would reset per instance). One upsert per counted request; only the routes
 * worth protecting (sign-in, emails, sheet creation…) are counted.
 */
export class RateLimiter {
  private readonly db: SqlDatabase;
  private readonly enabled: boolean;
  private readonly rules: RateLimitRules;

  constructor(db: SqlDatabase, options: { enabled: boolean; rules?: RateLimitRules }) {
    this.db = db;
    this.enabled = options.enabled;
    this.rules = options.rules ?? APP_CONFIG.rateLimits.rules;
  }

  /** Counts one request by `client` against `name`; throws 429 once over the limit. */
  async hit(name: RateLimitName, client: string): Promise<void> {
    if (!this.enabled) {
      return;
    }
    const rule = this.rules[name];
    const now = Date.now();
    const windowMs = rule.windowSeconds * 1000;
    const window = Math.floor(now / windowMs);
    const expiresAt = (window + 1) * windowMs;
    const row = await this.db.first<{ count: number }>(
      `INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET count = count + 1
       RETURNING count`,
      [`${name}:${client.toLowerCase()}:${window}`, expiresAt],
    );
    if (Math.random() < PRUNE_CHANCE) {
      await this.db.run('DELETE FROM rate_limits WHERE expires_at < ?', [now]);
    }
    if ((row?.count ?? 0) > rule.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((expiresAt - now) / 1000));
      throw new HttpError(
        429,
        `Too many attempts. Try again in ${describeWait(retryAfterSeconds)}.`,
        {
          code: 'rate-limited',
          retryAfterSeconds,
        },
      );
    }
  }
}

/**
 * The caller's IP address. On Cloudflare, CF-Connecting-IP is set by Cloudflare and cannot be
 * forged; the other headers are only trustworthy behind a reverse proxy that sets them.
 */
export function clientAddress(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  return c.req.header('cf-connecting-ip') || forwarded || c.req.header('x-real-ip') || 'unknown';
}
