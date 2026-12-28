import type { BoardAccessRole } from '@flowforge/shared';

import type { StoredUser } from './auth/authRepository.js';
import { HttpError } from './errors.js';
import type { BoardListScope } from './repository.js';
import type { AppContext, Services } from './requestContext.js';

const RANK: Record<BoardAccessRole, number> = { view: 1, comment: 2, edit: 3, owner: 4 };

/** The caller's access to a sheet, or null for none. Throws 404 when the sheet does not exist. */
export async function resolveBoardRole(
  services: Services,
  boardId: string,
  user: StoredUser | null,
): Promise<BoardAccessRole | null> {
  const ownerId = await services.boards.getBoardOwner(boardId);
  if (ownerId === null) {
    // Open sheet (no-login mode, or created before accounts existed).
    return services.config.allowAnonymousSheets || !services.config.authEnabled ? 'owner' : null;
  }
  if (!user) {
    return null;
  }
  if (ownerId === user.id) {
    return 'owner';
  }
  // Shares are by email, so only a confirmed email may use them.
  if (!user.emailVerified) {
    return null;
  }
  return services.auth.getMemberRole(boardId, user.email);
}

/** Throws 401/403 unless the caller has at least `minimum` access to the sheet. */
export async function requireBoardRole(
  c: AppContext,
  services: Services,
  boardId: string,
  minimum: BoardAccessRole,
): Promise<BoardAccessRole> {
  const user = c.get('user');
  const role = await resolveBoardRole(services, boardId, user);
  if (!role) {
    if (!user) {
      throw new HttpError(401, 'Sign in to open this sheet.');
    }
    if (!user.emailVerified) {
      throw new HttpError(403, 'Confirm your email address to open sheets shared with you.');
    }
    throw new HttpError(403, 'You do not have access to this sheet.');
  }
  if (RANK[role] < RANK[minimum]) {
    throw new HttpError(403, `This sheet is shared with you as "${role}" only.`);
  }
  return role;
}

/** Which sheets the caller may list. */
export function listScopeFor(c: AppContext, services: Services): BoardListScope {
  const user = c.get('user');
  if (user) {
    return { kind: 'user', userId: user.id, email: user.emailVerified ? user.email : null };
  }
  if (services.config.allowAnonymousSheets || !services.config.authEnabled) {
    return { kind: 'open' };
  }
  throw new HttpError(401, 'Sign in to see your sheets.');
}

/** Owner for a new sheet: the signed-in person, or none in no-login mode. */
export function ownerForNewBoard(c: AppContext, services: Services): string | null {
  const user = c.get('user');
  if (user) {
    return user.id;
  }
  if (services.config.allowAnonymousSheets || !services.config.authEnabled) {
    return null;
  }
  throw new HttpError(401, 'Sign in to create sheets.');
}
