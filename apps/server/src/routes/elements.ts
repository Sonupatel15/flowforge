import {
  CreateEdgeInputSchema,
  CreateNodeInputSchema,
  UpdateEdgeInputSchema,
  UpdateNodeInputSchema,
} from '@flowforge/shared';
import { Router } from 'express';

import type { EventHub } from '../events.js';
import type { BoardRepository } from '../repository.js';
import { getActor, getClientId } from '../requestContext.js';

/** Routes for nodes and edges. Mounted at /api so it can serve both /boards/:id/nodes and /nodes/:id. */
export function createElementRouter(repo: BoardRepository, hub: EventHub): Router {
  const router = Router();

  function announce(boardId: string, clientId: string | null, actor: string): void {
    hub.publish({
      type: 'board-updated',
      boardId,
      clientId,
      actor: actor || null,
      at: new Date().toISOString(),
    });
  }

  router.post('/boards/:id/nodes', (req, res) => {
    const input = CreateNodeInputSchema.parse(req.body);
    const actor = getActor(req);
    const node = repo.createNode(req.params.id, input, actor);
    announce(node.boardId, getClientId(req), actor);
    res.status(201).json(node);
  });

  router.patch('/nodes/:id', (req, res) => {
    const patch = UpdateNodeInputSchema.parse(req.body);
    const node = repo.updateNode(req.params.id, patch);
    announce(node.boardId, getClientId(req), getActor(req));
    res.json(node);
  });

  router.delete('/nodes/:id', (req, res) => {
    const boardId = repo.deleteNode(req.params.id);
    announce(boardId, getClientId(req), getActor(req));
    res.status(204).end();
  });

  router.post('/boards/:id/edges', (req, res) => {
    const input = CreateEdgeInputSchema.parse(req.body);
    const actor = getActor(req);
    const edge = repo.createEdge(req.params.id, input, actor);
    announce(edge.boardId, getClientId(req), actor);
    res.status(201).json(edge);
  });

  router.patch('/edges/:id', (req, res) => {
    const patch = UpdateEdgeInputSchema.parse(req.body);
    const edge = repo.updateEdge(req.params.id, patch);
    announce(edge.boardId, getClientId(req), getActor(req));
    res.json(edge);
  });

  router.delete('/edges/:id', (req, res) => {
    const boardId = repo.deleteEdge(req.params.id);
    announce(boardId, getClientId(req), getActor(req));
    res.status(204).end();
  });

  return router;
}
