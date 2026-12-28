import { getRequestListener } from '@hono/node-server';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createLocalResetToken, d1ResetSql, resetLinkUrl } from '../adminReset.js';
import { createServerApp } from '../app.js';
import { SqliteDatabase } from '../sqliteDatabase.js';
import { CLOUD_CONFIG } from './testConfig.js';

/** A server without email, where an administrator hands out reset links. */
async function createApp() {
  const db = new SqliteDatabase(':memory:');
  const app = getRequestListener((await createServerApp({ db, config: CLOUD_CONFIG, mailer: null })).fetch);
  await request(app)
    .post('/api/auth/signup')
    .send({ email: 'ada@example.com', password: 'forgotten password' })
    .expect(200);
  return { app, db };
}

async function expectResetWorks(app: ReturnType<typeof getRequestListener>, token: string) {
  await request(app).post('/api/auth/reset').send({ token, password: 'brand new password' }).expect(200);
  await request(app).post('/api/auth/reset').send({ token, password: 'brand new password' }).expect(400);
  await request(app)
    .post('/api/auth/signin')
    .send({ email: 'ada@example.com', password: 'brand new password' })
    .expect(200);
}

describe('admin reset links (pnpm admin reset-link)', () => {
  it('builds the same link "Forgot password" mails', () => {
    expect(resetLinkUrl('https://flowforge.example.com/', 'a+b')).toBe('https://flowforge.example.com/?reset=a%2Bb');
  });

  it('creates a working one-time link in the local database', async () => {
    const { app, db } = await createApp();
    expect(await createLocalResetToken(db, 'nobody@example.com')).toBeNull();
    const token = await createLocalResetToken(db, 'ada@example.com');
    expect(token).toBeTruthy();
    await expectResetWorks(app, token as string);
  });

  it('prints D1 SQL that creates a working link, and writes nothing for unknown emails', async () => {
    const { app, db } = await createApp();

    const unknown = await d1ResetSql("o'brien@example.com");
    db.raw.exec(unknown.sql);
    await request(app).post('/api/auth/reset').send({ token: unknown.token, password: 'brand new password' }).expect(400);

    const { token, sql } = await d1ResetSql('ada@example.com');
    expect(sql).not.toContain(token);
    expect(sql).not.toContain('"');
    db.raw.exec(sql);
    await expectResetWorks(app, token);
  });
});
