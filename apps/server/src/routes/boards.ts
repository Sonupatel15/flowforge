import {
  CreateBoardInputSchema,
  CreateCommentInputSchema,
  PresenceMessageSchema,
  UpdateBoardInputSchema,
  UpdateCommentInputSchema,
} from '@flowforge/shared';
import { Router } from 'express';

import { HttpError } from '../errors.js';
import type { EventHub } from '../events.js';
import type { BoardRepository } from '../repository.js';
import { getActor, getClientId } from '../requestContext.js';

export function createBoardRouter(repo: BoardRepository, hub: EventHub): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(repo.listBoards());
  });

  router.post('/', (req, res) => {
    const input = CreateBoardInputSchema.parse(req.body);
    const board = repo.createBoard(input, getActor(req));
    res.status(201).json(board);
  });

  router.get('/:id', (req, res) => {
    res.json(repo.getBoard(req.params.id));
  });

  router.put('/:id', (req, res) => {
    const patch = UpdateBoardInputSchema.parse(req.body);
    const board = repo.updateBoard(req.params.id, patch);
    hub.publish({
      type: 'board-updated',
      boardId: board.id,
      clientId: getClientId(req),
      actor: getActor(req) || null,
      at: new Date().toISOString(),
    });
    res.json(board);
  });

  router.delete('/:id', (req, res) => {
    repo.deleteBoard(req.params.id);
    hub.publish({
      type: 'board-deleted',
      boardId: req.params.id,
      clientId: getClientId(req),
      actor: getActor(req) || null,
      at: new Date().toISOString(),
    });
    res.status(204).end();
  });

  router.get('/:id/events', (req, res) => {
    repo.getBoard(req.params.id);
    const unsubscribe = hub.subscribe(req.params.id, res);
    req.on('close', unsubscribe);
  });

  /** Ephemeral presence relay: validated, broadcast over the board's event stream, never persisted. */
  router.post('/:id/presence', (req, res) => {
    const message = PresenceMessageSchema.parse(req.body);
    if (message.boardId !== req.params.id) {
      throw new HttpError(400, 'Presence message is for a different board.');
    }
    hub.publishPresence(message);
    res.status(204).end();
  });

  router.post('/:id/comments', (req, res) => {
    const input = CreateCommentInputSchema.parse(req.body);
    const comment = repo.addComment(req.params.id, input, getActor(req));
    hub.publish({
      type: 'board-updated',
      boardId: req.params.id,
      clientId: getClientId(req),
      actor: comment.author || getActor(req) || null,
      at: new Date().toISOString(),
    });
    res.status(201).json(comment);
  });

  router.patch('/:id/comments/:commentId', (req, res) => {
    const patch = UpdateCommentInputSchema.parse(req.body);
    const comment = repo.updateComment(req.params.id, req.params.commentId, patch);
    hub.publish({
      type: 'board-updated',
      boardId: req.params.id,
      clientId: getClientId(req),
      actor: getActor(req) || null,
      at: new Date().toISOString(),
    });
    res.json(comment);
  });

  router.delete('/:id/comments/:commentId', (req, res) => {
    repo.deleteComment(req.params.id, req.params.commentId);
    hub.publish({
      type: 'board-updated',
      boardId: req.params.id,
      clientId: getClientId(req),
      actor: getActor(req) || null,
      at: new Date().toISOString(),
    });
    res.status(204).end();
  });

  return router;
}
