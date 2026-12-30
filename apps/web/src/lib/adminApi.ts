import type {
  AdminGrantPlanInput,
  AdminOverview,
  AdminPlan,
  AdminPlanInput,
  AdminPlanUpdate,
  AdminResetResult,
  AdminUpdateUserInput,
  AdminUser,
  AdminUserList,
} from '@flowforge/shared';

import { request } from './api';

const userPath = (userId: string, rest = ''): string =>
  `/admin/users/${encodeURIComponent(userId)}${rest}`;
const planPath = (planId: string): string => `/admin/plans/${encodeURIComponent(planId)}`;

/** Admin console requests (server mode, administrators only). */
export const adminApi = {
  overview: (): Promise<AdminOverview> => request('GET', '/admin/overview'),

  listUsers: (query: string, offset = 0): Promise<AdminUserList> =>
    request('GET', `/admin/users?q=${encodeURIComponent(query)}&offset=${offset}`),
  updateUser: (userId: string, changes: AdminUpdateUserInput): Promise<AdminUser> =>
    request('PATCH', userPath(userId), changes),
  grantPlan: (userId: string, input: AdminGrantPlanInput): Promise<AdminUser> =>
    request('POST', userPath(userId, '/plans'), input),
  revokePlan: (userId: string, subscriptionId: string): Promise<AdminUser> =>
    request('DELETE', userPath(userId, `/plans/${encodeURIComponent(subscriptionId)}`)),
  verifyEmail: (userId: string): Promise<AdminUser> =>
    request('POST', userPath(userId, '/verify-email')),
  signOutEverywhere: (userId: string): Promise<{ removed: number }> =>
    request('POST', userPath(userId, '/sign-out')),
  sendPasswordReset: (userId: string): Promise<AdminResetResult> =>
    request('POST', userPath(userId, '/password-reset')),

  listPlans: (): Promise<AdminPlan[]> => request('GET', '/admin/plans'),
  createPlan: (input: AdminPlanInput): Promise<AdminPlan[]> =>
    request('POST', '/admin/plans', input),
  updatePlan: (planId: string, changes: AdminPlanUpdate): Promise<AdminPlan[]> =>
    request('PATCH', planPath(planId), changes),
  deletePlan: (planId: string): Promise<AdminPlan[]> => request('DELETE', planPath(planId)),
};
