import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { mergeText, WEB_SECURITY_HEADERS } from '@flowforge/backend';
import type {
  Board,
  BoardAccessInfo,
  BoardActivity,
  SessionInfo,
} from '@flowforge/shared';
import { getRequestListener } from '@hono/node-server';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createServerApp } from '../app.js';
import { ROOT_DIR } from '../config.js';
import { applyMigrations, listMigrationFiles } from '../migrations.js';
import { SqliteDatabase } from '../sqliteDatabase.js';
import { CLOUD_CONFIG, LOCAL_CONFIG } from './testConfig.js';

const MIGRATIONS_DIR = path.join(ROOT_DIR, 'db', 'migrations');

type TestApp = ReturnType<typeof getRequestListener>;

async function createApp(config = CLOUD_CONFIG): Promise<{ app: TestApp; db: SqliteDatabase }> {
  const db = new SqliteDatabase(':memory:');
  const app = await createServerApp({ db, config });
  return { app: getRequestListener(app.fetch), db };
}

async function signUp(app: TestApp, email: string, userAgent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0') {
  const agent = request.agent(app);
  await agent
    .post('/api/auth/signup')
    .set('User-Agent', userAgent)
    .send({ email, password: 'correct horse battery', name: email.split('@')[0] })
    .expect(200);
  return agent;
}

function node(id: string, title = id) {
  return { id, title, position: { x: 0, y: 0 } };
}

describe('SQL migrations (db/migrations)', () => {
  it('builds a fresh database from the files and records each once', () => {
    const db = new SqliteDatabase(':memory:');
    const files = listMigrationFiles(MIGRATIONS_DIR);
    expect(files[0]).toBe('0001_initial_schema.sql');
    expect(applyMigrations(db, MIGRATIONS_DIR)).toEqual(files);
    expect(applyMigrations(db, MIGRATIONS_DIR)).toEqual([]);
    const tables = (
      db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
    ).map((row) => row.name);
    expect(tables).toEqual(expect.arrayContaining(['boards', 'users', 'board_activity', 'd1_migrations']));
  });

  it('upgrades a database created before the migration files existed', () => {
    const db = new SqliteDatabase(':memory:');
    // The oldest FlowForge schema: no comments/meta/owner/props columns.
    db.raw.exec(`
      CREATE TABLE boards (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        stories TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE nodes (id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        title TEXT NOT NULL, one_liner TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
        inputs TEXT NOT NULL DEFAULT '[]', outputs TEXT NOT NULL DEFAULT '[]', outcome TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'custom', color TEXT, icon TEXT NOT NULL DEFAULT 'Circle',
        pos_x REAL NOT NULL DEFAULT 0, pos_y REAL NOT NULL DEFAULT 0, tags TEXT NOT NULL DEFAULT '[]',
        created_by TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
      INSERT INTO boards (id, name, created_at, updated_at) VALUES ('old', 'Old sheet', 'x', 'x');
    `);
    applyMigrations(db, MIGRATIONS_DIR);
    const row = db.raw.prepare('SELECT name, meta, owner_id FROM boards').get();
    expect(row).toEqual({ name: 'Old sheet', meta: '{}', owner_id: null });
  });
});

describe('mergeText', () => {
  it('keeps both edits when they touch different parts of the text', () => {
    const base = 'The API stores orders.';
    const theirs = 'The public API stores orders.';
    const mine = 'The API stores orders in D1.';
    expect(mergeText(base, mine, theirs)).toEqual({ text: 'The public API stores orders in D1.', merged: true });
  });

  it('lets the saving edit win when both changed the same words', () => {
    expect(mergeText('one two three', 'one 2 three', 'one deux three')).toEqual({
      text: 'one 2 three',
      merged: false,
    });
  });

  it('takes the other side when this save did not change the field', () => {
    expect(mergeText('a', 'a', 'b').text).toBe('b');
  });
});

describe('bulk save: POST /api/boards/:id/changes', () => {
  it('applies a whole autosave in one request', async () => {
    const { app } = await createApp(LOCAL_CONFIG);
    const board = (await request(app).post('/api/boards').send({ name: 'Bulk' }).expect(201)).body as Board;
    const result = await request(app)
      .post(`/api/boards/${board.id}/changes`)
      .send({
        nodes: { create: [node('a'), node('b')] },
        edges: { create: [{ id: 'e1', source: 'a', target: 'b', label: 'calls' }] },
      })
      .expect(200);
    expect(result.body).toMatchObject({ added: 3, changed: 0, removed: 0, skipped: 0 });

    // A retried save (response lost) is accepted again instead of failing.
    await request(app)
      .post(`/api/boards/${board.id}/changes`)
      .send({ nodes: { create: [node('a')] } })
      .expect(200);

    const second = await request(app)
      .post(`/api/boards/${board.id}/changes`)
      .send({
        nodes: { update: [{ id: 'a', patch: { title: 'Gateway' }, base: { title: 'a' } }], delete: ['b'] },
        edges: { update: [{ id: 'missing', patch: { label: 'x' } }] },
      })
      .expect(200);
    expect(second.body).toMatchObject({ changed: 1, removed: 1, skipped: 1 });

    const saved = (await request(app).get(`/api/boards/${board.id}`).expect(200)).body as Board;
    expect(saved.nodes.map((n) => n.title)).toEqual(['Gateway']);
    // Deleting node b removed its edge too.
    expect(saved.edges).toEqual([]);
  });

  it('merges two people editing different parts of the same description', async () => {
    const { app } = await createApp(LOCAL_CONFIG);
    const board = (await request(app).post('/api/boards').send({ name: 'Merge' }).expect(201)).body as Board;
    const base = 'Handles payments.';
    await request(app)
      .post(`/api/boards/${board.id}/changes`)
      .send({ nodes: { create: [{ ...node('n'), description: base }] } })
      .expect(200);

    // Ada saves first.
    await request(app)
      .post(`/api/boards/${board.id}/changes`)
      .send({ nodes: { update: [{ id: 'n', patch: { description: 'Securely handles payments.' }, base: { description: base } }] } })
      .expect(200);
    // Bob edited the same starting text at the end.
    const bob = await request(app)
      .post(`/api/boards/${board.id}/changes`)
      .send({ nodes: { update: [{ id: 'n', patch: { description: 'Handles payments and refunds.' }, base: { description: base } }] } })
      .expect(200);
    expect(bob.body).toMatchObject({ textMerged: 1, textConflicts: 0 });

    const saved = (await request(app).get(`/api/boards/${board.id}`).expect(200)).body as Board;
    expect(saved.nodes[0].description).toBe('Securely handles payments and refunds.');
  });

  it('refuses ids that belong to another sheet and needs edit access', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    const bob = await signUp(app, 'bob@example.com');
    const mine = (await ada.post('/api/boards').send({ name: 'Mine' }).expect(201)).body as Board;
    const other = (await ada.post('/api/boards').send({ name: 'Other' }).expect(201)).body as Board;
    await ada.post(`/api/boards/${mine.id}/changes`).send({ nodes: { create: [node('taken')] } }).expect(200);
    await ada.post(`/api/boards/${other.id}/changes`).send({ nodes: { create: [node('taken')] } }).expect(409);
    await bob.post(`/api/boards/${mine.id}/changes`).send({ nodes: { create: [node('x')] } }).expect(403);
  });
});

describe('activity log', () => {
  it('records who created, edited, shared and handed over a sheet', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    await signUp(app, 'bob@example.com');
    const board = (await ada.post('/api/boards').send({ name: 'Plan' }).expect(201)).body as Board;
    await ada.post(`/api/boards/${board.id}/changes`).send({ nodes: { create: [node('a')] } }).expect(200);
    await ada.post(`/api/boards/${board.id}/changes`).send({ nodes: { create: [node('b')] } }).expect(200);
    await ada.put(`/api/boards/${board.id}`).send({ name: 'Plan v2' }).expect(200);
    await ada.post(`/api/boards/${board.id}/members`).send({ email: 'bob@example.com', role: 'edit' }).expect(201);

    const entries = (await ada.get(`/api/boards/${board.id}/activity`).expect(200)).body as BoardActivity[];
    expect(entries.map((entry) => entry.action)).toEqual(['shared', 'renamed', 'edited', 'created']);
    // Saves close together are counted in one entry.
    expect(entries.find((entry) => entry.action === 'edited')?.detail).toEqual({ added: 2, changed: 0, removed: 0 });
    expect(entries[0]).toMatchObject({ actor: 'ada', detail: { email: 'bob@example.com', role: 'edit' } });
  });
});

describe('ownership transfer', () => {
  it('hands a sheet to a member, who becomes owner while the old owner keeps edit access', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    const bob = await signUp(app, 'bob@example.com');
    const board = (await ada.post('/api/boards').send({ name: 'Handover' }).expect(201)).body as Board;
    await ada.post(`/api/boards/${board.id}/members`).send({ email: 'bob@example.com', role: 'view' }).expect(201);
    await ada.post(`/api/boards/${board.id}/owner`).send({ email: 'nobody@example.com' }).expect(404);

    const after = (await ada.post(`/api/boards/${board.id}/owner`).send({ email: 'bob@example.com' }).expect(200))
      .body as BoardAccessInfo;
    expect(after.role).toBe('edit');
    expect(after.owner?.email).toBe('bob@example.com');
    expect(after.members.map((member) => [member.email, member.role])).toEqual([['ada@example.com', 'edit']]);
    // Only the new owner can delete it now.
    await ada.delete(`/api/boards/${board.id}`).expect(403);
    await bob.delete(`/api/boards/${board.id}`).expect(204);
  });
});

describe('signed-in devices', () => {
  it('lists devices and signs out the others', async () => {
    const { app } = await createApp();
    const laptop = await signUp(app, 'ada@example.com');
    const phone = request.agent(app);
    await phone
      .post('/api/auth/signin')
      .set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1')
      .send({ email: 'ada@example.com', password: 'correct horse battery' })
      .expect(200);

    const sessions = (await laptop.get('/api/auth/sessions').expect(200)).body as SessionInfo[];
    expect(sessions.map((session) => [session.device, session.current]).sort()).toEqual([
      ['Chrome on Windows', true],
      ['Safari on iOS', false],
    ]);

    expect((await laptop.post('/api/auth/sessions/revoke-others').expect(200)).body).toEqual({ removed: 1 });
    expect(((await phone.get('/api/auth/session').expect(200)).body as { user: unknown }).user).toBeNull();
    expect(((await laptop.get('/api/auth/session').expect(200)).body as { user: unknown }).user).not.toBeNull();
  });

  it('signs out one device by id, only for its own account', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    const bob = await signUp(app, 'bob@example.com');
    const [own] = (await ada.get('/api/auth/sessions').expect(200)).body as SessionInfo[];
    await bob.delete(`/api/auth/sessions/${own.id}`).expect(404);
    await ada.delete(`/api/auth/sessions/${own.id}`).expect(204);
    await ada.get('/api/auth/sessions').expect(401);
  });
});

describe('account deletion', () => {
  it('needs the password and removes owned sheets and memberships', async () => {
    const { app } = await createApp();
    const ada = await signUp(app, 'ada@example.com');
    const bob = await signUp(app, 'bob@example.com');
    const adaBoard = (await ada.post('/api/boards').send({ name: 'Ada sheet' }).expect(201)).body as Board;
    const bobBoard = (await bob.post('/api/boards').send({ name: 'Bob sheet' }).expect(201)).body as Board;
    await bob.post(`/api/boards/${bobBoard.id}/members`).send({ email: 'ada@example.com', role: 'edit' }).expect(201);

    await ada.delete('/api/auth/account').send({ password: 'wrong password' }).expect(403);
    const deleted = await ada.delete('/api/auth/account').send({ password: 'correct horse battery' }).expect(200);
    expect(deleted.body.user).toBeNull();

    await bob.get(`/api/boards/${adaBoard.id}`).expect(404);
    const access = (await bob.get(`/api/boards/${bobBoard.id}/members`).expect(200)).body as BoardAccessInfo;
    expect(access.members).toEqual([]);
    await request(app)
      .post('/api/auth/signin')
      .send({ email: 'ada@example.com', password: 'correct horse battery' })
      .expect(401);
  });
});

describe('security headers', () => {
  it('sends them on API responses', async () => {
    const { app } = await createApp();
    const response = await request(app).get('/api/auth/session').expect(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  it('keeps apps/web/public/_headers identical to the shared policy', () => {
    const file = fs.readFileSync(path.join(ROOT_DIR, 'apps', 'web', 'public', '_headers'), 'utf8');
    for (const [name, value] of Object.entries(WEB_SECURITY_HEADERS)) {
      expect(file).toContain(`  ${name}: ${value}\n`);
    }
  });

  it('allows exactly the inline theme script in apps/web/index.html', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'apps', 'web', 'index.html'), 'utf8');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    expect(scripts).toHaveLength(1);
    const hash = `'sha256-${createHash('sha256').update(scripts[0]).digest('base64')}'`;
    // On failure, put this hash in packages/backend/src/securityHeaders.ts and in _headers.
    expect(WEB_SECURITY_HEADERS['Content-Security-Policy']).toContain(hash);
  });
});
