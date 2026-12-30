import {
  type AppEnv,
  type BackendConfig,
  type BoardEventBus,
  createApiApp,
  createSmtpMailer,
  DEFAULT_SMTP_HOST,
  DEFAULT_SMTP_PORT,
  type Mailer,
  MAX_PBKDF2_ITERATIONS,
  MemoryEventHub,
  type OpenTlsSocket,
  parseAdminEmails,
  parseMailSenders,
} from '@flowforge/backend';
import { connect } from 'cloudflare:sockets';
import type { Hono } from 'hono';

import { BoardRoom, DurableObjectEventBus } from './boardRoom.js';
import { D1SqlDatabase } from './d1Database.js';

export { BoardRoom };

/**
 * Bindings and settings, configured in wrangler.toml and in the Cloudflare dashboard
 * (Workers & Pages → flowforge → Settings → Variables and Secrets). See CLOUDFLARE_DEPLOYMENT.md.
 */
export interface Env {
  /** D1 database binding ([[d1_databases]] in wrangler.toml). */
  DB?: D1Database;
  /** Durable Object namespace for live updates ([[durable_objects.bindings]]). */
  BOARD_ROOMS?: DurableObjectNamespace;
  /** Static web app ([assets] binding). */
  ASSETS?: Fetcher;
  /** Text variable: OAuth client id for "Sign in with Google". */
  GOOGLE_CLIENT_ID?: string;
  /** Secret: JSON array of { email, appPassword, displayName } SMTP senders. */
  MAIL_SENDERS?: string;
  /** Text variable: public URL used in emailed links, e.g. https://flowforge.sonupatel.dev */
  APP_URL?: string;
  MAIL_SMTP_HOST?: string;
  MAIL_SMTP_PORT?: string;
  PASSWORD_HASH_ITERATIONS?: string;
  /** "false" turns accounts off entirely (not recommended on a public deployment). */
  AUTH_ENABLED?: string;
  /** Text variable: comma-separated site administrators (they get the Admin console). */
  ADMIN_EMAILS?: string;
}

/** Free-plan friendly default: PBKDF2 CPU time counts against the per-request CPU limit. */
const DEFAULT_WORKER_HASH_ITERATIONS = 20_000;

const openCloudflareTlsSocket: OpenTlsSocket = async (host, port) => {
  const socket = connect({ hostname: host, port }, { secureTransport: 'on', allowHalfOpen: false });
  await socket.opened;
  return {
    readable: socket.readable,
    writable: socket.writable,
    close: () => socket.close(),
  };
};

function readConfig(env: Env): BackendConfig {
  const iterations = Number.parseInt(env.PASSWORD_HASH_ITERATIONS ?? '', 10);
  return {
    authEnabled: (env.AUTH_ENABLED ?? 'true').trim().toLowerCase() !== 'false',
    // A public deployment: no data without signing in.
    allowAnonymousSheets: false,
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() || null,
    appUrl: env.APP_URL?.trim() || null,
    passwordHashIterations:
      Number.isFinite(iterations) && iterations > 0
        ? Math.min(iterations, MAX_PBKDF2_ITERATIONS)
        : DEFAULT_WORKER_HASH_ITERATIONS,
    adminEmails: parseAdminEmails(env.ADMIN_EMAILS),
  };
}

interface MailSetup {
  mailer: Mailer | null;
  /** Why emails are off; shown in the Admin console. */
  problem: string | null;
}

function readMailer(env: Env): MailSetup {
  if (!env.MAIL_SENDERS?.trim()) {
    const problem =
      'MAIL_SENDERS is not set for this deployment. Add it as a Secret on this Worker ' +
      '(previews read it from the Previews base configuration), then redeploy.';
    console.warn(`[flowforge] Emails disabled: ${problem}`);
    return { mailer: null, problem };
  }
  try {
    const port = Number.parseInt(env.MAIL_SMTP_PORT ?? '', 10);
    const mailer = createSmtpMailer(
      {
        senders: parseMailSenders(env.MAIL_SENDERS),
        smtpHost: env.MAIL_SMTP_HOST?.trim() || DEFAULT_SMTP_HOST,
        smtpPort: Number.isFinite(port) && port > 0 ? port : DEFAULT_SMTP_PORT,
      },
      openCloudflareTlsSocket,
    );
    return { mailer, problem: null };
  } catch (error) {
    // Sign-in keeps working; only emails are off. The message never contains a password.
    const problem = error instanceof Error ? error.message : String(error);
    console.error(`[flowforge] Emails disabled: ${problem}`);
    return { mailer: null, problem };
  }
}

/**
 * Built once per Worker instance. The database schema is not touched here: the deploy command
 * applies db/migrations with `wrangler d1 migrations apply` before this code goes live.
 */
let api: Hono<AppEnv> | null = null;

function apiFor(env: Env): Hono<AppEnv> {
  if (!api) {
    const db = new D1SqlDatabase(env.DB as D1Database);
    const events: BoardEventBus = env.BOARD_ROOMS
      ? new DurableObjectEventBus(env.BOARD_ROOMS)
      : new MemoryEventHub();
    const mail = readMailer(env);
    api = createApiApp({ db, events, config: readConfig(env), mailer: mail.mailer, mailProblem: mail.problem });
  }
  return api;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    }
    if (!env.DB) {
      // The web app treats a missing API as "browser-only mode" and keeps working offline-first.
      return Response.json(
        { error: 'No database is connected to this deployment (D1 binding "DB" is missing).' },
        { status: 404 },
      );
    }
    return apiFor(env).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
