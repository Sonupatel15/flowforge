import {
  AdminGrantPlanInputSchema,
  type AdminOverview,
  AdminPlanInputSchema,
  AdminPlanUpdateSchema,
  type AdminResetResult,
  AdminUpdateUserInputSchema,
  type AdminUser,
  type AdminUserList,
  APP_CONFIG,
} from '@flowforge/shared';
import { Hono } from 'hono';

import type { ListedUser, StoredUser } from '../auth/authRepository.js';
import { HttpError } from '../errors.js';
import { passwordResetEmail } from '../mail/mailer.js';
import {
  type AppContext,
  type AppEnv,
  appOrigin,
  getActor,
  isAdminByConfig,
  isAdminUser,
  runInBackground,
  type Services,
} from '../requestContext.js';
import { readJson } from './readJson.js';

const PAGE_SIZE = 50;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Site administration: accounts (role, suspension, plans, password resets) and plans.
 * Every route needs an administrator: role 'admin', or a confirmed address in ADMIN_EMAILS.
 */
export function createAdminRouter(services: Services): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const { auth, config, mailer, plans } = services;

  router.use('*', async (c, next) => {
    const user = c.get('user');
    if (!user) {
      throw new HttpError(401, 'Sign in first.');
    }
    if (!isAdminUser(user, config)) {
      throw new HttpError(403, 'Only administrators can do this.');
    }
    c.header('Cache-Control', 'no-store');
    await next();
  });

  function me(c: AppContext): StoredUser {
    return c.get('user') as StoredUser;
  }

  async function requireTarget(c: AppContext): Promise<StoredUser> {
    const user = await auth.findUserById(c.req.param('id') ?? '');
    if (!user) {
      throw new HttpError(404, 'That account does not exist.');
    }
    return user;
  }

  async function toAdminUser(user: ListedUser): Promise<AdminUser> {
    const plan = await plans.accountPlan(user.id);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      isAdmin: isAdminUser(user, config),
      adminByConfig: isAdminByConfig(user, config),
      disabled: user.disabled,
      emailVerified: user.emailVerified,
      hasPassword: user.passwordHash !== null,
      hasGoogle: user.googleSub !== null,
      createdAt: user.createdAt ?? '',
      lastSeenAt: user.lastSeenAt,
      sheetsOwned: user.sheetsOwned,
      maxSheets: plan.maxSheets,
      subscriptions: await plans.liveSubscriptions(user.id),
    };
  }

  /** The updated row, so the console can refresh just that account. */
  async function adminUserById(userId: string): Promise<AdminUser> {
    const user = await auth.findListedUser(userId);
    if (!user) {
      throw new HttpError(404, 'That account does not exist.');
    }
    return toAdminUser(user);
  }

  router.get('/overview', async (c) => {
    const sheets = await services.boards.db.first<{ count: number }>(
      'SELECT COUNT(*) AS count FROM boards',
    );
    const overview: AdminOverview = {
      mail: {
        configured: mailer !== null,
        problem: mailer
          ? null
          : (services.mailProblem ?? 'MAIL_SENDERS is not set on this deployment.'),
      },
      users: await auth.countUsers(),
      sheets: sheets?.count ?? 0,
      defaultPlan: { name: APP_CONFIG.defaultPlan.name, maxSheets: plans.defaultMaxSheets },
      guestMaxSheets: APP_CONFIG.sheets.guestMaxSheets,
      rateLimitsEnabled: config.rateLimitsEnabled ?? APP_CONFIG.rateLimits.enabled,
    };
    return c.json(overview);
  });

  /* ---------- Accounts ---------- */

  router.get('/users', async (c) => {
    const query = (c.req.query('q') ?? '').slice(0, 254);
    const offset = Math.max(0, Number.parseInt(c.req.query('offset') ?? '0', 10) || 0);
    const { users, total } = await auth.listUsers(query, offset, PAGE_SIZE);
    const list: AdminUserList = { users: await Promise.all(users.map(toAdminUser)), total };
    return c.json(list);
  });

  router.patch('/users/:id', async (c) => {
    const target = await requireTarget(c);
    const input = AdminUpdateUserInputSchema.parse(await readJson(c));
    // Keeps an admin from locking themselves out by accident.
    if (target.id === me(c).id && (input.disabled === true || input.role === 'user')) {
      throw new HttpError(
        400,
        'You cannot suspend your own account or remove your own admin role.',
      );
    }
    if (input.role !== undefined) {
      await auth.setRole(target.id, input.role);
    }
    if (input.disabled !== undefined) {
      await auth.setDisabled(target.id, input.disabled);
    }
    return c.json(await adminUserById(target.id));
  });

  router.post('/users/:id/plans', async (c) => {
    const target = await requireTarget(c);
    const input = AdminGrantPlanInputSchema.parse(await readJson(c));
    const expiresAt = input.expiresAt ? new Date(input.expiresAt).toISOString() : null;
    if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
      throw new HttpError(
        400,
        'Pick an end date in the future, or leave it empty for no end date.',
      );
    }
    await plans.grantPlan(target.id, input.planId, expiresAt, getActor(c) || me(c).email);
    return c.json(await adminUserById(target.id), 201);
  });

  router.delete('/users/:id/plans/:subscriptionId', async (c) => {
    const target = await requireTarget(c);
    await plans.revokeManualSubscription(target.id, c.req.param('subscriptionId'));
    return c.json(await adminUserById(target.id));
  });

  /** Confirms an address by hand, e.g. while the server cannot send the confirmation email. */
  router.post('/users/:id/verify-email', async (c) => {
    const target = await requireTarget(c);
    await auth.markEmailVerified(target.id);
    return c.json(await adminUserById(target.id));
  });

  router.post('/users/:id/sign-out', async (c) => {
    const target = await requireTarget(c);
    const keep = target.id === me(c).id ? c.get('sessionId') : null;
    const removed = await auth.deleteUserSessions(target.id, keep);
    return c.json({ removed });
  });

  /**
   * Emails the account a password-reset link. Without email the link comes back to the admin to
   * pass on privately; the person still picks their own password, so the admin never knows it.
   */
  router.post('/users/:id/password-reset', async (c) => {
    const target = await requireTarget(c);
    const validMs = mailer
      ? APP_CONFIG.auth.resetLinkMinutes * 60 * 1000
      : APP_CONFIG.auth.adminResetLinkHours * HOUR_MS;
    const token = await auth.createAuthToken(target.id, 'reset', validMs);
    const link = `${appOrigin(c, config)}/?reset=${encodeURIComponent(token)}`;
    let result: AdminResetResult;
    if (mailer) {
      runInBackground(c, mailer.send(passwordResetEmail(target.email, link)));
      result = { emailed: true, link: null };
    } else {
      result = { emailed: false, link };
    }
    return c.json(result);
  });

  /* ---------- Plans ---------- */

  router.get('/plans', async (c) => c.json(await plans.listPlans()));

  router.post('/plans', async (c) => {
    await plans.createPlan(AdminPlanInputSchema.parse(await readJson(c)));
    return c.json(await plans.listPlans(), 201);
  });

  router.patch('/plans/:id', async (c) => {
    await plans.updatePlan(c.req.param('id'), AdminPlanUpdateSchema.parse(await readJson(c)));
    return c.json(await plans.listPlans());
  });

  router.delete('/plans/:id', async (c) => {
    await plans.deletePlan(c.req.param('id'));
    return c.json(await plans.listPlans());
  });

  return router;
}
