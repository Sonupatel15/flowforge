import type { PlanLimits } from '@flowforge/shared';
import type { Context } from 'hono';

import type { ActivityActor, ActivityRepository } from './activityRepository.js';
import type { AuthRepository, StoredUser } from './auth/authRepository.js';
import type { BoardEventBus } from './events.js';
import type { Mailer } from './mail/mailer.js';
import type { PlanRepository } from './plans/planRepository.js';
import type { RateLimiter } from './rateLimit.js';
import type { BoardRepository } from './repository.js';

const MAX_ACTOR_LENGTH = 80;

export interface BackendConfig {
  /** Accounts and sign-in. When false the server has no login at all (every sheet is open). */
  authEnabled: boolean;
  /**
   * Whether requests without a session may use sheets that have no owner. True for local use
   * (keeps today's no-login behaviour); false on a public deployment so only signed-in people
   * reach any data.
   */
  allowAnonymousSheets: boolean;
  /** OAuth client id for "Sign in with Google"; null hides the button. */
  googleClientId: string | null;
  /** Public URL used in emailed links (e.g. https://flowforge.example.com); else the request origin. */
  appUrl: string | null;
  /** PBKDF2 rounds for new password hashes (max 100 000 on Cloudflare). */
  passwordHashIterations: number;
  /**
   * Site administrators by email (ADMIN_EMAILS). Only counts once the address is confirmed, so
   * nobody becomes admin by signing up with someone else's address.
   */
  adminEmails?: string[];
  /** Defaults to APP_CONFIG.rateLimits.enabled; tests turn it off. */
  rateLimitsEnabled?: boolean;
  /** Defaults to APP_CONFIG.defaultPlan.limits; tests use small limits. */
  defaultPlanLimits?: PlanLimits;
}

export interface Services {
  boards: BoardRepository;
  auth: AuthRepository;
  activity: ActivityRepository;
  events: BoardEventBus;
  mailer: Mailer | null;
  /** Why emails are off (shown in the Admin console); null when they work or the reason is unknown. */
  mailProblem: string | null;
  plans: PlanRepository;
  rateLimiter: RateLimiter;
  config: BackendConfig;
  fetch: typeof fetch;
}

export interface AppEnv {
  Variables: {
    user: StoredUser | null;
    /** Id of the session behind the cookie (null when signed out). */
    sessionId: string | null;
  };
}

export type AppContext = Context<AppEnv>;

/** Name recorded as the author: the signed-in person's name, else the header the web app sends. */
export function getActor(c: AppContext): string {
  const user = c.get('user');
  if (user) {
    return (user.name || user.email).slice(0, MAX_ACTOR_LENGTH);
  }
  const raw = c.req.header('x-user-name');
  if (!raw) {
    return '';
  }
  try {
    return decodeURIComponent(raw).trim().slice(0, MAX_ACTOR_LENGTH);
  } catch {
    return '';
  }
}

/** Who to record in the activity log: the account, or the typed name in no-login mode. */
export function getActivityActor(c: AppContext): ActivityActor {
  return { id: c.get('user')?.id ?? null, name: getActor(c) || 'Someone' };
}

/** Browser tab id so a client can ignore the live-update events it caused itself. */
export function getClientId(c: AppContext): string | null {
  return c.req.header('x-client-id') ?? null;
}

/**
 * Runs work after the response (live-update broadcasts, emails). On Workers it is kept alive with
 * waitUntil; on Node the promise simply runs. Failures are logged, never thrown at the caller.
 */
export function runInBackground(c: AppContext, task: unknown): void {
  const promise = Promise.resolve(task).catch((error: unknown) => {
    console.error('[flowforge] Background task failed:', error);
  });
  try {
    c.executionCtx.waitUntil(promise);
  } catch {
    // No execution context outside Workers; the promise is already running.
  }
}

/** ADMIN_EMAILS ("a@x.org, b@y.org") as lower-case addresses. */
export function parseAdminEmails(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[,;\s]+/)
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.includes('@'));
}

/** Site administrator: the stored role, or a confirmed address listed in ADMIN_EMAILS. */
export function isAdminUser(user: StoredUser | null, config: BackendConfig): boolean {
  if (!user || user.disabled) {
    return false;
  }
  return user.role === 'admin' || isAdminByConfig(user, config);
}

export function isAdminByConfig(user: StoredUser, config: BackendConfig): boolean {
  return user.emailVerified && (config.adminEmails ?? []).includes(user.email.toLowerCase());
}

/** Origin for emailed links. */
export function appOrigin(c: AppContext, config: BackendConfig): string {
  if (config.appUrl) {
    return config.appUrl.replace(/\/+$/, '');
  }
  return new URL(c.req.url).origin;
}
