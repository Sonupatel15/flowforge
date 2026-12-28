import { z } from 'zod';

/* ---------- Accounts ---------- */

export const PASSWORD_MIN_LENGTH = 8;

const EmailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(200);

export const SignUpInputSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  name: z.string().trim().max(80).optional(),
});

export const SignInInputSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, 'Enter your password').max(200),
});

export const ForgotPasswordInputSchema = z.object({ email: EmailSchema });

export const ResetPasswordInputSchema = z.object({
  token: z.string().min(16).max(200),
  password: PasswordSchema,
});

/** The ID token (JWT) returned by Google Identity Services' sign-in button. */
export const GoogleSignInInputSchema = z.object({ credential: z.string().min(20).max(8000) });

export const UpdateProfileInputSchema = z.object({ name: z.string().trim().min(1).max(80) });

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  /** False for accounts that only sign in with Google (they confirm deletion by typing their email). */
  hasPassword?: boolean;
}

/** GET /api/auth/session: what this server offers, and who is signed in. */
export interface AuthSession {
  /** False when the server runs without accounts (local no-login mode). */
  enabled: boolean;
  /** Set when Google sign-in is configured on the server. */
  googleClientId: string | null;
  /** True when password-reset / verification emails can be sent. */
  mailConfigured: boolean;
  user: AuthUser | null;
}

/* ---------- Sharing a sheet with people ---------- */

export const SHEET_ROLES = ['view', 'comment', 'edit'] as const;
export const SheetRoleSchema = z.enum(SHEET_ROLES);
export type SheetRole = z.infer<typeof SheetRoleSchema>;

/** The caller's access to a sheet: its owner, or a member with a role. */
export type BoardAccessRole = 'owner' | SheetRole;

export const AddMemberInputSchema = z.object({
  email: EmailSchema,
  role: SheetRoleSchema,
});

export const UpdateMemberInputSchema = z.object({ role: SheetRoleSchema });

export interface BoardMember {
  email: string;
  role: SheetRole;
  /** Display name once the person has an account. */
  name: string | null;
  addedAt: string;
}

/** GET /api/boards/:id/members */
export interface BoardAccessInfo {
  role: BoardAccessRole;
  owner: { name: string; email: string } | null;
  members: BoardMember[];
}

export type SignUpInput = z.infer<typeof SignUpInputSchema>;
export type SignInInput = z.infer<typeof SignInInputSchema>;
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordInputSchema>;
export type ResetPasswordInput = z.infer<typeof ResetPasswordInputSchema>;
export type GoogleSignInInput = z.infer<typeof GoogleSignInInputSchema>;
export type AddMemberInput = z.infer<typeof AddMemberInputSchema>;
export type UpdateMemberInput = z.infer<typeof UpdateMemberInputSchema>;

/* ---------- Signed-in devices and account deletion ---------- */

/** GET /api/auth/sessions: one entry per signed-in browser/device. */
export interface SessionInfo {
  id: string;
  /** Short description derived from the browser's user agent, e.g. "Chrome on Windows". */
  device: string;
  createdAt: string;
  lastSeenAt: string | null;
  current: boolean;
}

/**
 * DELETE /api/auth/account. Accounts with a password confirm with it; Google-only accounts type
 * their email address instead.
 */
export const DeleteAccountInputSchema = z.object({
  password: z.string().max(200).optional(),
  confirmEmail: z.string().trim().toLowerCase().max(254).optional(),
});

export type DeleteAccountInput = z.infer<typeof DeleteAccountInputSchema>;

/** POST /api/boards/:id/owner: hand a sheet to another account (the old owner keeps edit access). */
export const TransferOwnershipInputSchema = z.object({ email: EmailSchema });

export type TransferOwnershipInput = z.infer<typeof TransferOwnershipInputSchema>;

/* ---------- Sheet activity log ---------- */

export const BOARD_ACTIVITY_ACTIONS = [
  'created',
  'renamed',
  'edited',
  'shared',
  'role-changed',
  'unshared',
  'left',
  'owner-changed',
] as const;

export type BoardActivityAction = (typeof BOARD_ACTIVITY_ACTIONS)[number];

/** GET /api/boards/:id/activity: newest first. */
export interface BoardActivity {
  id: string;
  actor: string;
  action: BoardActivityAction;
  /** e.g. { added: 2, changed: 5, removed: 1 } or { email, role } or { from, to }. */
  detail: Record<string, string | number | null>;
  createdAt: string;
  updatedAt: string;
}
