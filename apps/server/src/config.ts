import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type BackendConfig,
  DEFAULT_SMTP_HOST,
  DEFAULT_SMTP_PORT,
  type MailSender,
  MAX_PBKDF2_ITERATIONS,
  parseAdminEmails,
  parseMailSenders,
} from '@flowforge/backend';
import dotenv from 'dotenv';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

/** Repository root. Works from both `src/` (tsx) and `dist/` (built) because both sit one level below apps/server. */
export const ROOT_DIR = path.resolve(currentDir, '..', '..', '..');

dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });

const DEFAULT_PORT = 4000;
const DEFAULT_DB_PATH = './data/flowforge.db';

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value) || value <= 0) {
    throw new Error(`Invalid ${name} value "${raw}" – expected a positive number.`);
  }
  return value;
}

function readBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) {
    return fallback;
  }
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function readDbPath(): string {
  const rawPath = process.env.DB_PATH || DEFAULT_DB_PATH;
  if (rawPath === ':memory:') {
    return rawPath;
  }
  return path.isAbsolute(rawPath) ? rawPath : path.resolve(ROOT_DIR, rawPath);
}

/** Same settings as the Cloudflare Worker, read from `.env` for local runs. */
export function readBackendConfig(): BackendConfig {
  return {
    authEnabled: readBool('AUTH_ENABLED', true),
    // Locally, sheets without an owner stay usable without signing in (today's behaviour).
    allowAnonymousSheets: readBool('ALLOW_ANONYMOUS_SHEETS', true),
    googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || null,
    appUrl: process.env.APP_URL?.trim() || null,
    passwordHashIterations: readPositiveInt('PASSWORD_HASH_ITERATIONS', MAX_PBKDF2_ITERATIONS),
    adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
  };
}

export function readMailSenders(): MailSender[] {
  return parseMailSenders(process.env.MAIL_SENDERS);
}

export const config = {
  port: readPositiveInt('PORT', DEFAULT_PORT),
  dbPath: readDbPath(),
  webDistDir: path.join(ROOT_DIR, 'apps', 'web', 'dist'),
  /** SQL schema migrations, shared with Cloudflare D1 (see db/README.md). */
  migrationsDir: path.join(ROOT_DIR, 'db', 'migrations'),
  smtpHost: process.env.MAIL_SMTP_HOST?.trim() || DEFAULT_SMTP_HOST,
  smtpPort: readPositiveInt('MAIL_SMTP_PORT', DEFAULT_SMTP_PORT),
};
