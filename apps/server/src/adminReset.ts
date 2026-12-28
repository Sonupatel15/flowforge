import { AuthRepository, randomToken, sha256Hex, type SqlDatabase } from '@flowforge/backend';

/**
 * Password-reset links an administrator hands to someone by hand, for servers that cannot send
 * email. The link is the same one "Forgot password" mails, so the person chooses their own
 * password and the administrator never learns it.
 */

/** Longer than an emailed link (1 h), because it is passed on by hand. */
export const ADMIN_RESET_VALID_HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;

export function resetLinkUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/?reset=${encodeURIComponent(token)}`;
}

/** Local SQLite: creates the link for an existing account; null when no account has that email. */
export async function createLocalResetToken(db: SqlDatabase, email: string): Promise<string | null> {
  const auth = new AuthRepository(db);
  const user = await auth.findUserByEmail(email);
  if (!user) {
    return null;
  }
  return auth.createAuthToken(user.id, 'reset', ADMIN_RESET_VALID_HOURS * HOUR_MS);
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Cloudflare D1: the CLI cannot reach the remote database, so it prints SQL for
 * `wrangler d1 execute`. It writes nothing when no account has that email (0 rows written).
 */
export async function d1ResetSql(email: string): Promise<{ token: string; sql: string }> {
  const token = randomToken();
  const now = new Date();
  const expires = new Date(now.getTime() + ADMIN_RESET_VALID_HOURS * HOUR_MS);
  const userId = `(SELECT id FROM users WHERE email = ${sqlString(email)})`;
  const sql = [
    `DELETE FROM auth_tokens WHERE purpose = 'reset' AND user_id = ${userId}`,
    `INSERT INTO auth_tokens (id, user_id, purpose, created_at, expires_at) SELECT ${sqlString(
      await sha256Hex(token),
    )}, id, 'reset', ${sqlString(now.toISOString())}, ${sqlString(expires.toISOString())} FROM users WHERE email = ${sqlString(email)}`,
  ].join('; ');
  return { token, sql: `${sql};` };
}
