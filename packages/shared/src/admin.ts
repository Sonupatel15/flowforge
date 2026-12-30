import { z } from 'zod';

/* ---------- Plans and what an account may do ---------- */

/** The signed-in account's plan, in GET /api/auth/session. */
export interface AccountPlan {
  /** Names of every plan the account has, the default plan first. */
  names: string[];
  /** Cloud sheets the account may own; null = unlimited. */
  maxSheets: number | null;
  /** Cloud sheets the account owns now. */
  sheetsOwned: number;
}

export const PLAN_LIMITS = { name: 60, description: 300, maxSheets: 100_000 } as const;

/** POST /api/admin/plans */
export const AdminPlanInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a plan name').max(PLAN_LIMITS.name),
  description: z.string().trim().max(PLAN_LIMITS.description).default(''),
  /** null = unlimited */
  maxSheets: z.number().int().min(0).max(PLAN_LIMITS.maxSheets).nullable(),
});

/** PATCH /api/admin/plans/:id: only the fields sent change. */
export const AdminPlanUpdateSchema = z.object({
  name: AdminPlanInputSchema.shape.name.optional(),
  description: z.string().trim().max(PLAN_LIMITS.description).optional(),
  maxSheets: AdminPlanInputSchema.shape.maxSheets.optional(),
});

export interface AdminPlan {
  id: string;
  name: string;
  description: string;
  maxSheets: number | null;
  /** Accounts that have this plan now. */
  activeSubscribers: number;
  createdAt: string;
}

/* ---------- User management ---------- */

export const USER_ROLES = ['user', 'admin'] as const;
export const UserRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRoleSchema>;

/** PATCH /api/admin/users/:id */
export const AdminUpdateUserInputSchema = z.object({
  role: UserRoleSchema.optional(),
  /** true suspends the account (signs it out everywhere); false lifts the suspension. */
  disabled: z.boolean().optional(),
});

/** POST /api/admin/users/:id/plans: grant a plan, optionally until a date. */
export const AdminGrantPlanInputSchema = z.object({
  planId: z.string().min(1).max(64),
  /** ISO date-time; null or missing = no end date. */
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export interface AdminSubscription {
  id: string;
  planId: string;
  planName: string;
  /** 'manual' = granted by an admin; otherwise the payment provider. */
  provider: string;
  status: string;
  currentPeriodEnd: string | null;
  createdAt: string;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  /** Admin through the role or ADMIN_EMAILS. */
  isAdmin: boolean;
  /** Listed in ADMIN_EMAILS (cannot be demoted from the console). */
  adminByConfig: boolean;
  disabled: boolean;
  emailVerified: boolean;
  hasPassword: boolean;
  hasGoogle: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  sheetsOwned: number;
  maxSheets: number | null;
  /** Plans the account has now (expired and cancelled ones are left out). */
  subscriptions: AdminSubscription[];
}

/** GET /api/admin/users?q=&offset= */
export interface AdminUserList {
  users: AdminUser[];
  total: number;
}

/** GET /api/admin/overview */
export interface AdminOverview {
  mail: {
    configured: boolean;
    /** Why emails are off, e.g. "MAIL_SENDERS is not set". Never contains a password. */
    problem: string | null;
  };
  users: number;
  sheets: number;
  defaultPlan: { name: string; maxSheets: number | null };
  guestMaxSheets: number;
  rateLimitsEnabled: boolean;
}

/** POST /api/admin/users/:id/password-reset */
export interface AdminResetResult {
  /** True when the link was emailed to the account. */
  emailed: boolean;
  /** The link itself when the server cannot send email (hand it over privately). */
  link: string | null;
}

export type AdminPlanInput = z.infer<typeof AdminPlanInputSchema>;
export type AdminPlanUpdate = z.infer<typeof AdminPlanUpdateSchema>;
export type AdminUpdateUserInput = z.infer<typeof AdminUpdateUserInputSchema>;
export type AdminGrantPlanInput = z.infer<typeof AdminGrantPlanInputSchema>;
