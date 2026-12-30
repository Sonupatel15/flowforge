import {
  CreateBoardInputSchema,
  CreateCommentInputSchema,
  PresenceMessageSchema,
  UpdateBoardInputSchema,
  UpdateCommentInputSchema,
} from '@flowforge/shared';
import { Hono } from 'hono';

import { listScopeFor, ownerForNewBoard, requireBoardRole } from '../access.js';
import { HttpError } from '../errors.js';
import {
  type AppContext,
  type AppEnv,
  getActivityActor,
  getActor,
  getClientId,
  runInBackground,
  type Services,
} from '../requestContext.js';
import { readJson } from './readJson.js';

export function createBoardRouter(services: Services): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const { activity, boards, events, plans, rateLimiter } = services;

  function announce(c: AppContext, boardId: string, actor: string | null): void {
    runInBackground(
      c,
      events.publish({
        type: 'board-updated',
        boardId,
        clientId: getClientId(c),
        actor: actor || null,
        at: new Date().toISOString(),
      }),
    );
  }

  router.get('/', async (c) => c.json(await boards.listBoards(listScopeFor(c, services))));

  router.post('/', async (c) => {
    const input = CreateBoardInputSchema.parse(await readJson(c));
    const owner = ownerForNewBoard(c, services);
    if (owner) {
      await rateLimiter.hit('createSheet', `user:${owner}`);
      await plans.assertCanOwnMoreSheets(owner);
    }
    const board = await boards.createBoard(input, getActor(c), owner);
    runInBackground(c, activity.record(board.id, getActivityActor(c), 'created', { name: board.name }));
    return c.json(board, 201);
  });

  router.get('/:id', async (c) => {
    await requireBoardRole(c, services, c.req.param('id'), 'view');
    return c.json(await boards.getBoard(c.req.param('id')));
  });

  router.put('/:id', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'edit');
    const patch = UpdateBoardInputSchema.parse(await readJson(c));
    const previousName = patch.name !== undefined ? await boards.getBoardName(boardId) : null;
    const board = await boards.updateBoard(boardId, patch);
    if (previousName !== null && previousName !== board.name) {
      runInBackground(
        c,
        activity.record(boardId, getActivityActor(c), 'renamed', { from: previousName, to: board.name }),
      );
    }
    announce(c, board.id, getActor(c));
    return c.json(board);
  });

  router.delete('/:id', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'owner');
    await boards.deleteBoard(boardId);
    runInBackground(
      c,
      events.publish({
        type: 'board-deleted',
        boardId,
        clientId: getClientId(c),
        actor: getActor(c) || null,
        at: new Date().toISOString(),
      }),
    );
    return c.body(null, 204);
  });

  router.get('/:id/events', async (c) => {
    await requireBoardRole(c, services, c.req.param('id'), 'view');
    return events.connect(c.req.param('id'));
  });

  /** Ephemeral presence relay: validated, broadcast over the board's event stream, never persisted. */
  router.post('/:id/presence', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'view');
    const message = PresenceMessageSchema.parse(await readJson(c));
    if (message.boardId !== boardId) {
      throw new HttpError(400, 'Presence message is for a different board.');
    }
    runInBackground(c, events.publishPresence(message));
    return c.body(null, 204);
  });

  router.post('/:id/comments', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'comment');
    const input = CreateCommentInputSchema.parse(await readJson(c));
    const comment = await boards.addComment(boardId, input, getActor(c));
    announce(c, boardId, comment.author || getActor(c));
    return c.json(comment, 201);
  });

  router.patch('/:id/comments/:commentId', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'comment');
    const patch = UpdateCommentInputSchema.parse(await readJson(c));
    const comment = await boards.updateComment(boardId, c.req.param('commentId'), patch);
    announce(c, boardId, getActor(c));
    return c.json(comment);
  });

  router.delete('/:id/comments/:commentId', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'comment');
    await boards.deleteComment(boardId, c.req.param('commentId'));
    announce(c, boardId, getActor(c));
    return c.body(null, 204);
  });

  return router;
}
