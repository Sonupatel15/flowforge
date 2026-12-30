import { type ApiErrorBody, APP_CONFIG } from '@flowforge/shared';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { ZodError } from 'zod';

import { ActivityRepository } from './activityRepository.js';
import { AuthRepository } from './auth/authRepository.js';
import type { SqlDatabase } from './db/types.js';
import { HttpError } from './errors.js';
import type { BoardEventBus } from './events.js';
import type { Mailer } from './mail/mailer.js';
import { PlanRepository } from './plans/planRepository.js';
import { RateLimiter } from './rateLimit.js';
import { BoardRepository } from './repository.js';
import type { AppEnv, BackendConfig, Services } from './requestContext.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter, sessionMiddleware } from './routes/auth.js';
import { createBoardRouter } from './routes/boards.js';
import { createElementRouter } from './routes/elements.js';
import { createMemberRouter } from './routes/members.js';
import { API_SECURITY_HEADERS } from './securityHeaders.js';

export interface BackendOptions {
  db: SqlDatabase;
  events: BoardEventBus;
  config: BackendConfig;
  mailer?: Mailer | null;
  /** Why `mailer` is null, e.g. a malformed MAIL_SENDERS (shown to admins; never a password). */
  mailProblem?: string | null;
  /** For tests: replaces global fetch (used to load Google's signing keys). */
  fetch?: typeof fetch;
}

const MAX_BODY_BYTES = APP_CONFIG.requests.maxBodyBytes;

/** The whole API under /api, as a Hono app: `app.fetch(request)` on any runtime. */
export function createApiApp(options: BackendOptions): Hono<AppEnv> {
  const services: Services = {
    boards: new BoardRepository(options.db),
    auth: new AuthRepository(options.db),
    activity: new ActivityRepository(options.db),
    events: options.events,
    mailer: options.mailer ?? null,
    mailProblem: options.mailProblem ?? null,
    plans: new PlanRepository(options.db, options.config.defaultPlanLimits),
    rateLimiter: new RateLimiter(options.db, {
      enabled: options.config.rateLimitsEnabled ?? APP_CONFIG.rateLimits.enabled,
    }),
    config: options.config,
    fetch: options.fetch ?? ((input, init) => fetch(input, init)),
  };

  const app = new Hono<AppEnv>();

  app.onError((error, c) => {
    if (error instanceof ZodError) {
      const body: ApiErrorBody = {
        error: 'Some fields are invalid.',
        details: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      };
      return c.json(body, 400);
    }
    if (error instanceof HttpError) {
      if (error.retryAfterSeconds !== undefined) {
        c.header('Retry-After', String(error.retryAfterSeconds));
      }
      const body: ApiErrorBody = { error: error.message, ...(error.code ? { code: error.code } : {}) };
      return c.json(body, error.status as 400);
    }
    console.error('[flowforge] Unexpected error:', error);
    return c.json({ error: 'Something went wrong on the server.' } satisfies ApiErrorBody, 500);
  });

  app.use('/api/*', async (c, next) => {
    await next();
    // The event stream is long-lived; its headers were sent already and must not be touched.
    if (c.res.headers.get('Content-Type')?.startsWith('text/event-stream')) {
      return;
    }
    for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
      c.res.headers.set(name, value);
    }
  });
  app.use('/api/*', cors());
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json({ error: 'Request body is too large.' } satisfies ApiErrorBody, 413),
    }),
  );
  app.use('/api/*', sessionMiddleware(services));

  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/auth', createAuthRouter(services));
  app.route('/api/admin', createAdminRouter(services));
  app.route('/api/boards', createBoardRouter(services));
  app.route('/api', createMemberRouter(services));
  app.route('/api', createElementRouter(services));
  app.all('/api/*', (c) => c.json({ error: 'API route not found.' } satisfies ApiErrorBody, 404));

  return app;
}
