/**
 * FlowForge settings in one place. Edit a value here and redeploy (`pnpm cf:deploy`) to change it.
 *
 * Only plain, non-secret values belong here: this file is bundled into the web app too, so anyone
 * can read it. Secrets (MAIL_SENDERS) stay in the Cloudflare dashboard / `.env`, and per-deployment
 * values (APP_URL, GOOGLE_CLIENT_ID, ADMIN_EMAILS) stay in wrangler.toml `[vars]` / `.env`.
 *
 * Plans other than the default one are created by an administrator at run time
 * (Account menu → Admin console → Plans) and stored in the database, so they need no redeploy.
 */

export interface PlanLimits {
  /** Cloud sheets the account may own. `null` = unlimited. */
  maxSheets: number | null;
}

export interface RateLimitRule {
  /** Requests allowed per window, per client (IP address, or email for sign-in). */
  limit: number;
  windowSeconds: number;
}

export const APP_CONFIG = {
  sheets: {
    /**
     * Sheets someone may keep in their browser without signing in. Checked in the browser only
     * (nothing reaches the server without an account), so it is a nudge, not a hard limit.
     */
    guestMaxSheets: 2,
  },

  /** The plan every signed-in account has. Plans granted by an admin can only raise the limits. */
  defaultPlan: {
    name: 'Free',
    limits: { maxSheets: 5 } satisfies PlanLimits,
  },

  /**
   * Counted per window in the database (works on Cloudflare D1 and the local SQLite server).
   * Requests over the limit get HTTP 429 with a Retry-After header.
   */
  rateLimits: {
    enabled: true,
    rules: {
      /** Per IP address. */
      signIn: { limit: 20, windowSeconds: 15 * 60 },
      /** Per email address: slows password guessing against one account from many IPs. */
      signInPerEmail: { limit: 10, windowSeconds: 15 * 60 },
      signUp: { limit: 10, windowSeconds: 60 * 60 },
      googleSignIn: { limit: 30, windowSeconds: 15 * 60 },
      /** Forgot password, resend confirmation, change email: anything that sends an email. */
      sendEmail: { limit: 10, windowSeconds: 60 * 60 },
      /** Using a reset link (guessing tokens). */
      resetPassword: { limit: 20, windowSeconds: 15 * 60 },
      /** New cloud sheets per account (includes duplicates, imports and templates). */
      createSheet: { limit: 60, windowSeconds: 60 * 60 },
      /** Inviting people to sheets, per account. */
      shareSheet: { limit: 100, windowSeconds: 60 * 60 },
    } satisfies Record<string, RateLimitRule>,
  },

  auth: {
    sessionDays: 30,
    passwordMinLength: 8,
    resetLinkMinutes: 60,
    verifyLinkHours: 24,
    emailChangeLinkHours: 24,
    /** Minimum gap between two reset / confirmation emails to the same account. */
    emailThrottleSeconds: 60,
    /** Reset links an admin creates in the Admin console when the server cannot send email. */
    adminResetLinkHours: 24,
  },

  requests: {
    /** Largest accepted request body (sheet imports with images are the big ones). */
    maxBodyBytes: 5 * 1024 * 1024,
  },

  /** Switches for optional parts of the web app. */
  features: {
    /**
     * Show the "Install app" button in the top bar when the browser offers installation.
     * Offline support (the service worker) works either way; this only hides the button.
     */
    showInstallApp: false,
  },
} as const;

export type RateLimitName = keyof typeof APP_CONFIG.rateLimits.rules;
