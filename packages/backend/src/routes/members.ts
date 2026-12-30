import {
  AddMemberInputSchema,
  type BoardAccessInfo,
  TransferOwnershipInputSchema,
  UpdateMemberInputSchema,
} from '@flowforge/shared';
import { Hono } from 'hono';

import { requireBoardRole } from '../access.js';
import { HttpError } from '../errors.js';
import { sheetSharedEmail } from '../mail/mailer.js';
import {
  type AppContext,
  type AppEnv,
  appOrigin,
  getActivityActor,
  getActor,
  runInBackground,
  type Services,
} from '../requestContext.js';
import { readJson } from './readJson.js';

/** Who a sheet is shared with. Everyone with access can see the list; only the owner changes it. */
export function createMemberRouter(services: Services): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const { activity, auth, boards, mailer, plans, rateLimiter } = services;

  async function accessInfo(c: AppContext, boardId: string): Promise<BoardAccessInfo> {
    const role = await requireBoardRole(c, services, boardId, 'view');
    const ownerId = await boards.getBoardOwner(boardId);
    const owner = ownerId ? await auth.findUserById(ownerId) : null;
    return {
      role,
      owner: owner ? { name: owner.name, email: owner.email } : null,
      members: ownerId ? await auth.listMembers(boardId) : [],
    };
  }

  /** Sharing needs an account; an open (no-owner) sheet becomes the sharer's own first. */
  async function requireOwnerForSharing(c: AppContext, boardId: string): Promise<string> {
    const user = c.get('user');
    if (!user) {
      throw new HttpError(401, 'Sign in to share sheets with people.');
    }
    await requireBoardRole(c, services, boardId, 'owner');
    if ((await boards.getBoardOwner(boardId)) === null) {
      await boards.claimOpenBoard(boardId, user.id);
    }
    return user.email;
  }

  /** Tells someone a sheet was shared with them. Failures are logged; the share still stands. */
  async function notifyInvitee(c: AppContext, boardId: string, email: string, role: string) {
    const board = await boards.getBoardName(boardId);
    const invitee = await auth.findUserByEmail(email);
    await mailer?.send(
      sheetSharedEmail({
        to: email,
        sharedBy: getActor(c) || 'Someone',
        sheetName: board,
        role,
        url: `${appOrigin(c, services.config)}/board/${encodeURIComponent(boardId)}`,
        hasAccount: invitee !== null,
      }),
    );
  }

  router.get('/boards/:id/members', async (c) => c.json(await accessInfo(c, c.req.param('id'))));

  router.post('/boards/:id/members', async (c) => {
    const boardId = c.req.param('id');
    const ownerEmail = await requireOwnerForSharing(c, boardId);
    const input = AddMemberInputSchema.parse(await readJson(c));
    if (input.email === ownerEmail) {
      throw new HttpError(400, 'You already own this sheet.');
    }
    const previousRole = await auth.getMemberRole(boardId, input.email);
    if (previousRole === null) {
      // Each new invite can send an email, so it is counted like one.
      await rateLimiter.hit('shareSheet', `user:${c.get('user')?.id ?? ''}`);
    }
    await auth.upsertMember(boardId, input.email, input.role, getActor(c));
    if (previousRole === null) {
      runInBackground(c, activity.record(boardId, getActivityActor(c), 'shared', { email: input.email, role: input.role }));
      if (mailer) {
        runInBackground(c, notifyInvitee(c, boardId, input.email, input.role));
      }
    } else if (previousRole !== input.role) {
      runInBackground(c, activity.record(boardId, getActivityActor(c), 'role-changed', { email: input.email, role: input.role }));
    }
    return c.json(await accessInfo(c, boardId), 201);
  });

  router.patch('/boards/:id/members/:email', async (c) => {
    const boardId = c.req.param('id');
    await requireOwnerForSharing(c, boardId);
    const email = decodeURIComponent(c.req.param('email')).toLowerCase();
    const { role } = UpdateMemberInputSchema.parse(await readJson(c));
    if (!(await auth.getMemberRole(boardId, email))) {
      throw new HttpError(404, `${email} is not a member of this sheet.`);
    }
    await auth.upsertMember(boardId, email, role, getActor(c));
    runInBackground(c, activity.record(boardId, getActivityActor(c), 'role-changed', { email, role }));
    return c.json(await accessInfo(c, boardId));
  });

  router.delete('/boards/:id/members/:email', async (c) => {
    const boardId = c.req.param('id');
    const user = c.get('user');
    const email = decodeURIComponent(c.req.param('email')).toLowerCase();
    // Members may leave a sheet themselves; removing others is for the owner.
    const leaving = Boolean(user && user.email === email);
    if (leaving) {
      await requireBoardRole(c, services, boardId, 'view');
    } else {
      await requireOwnerForSharing(c, boardId);
    }
    if (!(await auth.removeMember(boardId, email))) {
      throw new HttpError(404, `${email} is not a member of this sheet.`);
    }
    runInBackground(c, activity.record(boardId, getActivityActor(c), leaving ? 'left' : 'unshared', { email }));
    return c.body(null, 204);
  });

  /** Hands the sheet to another account (owner only). The new owner must already have signed up. */
  router.post('/boards/:id/owner', async (c) => {
    const boardId = c.req.param('id');
    const ownerEmail = await requireOwnerForSharing(c, boardId);
    const { email } = TransferOwnershipInputSchema.parse(await readJson(c));
    if (email === ownerEmail) {
      throw new HttpError(400, 'You already own this sheet.');
    }
    const newOwner = await auth.findUserByEmail(email);
    if (!newOwner) {
      throw new HttpError(404, `${email} has no FlowForge account yet. Ask them to sign up first.`);
    }
    if (!newOwner.emailVerified) {
      throw new HttpError(409, `${email} has not confirmed their email address yet.`);
    }
    await plans.assertCanOwnMoreSheets(newOwner.id, 1, `${email}'s`);
    await boards.transferOwnership(boardId, ownerEmail, newOwner, getActor(c));
    runInBackground(c, activity.record(boardId, getActivityActor(c), 'owner-changed', { from: ownerEmail, to: email }));
    return c.json(await accessInfo(c, boardId));
  });

  router.get('/boards/:id/activity', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'view');
    c.header('Cache-Control', 'no-store');
    return c.json(await activity.list(boardId));
  });

  return router;
}
