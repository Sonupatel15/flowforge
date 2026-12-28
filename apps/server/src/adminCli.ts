import { parseArgs } from 'node:util';

import { ForgotPasswordInputSchema } from '@flowforge/shared';

import { ADMIN_RESET_VALID_HOURS, createLocalResetToken, d1ResetSql, resetLinkUrl } from './adminReset.js';
import { config } from './config.js';
import { applyMigrations } from './migrations.js';
import { SqliteDatabase } from './sqliteDatabase.js';

const USAGE = `Usage:
  pnpm admin reset-link <email>                 Local server: makes a password-reset link (DB_PATH)
  pnpm admin reset-link <email> --d1 [--db flowforge] --url https://your.site
                                                Cloudflare: prints the wrangler command to run

Options:
  --url <origin>  Address of the web app in the link (default: APP_URL, else http://localhost:PORT;
                  use http://localhost:5173 with "pnpm dev")
  --d1            Target Cloudflare D1 instead of the local SQLite file
  --db <name>     D1 database name (default: flowforge; previews use flowforge-preview)

The link works once, for ${ADMIN_RESET_VALID_HOURS} hours. Give it only to the account's owner, over a private channel.`;

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: 'string' },
    d1: { type: 'boolean', default: false },
    db: { type: 'string', default: 'flowforge' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
const [command, rawEmail] = positionals;
if (command !== 'reset-link' || !rawEmail) {
  fail('Expected: reset-link <email>');
}
const parsed = ForgotPasswordInputSchema.safeParse({ email: rawEmail });
if (!parsed.success) {
  fail(`"${rawEmail}" is not a valid email address.`);
}
const { email } = parsed.data;
const origin = values.url?.trim() || process.env.APP_URL?.trim() || (values.d1 ? '' : `http://localhost:${config.port}`);
if (!origin) {
  fail('--d1 needs --url (or APP_URL) so the link points at the live site.');
}

if (values.d1) {
  const { token, sql } = await d1ResetSql(email);
  console.log('1. Run this (it writes 1 row when the account exists, 0 when it does not):\n');
  console.log(`   npx wrangler d1 execute ${values.db} --remote --command "${sql}"\n`);
  console.log(`2. Then send ${email} this link (valid ${ADMIN_RESET_VALID_HOURS} h, works once):\n`);
  console.log(`   ${resetLinkUrl(origin, token)}`);
} else {
  const db = new SqliteDatabase(config.dbPath);
  let token: string | null;
  try {
    applyMigrations(db, config.migrationsDir);
    token = await createLocalResetToken(db, email);
  } finally {
    db.close();
  }
  if (!token) {
    fail(`No account uses ${email} in ${config.dbPath}.`);
  }
  console.log(`Send ${email} this link (valid ${ADMIN_RESET_VALID_HOURS} h, works once):\n`);
  console.log(`   ${resetLinkUrl(origin, token)}`);
}
