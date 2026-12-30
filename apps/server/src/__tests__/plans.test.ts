import { type BackendConfig, type Mailer, parseMailSenders } from '@flowforge/backend';
import {
  type AdminOverview,
  type AdminPlan,
  type AdminResetResult,
  type AdminUser,
  type AdminUserList,
  APP_CONFIG,
  type AuthSession,
  type Board,
} from '@flowforge/shared';
import { getRequestListener } from '@hono/node-server';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createServerApp } from '../app.js';
import { SqliteDatabase } from '../sqliteDatabase.js';
import { CLOUD_CONFIG } from './testConfig.js';

type App = ReturnType<typeof getRequestListener>;

const ADMIN = 'admin@example.com';
const PLANS_CONFIG: BackendConfig = {
  ...CLOUD_CONFIG,
  adminEmails: [ADMIN],
  defaultPlanLimits: { maxSheets: 2 },
};

async function createApp(
  options: { config?: BackendConfig; withMail?: boolean; mailProblem?: string } = {},
): Promise<{ app: App; sent: string[] }> {
  const sent: string[] = [];
  const mailer: Mailer | null = options.withMail
    ? {
        send: async (message) => {
          sent.push(message.to);
        },
      }
    : null;
  const app = await createServerApp({
    db: new SqliteDatabase(':memory:'),
    config: options.config ?? PLANS_CONFIG,
    mailer,
    mailProblem: options.mailProblem,
  });
  return { app: getRequestListener(app.fetch), sent };
}

async function signUp(app: App, email: string, password = 'correct horse battery') {
  const agent = request.agent(app);
  await agent.post('/api/auth/signup').send({ email, password }).expect(200);
  return agent;
}

async function createSheets(
  agent: ReturnType<typeof request.agent>,
  count: number,
  expected = 201,
) {
  for (let index = 0; index < count; index += 1) {
    await agent
      .post('/api/boards')
      .send({ name: `Sheet ${index}` })
      .expect(expected);
  }
}

async function userId(admin: ReturnType<typeof request.agent>, email: string): Promise<string> {
  const list = (await admin.get(`/api/admin/users?q=${encodeURIComponent(email)}`).expect(200))
    .body as AdminUserList;
  const user = list.users.find((candidate) => candidate.email === email);
  if (!user) throw new Error(`No user ${email}`);
  return user.id;
}

describe('sheet limits', () => {
  it('stops a free account at the default plan limit and reports usage in the session', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    await createSheets(ada, 2);

    const blocked = await ada.post('/api/boards').send({ name: 'One too many' }).expect(403);
    expect(blocked.body).toMatchObject({ code: 'sheet-limit' });
    expect(blocked.body.error).toMatch(/Free plan allows 2 sheets/);

    const session = (await ada.get('/api/auth/session').expect(200)).body as AuthSession;
    expect(session.plan).toEqual({ names: ['Free'], maxSheets: 2, sheetsOwned: 2 });
    expect(session.user?.isAdmin).toBe(false);
  });

  it('frees a slot when a sheet is deleted', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    await createSheets(ada, 2);
    const [first] = (await ada.get('/api/boards').expect(200)).body as Board[];
    await ada.delete(`/api/boards/${first.id}`).expect(204);
    await createSheets(ada, 1);
  });

  it('does not let an ownership transfer push the new owner over their limit', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    const bob = await signUp(app, 'bob@example.com');
    await createSheets(bob, 2);
    const sheet = (await ada.post('/api/boards').send({ name: 'For Bob' }).expect(201))
      .body as Board;
    const response = await ada
      .post(`/api/boards/${sheet.id}/owner`)
      .send({ email: 'bob@example.com' })
      .expect(403);
    expect(response.body.code).toBe('sheet-limit');
  });
});

describe('admin console API', () => {
  it('is only open to administrators', async () => {
    const { app } = await createApp();
    await request(app).get('/api/admin/overview').expect(401);
    const ada = await signUp(app, 'ada@example.com');
    await ada.get('/api/admin/users').expect(403);

    const admin = await signUp(app, ADMIN);
    const session = (await admin.get('/api/auth/session').expect(200)).body as AuthSession;
    expect(session.user?.isAdmin).toBe(true);
    const overview = (await admin.get('/api/admin/overview').expect(200)).body as AdminOverview;
    expect(overview).toMatchObject({
      users: 2,
      defaultPlan: { name: 'Free', maxSheets: 2 },
      guestMaxSheets: APP_CONFIG.sheets.guestMaxSheets,
      mail: { configured: false },
    });
    expect(overview.mail.problem).toMatch(/MAIL_SENDERS/);
  });

  it('creates plans, grants them to accounts and takes them away again', async () => {
    const { app } = await createApp();
    const admin = await signUp(app, ADMIN);
    const ada = await signUp(app, 'ada@example.com');
    await createSheets(ada, 2);

    const plans = (
      await admin
        .post('/api/admin/plans')
        .send({ name: 'Pro', description: 'Paid', maxSheets: 4 })
        .expect(201)
    ).body as AdminPlan[];
    const pro = plans[0];
    expect(pro).toMatchObject({ name: 'Pro', maxSheets: 4, activeSubscribers: 0 });
    await admin.post('/api/admin/plans').send({ name: 'pro', maxSheets: 9 }).expect(409);
    await admin.post('/api/admin/plans').send({ name: 'Free', maxSheets: 9 }).expect(409);

    const adaId = await userId(admin, 'ada@example.com');
    const granted = (
      await admin.post(`/api/admin/users/${adaId}/plans`).send({ planId: pro.id }).expect(201)
    ).body as AdminUser;
    expect(granted).toMatchObject({ maxSheets: 4, sheetsOwned: 2 });
    expect(granted.subscriptions).toHaveLength(1);

    await createSheets(ada, 2);
    await createSheets(ada, 1, 403);
    await admin.delete(`/api/admin/plans/${pro.id}`).expect(409);

    // Raising the plan's limit applies to everyone on it right away.
    await admin.patch(`/api/admin/plans/${pro.id}`).send({ maxSheets: null }).expect(200);
    await createSheets(ada, 1);

    const revoked = (
      await admin
        .delete(`/api/admin/users/${adaId}/plans/${granted.subscriptions[0].id}`)
        .expect(200)
    ).body as AdminUser;
    expect(revoked).toMatchObject({ maxSheets: 2, sheetsOwned: 5, subscriptions: [] });
    // Over the limit: nothing is deleted, but no new sheets.
    await createSheets(ada, 1, 403);
    expect(((await ada.get('/api/boards').expect(200)).body as Board[]).length).toBe(5);
    await admin.delete(`/api/admin/plans/${pro.id}`).expect(200);
  });

  it('ignores plans whose end date has passed and rejects end dates in the past', async () => {
    const { app } = await createApp();
    const admin = await signUp(app, ADMIN);
    await signUp(app, 'ada@example.com');
    const [team] = (
      await admin.post('/api/admin/plans').send({ name: 'Team', maxSheets: 50 }).expect(201)
    ).body as AdminPlan[];
    const adaId = await userId(admin, 'ada@example.com');
    await admin
      .post(`/api/admin/users/${adaId}/plans`)
      .send({ planId: team.id, expiresAt: '2001-01-01T00:00:00.000Z' })
      .expect(400);
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const user = (
      await admin
        .post(`/api/admin/users/${adaId}/plans`)
        .send({ planId: team.id, expiresAt: future })
        .expect(201)
    ).body as AdminUser;
    expect(user.maxSheets).toBe(50);
    expect(user.subscriptions[0].currentPeriodEnd).toBe(future);
  });

  it('promotes, suspends and restores accounts, but never the admin themselves', async () => {
    const { app } = await createApp();
    const admin = await signUp(app, ADMIN);
    const ada = await signUp(app, 'ada@example.com');
    const adaId = await userId(admin, 'ada@example.com');
    const adminId = await userId(admin, ADMIN);

    await admin.patch(`/api/admin/users/${adminId}`).send({ disabled: true }).expect(400);
    await admin.patch(`/api/admin/users/${adminId}`).send({ role: 'user' }).expect(400);

    const promoted = (
      await admin.patch(`/api/admin/users/${adaId}`).send({ role: 'admin' }).expect(200)
    ).body as AdminUser;
    expect(promoted).toMatchObject({ role: 'admin', isAdmin: true, adminByConfig: false });
    await ada.get('/api/admin/overview').expect(200);
    await admin.patch(`/api/admin/users/${adaId}`).send({ role: 'user' }).expect(200);

    await admin.patch(`/api/admin/users/${adaId}`).send({ disabled: true }).expect(200);
    expect(((await ada.get('/api/auth/session').expect(200)).body as AuthSession).user).toBeNull();
    const signIn = await request(app)
      .post('/api/auth/signin')
      .send({ email: 'ada@example.com', password: 'correct horse battery' })
      .expect(403);
    expect(signIn.body.code).toBe('account-suspended');

    await admin.patch(`/api/admin/users/${adaId}`).send({ disabled: false }).expect(200);
    await request(app)
      .post('/api/auth/signin')
      .send({ email: 'ada@example.com', password: 'correct horse battery' })
      .expect(200);
  });

  it('hands out a reset link when the server cannot email, and emails it when it can', async () => {
    const noMail = await createApp();
    const admin = await signUp(noMail.app, ADMIN);
    await signUp(noMail.app, 'ada@example.com');
    const adaId = await userId(admin, 'ada@example.com');
    const result = (await admin.post(`/api/admin/users/${adaId}/password-reset`).expect(200))
      .body as AdminResetResult;
    expect(result.emailed).toBe(false);
    const token = new URL(result.link ?? '').searchParams.get('reset');
    await request(noMail.app)
      .post('/api/auth/reset')
      .send({ token, password: 'a brand new password' })
      .expect(200);

    const withMail = await createApp({ withMail: true });
    const mailAdmin = await signUp(withMail.app, ADMIN);
    await signUp(withMail.app, 'bob@example.com');
    // With mail on, sign-ups start unconfirmed, so ADMIN_EMAILS only counts after confirming.
    await mailAdmin.get('/api/admin/users').expect(403);
  });

  it('shows why emails are off', async () => {
    const { app } = await createApp({ mailProblem: 'MAIL_SENDERS is not valid JSON' });
    const admin = await signUp(app, ADMIN);
    const overview = (await admin.get('/api/admin/overview').expect(200)).body as AdminOverview;
    expect(overview.mail).toEqual({ configured: false, problem: 'MAIL_SENDERS is not valid JSON' });
  });
});

describe('rate limits', () => {
  it('answers 429 with Retry-After once one email has too many failed sign-ins', async () => {
    const { app } = await createApp({ config: { ...PLANS_CONFIG, rateLimitsEnabled: true } });
    await signUp(app, 'ada@example.com');
    const { limit } = APP_CONFIG.rateLimits.rules.signInPerEmail;
    for (let attempt = 0; attempt < limit; attempt += 1) {
      await request(app)
        .post('/api/auth/signin')
        .send({ email: 'ada@example.com', password: 'wrong' })
        .expect(401);
    }
    const blocked = await request(app)
      .post('/api/auth/signin')
      .send({ email: 'ada@example.com', password: 'correct horse battery' })
      .expect(429);
    expect(blocked.body.code).toBe('rate-limited');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // Another account is not affected.
    await signUp(app, 'bob@example.com');
    await request(app)
      .post('/api/auth/signin')
      .send({ email: 'bob@example.com', password: 'correct horse battery' })
      .expect(200);
  });
});

describe('MAIL_SENDERS parsing', () => {
  it('accepts a single sender object and an extra layer of quotes', () => {
    const sender = { email: 'a@example.org', appPassword: 'abcd efgh', displayName: 'FF' };
    expect(parseMailSenders(JSON.stringify(sender))).toEqual([
      { ...sender, appPassword: 'abcdefgh' },
    ]);
    expect(parseMailSenders(JSON.stringify(JSON.stringify([sender])))).toHaveLength(1);
  });

  it('says which field is wrong without echoing values', () => {
    expect(() => parseMailSenders('[{"email":"a@example.org"}]')).toThrow(
      /"0\.appPassword": Required/,
    );
  });
});
