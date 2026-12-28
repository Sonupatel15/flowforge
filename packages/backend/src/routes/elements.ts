import {
  CreateEdgeInputSchema,
  CreateNodeInputSchema,
  SaveChangesInputSchema,
  UpdateEdgeInputSchema,
  UpdateNodeInputSchema,
} from '@flowforge/shared';
import { Hono } from 'hono';

import { requireBoardRole } from '../access.js';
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

/** Routes for nodes and edges. Mounted at /api so it can serve both /boards/:id/nodes and /nodes/:id. */
export function createElementRouter(services: Services): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const { activity, boards, events } = services;

  function logEdit(c: AppContext, boardId: string, counts: { added?: number; changed?: number; removed?: number }) {
    runInBackground(
      c,
      activity.recordEdit(boardId, getActivityActor(c), {
        added: counts.added ?? 0,
        changed: counts.changed ?? 0,
        removed: counts.removed ?? 0,
      }),
    );
  }

  function announce(c: AppContext, boardId: string): void {
    runInBackground(
      c,
      events.publish({
        type: 'board-updated',
        boardId,
        clientId: getClientId(c),
        actor: getActor(c) || null,
        at: new Date().toISOString(),
      }),
    );
  }

  /** Every node/edge change of one autosave in one request (see SaveChangesInputSchema). */
  router.post('/boards/:id/changes', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'edit');
    const input = SaveChangesInputSchema.parse(await readJson(c));
    const result = await boards.applyChanges(boardId, input, getActor(c));
    if (result.added + result.changed + result.removed > 0) {
      announce(c, boardId);
      logEdit(c, boardId, result);
    }
    return c.json(result);
  });

  router.post('/boards/:id/nodes', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'edit');
    const input = CreateNodeInputSchema.parse(await readJson(c));
    const node = await boards.createNode(boardId, input, getActor(c));
    announce(c, node.boardId);
    logEdit(c, node.boardId, { added: 1 });
    return c.json(node, 201);
  });

  router.patch('/nodes/:id', async (c) => {
    const nodeId = c.req.param('id');
    await requireBoardRole(c, services, await boards.getNodeBoardId(nodeId), 'edit');
    const patch = UpdateNodeInputSchema.parse(await readJson(c));
    const node = await boards.updateNode(nodeId, patch);
    announce(c, node.boardId);
    logEdit(c, node.boardId, { changed: 1 });
    return c.json(node);
  });

  router.delete('/nodes/:id', async (c) => {
    const nodeId = c.req.param('id');
    await requireBoardRole(c, services, await boards.getNodeBoardId(nodeId), 'edit');
    const boardId = await boards.deleteNode(nodeId);
    announce(c, boardId);
    logEdit(c, boardId, { removed: 1 });
    return c.body(null, 204);
  });

  router.post('/boards/:id/edges', async (c) => {
    const boardId = c.req.param('id');
    await requireBoardRole(c, services, boardId, 'edit');
    const input = CreateEdgeInputSchema.parse(await readJson(c));
    const edge = await boards.createEdge(boardId, input, getActor(c));
    announce(c, edge.boardId);
    logEdit(c, edge.boardId, { added: 1 });
    return c.json(edge, 201);
  });

  router.patch('/edges/:id', async (c) => {
    const edgeId = c.req.param('id');
    await requireBoardRole(c, services, await boards.getEdgeBoardId(edgeId), 'edit');
    const patch = UpdateEdgeInputSchema.parse(await readJson(c));
    const edge = await boards.updateEdge(edgeId, patch);
    announce(c, edge.boardId);
    logEdit(c, edge.boardId, { changed: 1 });
    return c.json(edge);
  });

  router.delete('/edges/:id', async (c) => {
    const edgeId = c.req.param('id');
    await requireBoardRole(c, services, await boards.getEdgeBoardId(edgeId), 'edit');
    const boardId = await boards.deleteEdge(edgeId);
    announce(c, boardId);
    logEdit(c, boardId, { removed: 1 });
    return c.body(null, 204);
  });

  return router;
}
