import type {
  AuthSession,
  AuthUser,
  BoardAccessRole,
  DeleteAccountInput,
  SessionInfo,
  UpdateProfileInput,
} from '@flowforge/shared';
import { create } from 'zustand';

import { useUiStore } from '@/store/uiStore';

/**
 * Who is signed in and where sheets are stored.
 *
 *  - `local`:  sheets live in this browser (IndexedDB). Used when nobody is signed in, and on
 *              deployments without an API (static hosting) — exactly the app as it was before.
 *  - `server`: sheets live in the server database (Cloudflare D1, or local SQLite), so they can be
 *              shared with people and edited together. Used once someone signs in (or when the
 *              build forces it with VITE_STORAGE_MODE=server).
 *
 * The mode is decided once at start-up; signing in or out reloads the page to switch.
 */

export type StorageMode = 'local' | 'server';

interface SessionState {
  /** What the server offers; null when no FlowForge API is reachable. */
  auth: AuthSession | null;
  user: AuthUser | null;
  mode: StorageMode;
  /** The signed-in person's access to server sheets, by sheet id. */
  roles: Record<string, BoardAccessRole>;
  /** Which sign-in dialog is open. */
  dialog: 'sign-in' | 'reset' | null;
  /** Token from a password-reset email link. */
  resetToken: string | null;

  setRoles: (roles: Record<string, BoardAccessRole>) => void;
  setRole: (boardId: string, role: BoardAccessRole) => void;
  openDialog: (dialog: SessionState['dialog']) => void;
  setUser: (user: AuthUser) => void;
}

const FORCED_SERVER = import.meta.env.VITE_STORAGE_MODE === 'server';
const CACHED_USER_KEY = 'flowforge:signedInUser';
const SESSION_TIMEOUT_MS = 5000;

export const useSessionStore = create<SessionState>()((set) => ({
  auth: null,
  user: null,
  mode: FORCED_SERVER ? 'server' : 'local',
  roles: {},
  dialog: null,
  resetToken: null,

  setRoles: (roles) => set((state) => ({ roles: { ...state.roles, ...roles } })),
  setRole: (boardId, role) => set((state) => ({ roles: { ...state.roles, [boardId]: role } })),
  openDialog: (dialog) => set({ dialog }),
  setUser: (user) => set((state) => ({ user, auth: state.auth ? { ...state.auth, user } : state.auth })),
}));

/** True when the signed-in person still has to confirm their email (and the server can email). */
export function useNeedsEmailConfirmation(): boolean {
  const user = useSessionStore((state) => state.user);
  const mailConfigured = useSessionStore((state) => state.auth?.mailConfigured ?? false);
  return Boolean(user && !user.emailVerified && mailConfigured);
}

export function storageMode(): StorageMode {
  return useSessionStore.getState().mode;
}

function readCachedUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: AuthUser | null): void {
  try {
    if (user) {
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // Storage blocked: offline start-up then falls back to browser sheets.
  }
}

function isAuthSession(value: unknown): value is AuthSession {
  return Boolean(value) && typeof (value as AuthSession).enabled === 'boolean';
}

/** Asks the server who is signed in. Runs once, before the app renders. */
export async function initSession(): Promise<void> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SESSION_TIMEOUT_MS);
  let auth: AuthSession | null = null;
  let unreachable = false;
  try {
    const response = await fetch('/api/auth/session', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    // Static hosting answers /api/* with the web app's HTML: that means "no API here".
    const body: unknown = response.headers.get('content-type')?.includes('application/json')
      ? await response.json()
      : null;
    if (response.ok && isAuthSession(body)) {
      auth = body;
    }
  } catch {
    unreachable = true;
  } finally {
    window.clearTimeout(timer);
  }

  let user = auth?.user ?? null;
  if (unreachable) {
    // Offline start: keep using the account's sheets (edits queue and sync on reconnect).
    user = readCachedUser();
    if (user) {
      auth = { enabled: true, googleClientId: null, mailConfigured: false, user };
    }
  } else {
    writeCachedUser(user);
  }

  const params = new URLSearchParams(window.location.search);
  const resetToken = params.get('reset');
  useSessionStore.setState({
    auth,
    user,
    mode: user || FORCED_SERVER ? 'server' : 'local',
    resetToken,
    dialog: resetToken && auth?.enabled ? 'reset' : null,
  });
  if (user) {
    // The account name is the author name on everything this person creates.
    useUiStore.getState().setUserName(user.name || user.email);
  }
}

/* ---------- Auth requests ---------- */

export class AuthRequestError extends Error {}

async function authRequest<T = AuthSession>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T | null> {
  let response: Response;
  try {
    response = await fetch(`/api/auth${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AuthRequestError('Cannot reach the server. Check your connection.');
  }
  if (response.status === 204) {
    return null;
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = payload as { error?: string; details?: Array<{ message: string }> } | null;
    throw new AuthRequestError(
      error?.details?.[0]?.message ?? error?.error ?? `Request failed (${response.status}).`,
    );
  }
  return payload as T;
}

const AFTER_SIGN_IN_KEY = 'flowforge:afterSignIn';

/** A shared sheet someone tried to open before signing in; opened right after they do. */
export function rememberSheetForAfterSignIn(boardId: string): void {
  try {
    sessionStorage.setItem(AFTER_SIGN_IN_KEY, `/board/${encodeURIComponent(boardId)}`);
  } catch {
    // Storage blocked: they land on their first sheet instead.
  }
}

/** After signing in or out the page reloads, so every sheet comes from the right place. */
function reloadHome(): void {
  let target = '/';
  try {
    target = sessionStorage.getItem(AFTER_SIGN_IN_KEY) ?? '/';
    sessionStorage.removeItem(AFTER_SIGN_IN_KEY);
  } catch {
    // Storage blocked: go home.
  }
  window.location.replace(target);
}

async function signInWith(path: string, body: unknown): Promise<void> {
  const session = await authRequest('POST', path, body);
  writeCachedUser(session?.user ?? null);
  reloadHome();
}

export const authApi = {
  signIn: (email: string, password: string) => signInWith('/signin', { email, password }),
  signUp: (email: string, password: string, name: string) =>
    signInWith('/signup', { email, password, name: name || undefined }),
  signInWithGoogle: (credential: string) => signInWith('/google', { credential }),
  resetPassword: (token: string, password: string) => signInWith('/reset', { token, password }),
  forgotPassword: async (email: string): Promise<void> => {
    await authRequest('POST', '/forgot', { email });
  },
  /** Re-reads the session: plan and sheet usage, or an admin role granted meanwhile. */
  refreshSession: async (): Promise<void> => {
    const session = await authRequest('GET', '/session');
    // Signed out elsewhere: keep the current state; the next request that needs the account says so.
    if (session?.user) {
      writeCachedUser(session.user);
      useSessionStore.setState({ auth: session, user: session.user });
    }
  },
  resendVerification: async (): Promise<void> => {
    await authRequest('POST', '/verify/resend');
  },
  /** Saves display name, job title and organization (only the fields given change). */
  updateProfile: async (changes: UpdateProfileInput): Promise<void> => {
    const session = await authRequest('PATCH', '/profile', changes);
    if (session?.user) {
      writeCachedUser(session.user);
      useSessionStore.getState().setUser(session.user);
      useUiStore.getState().setUserName(session.user.name);
    }
  },
  /** Mails a confirmation link to the new address; the email changes once it is clicked. */
  requestEmailChange: async (newEmail: string, password?: string): Promise<void> => {
    await authRequest('POST', '/email', { newEmail, password });
  },
  /** Changes the password; returns how many other devices were signed out. */
  changePassword: async (currentPassword: string, newPassword: string): Promise<number> =>
    (await authRequest<{ signedOut: number }>('POST', '/password', { currentPassword, newPassword }))
      ?.signedOut ?? 0,
  signOut: async (): Promise<void> => {
    try {
      await authRequest('POST', '/signout');
    } finally {
      writeCachedUser(null);
      reloadHome();
    }
  },
  listSessions: async (): Promise<SessionInfo[]> =>
    (await authRequest<SessionInfo[]>('GET', '/sessions')) ?? [],
  signOutDevice: async (sessionId: string): Promise<void> => {
    await authRequest('DELETE', `/sessions/${encodeURIComponent(sessionId)}`);
  },
  /** Signs out every other device; returns how many were signed out. */
  signOutOtherDevices: async (): Promise<number> =>
    (await authRequest<{ removed: number }>('POST', '/sessions/revoke-others'))?.removed ?? 0,
  /** Deletes the account and its sheets for good, then reloads signed out. */
  deleteAccount: async (input: DeleteAccountInput): Promise<void> => {
    await authRequest('DELETE', '/account', input);
    writeCachedUser(null);
    try {
      sessionStorage.removeItem(AFTER_SIGN_IN_KEY);
    } catch {
      // Storage blocked: nothing to clear.
    }
    reloadHome();
  },
};
