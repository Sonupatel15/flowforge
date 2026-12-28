import type { BackendConfig, Mailer } from '@flowforge/backend';
import type { AuthSession, Board, BoardAccessInfo, BoardSummary } from '@flowforge/shared';
import { getRequestListener } from '@hono/node-server';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createServerApp } from '../app.js';
import { SqliteDatabase } from '../sqliteDatabase.js';
import { CLOUD_CONFIG, LOCAL_CONFIG } from './testConfig.js';

interface SentMail {
  to: string;
  subject: string;
  text: string;
}

async function createApp(
  options: { config?: BackendConfig; withMail?: boolean; fetch?: typeof fetch } = {},
): Promise<{ app: ReturnType<typeof getRequestListener>; db: SqliteDatabase; sent: SentMail[] }> {
  const db = new SqliteDatabase(':memory:');
  const sent: SentMail[] = [];
  const mailer: Mailer | null = options.withMail
    ? {
        send: async (message) => {
          sent.push(message);
        },
      }
    : null;
  const app = await createServerApp({
    db,
    config: options.config ?? CLOUD_CONFIG,
    mailer,
    fetch: options.fetch,
  });
  return { app: getRequestListener(app.fetch), db, sent };
}

async function signUp(
  app: ReturnType<typeof getRequestListener>,
  email: string,
  password = 'correct horse battery',
) {
  const agent = request.agent(app);
  await agent.post('/api/auth/signup').send({ email, password, name: email.split('@')[0] }).expect(200);
  return agent;
}

function linkFrom(mail: SentMail): string {
  const match = /https?:\/\/\S+/.exec(mail.text);
  if (!match) throw new Error('No link in email');
  return match[0];
}

describe('accounts', () => {
  it('reports what the server offers', async () => {
    const { app } = await createApp();
    const session = (await request(app).get('/api/auth/session').expect(200)).body as AuthSession;
    expect(session).toEqual({ enabled: true, googleClientId: null, mailConfigured: false, user: null });
  });

  it('signs up, keeps the session in an HttpOnly cookie, signs out and back in', async () => {
    const { app } = await createApp();
    const agent = request.agent(app);
    const signup = await agent
      .post('/api/auth/signup')
      .send({ email: 'Ada@Example.com', password: 'correct horse battery', name: 'Ada' })
      .expect(200);
    expect(signup.headers['set-cookie']?.[0]).toMatch(/ff_session=.+HttpOnly/i);
    expect((signup.body as AuthSession).user).toMatchObject({ email: 'ada@example.com', name: 'Ada' });

    const me = (await agent.get('/api/auth/session').expect(200)).body as AuthSession;
    expect(me.user?.email).toBe('ada@example.com');

    await agent.post('/api/auth/signout').expect(200);
    expect(((await agent.get('/api/auth/session')).body as AuthSession).user).toBeNull();

    await agent
      .post('/api/auth/signin')
      .send({ email: 'ada@example.com', password: 'wrong password' })
      .expect(401);
    await agent
      .post('/api/auth/signin')
      .send({ email: 'ada@example.com', password: 'correct horse battery' })
      .expect(200);
    expect(((await agent.get('/api/auth/session')).body as AuthSession).user?.email).toBe(
      'ada@example.com',
    );
  });

  it('rejects a second account for the same email and short passwords', async () => {
    const { app } = await createApp();
    await signUp(app, 'ada@example.com');
    await request(app)
      .post('/api/auth/signup')
      .send({ email: 'ada@example.com', password: 'another password' })
      .expect(409);
    await request(app)
      .post('/api/auth/signup')
      .send({ email: 'bob@example.com', password: 'short' })
      .expect(400);
  });

  it('stores passwords hashed, never as typed', async () => {
    const { app, db } = await createApp();
    await signUp(app, 'ada@example.com', 'correct horse battery');
    const row = await db.first<{ password_hash: string }>('SELECT password_hash FROM users');
    expect(row?.password_hash).toMatch(/^pbkdf2-sha256\$\d+\$/);
    expect(row?.password_hash).not.toContain('correct horse battery');
  });
});

describe('private sheets and sharing (cloud mode)', () => {
  it('requires sign-in and keeps sheets private to their owner', async () => {
    const { app } = await createApp();
    await request(app).get('/api/boards').expect(401);
    await request(app).post('/api/boards').send({ name: 'Nope' }).expect(401);

    const ada = await signUp(app, 'ada@example.com');
    const board = (await ada.post('/api/boards').send({ name: 'Ada plan' }).expect(201)).body as Board;
    const list = (await ada.get('/api/boards').expect(200)).body as BoardSummary[];
    expect(list).toEqual([expect.objectContaining({ id: board.id, role: 'owner' })]);

    const bob = await signUp(app, 'bob@example.com');
    expect((await bob.get('/api/boards').expect(200)).body).toEqual([]);
    await bob.get(`/api/boards/${board.id}`).expect(403);
    await request(app).get(`/api/boards/${board.id}`).expect(401);
  });

  it('enforces view / comment / edit roles for people a sheet is shared with', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    const board = (await ada.post('/api/boards').send({ name: 'Shared' }).expect(201)).body as Board;
    const node = (await ada.post(`/api/boards/${board.id}/nodes`).send({ title: 'A' }).expect(201))
      .body as { id: string };

    // Invited before signing up: the share waits for the email.
    const info = (
      await ada.post(`/api/boards/${board.id}/members`).send({ email: 'Bob@Example.com', role: 'view' }).expect(201)
    ).body as BoardAccessInfo;
    expect(info.members).toEqual([expect.objectContaining({ email: 'bob@example.com', role: 'view' })]);

    const bob = await signUp(app, 'bob@example.com');
    const shared = (await bob.get('/api/boards').expect(200)).body as BoardSummary[];
    expect(shared).toEqual([expect.objectContaining({ id: board.id, role: 'view' })]);
    await bob.get(`/api/boards/${board.id}`).expect(200);
    await bob.patch(`/api/nodes/${node.id}`).send({ title: 'B' }).expect(403);
    await bob.post(`/api/boards/${board.id}/comments`).send({ author: 'Bob', text: 'Hi' }).expect(403);
    await bob.post(`/api/boards/${board.id}/members`).send({ email: 'eve@example.com', role: 'edit' }).expect(403);

    await ada.patch(`/api/boards/${board.id}/members/bob%40example.com`).send({ role: 'comment' }).expect(200);
    await bob.post(`/api/boards/${board.id}/comments`).send({ author: 'Bob', text: 'Hi' }).expect(201);
    await bob.put(`/api/boards/${board.id}`).send({ name: 'Renamed' }).expect(403);

    await ada.patch(`/api/boards/${board.id}/members/bob%40example.com`).send({ role: 'edit' }).expect(200);
    await bob.patch(`/api/nodes/${node.id}`).send({ title: 'B' }).expect(200);
    await bob.delete(`/api/boards/${board.id}`).expect(403);

    // Members can leave; afterwards the sheet is gone from their list.
    await bob.delete(`/api/boards/${board.id}/members/bob%40example.com`).expect(204);
    await bob.get(`/api/boards/${board.id}`).expect(403);
  });

  it('opens shared sheets only after the email is confirmed (when mail is set up)', async () => {
    const { app, sent } = await createApp({ withMail: true });
    const ada = await signUp(app, 'ada@example.com');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const board = (await ada.post('/api/boards').send({ name: 'Shared' }).expect(201)).body as Board;
    await ada.post(`/api/boards/${board.id}/members`).send({ email: 'bob@example.com', role: 'view' }).expect(201);
    // The invitee is told, with a link straight to the sheet.
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ to: 'bob@example.com', subject: 'ada shared “Shared” with you' });
    expect(linkFrom(sent[1])).toBe(`https://flowforge.example.com/board/${board.id}`);

    const bob = await signUp(app, 'bob@example.com');
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]).toMatchObject({ to: 'bob@example.com', subject: 'Confirm your email for FlowForge' });
    expect((await bob.get('/api/boards').expect(200)).body).toEqual([]);
    const denied = await bob.get(`/api/boards/${board.id}`).expect(403);
    expect(denied.body.error).toMatch(/Confirm your email/);

    const verifyUrl = new URL(linkFrom(sent[2]));
    expect(verifyUrl.origin).toBe('https://flowforge.example.com');
    const landed = await request(app).get(`${verifyUrl.pathname}${verifyUrl.search}`).expect(302);
    expect(landed.headers.location).toBe('/?verified=1');
    await bob.get(`/api/boards/${board.id}`).expect(200);
    // Links work once.
    expect((await request(app).get(`${verifyUrl.pathname}${verifyUrl.search}`)).headers.location).toBe(
      '/?verified=0',
    );
  });

  it('keeps today’s no-login behaviour locally', async () => {
    const { app } = await createApp({ config: LOCAL_CONFIG });
    const board = (await request(app).post('/api/boards').send({ name: 'Open' }).expect(201)).body as Board;
    await request(app).get(`/api/boards/${board.id}`).expect(200);
    // Sharing needs an account; the sharer then owns the sheet.
    await request(app).post(`/api/boards/${board.id}/members`).send({ email: 'x@example.com', role: 'view' }).expect(401);
    const ada = await signUp(app, 'ada@example.com');
    await ada.post(`/api/boards/${board.id}/members`).send({ email: 'bob@example.com', role: 'view' }).expect(201);
    const access = (await ada.get(`/api/boards/${board.id}/members`).expect(200)).body as BoardAccessInfo;
    expect(access.owner?.email).toBe('ada@example.com');
  });
});

describe('password reset', () => {
  it('emails a one-time link that sets a new password and signs in', async () => {
    const { app, sent } = await createApp({ withMail: true });
    await signUp(app, 'ada@example.com', 'old password 123');
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    await request(app).post('/api/auth/forgot').send({ email: 'ada@example.com' }).expect(204);
    // Unknown emails get the same answer, so the form does not reveal who has an account.
    await request(app).post('/api/auth/forgot').send({ email: 'nobody@example.com' }).expect(204);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    const resetUrl = new URL(linkFrom(sent[1]));
    const token = resetUrl.searchParams.get('reset') as string;
    expect(resetUrl.pathname).toBe('/');

    const agent = request.agent(app);
    const reset = await agent.post('/api/auth/reset').send({ token, password: 'new password 456' }).expect(200);
    expect((reset.body as AuthSession).user?.emailVerified).toBe(true);
    await agent.post('/api/auth/reset').send({ token, password: 'again password' }).expect(400);

    await request(app).post('/api/auth/signin').send({ email: 'ada@example.com', password: 'old password 123' }).expect(401);
    await request(app).post('/api/auth/signin').send({ email: 'ada@example.com', password: 'new password 456' }).expect(200);

    // The account is told its password changed.
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]).toMatchObject({ to: 'ada@example.com', subject: 'Your FlowForge password was changed' });
  });

  it('says so when emails are not set up', async () => {
    const { app } = await createApp();
    await request(app).post('/api/auth/forgot').send({ email: 'ada@example.com' }).expect(503);
  });
});

describe('profile details', () => {
  it('returns and updates name, job title and organization', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    const before = ((await ada.get('/api/auth/session').expect(200)).body as AuthSession).user;
    expect(before).toMatchObject({
      name: 'ada',
      jobTitle: '',
      organization: '',
      hasPassword: true,
      hasGoogle: false,
    });
    expect(Date.parse(before?.createdAt ?? '')).not.toBeNaN();

    const saved = await ada
      .patch('/api/auth/profile')
      .send({ name: ' Ada L ', jobTitle: 'Architect', organization: 'Analytical Engines' })
      .expect(200);
    expect((saved.body as AuthSession).user).toMatchObject({
      name: 'Ada L',
      jobTitle: 'Architect',
      organization: 'Analytical Engines',
    });

    // Only the fields sent change (older clients send just the name).
    await ada.patch('/api/auth/profile').send({ name: 'Ada' }).expect(200);
    const after = ((await ada.get('/api/auth/session').expect(200)).body as AuthSession).user;
    expect(after).toMatchObject({ name: 'Ada', jobTitle: 'Architect', organization: 'Analytical Engines' });

    await ada.patch('/api/auth/profile').send({ name: '   ' }).expect(400);
    await ada.patch('/api/auth/profile').send({ organization: 'x'.repeat(121) }).expect(400);
    await request(app).patch('/api/auth/profile').send({ name: 'Eve' }).expect(401);
  });
});

describe('change password', () => {
  it('needs the current password, signs out other devices and sends a notice', async () => {
    const { app, sent } = await createApp({ withMail: true });
    const ada = await signUp(app, 'ada@example.com', 'old password 123');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const otherDevice = request.agent(app);
    await otherDevice
      .post('/api/auth/signin')
      .send({ email: 'ada@example.com', password: 'old password 123' })
      .expect(200);

    await ada
      .post('/api/auth/password')
      .send({ currentPassword: 'wrong password', newPassword: 'new password 456' })
      .expect(403);
    await ada
      .post('/api/auth/password')
      .send({ currentPassword: 'old password 123', newPassword: 'short' })
      .expect(400);
    await ada
      .post('/api/auth/password')
      .send({ currentPassword: 'old password 123', newPassword: 'old password 123' })
      .expect(400);

    const changed = await ada
      .post('/api/auth/password')
      .send({ currentPassword: 'old password 123', newPassword: 'new password 456' })
      .expect(200);
    expect(changed.body).toEqual({ signedOut: 1 });

    // This device stays signed in; the other one is signed out.
    expect(((await ada.get('/api/auth/session')).body as AuthSession).user?.email).toBe('ada@example.com');
    expect(((await otherDevice.get('/api/auth/session')).body as AuthSession).user).toBeNull();

    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ to: 'ada@example.com', subject: 'Your FlowForge password was changed' });

    await request(app).post('/api/auth/signin').send({ email: 'ada@example.com', password: 'old password 123' }).expect(401);
    await request(app).post('/api/auth/signin').send({ email: 'ada@example.com', password: 'new password 456' }).expect(200);
  });

  it('requires sign-in', async () => {
    const { app } = await createApp();
    await request(app)
      .post('/api/auth/password')
      .send({ currentPassword: 'old password 123', newPassword: 'new password 456' })
      .expect(401);
  });
});

describe('change email', () => {
  it('changes only after the link sent to the new address is clicked, and keeps shared sheets', async () => {
    const { app, sent } = await createApp({ withMail: true });
    const ada = await signUp(app, 'ada@example.com');
    const bob = await signUp(app, 'bob@example.com', 'bob password 1');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    const board = (await ada.post('/api/boards').send({ name: 'Shared' }).expect(201)).body as Board;
    await ada.post(`/api/boards/${board.id}/members`).send({ email: 'bob@example.com', role: 'view' }).expect(201);
    await vi.waitFor(() => expect(sent).toHaveLength(3));

    const ask = (body: Record<string, string>) => bob.post('/api/auth/email').send(body);
    await ask({ newEmail: 'bob@new.example.com', password: 'wrong password' }).expect(403);
    await ask({ newEmail: 'ada@example.com', password: 'bob password 1' }).expect(409);
    await ask({ newEmail: 'Bob@Example.com', password: 'bob password 1' }).expect(400);
    await ask({ newEmail: 'bob@new.example.com', password: 'bob password 1' }).expect(204);
    await vi.waitFor(() => expect(sent).toHaveLength(4));
    expect(sent[3]).toMatchObject({ to: 'bob@new.example.com', subject: 'Confirm your new email for FlowForge' });

    // Nothing changes until the link is clicked, and asking again right away is throttled.
    expect(((await bob.get('/api/auth/session')).body as AuthSession).user?.email).toBe('bob@example.com');
    await ask({ newEmail: 'bob@other.example.com', password: 'bob password 1' }).expect(429);

    const confirmUrl = new URL(linkFrom(sent[3]));
    expect(confirmUrl.origin).toBe('https://flowforge.example.com');
    const landed = await request(app).get(`${confirmUrl.pathname}${confirmUrl.search}`).expect(302);
    expect(landed.headers.location).toBe('/?email-changed=1');

    const me = ((await bob.get('/api/auth/session')).body as AuthSession).user;
    expect(me).toMatchObject({ email: 'bob@new.example.com', emailVerified: true });
    // The old address is told.
    await vi.waitFor(() => expect(sent).toHaveLength(5));
    expect(sent[4]).toMatchObject({ to: 'bob@example.com', subject: 'Your FlowForge email was changed' });

    // The share moved with the account.
    await bob.get(`/api/boards/${board.id}`).expect(200);
    const access = (await ada.get(`/api/boards/${board.id}/members`).expect(200)).body as BoardAccessInfo;
    expect(access.members.map((member) => member.email)).toEqual(['bob@new.example.com']);

    await request(app).post('/api/auth/signin').send({ email: 'bob@example.com', password: 'bob password 1' }).expect(401);
    await request(app).post('/api/auth/signin').send({ email: 'bob@new.example.com', password: 'bob password 1' }).expect(200);
    // Links work once.
    const again = await request(app).get(`${confirmUrl.pathname}${confirmUrl.search}`).expect(302);
    expect(again.headers.location).toBe('/?email-changed=0');
  });

  it('needs sign-in and email to be set up', async () => {
    const { app } = await createApp();
    await request(app).post('/api/auth/email').send({ newEmail: 'x@example.com' }).expect(401);
    const ada = await signUp(app, 'ada@example.com');
    await ada
      .post('/api/auth/email')
      .send({ newEmail: 'ada@new.example.com', password: 'correct horse battery' })
      .expect(503);
  });
});

describe('Google sign-in', () => {
  const CLIENT_ID = 'test-client.apps.googleusercontent.com';

  function base64Url(value: string | Uint8Array): string {
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
    return Buffer.from(bytes).toString('base64url');
  }

  async function googleFixture() {
    const keys = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    );
    const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'kid-1', alg: 'RS256', use: 'sig' }] }), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=600' },
      })) as unknown as typeof fetch;

    async function credential(claims: Record<string, unknown>): Promise<string> {
      const header = base64Url(JSON.stringify({ alg: 'RS256', kid: 'kid-1', typ: 'JWT' }));
      const payload = base64Url(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          aud: CLIENT_ID,
          exp: Math.floor(Date.now() / 1000) + 600,
          sub: 'google-123',
          email: 'ada@gmail.com',
          email_verified: true,
          name: 'Ada G',
          ...claims,
        }),
      );
      const signature = await crypto.subtle.sign(
        'RSASSA-PKCS1-v1_5',
        keys.privateKey,
        new TextEncoder().encode(`${header}.${payload}`),
      );
      return `${header}.${payload}.${base64Url(new Uint8Array(signature))}`;
    }
    return { fakeFetch, credential };
  }

  it('creates the account from a verified Google ID token and links an existing email', async () => {
    const { fakeFetch, credential } = await googleFixture();
    const { app } = await createApp({
      config: { ...CLOUD_CONFIG, googleClientId: CLIENT_ID },
      fetch: fakeFetch,
    });
    expect(((await request(app).get('/api/auth/session')).body as AuthSession).googleClientId).toBe(CLIENT_ID);

    const google = request.agent(app);
    const first = await google.post('/api/auth/google').send({ credential: await credential({}) }).expect(200);
    expect((first.body as AuthSession).user).toMatchObject({
      email: 'ada@gmail.com',
      name: 'Ada G',
      emailVerified: true,
      hasPassword: false,
      hasGoogle: true,
    });
    // Google-only accounts have no current password to check; they add one via "Forgot password".
    await google
      .post('/api/auth/password')
      .send({ currentPassword: 'anything', newPassword: 'new password 456' })
      .expect(400);

    await signUp(app, 'bob@example.com');
    const linked = await request(app)
      .post('/api/auth/google')
      .send({ credential: await credential({ sub: 'google-456', email: 'bob@example.com', name: 'Bob G' }) })
      .expect(200);
    expect((linked.body as AuthSession).user?.email).toBe('bob@example.com');
  });

  it('rejects tokens for another app, expired tokens and tampered ones', async () => {
    const { fakeFetch, credential } = await googleFixture();
    const { app } = await createApp({
      config: { ...CLOUD_CONFIG, googleClientId: CLIENT_ID },
      fetch: fakeFetch,
    });
    await request(app).post('/api/auth/google').send({ credential: await credential({ aud: 'other-app' }) }).expect(401);
    await request(app)
      .post('/api/auth/google')
      .send({ credential: await credential({ exp: Math.floor(Date.now() / 1000) - 3600 }) })
      .expect(401);
    const valid = await credential({});
    const [header, , signature] = valid.split('.');
    const forged = `${header}.${base64Url(JSON.stringify({ sub: 'x', email: 'eve@example.com', aud: CLIENT_ID }))}.${signature}`;
    await request(app).post('/api/auth/google').send({ credential: forged }).expect(401);
  });
});
