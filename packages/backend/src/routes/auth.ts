import {
  APP_CONFIG,
  type AuthSession,
  ChangeEmailInputSchema,
  ChangePasswordInputSchema,
  DeleteAccountInputSchema,
  ForgotPasswordInputSchema,
  GoogleSignInInputSchema,
  ResetPasswordInputSchema,
  SignInInputSchema,
  SignUpInputSchema,
  UpdateProfileInputSchema,
} from '@flowforge/shared';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';

import {
  AuthRepository,
  type AuthTokenPurpose,
  publicUser,
  SESSION_DAYS,
  type StoredUser,
} from '../auth/authRepository.js';
import { hashPassword, verifyPassword } from '../auth/crypto.js';
import { verifyGoogleIdToken } from '../auth/google.js';
import { HttpError } from '../errors.js';
import {
  confirmEmailChangeMessage,
  emailChangedNotice,
  passwordChangedEmail,
  passwordResetEmail,
  verifyEmailMessage,
} from '../mail/mailer.js';
import { clientAddress } from '../rateLimit.js';
import {
  type AppContext,
  type AppEnv,
  appOrigin,
  isAdminUser,
  runInBackground,
  type Services,
} from '../requestContext.js';
import { readJson } from './readJson.js';

export const SESSION_COOKIE = 'ff_session';
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const RESET_VALID_MS = APP_CONFIG.auth.resetLinkMinutes * MINUTE_MS;
const VERIFY_VALID_MS = APP_CONFIG.auth.verifyLinkHours * HOUR_MS;
const EMAIL_CHANGE_VALID_MS = APP_CONFIG.auth.emailChangeLinkHours * HOUR_MS;
/** Minimum gap between two reset / verification emails to the same account. */
const EMAIL_THROTTLE_MS = APP_CONFIG.auth.emailThrottleSeconds * 1000;

/** Reads the session cookie and puts the signed-in user (or null) on the context. */
export function sessionMiddleware(services: Services) {
  return createMiddleware<AppEnv>(async (c, next) => {
    let user: StoredUser | null = null;
    let sessionId: string | null = null;
    const token = services.config.authEnabled ? getCookie(c, SESSION_COOKIE) : undefined;
    if (token) {
      const session = await services.auth.findSession(token);
      // A suspended account's sessions are deleted when it is suspended; this is a second guard.
      if (session && !session.user.disabled) {
        user = session.user;
        sessionId = session.id;
        if (AuthRepository.needsLastSeenRefresh(session.lastSeenAt)) {
          runInBackground(c, services.auth.touchSession(session.id));
        }
      } else {
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
      }
    }
    c.set('user', user);
    c.set('sessionId', sessionId);
    await next();
  });
}

function isHttps(c: AppContext): boolean {
  return new URL(c.req.url).protocol === 'https:';
}

export function createAuthRouter(services: Services): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const { auth, config, mailer, plans, rateLimiter } = services;
  // Without mail there is no way to prove an address, so accounts count as confirmed.
  const requireVerification = mailer !== null;

  async function session(user: StoredUser | null): Promise<AuthSession> {
    const base: AuthSession = {
      enabled: config.authEnabled,
      googleClientId: config.authEnabled ? config.googleClientId : null,
      mailConfigured: mailer !== null,
      user: null,
    };
    if (!user) {
      return base;
    }
    return {
      ...base,
      user: { ...publicUser(user), isAdmin: isAdminUser(user, config) },
      plan: await plans.accountPlan(user.id),
    };
  }

  async function signIn(c: AppContext, user: StoredUser): Promise<Response> {
    if (user.disabled) {
      throw new HttpError(403, 'This account is suspended. Contact the administrator of this site.', {
        code: 'account-suspended',
      });
    }
    const { token, expiresAt } = await auth.createSession(user.id, c.req.header('user-agent') ?? '');
    setCookie(c, SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      secure: isHttps(c),
      sameSite: 'Lax',
      maxAge: SESSION_DAYS * 24 * 60 * 60,
      expires: expiresAt,
    });
    return c.json(await session(user));
  }

  async function sendVerification(c: AppContext, user: StoredUser): Promise<void> {
    if (!mailer || user.emailVerified) {
      return;
    }
    const token = await auth.createAuthToken(user.id, 'verify', VERIFY_VALID_MS);
    const url = `${appOrigin(c, config)}/api/auth/verify?token=${encodeURIComponent(token)}`;
    await mailer.send(verifyEmailMessage(user.email, url));
  }

  function notifyPasswordChanged(c: AppContext, email: string): void {
    if (mailer) {
      runInBackground(c, mailer.send(passwordChangedEmail(email, `${appOrigin(c, config)}/`)));
    }
  }

  async function throttled(userId: string, purpose: AuthTokenPurpose): Promise<boolean> {
    const last = await auth.lastAuthTokenAt(userId, purpose);
    return last !== null && Date.now() - last.getTime() < EMAIL_THROTTLE_MS;
  }

  router.use('*', async (c, next) => {
    if (!config.authEnabled && c.req.path !== '/api/auth/session') {
      throw new HttpError(404, 'Accounts are turned off on this server.');
    }
    await next();
  });

  router.get('/session', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await session(c.get('user')));
  });

  router.post('/signup', async (c) => {
    await rateLimiter.hit('signUp', clientAddress(c));
    const input = SignUpInputSchema.parse(await readJson(c));
    const existing = await auth.findUserByEmail(input.email);
    if (existing) {
      throw new HttpError(
        409,
        existing.passwordHash
          ? 'An account with this email already exists. Sign in instead.'
          : 'This email signs in with Google. Use “Continue with Google”, or “Forgot password” to add a password.',
      );
    }
    const user = await auth.createUser({
      email: input.email,
      name: input.name || input.email.split('@')[0],
      passwordHash: await hashPassword(input.password, config.passwordHashIterations),
      googleSub: null,
      emailVerified: !requireVerification,
    });
    runInBackground(c, sendVerification(c, user));
    return signIn(c, user);
  });

  router.post('/signin', async (c) => {
    const input = SignInInputSchema.parse(await readJson(c));
    await rateLimiter.hit('signIn', clientAddress(c));
    await rateLimiter.hit('signInPerEmail', input.email);
    const user = await auth.findUserByEmail(input.email);
    const valid = user?.passwordHash
      ? await verifyPassword(input.password, user.passwordHash)
      : false;
    if (!user || !valid) {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    return signIn(c, user);
  });

  router.post('/google', async (c) => {
    if (!config.googleClientId) {
      throw new HttpError(404, 'Google sign-in is not configured on this server.');
    }
    await rateLimiter.hit('googleSignIn', clientAddress(c));
    const { credential } = GoogleSignInInputSchema.parse(await readJson(c));
    const profile = await verifyGoogleIdToken(credential, config.googleClientId, services.fetch);
    let user = await auth.findUserByGoogleSub(profile.sub);
    if (!user) {
      const byEmail = await auth.findUserByEmail(profile.email);
      if (byEmail) {
        // Google has verified the address, so it is the same person: link the accounts.
        await auth.linkGoogle(byEmail.id, profile.sub);
        user = { ...byEmail, googleSub: profile.sub, emailVerified: true };
      } else {
        user = await auth.createUser({
          email: profile.email,
          name: profile.name,
          passwordHash: null,
          googleSub: profile.sub,
          emailVerified: true,
        });
      }
    }
    return signIn(c, user);
  });

  router.post('/signout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) {
      await auth.deleteSession(token);
    }
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json(await session(null));
  });

  router.patch('/profile', async (c) => {
    const user = c.get('user');
    if (!user) {
      throw new HttpError(401, 'Sign in first.');
    }
    const changes = UpdateProfileInputSchema.parse(await readJson(c));
    await auth.updateProfile(user.id, changes);
    return c.json(await session(await auth.findUserById(user.id)));
  });

  /** Always answers 204 so the form does not reveal which emails have accounts. */
  router.post('/forgot', async (c) => {
    const { email } = ForgotPasswordInputSchema.parse(await readJson(c));
    if (!mailer) {
      throw new HttpError(503, 'Password reset emails are not set up on this server yet.');
    }
    await rateLimiter.hit('sendEmail', clientAddress(c));
    const user = await auth.findUserByEmail(email);
    if (user && !(await throttled(user.id, 'reset'))) {
      const token = await auth.createAuthToken(user.id, 'reset', RESET_VALID_MS);
      const url = `${appOrigin(c, config)}/?reset=${encodeURIComponent(token)}`;
      runInBackground(c, mailer.send(passwordResetEmail(user.email, url)));
    }
    return c.body(null, 204);
  });

  router.post('/reset', async (c) => {
    await rateLimiter.hit('resetPassword', clientAddress(c));
    const input = ResetPasswordInputSchema.parse(await readJson(c));
    const userId = await auth.consumeAuthToken(input.token, 'reset');
    const user = userId ? await auth.findUserById(userId) : null;
    if (!user) {
      throw new HttpError(400, 'This reset link is invalid or has expired. Ask for a new one.');
    }
    await auth.setPassword(user.id, await hashPassword(input.password, config.passwordHashIterations));
    // The reset email proved the inbox belongs to them.
    await auth.markEmailVerified(user.id);
    await auth.deleteUserSessions(user.id);
    notifyPasswordChanged(c, user.email);
    return signIn(c, { ...user, emailVerified: true });
  });

  /** Link from the confirmation email; lands back in the app with ?verified=1 or 0. */
  router.get('/verify', async (c) => {
    const token = c.req.query('token') ?? '';
    const userId = token ? await auth.consumeAuthToken(token, 'verify') : null;
    if (userId) {
      await auth.markEmailVerified(userId);
    }
    return c.redirect(`/?verified=${userId ? '1' : '0'}`, 302);
  });

  function requireUser(c: AppContext): StoredUser {
    const user = c.get('user');
    if (!user) {
      throw new HttpError(401, 'Sign in first.');
    }
    return user;
  }

  /* ---------- Signed-in devices ---------- */

  router.get('/sessions', async (c) => {
    const user = requireUser(c);
    c.header('Cache-Control', 'no-store');
    return c.json(await auth.listSessions(user.id, c.get('sessionId')));
  });

  /** Signs out every other device; this one stays signed in. */
  router.post('/sessions/revoke-others', async (c) => {
    const user = requireUser(c);
    const removed = await auth.deleteUserSessions(user.id, c.get('sessionId'));
    return c.json({ removed });
  });

  router.delete('/sessions/:id', async (c) => {
    const user = requireUser(c);
    const sessionId = c.req.param('id');
    if (!(await auth.deleteSessionById(user.id, sessionId))) {
      throw new HttpError(404, 'That device is already signed out.');
    }
    if (sessionId === c.get('sessionId')) {
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
    }
    return c.body(null, 204);
  });

  /* ---------- Change password ---------- */

  /**
   * Needs the current password. Google-only accounts have none: they add one through
   * "Forgot password", which proves they own the inbox.
   */
  router.post('/password', async (c) => {
    const user = requireUser(c);
    const input = ChangePasswordInputSchema.parse(await readJson(c));
    if (!user.passwordHash) {
      throw new HttpError(
        400,
        'This account signs in with Google and has no password yet. Use “Forgot password” to add one.',
      );
    }
    if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw new HttpError(403, 'Your current password is not correct.');
    }
    if (input.newPassword === input.currentPassword) {
      throw new HttpError(400, 'Choose a password different from your current one.');
    }
    await auth.setPassword(user.id, await hashPassword(input.newPassword, config.passwordHashIterations));
    // Anyone holding the old password or another session is locked out; this device stays signed in.
    const signedOut = await auth.deleteUserSessions(user.id, c.get('sessionId'));
    notifyPasswordChanged(c, user.email);
    return c.json({ signedOut });
  });

  /* ---------- Change email ---------- */

  /** Mails a confirmation link to the new address; nothing changes until it is clicked. */
  router.post('/email', async (c) => {
    const user = requireUser(c);
    const input = ChangeEmailInputSchema.parse(await readJson(c));
    if (!mailer) {
      throw new HttpError(503, 'Changing your email needs emails, which are not set up on this server yet.');
    }
    await rateLimiter.hit('sendEmail', `user:${user.id}`);
    if (user.passwordHash) {
      const valid = input.password ? await verifyPassword(input.password, user.passwordHash) : false;
      if (!valid) {
        throw new HttpError(403, 'Your current password is not correct.');
      }
    }
    if (input.newEmail === user.email) {
      throw new HttpError(400, 'That is already your email address.');
    }
    // Sign-up already tells whether an address has an account, so saying so here reveals nothing new.
    if (await auth.findUserByEmail(input.newEmail)) {
      throw new HttpError(409, 'Another account already uses that email address.');
    }
    if (await throttled(user.id, 'email-change')) {
      throw new HttpError(429, 'A confirmation email was just sent. Wait a minute before asking again.');
    }
    const token = await auth.createAuthToken(user.id, 'email-change', EMAIL_CHANGE_VALID_MS, input.newEmail);
    const url = `${appOrigin(c, config)}/api/auth/email/confirm?token=${encodeURIComponent(token)}`;
    runInBackground(c, mailer.send(confirmEmailChangeMessage(input.newEmail, url)));
    return c.body(null, 204);
  });

  /** Link from the email-change message; lands back in the app with ?email-changed=1 or 0. */
  router.get('/email/confirm', async (c) => {
    const token = c.req.query('token') ?? '';
    const change = token ? await auth.consumeEmailChangeToken(token) : null;
    const user = change ? await auth.findUserById(change.userId) : null;
    // The address may have been taken by a new sign-up since the link was sent.
    if (!change || !user || (await auth.findUserByEmail(change.newEmail))) {
      return c.redirect('/?email-changed=0', 302);
    }
    await auth.changeEmail(user.id, user.email, change.newEmail);
    if (mailer) {
      const notice = emailChangedNotice(user.email, change.newEmail, `${appOrigin(c, config)}/`);
      runInBackground(c, mailer.send(notice));
    }
    return c.redirect('/?email-changed=1', 302);
  });

  /* ---------- Delete account ---------- */

  router.delete('/account', async (c) => {
    const user = requireUser(c);
    const input = DeleteAccountInputSchema.parse(await readJson(c));
    if (user.passwordHash) {
      const valid = input.password ? await verifyPassword(input.password, user.passwordHash) : false;
      if (!valid) {
        throw new HttpError(403, 'The password is not correct.');
      }
    } else if (input.confirmEmail !== user.email) {
      throw new HttpError(403, 'Type your email address exactly to confirm.');
    }
    await auth.deleteUser(user);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json(await session(null));
  });

  router.post('/verify/resend', async (c) => {
    const user = c.get('user');
    if (!user) {
      throw new HttpError(401, 'Sign in first.');
    }
    if (!mailer) {
      throw new HttpError(503, 'Emails are not set up on this server yet.');
    }
    await rateLimiter.hit('sendEmail', `user:${user.id}`);
    if (!user.emailVerified && !(await throttled(user.id, 'verify'))) {
      runInBackground(c, sendVerification(c, user));
    }
    return c.body(null, 204);
  });

  return router;
}
