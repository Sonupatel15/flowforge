import fs from 'node:fs';
import path from 'node:path';

import {
  type AppEnv,
  type BackendConfig,
  type BoardEventBus,
  createApiApp,
  type Mailer,
  MemoryEventHub,
  WEB_SECURITY_HEADERS,
} from '@flowforge/backend';
import type { Hono } from 'hono';

import { config as serverConfig } from './config.js';
import { applyMigrations } from './migrations.js';
import type { SqliteDatabase } from './sqliteDatabase.js';

export interface ServerAppOptions {
  db: SqliteDatabase;
  config: BackendConfig;
  events?: BoardEventBus;
  mailer?: Mailer | null;
  /** Why `mailer` is null (shown in the Admin console). */
  mailProblem?: string | null;
  /** Folder with the built web app. When present, it is served too (used by `pnpm start`). */
  staticDir?: string;
  fetch?: typeof fetch;
  /** Folder of SQL migrations; defaults to db/migrations in the repository. */
  migrationsDir?: string;
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function serveFile(filePath: string): Response {
  const type = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  return new Response(fs.readFileSync(filePath), {
    headers: { ...WEB_SECURITY_HEADERS, 'Content-Type': type },
  });
}

/** The API (migrated database) plus, optionally, the built web app with SPA fallback. */
export async function createServerApp(options: ServerAppOptions): Promise<Hono<AppEnv>> {
  applyMigrations(options.db, options.migrationsDir ?? serverConfig.migrationsDir);
  const app = createApiApp({
    db: options.db,
    events: options.events ?? new MemoryEventHub(),
    config: options.config,
    mailer: options.mailer ?? null,
    mailProblem: options.mailProblem ?? null,
    fetch: options.fetch,
  });

  const staticDir = options.staticDir;
  if (staticDir && fs.existsSync(path.join(staticDir, 'index.html'))) {
    const root = path.resolve(staticDir);
    app.get('*', (c) => {
      const requested = path.resolve(root, `.${decodeURIComponent(new URL(c.req.url).pathname)}`);
      const insideRoot = requested.startsWith(root + path.sep);
      if (insideRoot && fs.existsSync(requested) && fs.statSync(requested).isFile()) {
        return serveFile(requested);
      }
      return serveFile(path.join(root, 'index.html'));
    });
  }
  return app;
}
