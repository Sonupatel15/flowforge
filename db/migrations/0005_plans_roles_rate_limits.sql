-- Site administrators, plans with sheet limits, subscriptions, and rate-limit counters.

-- 'user' | 'admin'. Addresses in ADMIN_EMAILS are admins too, whatever this says.
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';
-- 1 = suspended by an admin: cannot sign in, existing sessions stop working.
ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;

-- Plans an admin creates (e.g. "Pro", "Team"). The default plan every account has is defined in
-- packages/shared/src/appConfig.ts, not here.
CREATE TABLE IF NOT EXISTS plans (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  -- NULL = unlimited
  max_sheets  INTEGER,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Which plans an account has. An account may hold several; the most generous limit wins.
-- provider 'manual' = granted by an admin. Payment providers (Razorpay, Paddle, …) add rows later
-- with their own provider name and subscription id, kept up to date by their webhooks.
CREATE TABLE IF NOT EXISTS subscriptions (
  id                       TEXT PRIMARY KEY,
  user_id                  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id                  TEXT NOT NULL REFERENCES plans(id),
  provider                 TEXT NOT NULL DEFAULT 'manual',
  provider_subscription_id TEXT,
  -- active | trialing | past_due | canceled
  status                   TEXT NOT NULL DEFAULT 'active',
  -- NULL = no end date
  current_period_end       TEXT,
  granted_by               TEXT NOT NULL DEFAULT '',
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_plan ON subscriptions(plan_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_provider
  ON subscriptions(provider, provider_subscription_id) WHERE provider_subscription_id IS NOT NULL;

-- Fixed-window request counters; key = rule:client:window. Expired rows are pruned as it runs.
CREATE TABLE IF NOT EXISTS rate_limits (
  key        TEXT PRIMARY KEY,
  count      INTEGER NOT NULL,
  -- epoch milliseconds
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits(expires_at);
