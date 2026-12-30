import {
  type AccountPlan,
  type AdminPlan,
  type AdminPlanInput,
  type AdminPlanUpdate,
  type AdminSubscription,
  APP_CONFIG,
  type PlanLimits,
} from '@flowforge/shared';

import type { SqlDatabase } from '../db/types.js';
import { HttpError } from '../errors.js';

/**
 * Plans, the subscriptions that give them to accounts, and the resulting limits ("entitlements").
 *
 * Every account has the default plan from appConfig.ts. Extra plans come from `subscriptions`
 * rows: granted by an admin today (provider 'manual'), by payment webhooks later. An account may
 * hold several at once; for each limit the most generous one wins.
 */

/** Statuses that still give access (past_due = renewal failed, still in the provider's grace period). */
const LIVE_STATUSES = "('active', 'trialing', 'past_due')";

interface PlanRow {
  id: string;
  name: string;
  description: string;
  max_sheets: number | null;
  created_at: string;
}

interface SubscriptionRow {
  id: string;
  plan_id: string;
  plan_name: string;
  max_sheets: number | null;
  provider: string;
  status: string;
  current_period_end: string | null;
  created_at: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

/** null (unlimited) beats any number. */
function moreGenerous(a: number | null, b: number | null): number | null {
  if (a === null || b === null) {
    return null;
  }
  return Math.max(a, b);
}

function toSubscription(row: SubscriptionRow): AdminSubscription {
  return {
    id: row.id,
    planId: row.plan_id,
    planName: row.plan_name,
    provider: row.provider,
    status: row.status,
    currentPeriodEnd: row.current_period_end,
    createdAt: row.created_at,
  };
}

export class PlanRepository {
  private readonly db: SqlDatabase;
  private readonly defaultLimits: PlanLimits;

  constructor(db: SqlDatabase, defaultLimits: PlanLimits = APP_CONFIG.defaultPlan.limits) {
    this.db = db;
    this.defaultLimits = defaultLimits;
  }

  get defaultMaxSheets(): number | null {
    return this.defaultLimits.maxSheets;
  }

  /* ---------- Plans ---------- */

  async listPlans(): Promise<AdminPlan[]> {
    const rows = await this.db.all<PlanRow & { subscribers: number }>(
      `SELECT p.*,
         (SELECT COUNT(DISTINCT s.user_id) FROM subscriptions s
          WHERE s.plan_id = p.id AND s.status IN ${LIVE_STATUSES}
            AND (s.current_period_end IS NULL OR s.current_period_end > ?)) AS subscribers
       FROM plans p ORDER BY p.created_at ASC`,
      [nowIso()],
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      maxSheets: row.max_sheets,
      activeSubscribers: row.subscribers,
      createdAt: row.created_at,
    }));
  }

  private async assertNameFree(name: string, exceptId: string | null): Promise<void> {
    const clash = await this.db.first<{ id: string }>(
      'SELECT id FROM plans WHERE LOWER(name) = LOWER(?) AND id != ?',
      [name, exceptId ?? ''],
    );
    if (clash || name.toLowerCase() === APP_CONFIG.defaultPlan.name.toLowerCase()) {
      throw new HttpError(409, `A plan named “${name}” already exists.`);
    }
  }

  async createPlan(input: AdminPlanInput): Promise<void> {
    await this.assertNameFree(input.name, null);
    const now = nowIso();
    await this.db.run(
      'INSERT INTO plans (id, name, description, max_sheets, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), input.name, input.description, input.maxSheets, now, now],
    );
  }

  async updatePlan(planId: string, changes: AdminPlanUpdate): Promise<void> {
    await this.requirePlan(planId);
    if (changes.name !== undefined) {
      await this.assertNameFree(changes.name, planId);
    }
    // Column names are fixed here; only the values come from the request.
    const fields: Array<[column: string, value: string | number | null | undefined]> = [
      ['name', changes.name],
      ['description', changes.description],
      ['max_sheets', changes.maxSheets],
    ];
    const changed = fields.filter(([, value]) => value !== undefined);
    if (changed.length === 0) {
      return;
    }
    await this.db.run(
      `UPDATE plans SET ${changed.map(([column]) => `${column} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      [...changed.map(([, value]) => value as string | number | null), nowIso(), planId],
    );
  }

  /** Only plans nobody has any more; their expired / cancelled subscription rows go with them. */
  async deletePlan(planId: string): Promise<void> {
    await this.requirePlan(planId);
    const live = await this.db.first<{ count: number }>(
      `SELECT COUNT(*) AS count FROM subscriptions WHERE plan_id = ? AND status IN ${LIVE_STATUSES}
         AND (current_period_end IS NULL OR current_period_end > ?)`,
      [planId, nowIso()],
    );
    if ((live?.count ?? 0) > 0) {
      throw new HttpError(409, 'Accounts still have this plan. Remove it from them first.');
    }
    await this.db.batch([
      { sql: 'DELETE FROM subscriptions WHERE plan_id = ?', params: [planId] },
      { sql: 'DELETE FROM plans WHERE id = ?', params: [planId] },
    ]);
  }

  private async requirePlan(planId: string): Promise<PlanRow> {
    const row = await this.db.first<PlanRow>('SELECT * FROM plans WHERE id = ?', [planId]);
    if (!row) {
      throw new HttpError(404, 'That plan does not exist.');
    }
    return row;
  }

  /* ---------- Subscriptions ---------- */

  /** Subscriptions that give access now, oldest first. */
  async liveSubscriptions(userId: string): Promise<AdminSubscription[]> {
    return (await this.liveSubscriptionRows(userId)).map(toSubscription);
  }

  private async liveSubscriptionRows(userId: string): Promise<SubscriptionRow[]> {
    return this.db.all<SubscriptionRow>(
      `SELECT s.id, s.plan_id, p.name AS plan_name, p.max_sheets, s.provider, s.status,
         s.current_period_end, s.created_at
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status IN ${LIVE_STATUSES}
         AND (s.current_period_end IS NULL OR s.current_period_end > ?)
       ORDER BY s.created_at ASC`,
      [userId, nowIso()],
    );
  }

  /** An admin gives an account a plan, optionally until `expiresAt`. */
  async grantPlan(
    userId: string,
    planId: string,
    expiresAt: string | null,
    grantedBy: string,
  ): Promise<void> {
    await this.requirePlan(planId);
    const now = nowIso();
    await this.db.run(
      `INSERT INTO subscriptions (id, user_id, plan_id, provider, status, current_period_end, granted_by, created_at, updated_at)
       VALUES (?, ?, ?, 'manual', 'active', ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, planId, expiresAt, grantedBy, now, now],
    );
  }

  /**
   * Ends a plan an admin granted. Paid subscriptions are left alone: cancelling them here would not
   * stop the provider from charging, so they are cancelled at the provider, which tells us.
   */
  async revokeManualSubscription(userId: string, subscriptionId: string): Promise<void> {
    const row = await this.db.first<{ provider: string }>(
      'SELECT provider FROM subscriptions WHERE id = ? AND user_id = ?',
      [subscriptionId, userId],
    );
    if (!row) {
      throw new HttpError(404, 'That plan is not on this account.');
    }
    if (row.provider !== 'manual') {
      throw new HttpError(409, `This plan is paid through ${row.provider}; cancel it there.`);
    }
    await this.db.run("UPDATE subscriptions SET status = 'canceled', updated_at = ? WHERE id = ?", [
      nowIso(),
      subscriptionId,
    ]);
  }

  /* ---------- Entitlements ---------- */

  async countOwnedSheets(userId: string): Promise<number> {
    const row = await this.db.first<{ count: number }>(
      'SELECT COUNT(*) AS count FROM boards WHERE owner_id = ?',
      [userId],
    );
    return row?.count ?? 0;
  }

  async accountPlan(userId: string): Promise<AccountPlan> {
    const subscriptions = await this.liveSubscriptionRows(userId);
    let maxSheets = this.defaultLimits.maxSheets;
    for (const subscription of subscriptions) {
      maxSheets = moreGenerous(maxSheets, subscription.max_sheets);
    }
    const names = [APP_CONFIG.defaultPlan.name, ...new Set(subscriptions.map((s) => s.plan_name))];
    return { names, maxSheets, sheetsOwned: await this.countOwnedSheets(userId) };
  }

  /**
   * Throws 403 unless the account may own `adding` more sheets. Sheets over the limit (after a plan
   * ends) are never deleted; the account just cannot add more until it is under the limit again.
   */
  async assertCanOwnMoreSheets(userId: string, adding = 1, whose = 'Your'): Promise<void> {
    const plan = await this.accountPlan(userId);
    if (plan.maxSheets === null || plan.sheetsOwned + adding <= plan.maxSheets) {
      return;
    }
    const planLabel = plan.names.length === 1 ? `${plan.names[0]} plan` : 'plan';
    throw new HttpError(
      403,
      `${whose} ${planLabel} allows ${plan.maxSheets} sheet${plan.maxSheets === 1 ? '' : 's'}` +
        ` (${plan.sheetsOwned} in use). Delete a sheet or ask the administrator for a bigger plan.`,
      { code: 'sheet-limit' },
    );
  }
}
