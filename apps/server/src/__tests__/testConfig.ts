import type { BackendConfig } from '@flowforge/backend';

/** Local defaults: accounts available, sheets without an owner usable without signing in. */
export const LOCAL_CONFIG: BackendConfig = {
  authEnabled: true,
  allowAnonymousSheets: true,
  googleClientId: null,
  appUrl: null,
  // Low on purpose: keeps the tests fast. Production uses up to 100 000.
  passwordHashIterations: 1_000,
  // Tests sign up many accounts from one address; rateLimit tests turn it back on.
  rateLimitsEnabled: false,
};

/** A public deployment: nothing is reachable without signing in. */
export const CLOUD_CONFIG: BackendConfig = {
  ...LOCAL_CONFIG,
  allowAnonymousSheets: false,
  appUrl: 'https://flowforge.example.com',
};
