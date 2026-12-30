import { z } from 'zod';

import type { AccountPlan } from './admin.js';
import { APP_CONFIG } from './appConfig.js';

/* ---------- Accounts ---------- */

export const PASSWORD_MIN_LENGTH = APP_CONFIG.auth.passwordMinLength;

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

export const PROFILE_LIMITS = { name: 80, jobTitle: 80, organization: 120 } as const;

/** PATCH /api/auth/profile: only the fields sent are changed; an empty string clears an optional one. */
export const UpdateProfileInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a display name').max(PROFILE_LIMITS.name).optional(),
  jobTitle: z.string().trim().max(PROFILE_LIMITS.jobTitle).optional(),
  organization: z.string().trim().max(PROFILE_LIMITS.organization).optional(),
});

/** POST /api/auth/password: change the password while signed in (accounts that have one). */
export const ChangePasswordInputSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(200),
  newPassword: PasswordSchema,
});

/**
 * POST /api/auth/email: ask to move the account to another address. Accounts with a password
 * confirm with it; the change happens once the link mailed to the new address is clicked.
 */
export const ChangeEmailInputSchema = z.object({
  newEmail: EmailSchema,
  password: z.string().max(200).optional(),
});

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  /** False for accounts that only sign in with Google (they confirm deletion by typing their email). */
  hasPassword?: boolean;
  /** True when "Continue with Google" is linked to the account. */
  hasGoogle?: boolean;
  jobTitle?: string;
  organization?: string;
  /** When the account was created (ISO time). */
  createdAt?: string;
  /** Site administrator (role, or listed in ADMIN_EMAILS): may open the Admin console. */
  isAdmin?: boolean;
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
  /** The signed-in account's plan and sheet limit (absent when signed out). */
  plan?: AccountPlan;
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
export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;
export type ChangePasswordInput = z.infer<typeof ChangePasswordInputSchema>;
export type ChangeEmailInput = z.infer<typeof ChangeEmailInputSchema>;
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
