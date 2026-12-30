import {
  APP_CONFIG,
  type AuthUser,
  type BoardMember,
  type SessionInfo,
  type SheetRole,
  type UserRole,
} from '@flowforge/shared';

import type { SqlDatabase } from '../db/types.js';
import { randomToken, sha256Hex } from './crypto.js';

export const SESSION_DAYS = APP_CONFIG.auth.sessionDays;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How often a session's "last active" time is refreshed (avoids a write on every request). */
const LAST_SEEN_REFRESH_MS = 60 * 60 * 1000;
const MAX_USER_AGENT_LENGTH = 300;

export type AuthTokenPurpose = 'reset' | 'verify' | 'email-change';

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  google_sub: string | null;
  email_verified: number;
  job_title: string;
  organization: string;
  role: string;
  disabled: number;
  created_at: string;
  updated_at: string;
}

export interface StoredUser extends AuthUser {
  passwordHash: string | null;
  googleSub: string | null;
  /** Role stored on the account (ADMIN_EMAILS can make someone an admin on top of this). */
  role: UserRole;
  /** Suspended by an admin. */
  disabled: boolean;
}

/** One row of the admin user list. */
export interface ListedUser extends StoredUser {
  lastSeenAt: string | null;
  sheetsOwned: number;
}

/** Editable profile fields; undefined leaves a field unchanged. */
export interface ProfileChanges {
  name?: string;
  jobTitle?: string;
  organization?: string;
}

function toUser(row: UserRow): StoredUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    emailVerified: row.email_verified === 1,
    jobTitle: row.job_title,
    organization: row.organization,
    createdAt: row.created_at,
    passwordHash: row.password_hash,
    googleSub: row.google_sub,
    role: row.role === 'admin' ? 'admin' : 'user',
    disabled: row.disabled === 1,
  };
}

type ListedUserRow = UserRow & { last_seen: string | null; sheets_owned: number };

const LISTED_USER_SELECT = `SELECT u.*,
  (SELECT MAX(COALESCE(s.last_seen_at, s.created_at)) FROM sessions s WHERE s.user_id = u.id) AS last_seen,
  (SELECT COUNT(*) FROM boards b WHERE b.owner_id = u.id) AS sheets_owned
FROM users u`;

function toListedUser(row: ListedUserRow): ListedUser {
  return { ...toUser(row), lastSeenAt: row.last_seen, sheetsOwned: row.sheets_owned };
}

/** The signed-in user behind a session cookie. */
export interface ActiveSession {
  id: string;
  user: StoredUser;
  lastSeenAt: string | null;
}

/** "Chrome on Windows" from a user-agent string; good enough to recognise one's own devices. */
export function describeDevice(userAgent: string): string {
  const browsers: Array<[RegExp, string]> = [
    [/Edg\//, 'Edge'],
    [/OPR\/|Opera/, 'Opera'],
    [/Firefox\//, 'Firefox'],
    [/Chrome\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ];
  const systems: Array<[RegExp, string]> = [
    [/Windows/, 'Windows'],
    [/iPhone|iPad|iPod/, 'iOS'],
    [/Android/, 'Android'],
    [/Mac OS X|Macintosh/, 'macOS'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ];
  const browser = browsers.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = systems.find(([pattern]) => pattern.test(userAgent))?.[1];
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'Unknown device';
}

export function publicUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerified,
    hasPassword: user.passwordHash !== null,
    hasGoogle: user.googleSub !== null,
    jobTitle: user.jobTitle ?? '',
    organization: user.organization ?? '',
    createdAt: user.createdAt,
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Users, sessions, emailed tokens and sheet members. */
export class AuthRepository {
  private readonly db: SqlDatabase;

  constructor(db: SqlDatabase) {
    this.db = db;
  }

  /* ---------- Users ---------- */

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const row = await this.db.first<UserRow>('SELECT * FROM users WHERE email = ?', [email]);
    return row ? toUser(row) : null;
  }

  async findUserById(id: string): Promise<StoredUser | null> {
    const row = await this.db.first<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    return row ? toUser(row) : null;
  }

  async findUserByGoogleSub(sub: string): Promise<StoredUser | null> {
    const row = await this.db.first<UserRow>('SELECT * FROM users WHERE google_sub = ?', [sub]);
    return row ? toUser(row) : null;
  }

  async createUser(input: {
    email: string;
    name: string;
    passwordHash: string | null;
    googleSub: string | null;
    emailVerified: boolean;
  }): Promise<StoredUser> {
    const id = crypto.randomUUID();
    const timestamp = nowIso();
    await this.db.run(
      `INSERT INTO users (id, email, name, password_hash, google_sub, email_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.email,
        input.name,
        input.passwordHash,
        input.googleSub,
        input.emailVerified ? 1 : 0,
        timestamp,
        timestamp,
      ],
    );
    return (await this.findUserById(id)) as StoredUser;
  }

  async linkGoogle(userId: string, googleSub: string): Promise<void> {
    await this.db.run(
      'UPDATE users SET google_sub = ?, email_verified = 1, updated_at = ? WHERE id = ?',
      [googleSub, nowIso(), userId],
    );
  }

  async setPassword(userId: string, passwordHash: string): Promise<void> {
    await this.db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [
      passwordHash,
      nowIso(),
      userId,
    ]);
  }

  async markEmailVerified(userId: string): Promise<void> {
    await this.db.run('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?', [
      nowIso(),
      userId,
    ]);
  }

  async updateProfile(userId: string, changes: ProfileChanges): Promise<void> {
    // Column names are fixed here; only the values come from the request.
    const fields: Array<[column: string, value: string | undefined]> = [
      ['name', changes.name],
      ['job_title', changes.jobTitle],
      ['organization', changes.organization],
    ];
    const changed = fields.filter(([, value]) => value !== undefined);
    if (changed.length === 0) {
      return;
    }
    const assignments = changed.map(([column]) => `${column} = ?`).join(', ');
    await this.db.run(`UPDATE users SET ${assignments}, updated_at = ? WHERE id = ?`, [
      ...changed.map(([, value]) => value as string),
      nowIso(),
      userId,
    ]);
  }

  /**
   * Moves the account to a confirmed new address. Sheets shared with the old address follow the
   * person (an invite already waiting for the new address keeps its role), and links mailed to the
   * old address stop working.
   */
  async changeEmail(userId: string, oldEmail: string, newEmail: string): Promise<void> {
    await this.db.batch([
      {
        sql: 'UPDATE users SET email = ?, email_verified = 1, updated_at = ? WHERE id = ?',
        params: [newEmail, nowIso(), userId],
      },
      { sql: 'UPDATE OR IGNORE board_members SET email = ? WHERE email = ?', params: [newEmail, oldEmail] },
      { sql: 'DELETE FROM board_members WHERE email = ?', params: [oldEmail] },
      { sql: 'DELETE FROM auth_tokens WHERE user_id = ?', params: [userId] },
    ]);
  }

  /* ---------- Administration ---------- */

  /** Accounts whose email or name contains `query` (all when empty), newest first. */
  async listUsers(query: string, offset: number, limit: number): Promise<{ users: ListedUser[]; total: number }> {
    const pattern = `%${query.trim().toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
    const where = "WHERE u.email LIKE ? ESCAPE '\\' OR LOWER(u.name) LIKE ? ESCAPE '\\'";
    const rows = await this.db.all<ListedUserRow>(
      `${LISTED_USER_SELECT} ${where} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
      [pattern, pattern, limit, offset],
    );
    const total = await this.db.first<{ count: number }>(`SELECT COUNT(*) AS count FROM users u ${where}`, [
      pattern,
      pattern,
    ]);
    return {
      users: rows.map(toListedUser),
      total: total?.count ?? 0,
    };
  }

  async findListedUser(userId: string): Promise<ListedUser | null> {
    const row = await this.db.first<ListedUserRow>(`${LISTED_USER_SELECT} WHERE u.id = ?`, [userId]);
    return row ? toListedUser(row) : null;
  }

  async countUsers(): Promise<number> {
    return (await this.db.first<{ count: number }>('SELECT COUNT(*) AS count FROM users'))?.count ?? 0;
  }

  async setRole(userId: string, role: UserRole): Promise<void> {
    await this.db.run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [role, nowIso(), userId]);
  }

  /** Suspending also signs the account out everywhere. */
  async setDisabled(userId: string, disabled: boolean): Promise<void> {
    const statements = [
      {
        sql: 'UPDATE users SET disabled = ?, updated_at = ? WHERE id = ?',
        params: [disabled ? 1 : 0, nowIso(), userId],
      },
    ];
    if (disabled) {
      statements.push({ sql: 'DELETE FROM sessions WHERE user_id = ?', params: [userId] });
    }
    await this.db.batch(statements);
  }

  /* ---------- Sessions (cookie token → user) ---------- */

  async createSession(
    userId: string,
    userAgent = '',
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    const now = nowIso();
    await this.db.run(
      `INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        await sha256Hex(token),
        userId,
        now,
        expiresAt.toISOString(),
        userAgent.slice(0, MAX_USER_AGENT_LENGTH),
        now,
      ],
    );
    return { token, expiresAt };
  }

  async findSession(token: string): Promise<ActiveSession | null> {
    const id = await sha256Hex(token);
    const row = await this.db.first<UserRow & { session_last_seen: string | null }>(
      `SELECT u.*, s.last_seen_at AS session_last_seen FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
      [id, nowIso()],
    );
    return row ? { id, user: toUser(row), lastSeenAt: row.session_last_seen } : null;
  }

  /** Whether `lastSeenAt` is old enough to be worth refreshing. */
  static needsLastSeenRefresh(lastSeenAt: string | null): boolean {
    return !lastSeenAt || Date.now() - Date.parse(lastSeenAt) > LAST_SEEN_REFRESH_MS;
  }

  async touchSession(sessionId: string): Promise<void> {
    await this.db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', [nowIso(), sessionId]);
  }

  async listSessions(userId: string, currentSessionId: string | null): Promise<SessionInfo[]> {
    const rows = await this.db.all<{
      id: string;
      user_agent: string;
      created_at: string;
      last_seen_at: string | null;
    }>(
      `SELECT id, user_agent, created_at, last_seen_at FROM sessions
       WHERE user_id = ? AND expires_at > ?
       ORDER BY COALESCE(last_seen_at, created_at) DESC`,
      [userId, nowIso()],
    );
    return rows.map((row) => ({
      id: row.id,
      device: describeDevice(row.user_agent),
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      current: row.id === currentSessionId,
    }));
  }

  async deleteSession(token: string): Promise<void> {
    await this.db.run('DELETE FROM sessions WHERE id = ?', [await sha256Hex(token)]);
  }

  /** Signs out one device; only the account's own sessions can be removed. */
  async deleteSessionById(userId: string, sessionId: string): Promise<boolean> {
    const { changes } = await this.db.run('DELETE FROM sessions WHERE id = ? AND user_id = ?', [
      sessionId,
      userId,
    ]);
    return changes > 0;
  }

  /** Signs the person out everywhere (after a password reset), or everywhere but `keepId`. */
  async deleteUserSessions(userId: string, keepId: string | null = null): Promise<number> {
    const { changes } = await this.db.run('DELETE FROM sessions WHERE user_id = ? AND id != ?', [
      userId,
      keepId ?? '',
    ]);
    return changes;
  }

  /**
   * Deletes an account and everything that only it owns: its sheets (with their nodes, edges,
   * members and activity), its memberships on other people's sheets, sessions and emailed links.
   * Activity it left on other sheets keeps the name but loses the link to the account.
   */
  async deleteUser(user: StoredUser): Promise<void> {
    await this.db.batch([
      { sql: 'DELETE FROM boards WHERE owner_id = ?', params: [user.id] },
      { sql: 'DELETE FROM board_members WHERE email = ?', params: [user.email] },
      { sql: 'UPDATE board_activity SET actor_id = NULL WHERE actor_id = ?', params: [user.id] },
      { sql: 'DELETE FROM users WHERE id = ?', params: [user.id] },
    ]);
  }

  /* ---------- Emailed one-time tokens (password reset, email verification, email change) ---------- */

  /** `newEmail` is only set for 'email-change' tokens. */
  async createAuthToken(
    userId: string,
    purpose: AuthTokenPurpose,
    validForMs: number,
    newEmail: string | null = null,
  ): Promise<string> {
    const token = randomToken();
    await this.db.batch([
      // One live link per purpose: a new email invalidates the previous one.
      { sql: 'DELETE FROM auth_tokens WHERE user_id = ? AND purpose = ?', params: [userId, purpose] },
      {
        sql: `INSERT INTO auth_tokens (id, user_id, purpose, created_at, expires_at, new_email)
              VALUES (?, ?, ?, ?, ?, ?)`,
        params: [
          await sha256Hex(token),
          userId,
          purpose,
          nowIso(),
          new Date(Date.now() + validForMs).toISOString(),
          newEmail,
        ],
      },
    ]);
    return token;
  }

  /** When the last token of this purpose was issued (to throttle repeated emails). */
  async lastAuthTokenAt(userId: string, purpose: AuthTokenPurpose): Promise<Date | null> {
    const row = await this.db.first<{ created_at: string }>(
      'SELECT created_at FROM auth_tokens WHERE user_id = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1',
      [userId, purpose],
    );
    return row ? new Date(row.created_at) : null;
  }

  /** Uses up a token: returns its user id once, or null when unknown, used or expired. */
  async consumeAuthToken(token: string, purpose: AuthTokenPurpose): Promise<string | null> {
    return (await this.takeAuthToken(token, purpose))?.user_id ?? null;
  }

  /** Uses up an email-change token: the account and the address it asked to move to. */
  async consumeEmailChangeToken(token: string): Promise<{ userId: string; newEmail: string } | null> {
    const row = await this.takeAuthToken(token, 'email-change');
    return row?.new_email ? { userId: row.user_id, newEmail: row.new_email } : null;
  }

  private async takeAuthToken(
    token: string,
    purpose: AuthTokenPurpose,
  ): Promise<{ user_id: string; new_email: string | null } | null> {
    const id = await sha256Hex(token);
    const row = await this.db.first<{ user_id: string; expires_at: string; new_email: string | null }>(
      'SELECT user_id, expires_at, new_email FROM auth_tokens WHERE id = ? AND purpose = ?',
      [id, purpose],
    );
    if (!row) {
      return null;
    }
    const { changes } = await this.db.run('DELETE FROM auth_tokens WHERE id = ?', [id]);
    if (changes === 0 || Date.parse(row.expires_at) <= Date.now()) {
      return null;
    }
    return row;
  }

  /* ---------- Sheet members ---------- */

  async getMemberRole(boardId: string, email: string): Promise<SheetRole | null> {
    const row = await this.db.first<{ role: SheetRole }>(
      'SELECT role FROM board_members WHERE board_id = ? AND email = ?',
      [boardId, email],
    );
    return row?.role ?? null;
  }

  async listMembers(boardId: string): Promise<BoardMember[]> {
    const rows = await this.db.all<{
      email: string;
      role: SheetRole;
      added_at: string;
      name: string | null;
    }>(
      `SELECT m.email, m.role, m.added_at, u.name FROM board_members m
       LEFT JOIN users u ON u.email = m.email
       WHERE m.board_id = ? ORDER BY m.added_at ASC`,
      [boardId],
    );
    return rows.map((row) => ({
      email: row.email,
      role: row.role,
      name: row.name || null,
      addedAt: row.added_at,
    }));
  }

  async upsertMember(boardId: string, email: string, role: SheetRole, addedBy: string): Promise<void> {
    await this.db.run(
      `INSERT INTO board_members (board_id, email, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (board_id, email) DO UPDATE SET role = excluded.role`,
      [boardId, email, role, addedBy, nowIso()],
    );
  }

  async removeMember(boardId: string, email: string): Promise<boolean> {
    const { changes } = await this.db.run(
      'DELETE FROM board_members WHERE board_id = ? AND email = ?',
      [boardId, email],
    );
    return changes > 0;
  }
}
